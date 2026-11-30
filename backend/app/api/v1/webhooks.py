"""Webhooks Brevo (événements et réponses entrantes), désinscription en un clic, page d'information.

Protection : secret partagé dans l'URL (comparaison à temps constant) ; chaque événement est traité
une seule fois grâce à son identifiant."""

import hmac
import logging
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.core.config import settings
from app.core.deps import DB
from app.core.errors import AppError
from app.core.redis import hit
from app.core.security import email_hash, read_signed_token
from app.models import Contact, EmailEvent, Organization, OutreachMessage
from app.services import accounts as acc_svc
from app.services import replies

router = APIRouter(tags=["Webhooks et liens publics"])
log = logging.getLogger("pilotix.webhooks")

EVENT_MAP = {"delivered": "delivered", "request": "requested", "opened": "opened", "unique_opened": "opened", "proxy_open": "opened",
             "click": "clicked", "hard_bounce": "bounced", "soft_bounce": "soft_bounced", "spam": "complaint", "complaint": "complaint",
             "unsubscribed": "unsubscribed", "blocked": "blocked", "invalid_email": "invalid", "deferred": "deferred"}


def _check_secret(secret: str) -> None:
    if not hmac.compare_digest(secret, settings.brevo_webhook_secret):
        raise AppError(404, "Introuvable", "Introuvable.")


@router.post("/webhooks/brevo/{secret}", include_in_schema=False)
async def brevo_events(secret: str, request: Request, db: DB):
    _check_secret(secret)
    payload = await request.json()
    events = payload if isinstance(payload, list) else [payload]
    processed = 0
    for ev in events:
        kind = EVENT_MAP.get(str(ev.get("event", "")).lower())
        if not kind:
            continue
        provider_id = ev.get("message-id") or ev.get("messageId")
        uid = str(ev.get("id") or f"{provider_id}:{kind}:{ev.get('ts_event') or ev.get('ts') or ev.get('date')}")
        msg = (await db.execute(select(OutreachMessage).where(OutreachMessage.provider_message_id == provider_id))).scalar_one_or_none() if provider_id else None
        ts = ev.get("ts_event") or ev.get("ts")
        at = datetime.fromtimestamp(int(ts), UTC) if ts else datetime.now(UTC)
        result = await db.execute(insert(EmailEvent).values(
            id=uuid.uuid4(), event_uid=uid[:200], message_id=msg.id if msg else None, provider_message_id=provider_id,
            email_hash=email_hash(ev["email"]) if ev.get("email") else None, type=kind, at=at,
            payload={k: v for k, v in ev.items() if k not in ("email",)}).on_conflict_do_nothing(index_elements=["event_uid"]))
        if result.rowcount == 0:
            continue  # déjà traité
        processed += 1
        contact = await db.get(Contact, msg.contact_id) if msg and msg.contact_id else None
        if contact is None and ev.get("email"):
            contact = (await db.execute(select(Contact).where(Contact.email == ev["email"].lower()).limit(1))).scalar_one_or_none()
        if not contact:
            continue
        if kind in ("bounced", "invalid"):
            contact.email_status = "invalid"
        elif kind in ("complaint", "unsubscribed"):
            await acc_svc.unsubscribe_contact(db, contact, f"Brevo : {kind}", "Brevo")
        elif kind in ("opened", "clicked"):
            contact.last_interaction_at = at
    return {"processed": processed}


def _parse_inbound_item(item: dict) -> dict:
    sender = item.get("From") or item.get("from") or {}
    sender_email = sender.get("Address") if isinstance(sender, dict) else str(sender)
    to = item.get("To") or item.get("to") or []
    to_list = [t.get("Address") if isinstance(t, dict) else str(t) for t in (to if isinstance(to, list) else [to])]
    headers = item.get("Headers") or {}
    body = item.get("ExtractedMarkdownMessage") or item.get("RawTextBody") or item.get("text") or ""
    return {"from": sender_email, "to": to_list, "subject": item.get("Subject") or item.get("subject"), "body": body,
            "in_reply_to": item.get("InReplyTo") or headers.get("In-Reply-To"), "references": headers.get("References")}


