import asyncio
import hmac
import uuid
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, File, Form, Header, Request, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import EmailStr, Field
from sqlalchemy import select, update

from app.ai import gateway
from app.core.config import settings
from app.core.deps import DB, Current, Manager
from app.core.errors import AppError, BadRequest, NotFound
from app.core.redis import get_redis
from app.integrations import storage
from app.integrations.email import remaining_quota
from app.models import FileRecord, Job, Notification, Organization
from app.schemas.common import JobOut, Message, Schema
from app.services import audit, cron, files
from app.services.workers_bridge import enqueue

router = APIRouter(tags=["Plateforme : fichiers, notifications, paramètres"])
MAX_UPLOAD = 10_000_000
ALLOWED = {"image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf",
           "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/plain"}


# ------------------------------------------------------------------ fichiers
class SignatureIn(Schema):
    kind: Literal["avatars", "logos", "products", "kb"]


@router.post("/files/upload-signature")
async def upload_signature(body: SignatureIn, current: Current):
    formats = ["png", "jpg", "jpeg", "webp"] if body.kind != "kb" else ["pdf", "docx", "md", "txt"]
    return storage.upload_signature(body.kind, formats)


@router.post("/files", status_code=201)
async def upload(current: Current, db: DB, file: UploadFile = File(...), kind: Literal["avatars", "logos", "products", "kb"] = Form(...),
                 entity: str | None = Form(None), entity_id: uuid.UUID | None = Form(None)):
    if current.is_evaluator:
        raise AppError(403, "Accès refusé", "Lecture seule.")
    data = await file.read(MAX_UPLOAD + 1)
    if len(data) > MAX_UPLOAD:
        raise BadRequest("Fichier trop volumineux (10 Mo maximum).")
    mime = storage.sniff(data, file.filename or "")
    if mime not in ALLOWED:
        raise BadRequest("Type de fichier non autorisé (le contenu réel est vérifié, pas seulement l'extension).")
    public = kind in ("avatars", "logos", "products")
    rec = await files.store(db, current.org_id, data, kind, file.filename or "fichier", entity=entity, entity_id=entity_id, private=not public,
                            content_type=mime, uploaded_by=current.id, resource_type="image" if mime.startswith("image/") else "raw")
    return {"id": rec.id, "url": files.url_for(rec), "access": rec.access, "contentType": mime, "size": rec.size}


@router.get("/files/{file_id}/url")
async def file_url(file_id: uuid.UUID, current: Current, db: DB):
    rec = await db.get(FileRecord, file_id)
    if not rec or rec.organization_id != current.org_id:
        raise NotFound("Fichier")
    if rec.entity in ("quote", "invoice") and rec.entity_id:
        from app.models import Invoice, Quote
        from app.repositories.base import get_scoped

        await get_scoped(db, Quote if rec.entity == "quote" else Invoice, rec.entity_id, current, "Fichier")
    return {"url": files.url_for(rec), "expiresIn": 600 if rec.access == "private" else None, "filename": rec.filename}


@router.get("/files/local/{token:path}", include_in_schema=False)  # le jeton signé peut contenir des « / »
async def local_file(token: str):
    path = storage.resolve_local_token(token)
    if path is None:
        raise NotFound("Fichier")
    return FileResponse(path, filename=path.name.split("_", 2)[-1])


# ------------------------------------------------------------------ notifications
@router.get("/notifications")
async def notifications(current: Current, db: DB, unread: bool = False):
    stmt = select(Notification).where(Notification.user_id == current.id)
    if unread:
        stmt = stmt.where(Notification.read.is_(False))
    rows = (await db.execute(stmt.order_by(Notification.created_at.desc()).limit(100))).scalars().all()
    unread_count = sum(1 for n in rows if not n.read)
    return {"items": [{"id": n.id, "kind": n.kind, "title": n.title, "link": n.link, "read": n.read, "createdAt": n.created_at} for n in rows],
            "unread": unread_count}


class ReadIn(Schema):
    ids: list[uuid.UUID] | None = None


@router.post("/notifications/read", response_model=Message)
async def mark_read(body: ReadIn, current: Current, db: DB):
    stmt = update(Notification).where(Notification.user_id == current.id)
    if body.ids:
        stmt = stmt.where(Notification.id.in_(body.ids))
    await db.execute(stmt.values(read=True))
    return Message(message="Notifications marquées comme lues.")


