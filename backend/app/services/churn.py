"""Risque de départ d'un client (CLI-07).

Indicateur d'aide à la décision, calculé par des règles lisibles à partir de trois signaux du cahier des charges :
client sans commande depuis longtemps, messages négatifs récents, factures en retard. Chaque point retenu est expliqué ;
rien n'est décidé automatiquement.
"""

import uuid
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Account, Conversation, ConversationMessage, Invoice, Sale

NEGATIVE_WINDOW_DAYS = 90
LEVELS = ((60, "Élevé"), (30, "Moyen"), (0, "Faible"))


def level_of(score: int) -> str:
    for floor, name in LEVELS:
        if score >= floor:
            return name
    return "Faible"


def risk(
    *,
    days_since_order: int | None,
    days_since_contact: int | None,
    negative_messages: int,
    overdue_invoices: int,
    overdue_amount: int = 0,
) -> dict[str, Any]:
    """Fonction pure : score de 0 à 100 et raisons. Testable sans base de données."""
    score, reasons = 0, []

    if days_since_order is None:
        score += 20
        reasons.append("Aucune commande enregistrée.")
    elif days_since_order >= 365:
        score += 40
        reasons.append(f"Aucune commande depuis {days_since_order} jours (plus d'un an).")
    elif days_since_order >= 180:
        score += 30
        reasons.append(f"Aucune commande depuis {days_since_order} jours.")
    elif days_since_order >= 90:
        score += 15
        reasons.append(f"Aucune commande depuis {days_since_order} jours.")

    if days_since_contact is None or days_since_contact >= 90:
        score += 10
        reasons.append("Aucun contact depuis plus de 90 jours." if days_since_contact is not None else "Aucun contact enregistré.")
    elif days_since_contact >= 45:
        score += 5
        reasons.append(f"Dernier contact il y a {days_since_contact} jours.")

    if negative_messages:
        score += min(30, 15 * negative_messages)
        reasons.append(f"{negative_messages} message(s) négatif(s) ou à surveiller sur {NEGATIVE_WINDOW_DAYS} jours.")

    if overdue_invoices:
        score += min(30, 15 + 5 * (overdue_invoices - 1))
        reasons.append(f"{overdue_invoices} facture(s) en retard" + (f" ({overdue_amount:,} Ar)".replace(",", " ") if overdue_amount else "") + ".")

    score = max(0, min(100, score))
    return {"score": score, "level": level_of(score), "reasons": reasons}


def _is_negative(analysis: dict | None) -> bool:
    if not analysis:
        return False
    sentiment = analysis.get("sentiment")
    if isinstance(sentiment, (int, float)) and sentiment < -0.3:
        return True
    return sentiment == "À surveiller" or analysis.get("intent") == "Risque relationnel"


async def compute(db: AsyncSession, accounts: list[Account]) -> dict[uuid.UUID, dict]:
    """Calcule le risque de plusieurs clients en quelques requêtes groupées."""
    if not accounts:
        return {}
    ids = [a.id for a in accounts]
    today = date.today()
    since = datetime.now().astimezone() - timedelta(days=NEGATIVE_WINDOW_DAYS)

    last_sale = dict((await db.execute(
        select(Sale.account_id, func.max(Sale.sold_at)).where(Sale.account_id.in_(ids), Sale.status == "Confirmée")
        .group_by(Sale.account_id))).all())

    overdue: dict[uuid.UUID, tuple[int, int]] = {}
    for acc_id, n, amount in (await db.execute(
            select(Invoice.account_id, func.count(), func.coalesce(func.sum(Invoice.total - Invoice.paid_amount), 0))
            .where(Invoice.account_id.in_(ids), Invoice.kind == "facture", Invoice.status == "En retard")
            .group_by(Invoice.account_id))).all():
        overdue[acc_id] = (int(n), int(amount))

    negatives: dict[uuid.UUID, int] = {}
    rows = (await db.execute(
        select(Conversation.account_id, ConversationMessage.analysis)
        .join(ConversationMessage, ConversationMessage.conversation_id == Conversation.id)
        .where(Conversation.account_id.in_(ids), ConversationMessage.direction == "in", ConversationMessage.sent_at >= since))).all()
    for acc_id, analysis in rows:
        if _is_negative(analysis):
            negatives[acc_id] = negatives.get(acc_id, 0) + 1

    out: dict[uuid.UUID, dict] = {}
    for a in accounts:
        sale_day = last_sale.get(a.id)
        contact_day = a.last_contact_at.date() if a.last_contact_at else None
        n_over, amount = overdue.get(a.id, (0, 0))
        out[a.id] = risk(
            days_since_order=(today - sale_day).days if sale_day else None,
            days_since_contact=(today - contact_day).days if contact_day else None,
            negative_messages=negatives.get(a.id, 0),
            overdue_invoices=n_over,
            overdue_amount=amount,
        )
    return out