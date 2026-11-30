"""Indicateurs calculés par le serveur : tableau de bord, entonnoir, performance commerciale, alertes.

Règles : le chiffre d'affaires ne compte que les ventes « Confirmée » ; le pipeline pondéré est la
somme montant × probabilité des opportunités ouvertes. Résultats mis en cache 5 minutes et
invalidés dès qu'une vente, une facture ou une opportunité change."""

import uuid
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import distinct, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import CurrentUser
from app.core.redis import cache_get, cache_set
from app.models import (
    Account,
    DsrRequest,
    Invoice,
    ModelVersion,
    Opportunity,
    OutreachMessage,
    Reply,
    Sale,
    Segment,
    StockItem,
    Task,
    User,
)

OPEN_STAGES = ("Découverte", "Qualification", "Proposition", "Négociation")
CACHE_TTL = 300


def period_bounds(period: str | None, start: date | None = None, end: date | None = None) -> tuple[date, date, date, date]:
    today = date.today()
    if start and end:
        s, e = start, end
    elif period == "30j":
        s, e = today - timedelta(days=29), today
    elif period == "annee":
        s, e = date(today.year, 1, 1), today
    else:  # 90 jours par défaut
        s, e = today - timedelta(days=89), today
    length = (e - s).days + 1
    return s, e, s - timedelta(days=length), s - timedelta(days=1)


def _owner(stmt, model, current: CurrentUser):
    stmt = stmt.where(model.organization_id == current.org_id)
    if current.role == "commercial" and hasattr(model, "owner_id"):
        stmt = stmt.where(model.owner_id == current.id)
    return stmt


def _variation(cur: float, prev: float) -> float | None:
    if not prev:
        return None
    return round((cur - prev) / prev * 100, 1)


async def _revenue(db, current, s: date, e: date) -> tuple[int, int]:
    stmt = _owner(select(func.coalesce(func.sum(Sale.amount), 0), func.count()).where(
        Sale.status == "Confirmée", Sale.sold_at.between(s, e)), Sale, current)
    total, count = (await db.execute(stmt)).one()
    return int(total), int(count)


async def _messages(db, current, s: date, e: date) -> tuple[int, int]:
    start, end = datetime.combine(s, datetime.min.time(), UTC), datetime.combine(e + timedelta(days=1), datetime.min.time(), UTC)
    sent = (await db.execute(_owner(select(func.count()).where(OutreachMessage.status == "envoyé",
                                                               OutreachMessage.sent_at.between(start, end)), OutreachMessage, current))).scalar_one()
    replies = (await db.execute(_owner(select(func.count()).where(Reply.received_at.between(start, end),
                                                                 Reply.label.notin_(("absence",))), Reply, current))).scalar_one()
    return sent, replies


async def _meetings(db, current, s: date, e: date) -> int:
    start, end = datetime.combine(s, datetime.min.time(), UTC), datetime.combine(e + timedelta(days=1), datetime.min.time(), UTC)
    return (await db.execute(_owner(select(func.count()).where(Task.type == "Rendez-vous", Task.created_at.between(start, end)), Task, current))).scalar_one()


