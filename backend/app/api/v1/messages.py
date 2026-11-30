import asyncio
import json
import uuid
from typing import Literal

from fastapi import APIRouter, Header, Query
from fastapi.encoders import jsonable_encoder
from fastapi.responses import StreamingResponse
from pydantic import Field
from sqlalchemy import select

from app.ai import gateway
from app.ai import generation as gen
from app.core.deps import DB, Current, Paging, Writer
from app.core.errors import BadRequest, NotFound
from app.core.redis import cache_get, cache_set
from app.db.session import SessionLocal
from app.models import Account, Contact, OutreachMessage
from app.repositories.base import check_version, get_scoped, paginate, scoped
from app.schemas.common import JobOut, PageOut, Schema
from app.services import audit, outreach, sequences
from app.services.workers_bridge import enqueue

router = APIRouter(tags=["Messages de prospection"])
Tone = Literal["direct", "formel", "chaleureux", "expert"]


class GenerateIn(Schema):
    account_id: uuid.UUID
    contact_id: uuid.UUID | None = None
    channel: Literal["email", "linkedin"] = "email"
    tone: Tone = "direct"
    language: Literal["fr", "en", "mg"] = "fr"
    length: Literal["court", "moyen", "long"] = "moyen"
    variants: list[Literal["A", "B", "C"]] = ["A"]
    offer_doc_ids: list[uuid.UUID] = []
    offer_text: str | None = Field(None, max_length=300)
    signal_id: uuid.UUID | None = None
    experiment_id: uuid.UUID | None = None


class BatchIn(Schema):
    account_ids: list[uuid.UUID] = Field(min_length=1, max_length=100)
    channel: Literal["email", "linkedin"] = "email"
    tone: Tone = "direct"
    language: Literal["fr", "en", "mg"] = "fr"
    length: Literal["court", "moyen", "long"] = "moyen"
    offer_text: str | None = None


class MessagePatch(Schema):
    version: int | None = None
    subject: str | None = Field(None, max_length=300)
    body: str | None = Field(None, max_length=10000)


class RewriteIn(Schema):
    action: Literal["shorten", "lengthen", "more_personal", "translate_en", "translate_fr", "tone_direct", "tone_formel", "tone_chaleureux", "tone_expert"]


class RejectIn(Schema):
    reason: str | None = Field(None, max_length=300)


def message_out(m: OutreachMessage, current, names: dict | None = None) -> dict:
    d = {
        "id": m.id, "accountId": m.account_id, "contactId": m.contact_id, "accountName": (names or {}).get(m.account_id),
        "channel": m.channel, "tone": m.tone, "language": m.language, "subject": m.subject, "body": m.body, "status": m.status,
        "variant": m.variant, "experimentId": m.experiment_id, "sequenceEnrollmentId": m.sequence_enrollment_id, "signalId": m.signal_id,
        "citations": m.citations, "quality": m.quality, "promptUsed": m.prompt_used, "promptVersion": m.prompt_version, "model": m.model,
        "generationMethod": m.generation_method, "simulation": m.generation_method == "template", "editedByHuman": m.edited_by_human,
        "validatedAt": m.validated_at, "sentAt": m.sent_at, "rejectedReason": m.rejected_reason, "version": m.version,
        "createdAt": m.created_at, "ownerId": m.owner_id,
    }
    if current.is_evaluator:
        d["promptUsed"] = "(masqué pour l'évaluateur : contient des données personnelles)"
    return d


async def _target(db, current, account_id, contact_id) -> tuple[Account, Contact | None]:
    account = await get_scoped(db, Account, account_id, current, "Compte")
    contact = None
    if contact_id:
        contact = await db.get(Contact, contact_id)
        if not contact or contact.account_id != account.id:
            raise NotFound("Contact")
    else:
        contact = next((c for c in account.contacts if c.is_primary), account.contacts[0] if account.contacts else None)
    return account, contact


@router.post("/messages/generate", status_code=201)
async def generate(body: GenerateIn, current: Writer, db: DB):
    account, contact = await _target(db, current, body.account_id, body.contact_id)
    await outreach.assert_offer_docs(db, current.org_id, body.offer_doc_ids)
    msgs = await outreach.generate(db, current, account, contact, channel=body.channel, tone=body.tone, language=body.language,
                                   length=body.length, variants=body.variants, offer_doc_ids=body.offer_doc_ids, offer_text=body.offer_text,
                                   signal_id=body.signal_id, experiment_id=body.experiment_id)
    return [message_out(m, current, {account.id: account.name}) for m in msgs]