@router.get("/notifications/stream")
async def stream(current: Current, request: Request):
    """Server-Sent Events : notifications poussées en temps réel (via Redis)."""
    async def events():
        pubsub = get_redis().pubsub()
        await pubsub.subscribe(f"notif:{current.id}")
        try:
            yield "event: ready\ndata: {}\n\n"
            idle = 0
            while not await request.is_disconnected():
                msg = await pubsub.get_message(ignore_subscribe_messages=True, timeout=1.0)
                if msg:
                    idle = 0
                    yield f"event: notification\ndata: {msg['data']}\n\n"
                else:
                    idle += 1
                    if idle >= 25:  # maintien de la connexion à travers les proxys
                        idle = 0
                        yield ": ping\n\n"
                await asyncio.sleep(0)
        finally:
            await pubsub.unsubscribe()
            await pubsub.aclose()

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.get("/jobs")
async def my_jobs(current: Current, db: DB):
    rows = (await db.execute(select(Job).where(Job.organization_id == current.org_id, Job.user_id == current.id).order_by(Job.created_at.desc()).limit(20))).scalars()
    return [JobOut(id=str(j.id), kind=j.kind, status=j.status, progress=j.progress, total=j.total, result=j.result, error=j.error) for j in rows]


# ------------------------------------------------------------------ paramètres
class OrganizationIn(Schema):
    name: str | None = Field(None, min_length=2, max_length=200)
    nif: str | None = None
    stat: str | None = None
    rcs: str | None = None
    address: str | None = None
    email: EmailStr | None = None
    phone: str | None = None
    currency: str | None = Field(None, min_length=3, max_length=3)
    tax_rate: float | None = Field(None, ge=0, le=100)
    payment_terms: str | None = None
    footer_note: str | None = None
    logo_url: str | None = None


class AiSettings(Schema):
    min_quality: int = Field(60, ge=0, le=100, alias="minQuality")
    forbidden_words: list[str] = Field([], alias="forbiddenWords")
    brand_rules: str = Field("", max_length=2000, alias="brandRules")
    ai_disclosure: bool = Field(False, alias="aiDisclosure")
    default_language: Literal["fr", "en", "mg"] = Field("fr", alias="defaultLanguage")
    temperature: float = Field(0.6, ge=0, le=1.5)
    max_length: Literal["court", "moyen", "long"] = Field("moyen", alias="maxLength")
    max_messages_per_14_days: int = Field(3, ge=1, le=20, alias="maxMessagesPer14Days")
    llm_judge: bool = Field(True, alias="llmJudge")


class DocumentSettings(Schema):
    quote_approval_amount: int = Field(50_000_000, ge=0, alias="quoteApprovalAmount")
    max_discount_pct: float = Field(15, ge=0, le=100, alias="maxDiscountPct")
    payment_terms_days: int = Field(30, ge=0, le=180, alias="paymentTermsDays")


class ActionSettings(Schema):
    average_deal_value: int | None = Field(None, ge=0, alias="averageDealValue")


class TimeSavedSettings(Schema):
    manual_minutes: int = Field(12, ge=1, le=240, alias="manualMinutes")
    assisted_minutes: int = Field(4, ge=0, le=240, alias="assistedMinutes")


SECTIONS = {"ai": AiSettings, "documents": DocumentSettings, "actions": ActionSettings, "timeSaved": TimeSavedSettings}


def org_out(org: Organization) -> dict:
    return {"id": org.id, "name": org.name, "nif": org.nif, "stat": org.stat, "rcs": org.rcs, "address": org.address, "email": org.email,
            "phone": org.phone, "currency": org.currency, "taxRate": float(org.tax_rate), "paymentTerms": org.payment_terms,
            "footerNote": org.footer_note, "logoUrl": org.logo_url}


@router.get("/settings")
async def get_settings(current: Current, db: DB):
    org = await db.get(Organization, current.org_id)
    sections = {k: cls.model_validate((org.settings or {}).get(k) or {}).model_dump(by_alias=True) for k, cls in SECTIONS.items()}
    return {"organization": org_out(org), **sections, "scoring": (org.settings or {}).get("scoring"),
            "sending": {"provider": settings.email_provider, "from": settings.email_from, "fromName": settings.email_from_name,
                        "replyDomain": settings.email_reply_domain, "dailyCap": settings.email_daily_cap, "quota": await remaining_quota()}}


@router.patch("/settings/organization")
async def update_org(body: OrganizationIn, current: Manager, db: DB):
    org = await db.get(Organization, current.org_id)
    data = body.model_dump(exclude_unset=True)
    before = {k: getattr(org, k) for k in data}
    for k, v in data.items():
        setattr(org, k, v)
    await audit.record(db, "settings.organization_updated", "settings", org.id, current=current, before=before, after=data)
    return org_out(org)


@router.put("/settings/{section}")
async def update_section(section: Literal["ai", "documents", "actions", "timeSaved"], body: dict, current: Manager, db: DB):
    model = SECTIONS[section].model_validate(body)
    org = await db.get(Organization, current.org_id)
    before = (org.settings or {}).get(section)
    org.settings = {**(org.settings or {}), section: model.model_dump(by_alias=True)}
    await audit.record(db, f"settings.{section}_updated", "settings", org.id, current=current, before=before, after=org.settings[section])
    return org.settings[section]