async def dashboard(db: AsyncSession, current: CurrentUser, period: str | None, start: date | None = None, end: date | None = None) -> dict:
    key = f"dash:{current.org_id}:{current.id if current.role == 'commercial' else 'all'}:{period}:{start}:{end}"
    if (cached := await cache_get(key)):
        return cached
    s, e, ps, pe = period_bounds(period, start, end)
    revenue, sales_count = await _revenue(db, current, s, e)
    prev_revenue, prev_count = await _revenue(db, current, ps, pe)
    sent, replies = await _messages(db, current, s, e)
    prev_sent, prev_replies = await _messages(db, current, ps, pe)
    meetings, prev_meetings = await _meetings(db, current, s, e), await _meetings(db, current, ps, pe)
    weighted = (await db.execute(_owner(select(func.coalesce(func.sum(Opportunity.amount * Opportunity.probability / 100), 0))
                                        .where(Opportunity.stage.in_(OPEN_STAGES)), Opportunity, current))).scalar_one()
    prospects = (await db.execute(_owner(select(func.count()).where(Account.kind == "prospect", Account.stage.notin_(("Perdu", "Converti"))),
                                         Account, current))).scalar_one()
    hot = (await db.execute(_owner(select(func.count()).where(Account.kind == "prospect", Account.score_tier == "chaud"), Account, current))).scalar_one()
    rate = round(replies / sent * 100, 1) if sent else 0.0
    prev_rate = round(prev_replies / prev_sent * 100, 1) if prev_sent else 0.0

    # Objectif : somme des objectifs des commerciaux (Responsable) ou objectif personnel.
    target_stmt = select(func.coalesce(func.sum(User.sales_target), 0)).where(User.organization_id == current.org_id, User.status == "active")
    if current.role == "commercial":
        target_stmt = target_stmt.where(User.id == current.id)
    target = int((await db.execute(target_stmt)).scalar_one())

    months = []
    for i in range(5, -1, -1):
        y, m = divmod(e.year * 12 + e.month - 1 - i, 12)
        m_start = date(y, m + 1, 1)
        m_end = (m_start + timedelta(days=32)).replace(day=1) - timedelta(days=1)
        rows = dict((await db.execute(_owner(select(Sale.kind, func.coalesce(func.sum(Sale.amount), 0)).where(
            Sale.status == "Confirmée", Sale.sold_at.between(m_start, m_end)), Sale, current).group_by(Sale.kind))).all())
        months.append({"month": m_start.strftime("%Y-%m"), "products": int(rows.get("Produit", 0)), "services": int(rows.get("Service", 0))})

    by_kind = dict((await db.execute(_owner(select(Sale.kind, func.sum(Sale.amount)).where(Sale.status == "Confirmée", Sale.sold_at.between(s, e)),
                                            Sale, current).group_by(Sale.kind))).all())
    recent = (await db.execute(_owner(select(Sale, Account.name).join(Account, Account.id == Sale.account_id), Sale, current)
                               .order_by(Sale.sold_at.desc(), Sale.reference.desc()).limit(6))).all()

    generated = (await db.execute(_owner(select(func.count()).where(OutreachMessage.created_at >= datetime.combine(s, datetime.min.time(), UTC)),
                                         OutreachMessage, current))).scalar_one()
    from app.models import Organization

    org = await db.get(Organization, current.org_id)
    tsettings = {"manualMinutes": 12, "assistedMinutes": 4, **((org.settings or {}).get("timeSaved") or {})}

    segments = (await db.execute(select(Segment).where(Segment.organization_id == current.org_id, Segment.active.is_(True))
                                 .order_by(Segment.response_rate.desc()))).scalars().all()
    result = {
        "period": {"start": s.isoformat(), "end": e.isoformat(), "previousStart": ps.isoformat(), "previousEnd": pe.isoformat()},
        "kpis": [
            {"key": "revenue", "label": "Chiffre d'affaires confirmé", "value": revenue, "variation": _variation(revenue, prev_revenue)},
            {"key": "weightedPipeline", "label": "Pipeline pondéré", "value": int(weighted), "variation": None},
            {"key": "confirmedSales", "label": "Ventes confirmées", "value": sales_count, "variation": _variation(sales_count, prev_count)},
            {"key": "activeProspects", "label": "Prospects actifs", "value": prospects, "variation": None},
            {"key": "hotLeads", "label": "Leads chauds", "value": hot, "variation": None},
            {"key": "messagesSent", "label": "Messages envoyés", "value": sent, "variation": _variation(sent, prev_sent)},
            {"key": "replyRate", "label": "Taux de réponse (%)", "value": rate, "variation": round(rate - prev_rate, 1) if prev_sent else None},
            {"key": "meetings", "label": "Rendez-vous obtenus", "value": meetings, "variation": _variation(meetings, prev_meetings)},
        ],
        "target": {"amount": target, "achieved": revenue, "rate": round(revenue / target * 100, 1) if target else None},
        "monthlyTrend": months,
        "revenueByKind": {"Produit": int(by_kind.get("Produit") or 0), "Service": int(by_kind.get("Service") or 0)},
        "recentSales": [{"id": sl.id, "reference": sl.reference, "account": name, "item": sl.item, "amount": sl.amount,
                         "status": sl.status, "date": sl.sold_at.isoformat(), "kind": sl.kind} for sl, name in recent],
        "funnel": await funnel(db, current, s, e),
        "timeSaved": {
            **tsettings, "messages": generated,
            "minutesSaved": generated * (tsettings["manualMinutes"] - tsettings["assistedMinutes"]),
            "gainPct": round((1 - tsettings["assistedMinutes"] / tsettings["manualMinutes"]) * 100) if tsettings["manualMinutes"] else 0,
        },
        "segments": [{"id": sg.id, "name": sg.name, "size": sg.size, "responseRate": sg.response_rate} for sg in segments],
        "alerts": await alerts(db, current),
    }
    await cache_set(key, result, CACHE_TTL)
    return result


