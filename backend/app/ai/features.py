"""Variables du modèle de scoring, partagées par l'entraînement (dossier IA/) et l'API.

Aucune variable sur la personne (âge, genre, origine) : uniquement l'entreprise et son
comportement commercial."""

import math
from datetime import UTC, datetime

CATEGORICAL = ["sector", "offer_type", "origin"]
NUMERIC = [
    "log_employees", "log_budget", "icp_sector", "icp_size", "icp_budget", "icp_needs",
    "engagement", "need_intensity", "urgency", "n_signals", "max_signal_strength",
    "days_since_signal", "data_quality", "days_since_contact",
]
FEATURES = CATEGORICAL + NUMERIC
LABELS = {
    "sector": "Secteur", "offer_type": "Type d'offre", "origin": "Origine du prospect",
    "log_employees": "Effectif", "log_budget": "Budget estimé", "icp_sector": "Secteur visé (ICP)",
    "icp_size": "Taille visée (ICP)", "icp_budget": "Budget visé (ICP)", "icp_needs": "Besoins (ICP)",
    "engagement": "Engagement", "need_intensity": "Intensité du besoin", "urgency": "Urgence",
    "n_signals": "Nombre de signaux d'achat", "max_signal_strength": "Force du meilleur signal",
    "days_since_signal": "Ancienneté du signal", "data_quality": "Qualité des données",
    "days_since_contact": "Jours depuis le dernier contact",
}


def build(account: dict, icp_match: dict, signals: list[dict], now: datetime | None = None) -> dict:
    now = now or datetime.now(UTC)
    usable = [s for s in signals if s.get("verified") is not False]
    strengths = [s.get("strength", 0.5) * (1 if s.get("verified") else 0.5) for s in usable]
    ages = [(now - s["detected_at"]).days for s in usable if s.get("detected_at")]
    last_contact = account.get("last_contact_at")
    return {
        "sector": account.get("sector") or "Inconnu",
        "offer_type": account.get("offer_type") or "Inconnu",
        "origin": account.get("origin") or "Inconnu",
        "log_employees": math.log1p(account.get("employees") or 0),
        "log_budget": math.log1p((account.get("estimated_budget") or 0) / 1_000_000),
        "icp_sector": icp_match.get("sector", 0),
        "icp_size": icp_match.get("size", 0),
        "icp_budget": icp_match.get("budget", 0),
        "icp_needs": icp_match.get("needs", 0),
        "engagement": account.get("engagement") or 0,
        "need_intensity": account.get("need_intensity") or 0,
        "urgency": account.get("urgency") or 0,
        "n_signals": len(usable),
        "max_signal_strength": max(strengths, default=0.0),
        "days_since_signal": min(ages, default=180),
        "data_quality": account.get("data_quality") or 0,
        "days_since_contact": (now - last_contact).days if last_contact else 365,
    }
