"""Copilote d'analyse : le LLM choisit un outil dans une liste fermée (paramètres validés), le serveur
exécute l'outil en appliquant les droits de l'utilisateur, puis le LLM rédige la réponse à partir des
seuls résultats. Le LLM ne voit jamais la base et n'écrit jamais de SQL. Repli : mots-clés."""

import re
from datetime import date, timedelta
from typing import Literal

from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import gateway
from app.core.deps import CurrentUser
from app.models import Account, Invoice, Opportunity, Sale, StockItem
from app.services import analytics, stock

TOOLS = {
    "sales_summary": "Chiffre d'affaires et nombre de ventes confirmées sur une période, éventuellement par type d'offre.",
    "top_products": "Produits les plus vendus (en nombre de transactions) sur une période.",
    "top_prospects": "Meilleurs prospects à relancer (score, signal, dernier contact), filtrables par ville, secteur ou palier.",
    "commercial_performance": "Classement des commerciaux par ventes confirmées et chiffre d'affaires.",
    "stock_alerts": "Articles sous le seuil ou en rupture, avec la quantité conseillée de réapprovisionnement.",
    "overdue_invoices": "Factures en retard de paiement et montants dus.",
    "pipeline_at_risk": "Opportunités dont l'échéance approche ou qui n'ont pas bougé depuis 14 jours.",
}
QUICK = [
    {"question": "Quel prospect relancer en premier ?", "tool": "top_prospects", "params": {"limit": 5}},
    {"question": "Quel commercial est le plus actif ?", "tool": "commercial_performance", "params": {}},
    {"question": "Quel produit se vend le mieux ?", "tool": "top_products", "params": {"days": 90}},
    {"question": "Que faut-il réapprovisionner ?", "tool": "stock_alerts", "params": {}},
    {"question": "Quelles factures sont en retard ?", "tool": "overdue_invoices", "params": {}},
    {"question": "Quelles affaires sont à risque ?", "tool": "pipeline_at_risk", "params": {}},
]


class ToolChoice(BaseModel):
    tool: Literal["sales_summary", "top_products", "top_prospects", "commercial_performance", "stock_alerts", "overdue_invoices", "pipeline_at_risk", "aucun"]
    days: int | None = Field(None, ge=1, le=730)
    kind: Literal["Produit", "Service"] | None = None
    city: str | None = None
    sector: str | None = None
    tier: Literal["chaud", "tiède", "froid"] | None = None
    limit: int | None = Field(None, ge=1, le=50)


def _owner(stmt, model, current: CurrentUser):
    stmt = stmt.where(model.organization_id == current.org_id)
    if current.role == "commercial" and hasattr(model, "owner_id"):
        stmt = stmt.where(model.owner_id == current.id)
    return stmt


