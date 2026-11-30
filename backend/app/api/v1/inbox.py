import re
import uuid
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Query
from pydantic import Field
from sqlalchemy import func, select

from app.ai import classify
from app.core.deps import DB, Current, Paging, Writer
from app.core.errors import BadRequest, NotFound
from app.integrations.email import OutgoingEmail, send_email
from app.models import Account, Contact, Conversation, ConversationMessage, OutreachMessage, Reply
from app.repositories.base import get_scoped, paginate, scoped
from app.schemas.common import PageOut, Schema
from app.services import audit, knowledge, outreach, replies

router = APIRouter(tags=["Boîte de réception et conversations"])
Label = Literal["intéressé", "objection", "pas maintenant", "mauvaise personne", "désinscription", "absence", "autre"]


class CorrectIn(Schema):
    label: Label


class ManualReplyIn(Schema):
    contact_id: uuid.UUID
    body: str = Field(min_length=2, max_length=20000)
    subject: str | None = None
    message_id: uuid.UUID | None = None


class TestIn(Schema):
    text: str = Field(min_length=2, max_length=20000)


class ResponseIn(Schema):
    body: str = Field(min_length=2, max_length=10000)
    subject: str | None = None


def reply_out(r: Reply, current, names: dict | None = None) -> dict:
    d = {"id": r.id, "accountId": r.account_id, "accountName": (names or {}).get(r.account_id), "contactId": r.contact_id,
         "messageId": r.message_id, "fromEmail": r.from_email, "subject": r.subject, "body": r.body, "receivedAt": r.received_at,
         "label": r.corrected_label or r.label, "predictedLabel": r.label, "correctedLabel": r.corrected_label, "confidence": r.confidence,
         "probabilities": r.probabilities, "sentiment": r.sentiment, "extracted": r.extracted, "suggestedAction": r.suggested_action,
         "method": r.method, "handled": r.handled, "needsReview": r.needs_review, "ownerId": r.owner_id}
    if current.is_evaluator:
        d["fromEmail"] = None
    return d


@router.get("/replies", response_model=PageOut[dict])
async def list_replies(current: Current, db: DB, paging: Paging, label: str | None = None, handled: bool | None = None,
                       needs_review: bool | None = Query(None, alias="needsReview")):
    stmt = scoped(select(Reply), Reply, current)
    if label:
        stmt = stmt.where(func.coalesce(Reply.corrected_label, Reply.label) == label)
    if handled is not None:
        stmt = stmt.where(Reply.handled.is_(handled))
    if needs_review is not None:
        stmt = stmt.where(Reply.needs_review.is_(needs_review))
    rows, total = await paginate(db, stmt.order_by(Reply.needs_review.desc(), Reply.handled, Reply.received_at.desc()), paging)
    names = dict((await db.execute(select(Account.id, Account.name).where(Account.id.in_({r.account_id for r in rows})))).all()) if rows else {}
    return PageOut(items=[reply_out(r, current, names) for r in rows], total=total, page=paging.page, page_size=paging.page_size)


@router.get("/replies/objections")
async def objections(current: Current, db: DB):
    """Objections les plus fréquentes, avec les réponses types de la base de connaissances."""
    stmt = scoped(select(Reply).where(func.coalesce(Reply.corrected_label, Reply.label) == "objection"), Reply, current)
    rows = (await db.execute(stmt.order_by(Reply.received_at.desc()).limit(500))).scalars().all()
    buckets: dict[str, list] = {}
    for r in rows:
        text = ((r.extracted or {}).get("objection") or r.body).lower()
        key = next((k for k, pat in {"prix / budget": r"cher|budget|prix|coût", "déjà équipé / prestataire": r"déjà|prestataire|fournisseur|équipé",
                                     "pas de besoin": r"pas (de )?besoin|pas intéress", "contrat en cours": r"contrat|engag"}.items()
                    if re.search(pat, text)), "autre")
        buckets.setdefault(key, []).append(r)
    out = []
    for key, items in sorted(buckets.items(), key=lambda kv: -len(kv[1])):
        answers = await knowledge.search(db, current.org_id, f"objection {key}", k=2)
        out.append({"objection": key, "count": len(items), "examples": [i.body[:200] for i in items[:3]],
                    "suggestedAnswers": [{"docTitle": a["docTitle"], "text": a["text"][:500]} for a in answers]})
    return out


@router.get("/replies/{reply_id}")
async def get_reply(reply_id: uuid.UUID, current: Current, db: DB):
    r = await get_scoped(db, Reply, reply_id, current, "Réponse")
    name = (await db.execute(select(Account.name).where(Account.id == r.account_id))).scalar_one_or_none() if r.account_id else None
    return reply_out(r, current, {r.account_id: name})