@router.get("/settings/integrations")
async def integrations(current: Current):
    return [
        {"key": "gemini", "name": "Google Gemini (IA)", "status": "connecté" if settings.gemini_api_key else "non configuré",
         "detail": f"Modèles : {settings.gemini_model_generation} / {settings.gemini_model_fast}"},
        {"key": "fallback_llm", "name": "LLM de secours (Groq, Mistral…)", "status": "connecté" if settings.fallback_llm_api_key and settings.fallback_llm_base_url else "non configuré",
         "detail": settings.fallback_llm_model},
        {"key": "brevo", "name": "Brevo (e-mails)", "status": "connecté" if settings.email_provider == "brevo" and settings.brevo_api_key else
         ("local (Mailpit)" if settings.email_provider == "smtp" else "simulation (console)"), "detail": settings.email_from},
        {"key": "cloudinary", "name": "Cloudinary (fichiers)", "status": "connecté" if settings.cloudinary_url else "stockage local", "detail": None},
        {"key": "google_calendar", "name": "Google Agenda", "status": "non configuré", "detail": "Export .ics disponible en attendant."},
        {"key": "whatsapp", "name": "WhatsApp Business", "status": "non configuré", "detail": "Évolution prévue (conversations clients)."},
        {"key": "crm", "name": "CRM tiers (HubSpot, Pipedrive)", "status": "non configuré", "detail": "Évolution prévue (synchronisation)."},
    ]


@router.post("/settings/integrations/{key}/test")
async def test_integration(key: Literal["gemini", "fallback_llm", "brevo", "cloudinary", "email"], current: Manager):
    started = datetime.now(UTC)
    try:
        if key in ("gemini", "fallback_llm"):
            res = await gateway.complete("integration_test", "Réponds uniquement : OK", temperature=0, user_id=current.id, max_tokens=5)
            detail = f"{res.provider} / {res.model} : {res.text.strip()[:20]}"
        elif key == "brevo":
            import httpx

            async with httpx.AsyncClient(timeout=10) as client:
                r = await client.get("https://api.brevo.com/v3/account", headers={"api-key": settings.brevo_api_key or ""})
            if r.status_code != 200:
                raise AppError(502, "Échec", f"Brevo a répondu {r.status_code}.")
            detail = "Compte Brevo joignable."
        elif key == "cloudinary":
            if not storage.using_cloudinary():
                raise AppError(400, "Non configuré", "CLOUDINARY_URL n'est pas défini.")
            cld = storage._cloudinary()
            await asyncio.to_thread(cld.api.ping)
            detail = "Cloudinary joignable."
        else:
            from app.services.mailer import send_template

            await send_template(current.user.email, "Test d'envoi Pilotix", "document.html", paragraphs=["Ceci est un e-mail de test."],
                                number="TEST", sender_name="Pilotix", company="Pilotix", contact_name=current.user.full_name)
            detail = f"E-mail de test envoyé à {current.user.email}."
    except gateway.LlmUnavailable as exc:
        return {"ok": False, "detail": f"IA indisponible : {exc}"}
    except AppError as exc:
        return {"ok": False, "detail": exc.detail}
    return {"ok": True, "detail": detail, "latencyMs": int((datetime.now(UTC) - started).total_seconds() * 1000)}


# ------------------------------------------------------------------ données de démonstration
@router.post("/settings/demo-data/reload", response_model=JobOut, status_code=202)
async def reload_demo(current: Manager):
    if not settings.demo_mode:
        raise AppError(403, "Désactivé", "Les données de démonstration sont désactivées en production réelle.", code="demo_disabled")
    return await enqueue("seed_demo", track=("démo", current), org_id=str(current.org_id), reset=True)


@router.delete("/settings/demo-data", response_model=Message)
async def clear_demo(current: Manager, db: DB):
    if not settings.demo_mode:
        raise AppError(403, "Désactivé", "Les données de démonstration sont désactivées en production réelle.", code="demo_disabled")
    from scripts.seed_demo import wipe

    await wipe(db, current.org_id)
    await audit.record(db, "demo.cleared", "settings", None, current=current)
    return Message(message="Toutes les données commerciales ont été effacées (utilisateurs conservés).")


# ------------------------------------------------------------------ interne
@router.post("/internal/cron/tick", include_in_schema=False)
async def cron_tick(db: DB, x_cron_secret: str | None = Header(None)):
    """Appelé par GitHub Actions toutes les 15 minutes : réveille le serveur et lance les tâches dues."""
    if not x_cron_secret or not hmac.compare_digest(x_cron_secret, settings.cron_secret):
        raise NotFound("Ressource")
    return await cron.tick(db)


@router.get("/internal/cron/status", include_in_schema=False)
async def cron_status(current: Manager, db: DB):
    from app.models import CronRun

    rows = (await db.execute(select(CronRun))).scalars()
    return [{"name": r.name, "lastRunAt": r.last_run_at, "status": r.last_status, "detail": r.detail} for r in rows]

