"""Rendu et envoi des e-mails transactionnels (invitation, mot de passe, devis, factures)."""

import re
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape

from app.core.config import settings
from app.integrations.email import OutgoingEmail, send_email

_env = Environment(
    loader=FileSystemLoader(Path(__file__).resolve().parent.parent / "templates" / "email"),
    autoescape=select_autoescape(["html"]),
)


def html_to_text(html: str) -> str:
    text = re.sub(r"<br\s*/?>|</p>|</div>|</li>|</h\d>", "\n", html, flags=re.I)
    text = re.sub(r"<a [^>]*href=\"([^\"]+)\"[^>]*>(.*?)</a>", r"\2 (\1)", text, flags=re.I | re.S)
    text = re.sub(r"<[^>]+>", "", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def render(template: str, **ctx) -> str:
    return _env.get_template(template).render(app_url=settings.frontend_origin, **ctx)


async def send_template(to: str, subject: str, template: str, *, to_name: str | None = None,
                        attachments: list[tuple[str, bytes]] | None = None, **ctx) -> str:
    html = render(template, subject=subject, **ctx)
    return await send_email(OutgoingEmail(
        to_email=to, to_name=to_name, subject=subject, html=html, text=html_to_text(html),
        attachments=attachments or [], transactional=True, tags=[template.split(".")[0]],
    ))
