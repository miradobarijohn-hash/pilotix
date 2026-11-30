import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Query
from pydantic import Field
from sqlalchemy import func, select

from app.core.deps import DB, Current, Writer
from app.models import Account, Opportunity, Sale
from app.repositories.base import get_scoped
from app.schemas.common import Schema
from app.services import actions, analytics, copilot, stock

router = APIRouter(tags=["Tableau de bord et aide à la décision"])


@router.get("/dashboard")
async def dashboard(current: Current, db: DB, period: Literal["30j", "90j", "annee"] | None = "90j", start: date | None = None, end: date | None = None):
    return await analytics.dashboard(db, current, period, start, end)


@router.get("/insights")
async def insights(current: Current, db: DB):
    """Recommandations à examiner : constat, données prises en compte, période, méthode, confiance indicative, action."""
    now = datetime.now(UTC)
    cards = []
    owner = [Account.owner_id == current.id] if current.role == "commercial" else []
    hot = (await db.execute(select(Account).where(Account.organization_id == current.org_id, Account.kind == "prospect", Account.score_tier == "chaud",
                                                  (Account.last_contact_at.is_(None)) | (Account.last_contact_at < now - timedelta(days=5)), *owner)
                            .order_by(Account.score_value.desc()).limit(1))).scalar_one_or_none()
    if hot:
        cards.append({"id": "prioriser", "title": f"Prioriser la relance de {hot.name}", "category": "Opportunité", "priority": "À traiter",
                      "confidence": min(95, (hot.score_value or 0) + 10), "period": "État actuel",
                      "reason": f"Score {hot.score_value}/100 (palier chaud) et aucun contact depuis plus de 5 jours.",
                      "data": "Score de la méthode active, date du dernier contact.", "action": "Planifier un appel de suivi cette semaine.",
                      "link": f"/prospects/{hot.id}"})
    risky = (await db.execute(select(Opportunity, Account.name).join(Account, Account.id == Opportunity.account_id).where(
        Opportunity.organization_id == current.org_id, Opportunity.stage.in_(analytics.OPEN_STAGES), Opportunity.due_date <= date.today() + timedelta(days=10),
        *([Opportunity.owner_id == current.id] if current.role == "commercial" else [])).order_by(Opportunity.amount.desc()).limit(1))).first()
    if risky:
        o, name = risky
        cards.append({"id": "risque", "title": f"Sécuriser « {o.name} » ({name})", "category": "Risque", "priority": "À traiter", "confidence": 80,
                      "period": "10 prochains jours", "reason": f"Échéance le {o.due_date:%d/%m/%Y}, étape {o.stage}, {o.amount / 1e6:.1f} M Ar.",
                      "data": "Pipeline ouvert : étape, montant, échéance.", "action": "Confirmer la décision et les prochaines étapes avec le client.",
                      "link": f"/pipeline/{o.id}"})
    q_now, q_prev = date.today() - timedelta(days=90), date.today() - timedelta(days=180)

    async def share(start, end):
        rows = dict((await db.execute(select(Sale.kind, func.sum(Sale.amount)).where(Sale.organization_id == current.org_id, Sale.status == "Confirmée",
                                                                                     Sale.sold_at >= start, Sale.sold_at < end).group_by(Sale.kind))).all())
        total = sum(rows.values()) or 0
        return (rows.get("Service", 0) / total) if total else None

    s_now, s_prev = await share(q_now, date.today() + timedelta(days=1)), await share(q_prev, q_now)
    if s_now is not None and s_prev is not None:
        trend = "progresse" if s_now > s_prev else "recule"
        cards.append({"id": "services", "title": "Part des services récurrents", "category": "Tendance", "priority": "À étudier", "confidence": 70,
                      "period": "3 derniers mois contre les 3 précédents", "reason": f"La part des services {trend} : {s_prev:.0%} → {s_now:.0%} du chiffre d'affaires.",
                      "data": "Ventes confirmées par type d'offre.", "action": "Comparer les renouvellements de support avec les ventes de matériel."})
    low_q = (await db.execute(select(func.count()).where(Account.organization_id == current.org_id, Account.data_quality < 50, *owner))).scalar_one()
    if low_q:
        cards.append({"id": "qualite", "title": f"Compléter {low_q} fiche(s) incomplète(s)", "category": "Qualité des données", "priority": "À vérifier",
                      "confidence": 93, "period": "État actuel", "reason": "Score de qualité des données inférieur à 50.",
                      "data": "Champs renseignés, validité des e-mails, base légale.", "action": "Lancer l'enrichissement puis vérifier le consentement et la source."})
    repl = await stock.replenishment(db, current.org_id)
    if repl:
        cards.append({"id": "stock", "title": f"Réapprovisionner {len(repl)} article(s)", "category": "Stock", "priority": "À traiter" if any(r["level"] == "rupture" for r in repl) else "À étudier",
                      "confidence": 85, "period": "90 derniers jours", "reason": f"Priorité : {repl[0]['name']} (disponible {repl[0]['available']}, seuil {repl[0]['minimum']}).",
                      "data": repl[0]["method"], "action": "Vérifier les commandes entrantes et réservations avant de lancer un achat."})
    avg_q = (await db.execute(select(func.avg(Account.data_quality)).where(Account.organization_id == current.org_id))).scalar_one()
    return {"recommendations": cards, "factors": {
        "atRisk": len([c for c in cards if c["id"] == "risque"]), "servicesShare": round(s_now, 3) if s_now is not None else None,
        "averageDataQuality": round(float(avg_q), 1) if avg_q is not None else None},
        "notice": "Recommandations indicatives, à vérifier par un humain : aucune décision n'est automatisée."}


class AskIn(Schema):
    question: str = Field(min_length=3, max_length=500)


@router.post("/copilot/ask")
async def ask(body: AskIn, current: Current, db: DB):
    return await copilot.ask(db, current, body.question)


@router.get("/copilot/quick-questions")
async def quick(current: Current):
    return copilot.QUICK


@router.post("/copilot/quick/{index}")
async def quick_run(index: int, current: Current, db: DB):
    q = copilot.QUICK[index % len(copilot.QUICK)]
    choice = copilot.ToolChoice(tool=q["tool"], **q["params"])
    data = await copilot.run_tool(db, current, choice)
    return {"question": q["question"], "answer": copilot.summarize(q["tool"], data), "tool": q["tool"], "data": data, "method": "règles",
            "notice": "Réponse déterministe à partir des données ; à vérifier avant décision."}


@router.get("/actions/next")
async def next_actions(current: Writer, db: DB, limit: int = Query(20, ge=1, le=100)):
    return {"actions": await actions.next_actions(db, current, limit), "overSolicited": await actions.over_solicited(db, current),
            "rule": "Priorité = probabilité de conversion × valeur potentielle × urgence."}


@router.get("/actions/best-time")
async def best_time(current: Current, db: DB, account_id: uuid.UUID | None = Query(None, alias="accountId")):
    account = await get_scoped(db, Account, account_id, current, "Compte") if account_id else None
    return await actions.best_time(db, current.org_id, account, current.user.timezone)


@router.get("/actions/forecast")
async def forecast(current: Current, db: DB):
    return await actions.forecast(db, current)