async def funnel(db, current, s: date, e: date) -> list[dict]:
    start = datetime.combine(s, datetime.min.time(), UTC)
    base = _owner(select(Account.id).where(Account.created_at >= start), Account, current).subquery()
    ids = select(base.c.id)

    async def count(stmt) -> int:
        return (await db.execute(stmt)).scalar_one()

    steps = [
        ("Importés", await count(select(func.count()).select_from(base))),
        ("Enrichis", await count(select(func.count()).where(Account.id.in_(ids), Account.data_quality >= 60))),
        ("Qualifiés", await count(select(func.count()).where(Account.id.in_(ids), Account.stage.in_(("Qualifié", "Converti"))))),
        ("Contactés", await count(select(func.count(distinct(OutreachMessage.account_id))).where(OutreachMessage.account_id.in_(ids), OutreachMessage.status == "envoyé"))),
        ("Réponses", await count(select(func.count(distinct(Reply.account_id))).where(Reply.account_id.in_(ids)))),
        ("Rendez-vous", await count(select(func.count(distinct(Task.account_id))).where(Task.account_id.in_(ids), Task.type == "Rendez-vous"))),
        ("Gagnés", await count(select(func.count()).where(Account.id.in_(ids), Account.kind == "client"))),
    ]
    out = []
    for i, (label, value) in enumerate(steps):
        prev = steps[i - 1][1] if i else None
        out.append({"step": label, "value": value, "conversion": round(value / prev * 100, 1) if prev else None})
    return out


async def alerts(db, current) -> list[dict]:
    today = date.today()
    out = []
    pending = (await db.execute(_owner(select(func.count()).where(Reply.handled.is_(False)), Reply, current))).scalar_one()
    if pending:
        out.append({"kind": "replies", "level": "haute", "title": f"{pending} réponse(s) à traiter", "link": "/inbox"})
    due = (await db.execute(_owner(select(func.count()).where(Opportunity.stage.in_(OPEN_STAGES), Opportunity.due_date <= today + timedelta(days=7)),
                                   Opportunity, current))).scalar_one()
    if due:
        out.append({"kind": "opportunities", "level": "moyenne", "title": f"{due} opportunité(s) approchent de leur échéance", "link": "/pipeline"})
    low = (await db.execute(select(func.count()).where(StockItem.organization_id == current.org_id,
                                                      StockItem.on_hand - StockItem.reserved <= StockItem.minimum))).scalar_one()
    if low:
        out.append({"kind": "stock", "level": "moyenne", "title": f"{low} article(s) sous le seuil de stock", "link": "/stock"})
    overdue = (await db.execute(_owner(select(func.count()).where(Invoice.status == "En retard"), Invoice, current))).scalar_one()
    if overdue:
        out.append({"kind": "invoices", "level": "haute", "title": f"{overdue} facture(s) en retard de paiement", "link": "/facturation"})
    from app.models import BuyingSignal

    recent_signals = (await db.execute(select(func.count()).select_from(BuyingSignal).join(Account, Account.id == BuyingSignal.account_id).where(
        Account.organization_id == current.org_id, BuyingSignal.detected_at >= datetime.now(UTC) - timedelta(days=3),
        *( [Account.owner_id == current.id] if current.role == "commercial" else [])))).scalar_one()
    if recent_signals:
        out.append({"kind": "signals", "level": "info", "title": f"{recent_signals} signal(aux) d'achat récent(s)", "link": "/signaux"})
    if current.role != "commercial":
        dsr = (await db.execute(select(func.count()).where(DsrRequest.organization_id == current.org_id, DsrRequest.status == "ouverte",
                                                          DsrRequest.due_at <= today + timedelta(days=7)))).scalar_one()
        if dsr:
            out.append({"kind": "dsr", "level": "haute", "title": f"{dsr} demande(s) de droits proche(s) du délai légal", "link": "/conformite"})
        model = (await db.execute(select(ModelVersion).where(ModelVersion.is_active.is_(True)))).scalar_one_or_none()
        drift = ((model.metrics or {}).get("drift") or {}) if model else {}
        if drift.get("alert"):
            out.append({"kind": "drift", "level": "moyenne", "title": "Dérive détectée sur le modèle de scoring", "link": "/labo/modeles"})
    unsub = (await db.execute(select(func.count()).select_from(Reply).where(
        Reply.organization_id == current.org_id, Reply.label == "désinscription", Reply.received_at >= datetime.now(UTC) - timedelta(days=7)))).scalar_one()
    if unsub:
        out.append({"kind": "unsubscribes", "level": "info", "title": f"{unsub} désinscription(s) cette semaine", "link": "/conformite"})
    return out