@router.patch("/replies/{reply_id}")
async def correct(reply_id: uuid.UUID, body: CorrectIn, current: Writer, db: DB):
    r = await get_scoped(db, Reply, reply_id, current, "Réponse")
    return reply_out(await replies.correct(db, current, r, body.label), current)


@router.post("/replies/{reply_id}/handled")
async def mark_handled(reply_id: uuid.UUID, current: Writer, db: DB):
    r = await get_scoped(db, Reply, reply_id, current, "Réponse")
    if r.needs_review:
        raise BadRequest("Confirmez ou corrigez d'abord l'étiquette (désinscription à vérifier).")
    r.handled = True
    return reply_out(r, current)


@router.post("/replies/{reply_id}/respond")
async def respond(reply_id: uuid.UUID, body: ResponseIn, current: Writer, db: DB):
    """Envoie la réponse rédigée (ou corrigée) par le commercial. Elle est relue par un humain par construction."""
    r = await get_scoped(db, Reply, reply_id, current, "Réponse")
    contact = await db.get(Contact, r.contact_id) if r.contact_id else None
    if not contact or not contact.email:
        raise BadRequest("Aucune adresse pour répondre.")
    if contact.unsubscribed:
        raise BadRequest("Ce contact s'est désinscrit : aucune réponse commerciale possible.")
    original = await db.get(OutreachMessage, r.message_id) if r.message_id else None
    subject = body.subject or (f"Re: {original.subject}" if original and original.subject else f"Re: {r.subject or ''}".strip())
    unsub = outreach.unsubscribe_url(contact.id)
    provider_id = await send_email(OutgoingEmail(
        to_email=contact.email, to_name=contact.full_name, subject=subject,
        html=outreach.to_html(body.body, [f"<a href=\"{unsub}\">Se désinscrire</a>"]), text=f"{body.body}\n\nDésinscription : {unsub}",
        headers={"List-Unsubscribe": f"<{unsub}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"}, transactional=True,
        tags=["reponse"]))
    msg = OutreachMessage(organization_id=current.org_id, owner_id=r.owner_id or current.id, account_id=r.account_id, contact_id=contact.id,
                          channel="email", subject=subject, body=body.body, original_body=r.suggested_action.get("draftReply") or body.body,
                          status="envoyé", sent_at=datetime.now(UTC), generation_method="humain", edited_by_human=True,
                          validated_by=current.id, validated_at=datetime.now(UTC), provider_message_id=provider_id,
                          quality={"sendable": True, "human": True})
    db.add(msg)
    r.handled = True
    await audit.record(db, "reply.responded", "reply", r.id, current=current,
                       ai_meta={"draftUsed": bool(r.suggested_action.get("draftReply")), "edited": body.body != r.suggested_action.get("draftReply")})
    return reply_out(r, current)


@router.post("/replies/manual", status_code=201)
async def manual_reply(body: ManualReplyIn, current: Writer, db: DB):
    """Saisie d'une réponse reçue hors de la messagerie (téléphone, autre boîte) : même traitement."""
    contact = await db.get(Contact, body.contact_id)
    if not contact:
        raise NotFound("Contact")
    await get_scoped(db, Account, contact.account_id, current, "Contact")
    message = await db.get(OutreachMessage, body.message_id) if body.message_id else \
        (await db.execute(select(OutreachMessage).where(OutreachMessage.contact_id == contact.id, OutreachMessage.status == "envoyé")
                          .order_by(OutreachMessage.sent_at.desc()).limit(1))).scalar_one_or_none()
    r = await replies.ingest(db, body=body.body, from_email=contact.email, subject=body.subject, message=message)
    return reply_out(r, current)


@router.post("/replies/test")
async def test_classifier(body: TestIn, current: Writer):
    """Tester le classifieur sur un texte collé, sans rien enregistrer."""
    result, method, meta = await classify.classify_reply(body.text, names=[], sender=None, user_id=current.id)
    return {**result.model_dump(by_alias=True), "method": method, "suggestedAction": classify.suggested_action(result), "meta": meta}


# ------------------------------------------------------------------ conversations clients
class ConversationIn(Schema):
    account_id: uuid.UUID
    contact_id: uuid.UUID | None = None
    channel: Literal["Courriel", "WhatsApp", "Téléphone"] = "Courriel"
    subject: str | None = None


class ConvMessageIn(Schema):
    direction: Literal["Entrant", "Sortant"]
    body: str = Field(min_length=1, max_length=20000)
    sent_at: datetime | None = None


class VerifyIn(Schema):
    corrected_intent: str | None = None


