import uuid
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, File, Form, UploadFile
from pydantic import Field
from sqlalchemy import select

from app.ai import gateway
from app.ai.pseudonymize import Pseudonymizer
from app.core.deps import DB, Current, Writer
from app.core.errors import BadRequest, NotFound
from app.models import Account, BuyingSignal, EnrichmentResult, Job
from app.repositories.base import get_scoped
from app.schemas.common import JobOut, Schema
from app.services import audit, enrichment, importer, scoring
from app.services.workers_bridge import enqueue

router = APIRouter(tags=["Prospection : import, enrichissement"])
MAX_IMPORT_BYTES = 2_000_000


class ImportIn(Schema):
    content: str = Field(min_length=1, max_length=MAX_IMPORT_BYTES)
    mapping: dict[str, str | None] | None = None
    source: str = Field(min_length=2, max_length=80)
    basis: Literal["intérêt légitime", "consentement", "contrat"] = "intérêt légitime"
    owner_id: uuid.UUID | None = None
    include_errors: bool = False


class EnrichIn(Schema):
    text: str | None = Field(None, max_length=50000)
    url: str | None = None
    french_registry: bool = False


async def _read_content(file: UploadFile | None, content: str | None) -> str:
    if file is not None:
        raw = await file.read(MAX_IMPORT_BYTES + 1)
        if len(raw) > MAX_IMPORT_BYTES:
            raise BadRequest("Fichier trop volumineux (2 Mo maximum).")
        for enc in ("utf-8-sig", "cp1252", "latin-1"):
            try:
                return raw.decode(enc)
            except UnicodeDecodeError:
                continue
    if content:
        return content
    raise BadRequest("Déposez un fichier CSV ou collez son contenu.")


@router.post("/accounts/import/preview")
async def import_preview(current: Writer, db: DB, file: UploadFile | None = File(None), content: str | None = Form(None),
                         mapping: str | None = Form(None)):
    import json

    text = await _read_content(file, content)
    result = await importer.analyze(db, current.org_id, text, json.loads(mapping) if mapping else None)
    result["rows"] = result["rows"][:200]
    result["content"] = text if len(text) <= MAX_IMPORT_BYTES else None
    return result


@router.post("/accounts/import", response_model=JobOut, status_code=202)
async def import_run(body: ImportIn, current: Writer):
    return await enqueue("import_accounts", track=("import", current), org_id=str(current.org_id), user_id=str(current.id),
                         user_role=current.role, content=body.content, mapping=body.mapping, source=body.source, basis=body.basis,
                         owner_id=str(body.owner_id) if body.owner_id else None, include_errors=body.include_errors)


@router.get("/jobs/{job_id}", response_model=JobOut)
async def job_status(job_id: uuid.UUID, current: Current, db: DB):
    job = await db.get(Job, job_id)
    if not job or job.organization_id != current.org_id or (current.role == "commercial" and job.user_id != current.id):
        raise NotFound("Tâche")
    return JobOut(id=str(job.id), kind=job.kind, status=job.status, progress=job.progress, total=job.total, result=job.result, error=job.error)


def _enrich_out(r: EnrichmentResult) -> dict:
    return {"id": r.id, "field": r.field, "value": r.value, "source": r.source, "confidence": r.confidence, "status": r.status,
            "method": r.method, "createdAt": r.created_at}


@router.post("/accounts/{account_id}/enrich")
async def enrich(account_id: uuid.UUID, body: EnrichIn, current: Writer, db: DB):
    account = await get_scoped(db, Account, account_id, current, "Compte")
    results, errors = await enrichment.enrich(db, account, current.id, body.text, body.url, body.french_registry)
    await audit.record(db, "account.enrichment_requested", "account", account.id, current=current,
                       ai_meta={"llm": gateway.is_available(), "proposals": len(results)} if gateway.is_available() else None)
    return {"proposals": [_enrich_out(r) for r in results], "warnings": errors}


@router.get("/accounts/{account_id}/enrichment")
async def list_enrichment(account_id: uuid.UUID, current: Current, db: DB):
    await get_scoped(db, Account, account_id, current, "Compte")
    rows = (await db.execute(select(EnrichmentResult).where(EnrichmentResult.account_id == account_id)
                             .order_by(EnrichmentResult.created_at.desc()))).scalars()
    return [_enrich_out(r) for r in rows]


