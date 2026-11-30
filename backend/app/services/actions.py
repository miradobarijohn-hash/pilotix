"""Meilleure action suivante, meilleur moment d'envoi, sur-sollicitation et prévision.

Priorité = probabilité de conversion × valeur potentielle × facteur d'urgence. Le meilleur moment
s'appuie d'abord sur les réponses et les clics (les ouvertures sont peu fiables), lissé vers la
moyenne générale pour ne pas conclure à partir de trois événements."""

import math
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import numpy as np
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import CurrentUser
from app.models import (
    Account,
    BuyingSignal,
    EmailEvent,
    Opportunity,
    Organization,
    OutreachMessage,
    Reply,
    Sale,
    Task,
)

DAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
HOURS = list(range(7, 19))
PRIOR_STRENGTH = 20  # poids de l'a priori général (en nombre d'événements)


async def average_deal(db: AsyncSession, org_id) -> int:
    org = await db.get(Organization, org_id)
    configured = ((org.settings or {}).get("actions") or {}).get("averageDealValue")
    if configured:
        return int(configured)
    avg = (await db.execute(select(func.avg(Sale.amount)).where(Sale.organization_id == org_id, Sale.status == "Confirmée"))).scalar_one()
    return int(avg or 10_000_000)


async def next_actions(db: AsyncSession, current: CurrentUser, limit: int = 20) -> list[dict]:
    now = datetime.now(UTC)
    deal = await average_deal(db, current.org_id)
    owner_filter = [Account.owner_id == current.id] if current.role == "commercial" else []
    items: list[dict] = []

    pending = (await db.execute(select(Reply, Account.name).join(Account, Account.id == Reply.account_id)
                                .where(Reply.organization_id == current.org_id, Reply.handled.is_(False), *owner_filter))).all()
    for r, name in pending:
        label = r.corrected_label or r.label
        p = {"intéressé": 0.5, "objection": 0.15, "pas maintenant": 0.1, "mauvaise personne": 0.1}.get(label, 0.05)
        items.append({"kind": "répondre", "accountId": r.account_id, "accountName": name, "priority": round(p * deal * 2 / 1e6, 2),
                      "reason": f"Réponse « {label} » en attente depuis {(now - r.received_at).days} jour(s).", "expectedGain": f"{p:.0%} de chance de rendez-vous",
                      "link": f"/inbox/{r.id}"})

    prospects = (await db.execute(select(Account).where(Account.organization_id == current.org_id, Account.kind == "prospect",
                                                        Account.stage.notin_(("Perdu", "Converti")), *owner_filter)
                                  .order_by(Account.score_value.desc().nulls_last()).limit(200))).scalars().all()
    recent_signals = dict((await db.execute(select(BuyingSignal.account_id, func.max(BuyingSignal.detected_at)).where(
        BuyingSignal.account_id.in_([a.id for a in prospects]), BuyingSignal.verified.isnot(False)).group_by(BuyingSignal.account_id))).all())
    for a in prospects:
        p = (a.score_value or 0) / 100
        last = a.last_contact_at
        days_since = (now - last).days if last else None
        sig = recent_signals.get(a.id)
        urgency = 1.0 + (0.6 if sig and (now - sig).days <= 14 else 0) + (0.3 if a.score_tier == "chaud" else 0)
        value = a.estimated_budget or deal
        if days_since is not None and days_since < 3:
            kind, reason = "attendre", f"Contacté il y a {days_since} jour(s) : laisser le temps de répondre."
            urgency *= 0.2
        elif last is None:
            kind, reason = "écrire", "Jamais contacté" + (" ; signal d'achat récent." if sig else ".")
        elif days_since and days_since >= 7:
            kind, reason = "relancer", f"Sans contact depuis {days_since} jours" + (" ; signal d'achat récent." if sig else ".")
        else:
            continue
        if a.score_tier == "chaud" and kind != "attendre" and a.contacts and any(c.phone for c in a.contacts):
            kind = "appeler"
        items.append({"kind": kind, "accountId": a.id, "accountName": a.name, "priority": round(p * value * urgency / 1e6, 2), "reason": reason,
                      "expectedGain": f"probabilité estimée {p:.0%}, valeur ~{value / 1e6:.1f} M Ar", "link": f"/prospects/{a.id}"})

    opps = (await db.execute(select(Opportunity, Account.name).join(Account, Account.id == Opportunity.account_id).where(
        Opportunity.organization_id == current.org_id, Opportunity.stage.in_(("Proposition", "Négociation")), *owner_filter))).all()
    for o, name in opps:
        if o.due_date and (o.due_date - now.date()).days <= 7:
            items.append({"kind": "appeler", "accountId": o.account_id, "accountName": name,
                          "priority": round(o.probability / 100 * o.amount * 1.5 / 1e6, 2),
                          "reason": f"« {o.name} » arrive à échéance le {o.due_date:%d/%m/%Y}.", "expectedGain": f"{o.amount / 1e6:.1f} M Ar pondérés à {o.probability} %",
                          "link": f"/pipeline/{o.id}"})
    return sorted(items, key=lambda x: -x["priority"])[:limit]