@router.get("/messages/generate/stream")
async def generate_stream(current: Writer, account_id: uuid.UUID = Query(alias="accountId"), contact_id: uuid.UUID | None = Query(None, alias="contactId"),
                          channel: Literal["email", "linkedin"] = "email", tone: Tone = "direct", language: str = "fr", length: str = "moyen",
                          offer_text: str | None = Query(None, alias="offerText")):
    """Server-Sent Events : le texte apparaît progressivement, puis un événement final contient le message
    enregistré avec sa qualité et ses sources."""
    async def events():
        async with SessionLocal() as db:
            account, contact = await _target(db, current, account_id, contact_id)
            ctx, signal = await outreach.build_context(db, current, account, contact, None, offer_text, None)
            text, method, prompt = "", "llm", ""
            try:
                stream, pseudo, prompt = await gen.stream_llm(ctx, channel=channel, tone=tone, language=language, length=length,
                                                              variant=None, user_id=current.id)
                async for piece in stream:
                    text += piece
                    yield f"event: delta\ndata: {json.dumps({'text': pseudo.unmask(piece)})}\n\n"
                text = pseudo.unmask(text)
            except gateway.LlmUnavailable:
                method = "template"
                out = gen.generate_template(ctx, channel=channel, tone=tone, variant=None, language=language)
                prompt = out["prompt"]
                text = (f"Objet : {out['subject']}\n\n" if out["subject"] else "") + out["body"]
                for word in text.split(" "):  # streaming simulé, signalé comme tel
                    yield f"event: delta\ndata: {json.dumps({'text': word + ' ', 'simulation': True})}\n\n"
                    await asyncio.sleep(0.01)
            subject, body_text = gen.parse_output(text, channel)
            vals = outreach.variables(ctx, contact)
            msg = OutreachMessage(organization_id=current.org_id, owner_id=account.owner_id or current.id, account_id=account.id,
                                  contact_id=contact.id if contact else None, channel=channel, tone=tone, language=language,
                                  subject=gen.fill_variables(subject, vals), body=gen.fill_variables(body_text, vals),
                                  original_body=gen.fill_variables(body_text, vals), signal_id=signal.id if signal else None,
                                  knowledge_doc_ids=[str(s["docId"]) for s in ctx.sources], prompt_used=prompt, generation_method=method,
                                  prompt_version=gen.PROMPT_VERSION if method == "llm" else "gabarit-v1")
            db.add(msg)
            await db.flush()
            await outreach.evaluate(db, msg, ctx, ctx.sources, current.id)
            await audit.record(db, "message.generated", "message", msg.id, current=current, ai_meta={"method": method, "stream": True})
            await db.commit()
            yield f"event: done\ndata: {json.dumps(message_out(msg, current, {account.id: account.name}), default=str)}\n\n"

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/messages/generate-batch", response_model=JobOut, status_code=202)
async def generate_batch(body: BatchIn, current: Writer):
    return await enqueue("generate_batch", track=("generation", current), user_id=str(current.id),
                         account_ids=[str(a) for a in body.account_ids], channel=body.channel, tone=body.tone,
                         language=body.language, length=body.length, offer_text=body.offer_text)


@router.get("/messages", response_model=PageOut[dict])
async def list_messages(current: Current, db: DB, paging: Paging, status: str | None = None, channel: str | None = None,
                        account_id: uuid.UUID | None = Query(None, alias="accountId"), experiment_id: uuid.UUID | None = Query(None, alias="experimentId")):
    stmt = scoped(select(OutreachMessage), OutreachMessage, current)
    for col, val in ((OutreachMessage.status, status), (OutreachMessage.channel, channel), (OutreachMessage.account_id, account_id),
                     (OutreachMessage.experiment_id, experiment_id)):
        if val:
            stmt = stmt.where(col == val)
    rows, total = await paginate(db, stmt.order_by(OutreachMessage.created_at.desc()), paging)
    names = dict((await db.execute(select(Account.id, Account.name).where(Account.id.in_({r.account_id for r in rows})))).all()) if rows else {}
    return PageOut(items=[message_out(m, current, names) for m in rows], total=total, page=paging.page, page_size=paging.page_size)