@router.post("/webhooks/brevo-inbound/{secret}", include_in_schema=False)
async def brevo_inbound(secret: str, request: Request, db: DB):
    _check_secret(secret)
    payload = await request.json()
    items = payload.get("items", [payload]) if isinstance(payload, dict) else payload
    created = 0
    for item in items:
        data = _parse_inbound_item(item)
        if not data["body"].strip():
            continue
        msg = await replies.find_message(db, data["to"], data["in_reply_to"], data["references"])
        try:
            await replies.ingest(db, body=data["body"], from_email=data["from"], subject=data["subject"], message=msg)
            created += 1
        except ValueError:
            log.warning("inbound_unmatched", extra={"subject": data["subject"]})
    return {"created": created}


PAGE = """<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>{title}</title></head><body style="font-family:Arial,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;line-height:1.5">
<h1 style="font-size:22px">{title}</h1>{body}</body></html>"""


async def _unsubscribe(token: str, db) -> HTMLResponse:
    value = read_signed_token(token, "unsubscribe")
    contact = await db.get(Contact, uuid.UUID(value)) if value else None
    if not contact:
        return HTMLResponse(PAGE.format(title="Lien invalide", body="<p>Ce lien de désinscription n'est pas valide.</p>"), status_code=404)
    await acc_svc.unsubscribe_contact(db, contact, "lien de désinscription", "lien de désinscription")
    return HTMLResponse(PAGE.format(title="Désinscription confirmée", body=(
        "<p>Votre demande a bien été prise en compte : vous ne recevrez plus de messages de prospection de notre part.</p>"
        "<p>Votre adresse est conservée uniquement sous forme d'empreinte, pour garantir que vous ne soyez plus contacté.</p>")))


@router.get("/u/{token}", include_in_schema=False)
async def unsubscribe_get(token: str, request: Request, db: DB):
    await hit(f"unsub:{request.client.host if request.client else 'x'}", 30, 3600)
    return await _unsubscribe(token, db)


@router.post("/u/{token}", include_in_schema=False)
async def unsubscribe_post(token: str, db: DB):
    """Désinscription en un clic (RFC 8058 : List-Unsubscribe-Post)."""
    return await _unsubscribe(token, db)


@router.get("/privacy", include_in_schema=False)
async def privacy(db: DB):
    org = (await db.execute(select(Organization).limit(1))).scalar_one_or_none()
    name = org.name if org else "l'entreprise"
    body = f"""<p>{name} utilise Pilotix pour sa prospection commerciale auprès d'entreprises.</p>
<h2 style="font-size:18px">Origine des données</h2><p>Vos coordonnées professionnelles proviennent de la source indiquée dans votre fiche
(salon, site web, recommandation, annuaire public…). La base légale est l'intérêt légitime de la prospection B2B, sauf mention contraire.</p>
<h2 style="font-size:18px">Usage de l'intelligence artificielle</h2><p>Certains messages sont rédigés avec l'aide d'une IA puis relus et
validés par un humain avant envoi. Aucune décision vous concernant n'est prise automatiquement. Les données envoyées aux services d'IA sont
réduites au strict nécessaire et pseudonymisées.</p>
<h2 style="font-size:18px">Vos droits</h2><p>Vous pouvez à tout moment vous opposer à la prospection (lien de désinscription présent dans
chaque message), demander l'accès à vos données, leur rectification ou leur effacement en écrivant à {org.email if org and org.email else "l'adresse de contact de l'entreprise"}.
Réponse sous 30 jours. Cadre applicable : loi malgache n° 2014-038 sur la protection des données personnelles et, le cas échéant, RGPD.</p>"""
    return HTMLResponse(PAGE.format(title="Vos données et la prospection", body=body))

