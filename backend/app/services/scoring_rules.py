"""Scoring par règles pondérées et adéquation au profil de client idéal (ICP).

Reprend le barème du prototype Pilotix (relationship-scoring.ts) :
- adéquation ICP : secteur 35 %, taille 20 %, budget 25 %, besoins 20 % ;
- score : ICP 40 %, engagement 25 %, intensité du besoin 20 %, urgence 15 %.
Les signaux d'achat relèvent l'urgence (poids divisé par deux tant qu'ils ne sont pas vérifiés).
La somme des contributions est exactement égale au score affiché.
"""

import math
from dataclasses import dataclass, field
from datetime import UTC, datetime

DEFAULT_SCORING = {
    "method": "rules",
    "weights": {"icp": 40, "engagement": 25, "need": 20, "urgency": 15},
    "hotThreshold": 70,
    "warmThreshold": 45,
}
RULES_VERSION = "règles-v2.0"


def clamp(value: float, lo: float = 0, hi: float = 100) -> float:
    return max(lo, min(hi, value))


@dataclass
class IcpLike:
    sectors: list[str]
    min_employees: int
    max_employees: int
    min_budget: int
    keywords: list[str]
    weights: dict = field(default_factory=lambda: {"sector": 35, "size": 20, "budget": 25, "needs": 20})


def icp_match(sector: str | None, employees: int | None, budget: int | None, needs: str, icp) -> dict:
    sector_score = 100.0 if sector and sector in (icp.sectors or []) else 28.0
    emp = employees or 0
    if icp.min_employees <= emp <= icp.max_employees:
        size = 100.0
    elif emp < icp.min_employees:
        size = clamp(100 - ((icp.min_employees - emp) / max(icp.min_employees, 1)) * 75, 25)
    else:
        size = clamp(100 - ((emp - icp.max_employees) / max(icp.max_employees, 1)) * 60, 25)
    budget_score = clamp(((budget or 0) / max(icp.min_budget, 1)) * 100, 20)
    text = (needs or "").lower()
    hits = [k for k in (icp.keywords or []) if k.lower() in text]
    needs_score = 35.0 if not hits else clamp(55 + len(hits) * 18)
    w = icp.weights or {"sector": 35, "size": 20, "budget": 25, "needs": 20}
    total_w = sum(w.values()) or 1
    total = (sector_score * w["sector"] + size * w["size"] + budget_score * w["budget"] + needs_score * w["needs"]) / total_w
    return {"sector": round(sector_score), "size": round(size), "budget": round(budget_score), "needs": round(needs_score),
            "total": round(total), "keywordHits": hits}


def tier_of(value: float, cfg: dict) -> str:
    if value >= cfg.get("hotThreshold", 70):
        return "chaud"
    if value >= cfg.get("warmThreshold", 45):
        return "tiède"
    return "froid"


def signal_urgency(signals: list[dict], now: datetime | None = None) -> tuple[float, dict | None]:
    """Urgence déduite du signal le plus fort et récent (décroissance sur 60 jours)."""
    now = now or datetime.now(UTC)
    best, best_sig = 0.0, None
    for s in signals:
        if s.get("verified") is False:
            continue
        age_days = max(0.0, (now - s["detected_at"]).total_seconds() / 86400) if s.get("detected_at") else 30
        decay = math.exp(-age_days / 60)
        factor = 1.0 if s.get("verified") else 0.5
        value = 100 * s.get("strength", 0.5) * decay * factor
        if value > best:
            best, best_sig = value, s
    return best, best_sig


def _fmt(points: float) -> str:
    return f"{'+' if points >= 0 else '−'}{abs(points):.0f} point{'s' if abs(round(points)) > 1 else ''}"


def score_rules(account: dict, icp, signals: list[dict], cfg: dict) -> dict:
    """account : dict avec sector, employees, estimated_budget, need_summary, expected_offer,
    engagement, need_intensity, urgency."""
    weights = {**DEFAULT_SCORING["weights"], **(cfg.get("weights") or {})}
    total_w = sum(weights.values()) or 1
    needs_text = f"{account.get('expected_offer') or ''} {account.get('need_summary') or ''}"
    match = icp_match(account.get("sector"), account.get("employees"), account.get("estimated_budget"), needs_text, icp) if icp else \
        {"sector": 0, "size": 0, "budget": 0, "needs": 0, "total": 0, "keywordHits": []}
    sig_urgency, sig = signal_urgency(signals)
    urgency = max(account.get("urgency") or 0, sig_urgency)
    icp_w = weights["icp"] / total_w
    icp_weights = (icp.weights if icp else None) or {"sector": 35, "size": 20, "budget": 25, "needs": 20}
    icp_total_w = sum(icp_weights.values()) or 1

    raw = [
        ("icp_sector", "Secteur visé", match["sector"] * icp_weights["sector"] / icp_total_w * icp_w,
         f"Le secteur « {account.get('sector') or 'inconnu'} » " + ("fait partie" if match["sector"] == 100 else "ne fait pas partie") + " des secteurs du profil idéal"),
        ("icp_size", "Effectif", match["size"] * icp_weights["size"] / icp_total_w * icp_w,
         f"L'effectif ({account.get('employees') or 'non renseigné'}) " + ("est dans" if match["size"] == 100 else "est hors de") + " la fourchette visée"),
        ("icp_budget", "Budget estimé", match["budget"] * icp_weights["budget"] / icp_total_w * icp_w,
         "Le budget estimé " + ("atteint" if match["budget"] >= 100 else "n'atteint pas") + " le minimum du profil idéal"),
        ("icp_needs", "Besoins exprimés", match["needs"] * icp_weights["needs"] / icp_total_w * icp_w,
         ("Le besoin mentionne : " + ", ".join(match["keywordHits"])) if match["keywordHits"] else "Le besoin ne mentionne aucun mot-clé du profil idéal"),
        ("engagement", "Engagement", (account.get("engagement") or 0) * weights["engagement"] / total_w,
         f"Engagement observé de {account.get('engagement') or 0}/100"),
        ("need", "Intensité du besoin", (account.get("need_intensity") or 0) * weights["need"] / total_w,
         f"Intensité du besoin de {account.get('need_intensity') or 0}/100"),
        ("urgency", "Urgence", urgency * weights["urgency"] / total_w,
         (f"Signal d'achat « {sig['title']} » " + ("vérifié" if sig.get("verified") else "non vérifié, poids réduit de moitié")) if sig and sig_urgency >= (account.get("urgency") or 0)
         else f"Urgence estimée à {round(urgency)}/100"),
    ]
    total = round(clamp(sum(r[2] for r in raw)))
    contributions = [{"feature": f, "label": label, "impact": round(v, 2), "explanation": f"{text} : {_fmt(v)}."} for f, label, v, text in raw]
    # Ajustement d'arrondi : la somme des contributions égale exactement le score affiché.
    diff = round(total - sum(c["impact"] for c in contributions), 2)
    if contributions and diff:
        biggest = max(contributions, key=lambda c: abs(c["impact"]))
        biggest["impact"] = round(biggest["impact"] + diff, 2)
    return {
        "value": total, "tier": tier_of(total, cfg), "method": "rules", "modelVersion": RULES_VERSION,
        "probability": None, "ciLow": None, "ciHigh": None, "baseValue": 0.0,
        "contributions": sorted(contributions, key=lambda c: -abs(c["impact"])),
        "icpMatch": match, "effectiveUrgency": round(urgency),
    }
