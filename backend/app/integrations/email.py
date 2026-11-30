"""Envoi d'e-mails : Brevo (en ligne), SMTP vers Mailpit (local) ou console (tests).

Garde-fous communs : quota quotidien sous la limite gratuite de Brevo, réserve pour les e-mails
transactionnels, et en mode démonstration, envoi réel uniquement vers une liste d'adresses autorisées.
"""

import asyncio
import base64
import logging
import smtplib
import uuid
from dataclasses import dataclass, field
from email.message import EmailMessage

import httpx

from app.core.config import settings
from app.core.errors import AppError
from app.core.redis import daily_counter

log = logging.getLogger("pilotix.email")
BREVO_URL = "https://api.brevo.com/v3/smtp/email"

# Boîte d'envoi mémoire du mode console (consultée par les tests et le mode démonstration).
outbox: list[dict] = []


@dataclass
class OutgoingEmail:
    to_email: str
    subject: str
    html: str
    text: str
    to_name: str | None = None
    reply_to: str | None = None
    headers: dict[str, str] = field(default_factory=dict)
    tags: list[str] = field(default_factory=list)
    attachments: list[tuple[str, bytes]] = field(default_factory=list)
    transactional: bool = False


class EmailBlocked(AppError):
    def __init__(self, detail: str):
        super().__init__(422, "Envoi bloqué", detail, code="email_blocked")


async def remaining_quota() -> dict:
    sent = await daily_counter("email_total")
    prospecting = await daily_counter("email_prospecting")
    return {
        "sentToday": sent,
        "prospectingSentToday": prospecting,
        "prospectingCap": settings.email_daily_cap,
        "providerDailyLimit": settings.email_daily_cap + settings.email_transactional_reserve,
    }


async def send_email(email: OutgoingEmail) -> str:
    to = email.to_email.strip().lower()
    simulated = to.endswith(".example") or to.endswith("@example.com")
    if settings.demo_mode and not simulated and settings.email_provider != "console" and to not in settings.demo_allowlist:
        raise EmailBlocked("Mode démonstration : cette adresse n'est pas dans la liste des destinataires autorisés.")

    if not email.transactional:
        if await daily_counter("email_prospecting") >= settings.email_daily_cap:
            raise EmailBlocked("Plafond quotidien d'e-mails de prospection atteint. L'envoi reprendra demain.")
    if await daily_counter("email_total") >= settings.email_daily_cap + settings.email_transactional_reserve:
        raise EmailBlocked("Quota quotidien du fournisseur d'e-mails atteint.")

    if simulated or settings.email_provider == "console":
        message_id = f"<console-{uuid.uuid4()}@pilotix.local>"
        outbox.append({"messageId": message_id, **email.__dict__, "attachments": [a[0] for a in email.attachments]})
        log.info("email_simulated", extra={"subject": email.subject, "to": to})
    elif settings.email_provider == "brevo":
        message_id = await _send_brevo(email)
    else:
        message_id = await asyncio.to_thread(_send_smtp, email)

    await daily_counter("email_total", 1)
    if not email.transactional:
        await daily_counter("email_prospecting", 1)
    return message_id


async def _send_brevo(email: OutgoingEmail) -> str:
    if not settings.brevo_api_key:
        raise AppError(503, "E-mail indisponible", "La clé Brevo n'est pas configurée.", code="email_not_configured")
    payload: dict = {
        "sender": {"name": settings.email_from_name, "email": settings.email_from},
        "to": [{"email": email.to_email, **({"name": email.to_name} if email.to_name else {})}],
        "subject": email.subject,
        "htmlContent": email.html,
        "textContent": email.text,
    }
    if email.reply_to:
        payload["replyTo"] = {"email": email.reply_to}
    if email.headers:
        payload["headers"] = email.headers
    if email.tags:
        payload["tags"] = email.tags[:10]
    if email.attachments:
        payload["attachment"] = [{"name": n, "content": base64.b64encode(c).decode()} for n, c in email.attachments]
    async with httpx.AsyncClient(timeout=20) as client:
        resp = await client.post(BREVO_URL, json=payload, headers={"api-key": settings.brevo_api_key, "accept": "application/json"})
    if resp.status_code >= 400:
        log.error("brevo_error", extra={"status": resp.status_code, "body": resp.text[:300]})
        raise AppError(502, "Envoi impossible", "Le fournisseur d'e-mails a refusé l'envoi.", code="email_provider_error")
    return resp.json().get("messageId", f"<brevo-{uuid.uuid4()}>")


def _send_smtp(email: OutgoingEmail) -> str:
    msg = EmailMessage()
    message_id = f"<{uuid.uuid4()}@pilotix.local>"
    msg["Message-ID"] = message_id
    msg["From"] = f"{settings.email_from_name} <{settings.email_from}>"
    msg["To"] = email.to_email
    msg["Subject"] = email.subject
    if email.reply_to:
        msg["Reply-To"] = email.reply_to
    for key, value in email.headers.items():
        msg[key] = value
    msg.set_content(email.text)
    msg.add_alternative(email.html, subtype="html")
    for name, content in email.attachments:
        maintype, subtype = ("application", "pdf") if name.endswith(".pdf") else ("application", "octet-stream")
        msg.add_attachment(content, maintype=maintype, subtype=subtype, filename=name)
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as smtp:
        smtp.send_message(msg)
    return message_id