def conv_out(c: Conversation, names: dict) -> dict:
    return {"id": c.id, "accountId": c.account_id, "accountName": names.get(c.account_id), "contactId": c.contact_id, "channel": c.channel,
            "subject": c.subject, "lastMessageAt": c.last_message_at,
            "messages": [{"id": m.id, "direction": m.direction, "body": m.body, "sentAt": m.sent_at, "analysis": m.analysis,
                          "verified": m.verified, "correctedIntent": m.corrected_intent} for m in c.messages]}


async def _conv(db, current, conv_id) -> Conversation:
    c = await db.get(Conversation, conv_id)
    if not c or c.organization_id != current.org_id:
        raise NotFound("Conversation")
    await get_scoped(db, Account, c.account_id, current, "Conversation")
    return c


@router.get("/conversations")
async def list_conversations(current: Current, db: DB, account_id: uuid.UUID | None = Query(None, alias="accountId"), channel: str | None = None):
    stmt = select(Conversation).join(Account, Account.id == Conversation.account_id).where(Conversation.organization_id == current.org_id)
    if current.role == "commercial":
        stmt = stmt.where((Account.owner_id == current.id) | Account.owner_id.is_(None))
    if account_id:
        stmt = stmt.where(Conversation.account_id == account_id)
    if channel:
        stmt = stmt.where(Conversation.channel == channel)
    rows = (await db.execute(stmt.order_by(Conversation.last_message_at.desc().nulls_last()).limit(200))).scalars().all()
    names = dict((await db.execute(select(Account.id, Account.name).where(Account.id.in_({r.account_id for r in rows})))).all()) if rows else {}
    return [conv_out(c, names) for c in rows]


@router.post("/conversations", status_code=201)
async def create_conversation(body: ConversationIn, current: Writer, db: DB):
    account = await get_scoped(db, Account, body.account_id, current, "Compte")
    c = Conversation(organization_id=current.org_id, messages=[], **body.model_dump())
    db.add(c)
    await db.flush()
    return conv_out(c, {account.id: account.name})


@router.post("/conversations/{conv_id}/messages", status_code=201)
async def add_conv_message(conv_id: uuid.UUID, body: ConvMessageIn, current: Writer, db: DB):
    c = await _conv(db, current, conv_id)
    account = await db.get(Account, c.account_id)
    m = ConversationMessage(conversation_id=c.id, direction=body.direction, body=body.body, sent_at=body.sent_at or datetime.now(UTC))
    if body.direction == "Entrant":
        names = [ct.full_name for ct in account.contacts]
        m.analysis = await classify.analyze_intent(body.body, names, current.id)
    c.messages.append(m)
    c.last_message_at = m.sent_at
    await db.flush()
    if m.analysis:
        await audit.record(db, "conversation.analyzed", "conversation", c.id, current=current, ai_meta={"method": m.analysis.get("method")})
    return conv_out(c, {account.id: account.name})


@router.post("/conversations/messages/{message_id}/verify")
async def verify_analysis(message_id: uuid.UUID, body: VerifyIn, current: Writer, db: DB):
    m = await db.get(ConversationMessage, message_id)
    if not m:
        raise NotFound("Message")
    c = await _conv(db, current, m.conversation_id)
    m.verified, m.corrected_intent = True, body.corrected_intent
    await audit.record(db, "conversation.analysis_verified", "conversation", c.id, current=current,
                       ai_meta={"predicted": (m.analysis or {}).get("intent"), "corrected": body.corrected_intent,
                                "agreement": body.corrected_intent in (None, (m.analysis or {}).get("intent"))})
    return {"id": m.id, "verified": True, "correctedIntent": m.corrected_intent}


@router.post("/conversations/analyze")
async def analyze_text(body: TestIn, current: Writer):
    """Analyse d'intention d'un texte collé (extrait fictif ou anonymisé), sans enregistrement."""
    return await classify.analyze_intent(body.text, [], current.id)


@router.post("/conversations/{conv_id}/sync")
async def sync(conv_id: uuid.UUID, current: Writer, db: DB):
    """Ré-analyse les messages entrants non analysés (aucune synchronisation externe réelle : les canaux
    WhatsApp et messagerie sont à brancher)."""
    c = await _conv(db, current, conv_id)
    account = await db.get(Account, c.account_id)
    count = 0
    for m in c.messages:
        if m.direction == "Entrant" and not m.analysis:
            m.analysis = await classify.analyze_intent(m.body, [ct.full_name for ct in account.contacts], current.id)
            count += 1
    return {"analyzed": count, "syncedAt": datetime.now(UTC), "external": False}