@router.get("/messages/review-queue")
async def review_queue(current: Writer, db: DB):
    """File de relecture de la génération en lot : messages à valider, les meilleurs scores d'abord."""
    stmt = scoped(select(OutreachMessage).where(OutreachMessage.status.in_(("brouillon", "à valider"))), OutreachMessage, current)
    rows = (await db.execute(stmt.order_by(OutreachMessage.created_at.desc()).limit(200))).scalars().all()
    names = dict((await db.execute(select(Account.id, Account.name).where(Account.id.in_({r.account_id for r in rows})))).all()) if rows else {}
    return [message_out(m, current, names) for m in sorted(rows, key=lambda m: -(m.quality.get("globalScore") or 0))]


@router.get("/messages/{message_id}")
async def get_message(message_id: uuid.UUID, current: Current, db: DB):
    m = await get_scoped(db, OutreachMessage, message_id, current, "Message")
    name = (await db.execute(select(Account.name).where(Account.id == m.account_id))).scalar_one_or_none()
    return message_out(m, current, {m.account_id: name})


@router.patch("/messages/{message_id}")
async def edit_message(message_id: uuid.UUID, body: MessagePatch, current: Writer, db: DB):
    m = await get_scoped(db, OutreachMessage, message_id, current, "Message")
    check_version(m, body.version)
    await outreach.update_body(db, current, m, body.subject, body.body)
    return message_out(m, current)


@router.post("/messages/{message_id}/rewrite")
async def rewrite(message_id: uuid.UUID, body: RewriteIn, current: Writer, db: DB):
    m = await get_scoped(db, OutreachMessage, message_id, current, "Message")
    contact = await db.get(Contact, m.contact_id) if m.contact_id else None
    try:
        out = await gen.rewrite(m.body, m.subject, body.action, [contact.full_name] if contact else [], current.id)
    except gateway.LlmUnavailable as exc:
        raise BadRequest("Cette réécriture nécessite l'IA, actuellement indisponible. Seul « raccourcir » fonctionne sans IA.", "llm_unavailable") from exc
    await outreach.update_body(db, current, m, out["subject"], out["body"])
    m.edited_by_human = False
    await audit.record(db, "message.rewritten", "message", m.id, current=current, ai_meta={"action": body.action, "method": out["method"]})
    return message_out(m, current)


@router.post("/messages/{message_id}/submit")
async def submit(message_id: uuid.UUID, current: Writer, db: DB):
    m = await get_scoped(db, OutreachMessage, message_id, current, "Message")
    await outreach.set_status(db, current, m, "à valider")
    return message_out(m, current)


@router.post("/messages/{message_id}/validate")
async def validate(message_id: uuid.UUID, current: Writer, db: DB):
    m = await get_scoped(db, OutreachMessage, message_id, current, "Message")
    if m.status == "brouillon":
        await outreach.set_status(db, current, m, "à valider")
    await outreach.set_status(db, current, m, "validé")
    return message_out(m, current)


@router.post("/messages/{message_id}/reject")
async def reject(message_id: uuid.UUID, body: RejectIn, current: Writer, db: DB):
    m = await get_scoped(db, OutreachMessage, message_id, current, "Message")
    await outreach.set_status(db, current, m, "rejeté", body.reason)
    return message_out(m, current)


@router.post("/messages/{message_id}/send")
async def send(message_id: uuid.UUID, current: Writer, db: DB, idempotency_key: str | None = Header(None)):
    # Idempotency-Key : un double clic sur « Envoyer » ne déclenche pas deux envois.
    cache_key = f"idem:{current.id}:send-message:{message_id}:{idempotency_key}"
    if idempotency_key and (cached := await cache_get(cache_key)):
        return cached
    m = await get_scoped(db, OutreachMessage, message_id, current, "Message")
    await outreach.send(db, current, m)
    await sequences.resume_after_send(db, m)
    out = message_out(m, current)
    if idempotency_key:
        await cache_set(cache_key, jsonable_encoder(out), 86400)
    return out


@router.post("/messages/{message_id}/quality")
async def requality(message_id: uuid.UUID, current: Writer, db: DB):
    """Recalcule la qualité, avec l'IA juge si elle est disponible."""
    m = await get_scoped(db, OutreachMessage, message_id, current, "Message")
    result = await outreach.evaluate(db, m, None, await outreach.sources_for(db, m), current.id, use_judge=True)
    return result