async def commercial_performance(db: AsyncSession, current: CurrentUser, start: date | None, end: date | None) -> dict:
    stmt = select(Sale).where(Sale.organization_id == current.org_id)
    if start:
        stmt = stmt.where(Sale.sold_at >= start)
    if end:
        stmt = stmt.where(Sale.sold_at <= end)
    sales = (await db.execute(stmt)).scalars().all()
    users = dict((await db.execute(select(User.id, User.full_name).where(User.organization_id == current.org_id))).all())
    owners = {s.owner_id for s in sales if s.owner_id}
    reps = []
    for owner in owners:
        confirmed = [s for s in sales if s.owner_id == owner and s.status == "Confirmée"]
        products: dict[str, dict] = {}
        for s in confirmed:
            if s.kind != "Produit":
                continue
            p = products.setdefault(s.item, {"item": s.item, "transactions": 0, "amount": 0})
            p["transactions"] += 1  # compté par transaction, pas par unité
            p["amount"] += s.amount
        plist = sorted(products.values(), key=lambda p: (p["transactions"], p["item"]))
        most = max((p["transactions"] for p in plist), default=0)
        least = min((p["transactions"] for p in plist), default=0)
        reps.append({
            "ownerId": owner, "owner": users.get(owner, "Inconnu"), "transactions": len(confirmed),
            "revenue": sum(s.amount for s in confirmed), "products": plist,
            "topProducts": [p for p in plist if p["transactions"] == most],
            "leastProducts": [p for p in plist if p["transactions"] == least],
            "insufficientData": len(plist) < 2,
        })
    reps.sort(key=lambda r: (-r["transactions"], -r["revenue"]))
    rank, prev = 0, None
    for i, r in enumerate(reps, start=1):
        key = (r["transactions"], r["revenue"])
        if key != prev:
            rank = i
        r["rank"], prev = rank, key  # les égalités partagent le rang
    if current.role == "commercial":
        reps = [r for r in reps if r["ownerId"] == current.id] + [
            {"ownerId": None, "owner": "Équipe (anonymisé)", "rank": r["rank"], "transactions": r["transactions"]} for r in reps if r["ownerId"] != current.id]
    return {"period": {"start": start, "end": end}, "method": "Tri par nombre de ventes confirmées puis par chiffre d'affaires confirmé ; "
            "produits comptés par transaction ; les égalités partagent le rang.", "commercials": reps}


async def product_ranking(db: AsyncSession, org_id: uuid.UUID, start: date | None = None) -> list[dict]:
    stmt = select(Sale.item, func.count(), func.sum(Sale.amount)).where(Sale.organization_id == org_id, Sale.status == "Confirmée", Sale.kind == "Produit")
    if start:
        stmt = stmt.where(Sale.sold_at >= start)
    rows = (await db.execute(stmt.group_by(Sale.item))).all()
    return sorted([{"item": i, "transactions": c, "amount": int(a)} for i, c, a in rows], key=lambda x: (-x["transactions"], -x["amount"]))