async def _result(db, current, result_id: uuid.UUID) -> tuple[EnrichmentResult, Account]:
    r = await db.get(EnrichmentResult, result_id)
    if not r:
        raise NotFound("Proposition")
    return r, await get_scoped(db, Account, r.account_id, current, "Proposition")


@router.post("/enrichment/{result_id}/accept")
async def accept(result_id: uuid.UUID, current: Writer, db: DB):
    r, account = await _result(db, current, result_id)
    if r.status != "proposed":
        raise BadRequest("Cette proposition a déjà été traitée.")
    field, value = enrichment.apply(account, r)
    r.status = "accepted"
    account.version += 1
    await scoring.score_one(db, account)
    await audit.record(db, "account.enrichment_accepted", "account", account.id, current=current,
                       after={"field": field or r.field, "value": value, "source": r.source}, ai_meta={"method": r.method} if r.method == "llm" else None)
    return _enrich_out(r)


@router.post("/enrichment/{result_id}/reject")
async def reject(result_id: uuid.UUID, current: Writer, db: DB):
    r, _ = await _result(db, current, result_id)
    r.status = "rejected"
    return _enrich_out(r)


SUMMARY_VERSION = "resume-prospect-v1"


@router.post("/accounts/{account_id}/summary")
async def ai_summary(account_id: uuid.UUID, current: Writer, db: DB):
    """Résumé en trois phrases : qui est cette entreprise, pourquoi la contacter, quel angle."""
    a = await get_scoped(db, Account, account_id, current, "Compte")
    signals = (await db.execute(select(BuyingSignal).where(BuyingSignal.account_id == a.id, BuyingSignal.verified.isnot(False))
                                .order_by(BuyingSignal.detected_at.desc()).limit(3))).scalars().all()
    facts = [f"Entreprise : {a.name}", f"Secteur : {a.sector or 'inconnu'}", f"Ville : {a.city or 'inconnue'}",
             f"Effectif : {a.employees or 'inconnu'}", f"Budget estimé : {a.estimated_budget or 'inconnu'} Ar",
             f"Offre envisagée : {a.expected_offer or 'non précisée'} ({a.offer_type or 'type inconnu'})",
             f"Besoin noté : {a.need_summary or 'non renseigné'}", f"Score : {a.score_value} ({a.score_tier})"]
    facts += [f"Signal : {s.title} ({s.detected_at:%d/%m/%Y})" for s in signals]
    p = Pseudonymizer([c.full_name for c in a.contacts])
    method, meta = "llm", None
    try:
        res = await gateway.complete(
            "account_summary", p.mask("\n".join(facts)),
            system=("Tu es un assistant commercial. Écris exactement trois phrases en français, factuelles, sans "
                    "rien inventer : 1) qui est cette entreprise, 2) pourquoi la contacter maintenant, 3) le meilleur angle "
                    "d'approche. N'utilise que les faits fournis ; écris « information non disponible » si un fait manque."),
            temperature=0.3, user_id=current.id, prompt_version=SUMMARY_VERSION, max_tokens=300)
        summary, meta = p.unmask(res.text.strip()), res.meta
    except gateway.LlmUnavailable:
        method = "template"
        why = signals[0].title if signals else (a.need_summary or "un besoin à confirmer")
        summary = (f"{a.name} est une entreprise du secteur {a.sector or 'non renseigné'} basée à {a.city or 'une ville non renseignée'}"
                   f"{f', avec environ {a.employees} salariés' if a.employees else ''}. "
                   f"Raison de la contacter : {why}. "
                   f"Angle conseillé : présenter {a.expected_offer or 'votre offre'} en partant de ce besoin, avec un exemple concret.")
    a.ai_summary, a.ai_summary_at = summary, datetime.now(UTC)
    await audit.record(db, "account.summary_generated", "account", a.id, current=current, ai_meta=meta)
    return {"summary": summary, "method": method, "generatedAt": a.ai_summary_at, "simulation": method == "template"}
