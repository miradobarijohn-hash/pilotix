"""Score de qualité des données d'une fiche (0 à 100) et liste des champs manquants."""

FIELDS = [
    ("name", "Raison sociale", 10),
    ("sector", "Secteur", 10),
    ("city", "Ville", 8),
    ("employees", "Effectif", 8),
    ("estimated_budget", "Budget estimé", 8),
    ("website", "Site web", 6),
    ("need_summary", "Résumé du besoin", 10),
    ("contact", "Contact principal", 10),
    ("contact_email", "E-mail du contact (valide)", 12),
    ("contact_job", "Poste du contact", 6),
    ("contact_phone", "Téléphone du contact", 4),
    ("consent", "Base légale et source", 8),
]


def compute(account, contacts: list) -> dict:
    primary = next((c for c in contacts if c.is_primary), contacts[0] if contacts else None)
    present = {
        "name": bool(account.name),
        "sector": bool(account.sector),
        "city": bool(account.city),
        "employees": bool(account.employees),
        "estimated_budget": bool(account.estimated_budget),
        "website": bool(account.website or account.domain),
        "need_summary": bool(account.need_summary and len(account.need_summary) > 10),
        "contact": primary is not None,
        "contact_email": bool(primary and primary.email and primary.email_status in ("valid", "risky", "unknown")
                              and primary.email_status != "invalid"),
        "contact_job": bool(primary and primary.job_title),
        "contact_phone": bool(primary and primary.phone),
        "consent": bool(primary and primary.consents),
    }
    score = sum(w for key, _, w in FIELDS if present[key])
    if primary and primary.email_status == "risky":
        score -= 4
    missing = [label for key, label, _ in FIELDS if not present[key]]
    return {"score": max(0, min(100, score)), "missing": missing}