async def run_tool(db: AsyncSession, current: CurrentUser, choice: ToolChoice) -> dict:
    start = date.today() - timedelta(days=(choice.days or 90) - 1)
    if choice.tool == "sales_summary":
        stmt = _owner(select(Sale.kind, func.count(), func.sum(Sale.amount)).where(Sale.status == "Confirmée", Sale.sold_at >= start), Sale, current)
        if choice.kind:
            stmt = stmt.where(Sale.kind == choice.kind)
        rows = (await db.execute(stmt.group_by(Sale.kind))).all()
        return {"columns": ["Type", "Ventes", "Montant (Ar)"], "rows": [[k, n, int(a or 0)] for k, n, a in rows],
                "basis": f"Ventes confirmées depuis le {start:%d/%m/%Y}"}
    if choice.tool == "top_products":
        rows = await analytics.product_ranking(db, current.org_id, start)
        if current.role == "commercial":
            stmt = _owner(select(Sale.item, func.count(), func.sum(Sale.amount)).where(Sale.status == "Confirmée", Sale.kind == "Produit", Sale.sold_at >= start), Sale, current)
            rows = sorted([{"item": i, "transactions": c, "amount": int(a)} for i, c, a in (await db.execute(stmt.group_by(Sale.item))).all()],
                          key=lambda x: (-x["transactions"], -x["amount"]))
        return {"columns": ["Produit", "Transactions", "Montant (Ar)"], "rows": [[r["item"], r["transactions"], r["amount"]] for r in rows[: choice.limit or 10]],
                "basis": f"Comptage par transaction (et non par unité) depuis le {start:%d/%m/%Y}"}
    if choice.tool == "top_prospects":
        stmt = select(Account).where(Account.organization_id == current.org_id, Account.kind == "prospect", Account.stage.notin_(("Perdu", "Converti")))
        if current.role == "commercial":
            stmt = stmt.where((Account.owner_id == current.id) | Account.owner_id.is_(None))
        if choice.city:
            stmt = stmt.where(Account.city.ilike(choice.city))
        if choice.sector:
            stmt = stmt.where(Account.sector.ilike(choice.sector))
        if choice.tier:
            stmt = stmt.where(Account.score_tier == choice.tier)
        rows = (await db.execute(stmt.order_by(Account.score_value.desc().nulls_last()).limit(choice.limit or 5))).scalars().all()
        return {"columns": ["Prospect", "Score", "Palier", "Ville", "Dernier contact"],
                "rows": [[a.name, a.score_value, a.score_tier, a.city, a.last_contact_at.strftime("%d/%m/%Y") if a.last_contact_at else "jamais"] for a in rows],
                "basis": "Classement par score (méthode active), prospects non perdus ni convertis", "filters": choice.model_dump(exclude_none=True)}
    if choice.tool == "commercial_performance":
        perf = await analytics.commercial_performance(db, current, start, None)
        return {"columns": ["Rang", "Commercial", "Ventes confirmées", "CA (Ar)"],
                "rows": [[c.get("rank"), c["owner"], c.get("transactions"), c.get("revenue")] for c in perf["commercials"]], "basis": perf["method"]}
    if choice.tool == "stock_alerts":
        rows = await stock.replenishment(db, current.org_id)
        return {"columns": ["Article", "Disponible", "Seuil", "Niveau", "Quantité conseillée"],
                "rows": [[r["name"], r["available"], r["minimum"], r["level"], r["suggestedQuantity"]] for r in rows],
                "basis": rows[0]["method"] if rows else "Disponible = physique − réservé, comparé au seuil minimum"}
    if choice.tool == "overdue_invoices":
        rows = (await db.execute(_owner(select(Invoice, Account.name).join(Account, Account.id == Invoice.account_id)
                                        .where(Invoice.status == "En retard"), Invoice, current).order_by(Invoice.due_at))).all()
        return {"columns": ["Facture", "Client", "Échéance", "Reste dû (Ar)"],
                "rows": [[i.number, n, i.due_at.strftime("%d/%m/%Y"), i.balance] for i, n in rows], "basis": "Factures émises dont l'échéance est dépassée"}
    if choice.tool == "pipeline_at_risk":
        limit_date = date.today() + timedelta(days=7)
        rows = (await db.execute(_owner(select(Opportunity, Account.name).join(Account, Account.id == Opportunity.account_id).where(
            Opportunity.stage.in_(analytics.OPEN_STAGES)), Opportunity, current))).all()
        risky = [(o, n) for o, n in rows if (o.due_date and o.due_date <= limit_date) or
                 ((o.stage_changed_at or o.updated_at) and (date.today() - (o.stage_changed_at or o.updated_at).date()).days >= 14)]
        return {"columns": ["Opportunité", "Client", "Étape", "Montant (Ar)", "Échéance"],
                "rows": [[o.name, n, o.stage, o.amount, o.due_date.strftime("%d/%m/%Y") if o.due_date else "—"] for o, n in risky],
                "basis": "Échéance dans les 7 jours ou aucune évolution depuis 14 jours"}
    return {"columns": [], "rows": [], "basis": ""}


KEYWORDS = [
    (r"relanc|prospect|lead|appeler|contacter", "top_prospects"),
    (r"commercial|vendeur|équipe|actif", "commercial_performance"),
    (r"produit.*(vend|meilleur)|meilleur.*produit|plus vendu", "top_products"),
    (r"stock|réapprovision|rupture|commande fournisseur", "stock_alerts"),
    (r"factur|impay|retard de paiement|encaiss", "overdue_invoices"),
    (r"risque|opportunit|pipeline|affaire", "pipeline_at_risk"),
    (r"chiffre d'affaires|ca\b|ventes|revenu", "sales_summary"),
]
CITY_RE = re.compile(r"\b(?:à|de|sur)\s+(Antananarivo|Toamasina|Antsirabe|Mahajanga|Fianarantsoa|Toliara|Nosy Be|Antsiranana)\b", re.I)