async def best_time(db: AsyncSession, org_id, account: Account | None, tz: str = "Indian/Antananarivo") -> dict:
    """Carte de chaleur jours × heures : taux de réponse (et clics) lissé vers la moyenne générale."""
    zone = ZoneInfo(tz)
    sent_stmt = select(OutreachMessage.id, OutreachMessage.sent_at, OutreachMessage.account_id).where(
        OutreachMessage.organization_id == org_id, OutreachMessage.status == "envoyé", OutreachMessage.sent_at.isnot(None))
    sent = (await db.execute(sent_stmt)).all()
    replied = {m for (m,) in (await db.execute(select(Reply.message_id).where(Reply.organization_id == org_id, Reply.label != "absence")))}
    clicked = {m for (m,) in (await db.execute(select(EmailEvent.message_id).where(EmailEvent.type == "clicked")))}
    seg_accounts = None
    if account and account.segment_id:
        seg_accounts = {i for (i,) in (await db.execute(select(Account.id).where(Account.segment_id == account.segment_id)))}
    n = np.zeros((7, len(HOURS)))
    s = np.zeros((7, len(HOURS)))
    for mid, at, acc in sent:
        if seg_accounts is not None and acc not in seg_accounts:
            continue
        local = at.astimezone(zone)
        if local.hour not in HOURS:
            continue
        d, h = local.weekday(), HOURS.index(local.hour)
        n[d, h] += 1
        s[d, h] += 1 if mid in replied else (0.5 if mid in clicked else 0)
    total_n, total_s = n.sum(), s.sum()
    prior = (total_s / total_n) if total_n else 0.08
    rate = (s + PRIOR_STRENGTH * prior) / (n + PRIOR_STRENGTH)
    best = np.unravel_index(int(np.argmax(rate)), rate.shape)
    return {"days": DAYS, "hours": HOURS, "matrix": [[round(float(v), 4) for v in row] for row in rate],
            "counts": n.astype(int).tolist(), "best": {"day": DAYS[best[0]], "hour": HOURS[best[1]], "probability": round(float(rate[best]), 4)},
            "sample": int(total_n), "scope": "segment du prospect" if seg_accounts is not None else "tous les envois",
            "method": "Réponses (et clics, demi-poids) par créneau, lissés vers la moyenne générale (a priori bayésien de 20 envois).",
            "warning": None if total_n >= 100 else "Moins de 100 envois : la carte reflète surtout la moyenne générale."}


async def over_solicited(db: AsyncSession, current: CurrentUser, max_messages: int = 3, days: int = 14) -> list[dict]:
    since = datetime.now(UTC) - timedelta(days=days)
    stmt = (select(OutreachMessage.contact_id, Account.name, func.count()).join(Account, Account.id == OutreachMessage.account_id)
            .where(OutreachMessage.organization_id == current.org_id, OutreachMessage.status == "envoyé", OutreachMessage.sent_at >= since)
            .group_by(OutreachMessage.contact_id, Account.name).having(func.count() >= max_messages))
    if current.role == "commercial":
        stmt = stmt.where(Account.owner_id == current.id)
    return [{"contactId": c, "accountName": n, "messages": k, "rule": f"{max_messages} messages maximum sur {days} jours"} for c, n, k in (await db.execute(stmt)).all()]


async def forecast(db: AsyncSession, current: CurrentUser) -> dict:
    """Rendez-vous attendus sur 30 jours au rythme des 90 derniers jours (loi de Poisson, intervalle à 90 %)."""
    since = datetime.now(UTC) - timedelta(days=90)
    stmt = select(func.count()).where(Task.organization_id == current.org_id, Task.type == "Rendez-vous", Task.created_at >= since)
    if current.role == "commercial":
        stmt = stmt.where(Task.owner_id == current.id)
    count = (await db.execute(stmt)).scalar_one()
    lam = count / 90 * 30
    from scipy import stats

    lo, hi = (int(stats.poisson.ppf(0.05, lam)), int(stats.poisson.ppf(0.95, lam))) if lam > 0 else (0, 0)
    return {"expectedMeetings30d": round(lam, 1), "interval90": [lo, hi], "basis": f"{count} rendez-vous sur les 90 derniers jours",
            "method": "Rythme constant supposé ; loi de Poisson pour l'intervalle.", "reliable": count >= 5 and not math.isnan(lam)}