def keyword_choice(question: str) -> ToolChoice:
    q = question.lower()
    tool = next((t for pattern, t in KEYWORDS if re.search(pattern, q)), "aucun")
    city = CITY_RE.search(question)
    tier = "chaud" if "chaud" in q else "tiède" if "tiède" in q else None
    limit = re.search(r"\b(\d{1,2})\s+(?:meilleurs|premiers|prospects|leads)", q)
    days = 30 if "mois" in q else 7 if "semaine" in q else 365 if "année" in q or "an " in q else None
    return ToolChoice(tool=tool, city=city.group(1) if city else None, tier=tier, limit=int(limit.group(1)) if limit else None, days=days)


async def ask(db: AsyncSession, current: CurrentUser, question: str) -> dict:
    method = "llm"
    try:
        res = await gateway.complete(
            "copilot_route", question, schema=ToolChoice, fast=True, temperature=0, user_id=current.id, prompt_version="copilote-v1",
            system="Choisis l'outil d'analyse qui répond à la question et ses paramètres. Outils :\n"
                   + "\n".join(f"- {k} : {v}" for k, v in TOOLS.items()) + "\nRéponds « aucun » si aucun outil ne convient.")
        choice = res.data
    except gateway.LlmUnavailable:
        choice, method = keyword_choice(question), "mots-clés"
    if choice.tool == "aucun":
        return {"answer": "Je ne peux répondre qu'aux questions sur les ventes, produits, prospects, commerciaux, stock, factures et pipeline.",
                "tool": None, "suggestions": [q["question"] for q in QUICK], "method": method}
    data = await run_tool(db, current, choice)
    answer = None
    if method == "llm" and data["rows"]:
        try:
            table = "\n".join(" | ".join(str(c) for c in r) for r in [data["columns"], *data["rows"][:15]])
            res = await gateway.complete("copilot_answer", f"Question : {question}\nRésultats ({data['basis']}) :\n{table}", temperature=0.2,
                                         user_id=current.id, prompt_version="copilote-reponse-v1", max_tokens=300,
                                         system="Réponds en français en deux ou trois phrases, uniquement à partir des résultats fournis. "
                                                "N'invente aucun chiffre. Termine par une action possible, à valider par un humain.")
            answer = res.text.strip()
        except gateway.LlmUnavailable:
            answer = None
    if answer is None:
        answer = summarize(choice.tool, data)
    return {"answer": answer, "tool": choice.tool, "params": choice.model_dump(exclude_none=True, exclude={"tool"}), "data": data,
            "method": method, "confidence": "indicative", "notice": "Vérifiez les chiffres et le contexte avant toute décision."}


def summarize(tool: str, data: dict) -> str:
    rows = data["rows"]
    if not rows:
        return "Aucune donnée ne correspond à cette question pour la période et le périmètre sélectionnés."
    first = rows[0]
    if tool == "top_prospects":
        return f"Le prospect le mieux placé est {first[0]} (score {first[1]}, {first[2]}). {len(rows)} prospects sont listés."
    if tool == "commercial_performance":
        return f"{first[1]} arrive en tête avec {first[2]} ventes confirmées."
    if tool == "top_products":
        return f"{first[0]} est le produit le plus vendu ({first[1]} transactions)."
    if tool == "stock_alerts":
        return f"{len(rows)} article(s) à examiner ; priorité : {first[0]} (disponible {first[1]}, seuil {first[2]})."
    if tool == "overdue_invoices":
        return f"{len(rows)} facture(s) en retard, dont {first[0]} ({first[1]})."
    if tool == "pipeline_at_risk":
        return f"{len(rows)} opportunité(s) à surveiller, dont « {first[0]} » chez {first[1]}."
    if tool == "sales_summary":
        return "Chiffre d'affaires confirmé : " + ", ".join(f"{r[0]} {int(r[2]):,} Ar ({r[1]} ventes)".replace(",", " ") for r in rows) + "."
    return "Résultats ci-dessous."


async def stock_count(db: AsyncSession, current: CurrentUser) -> int:
    return (await db.execute(select(func.count()).where(StockItem.organization_id == current.org_id))).scalar_one()
