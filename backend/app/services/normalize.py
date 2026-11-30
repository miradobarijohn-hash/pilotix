"""Normalisation des données importées et vérification des e-mails."""

import asyncio
import re
import unicodedata

from email_validator import EmailNotValidError, validate_email

SECTORS = [
    "Agriculture", "Banque", "Commerce", "Construction", "E-commerce", "Éducation", "Énergie", "Finance",
    "Hôtellerie", "Immobilier", "Industrie", "Logistique", "ONG", "Restauration", "Santé", "Services",
    "Télécommunications", "Technologie", "Tourisme", "Transport", "Administration",
]
SECTOR_SYNONYMS = {
    "informatique": "Technologie", "it": "Technologie", "tech": "Technologie", "numerique": "Technologie",
    "logiciel": "Technologie", "banque": "Banque", "bancaire": "Banque", "assurance": "Finance", "microfinance": "Finance",
    "hotel": "Hôtellerie", "hotellerie": "Hôtellerie", "tourisme": "Tourisme", "sante": "Santé", "clinique": "Santé",
    "hopital": "Santé", "pharmacie": "Santé", "ecole": "Éducation", "education": "Éducation", "universite": "Éducation",
    "formation": "Éducation", "transport": "Transport", "logistique": "Logistique", "agro": "Agriculture",
    "agriculture": "Agriculture", "telecom": "Télécommunications", "telecoms": "Télécommunications",
    "ong": "ONG", "association": "ONG", "btp": "Construction", "construction": "Construction",
    "industrie": "Industrie", "commerce": "Commerce", "distribution": "Commerce", "ecommerce": "E-commerce",
    "e-commerce": "E-commerce", "immobilier": "Immobilier", "energie": "Énergie", "restauration": "Restauration",
    "services": "Services", "conseil": "Services", "administration": "Administration", "public": "Administration",
}
DISPOSABLE = {"yopmail.com", "mailinator.com", "10minutemail.com", "guerrillamail.com", "trashmail.com", "tempmail.com"}
RESERVED_TLDS = (".example", ".test", ".invalid", ".localhost", ".local")


def strip_accents(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", text) if unicodedata.category(c) != "Mn")


def normalize_sector(value: str | None) -> str | None:
    if not value or not value.strip():
        return None
    raw = value.strip()
    for s in SECTORS:
        if s.lower() == raw.lower():
            return s
    key = strip_accents(raw.lower())
    for word, sector in SECTOR_SYNONYMS.items():
        if re.search(rf"\b{re.escape(word)}\b", key):
            return sector
    return raw[:1].upper() + raw[1:]


def normalize_name(value: str | None) -> str | None:
    if not value:
        return None
    value = re.sub(r"\s+", " ", value).strip()
    if value.isupper() or value.islower():
        value = " ".join(w.capitalize() if len(w) > 2 or i == 0 else w.lower() for i, w in enumerate(value.split(" ")))
    return value


def normalize_phone(value: str | None) -> str | None:
    """Numéros malgaches au format international : +261 34 12 345 67."""
    if not value:
        return None
    digits = re.sub(r"\D", "", value)
    if digits.startswith("00"):
        digits = digits[2:]
    if digits.startswith("0") and len(digits) == 10:
        digits = "261" + digits[1:]
    if digits.startswith("261") and len(digits) == 12:
        d = digits[3:]
        return f"+261 {d[:2]} {d[2:4]} {d[4:7]} {d[7:]}"
    return ("+" + digits) if len(digits) > 8 else value.strip()


def domain_of(email_or_url: str | None) -> str | None:
    if not email_or_url:
        return None
    value = email_or_url.strip().lower()
    if "@" in value:
        return value.split("@", 1)[1]
    value = re.sub(r"^https?://", "", value).split("/")[0]
    return value.removeprefix("www.") or None


def check_syntax(email: str) -> tuple[bool, str]:
    try:
        validate_email(email, check_deliverability=False)
        return True, ""
    except EmailNotValidError as exc:
        return False, str(exc)


async def _has_mx(domain: str) -> bool | None:
    try:
        import dns.asyncresolver

        resolver = dns.asyncresolver.Resolver()
        resolver.lifetime = 3
        answer = await resolver.resolve(domain, "MX")
        return len(answer) > 0
    except Exception as exc:  # NXDOMAIN, pas de MX, réseau indisponible
        name = type(exc).__name__
        if name in ("NXDOMAIN", "NoAnswer", "NoNameservers"):
            return False
        return None


async def verify_email(email: str) -> dict:
    """Syntaxe, domaine, serveur de messagerie (MX), domaine jetable.

    On ne se connecte jamais au serveur SMTP du destinataire : peu fiable et risqué pour la
    réputation du domaine d'envoi."""
    email = (email or "").strip().lower()
    ok, reason = check_syntax(email)
    if not ok:
        return {"email": email, "status": "invalid", "checks": {"syntax": False}, "reason": "Syntaxe invalide."}
    domain = domain_of(email) or ""
    checks = {"syntax": True, "disposable": domain in DISPOSABLE}
    if checks["disposable"]:
        return {"email": email, "status": "invalid", "checks": checks, "reason": "Domaine d'adresse jetable."}
    if domain.endswith(RESERVED_TLDS):
        checks["mx"] = None
        return {"email": email, "status": "risky", "checks": checks, "reason": "Domaine réservé (données de démonstration)."}
    mx = await asyncio.wait_for(_has_mx(domain), timeout=5)
    checks["mx"] = mx
    if mx is False:
        return {"email": email, "status": "invalid", "checks": checks, "reason": "Le domaine ne reçoit pas d'e-mails (aucun MX)."}
    if mx is None:
        return {"email": email, "status": "risky", "checks": checks, "reason": "Vérification du domaine impossible pour l'instant."}
    generic = email.split("@")[0] in {"contact", "info", "admin", "hello", "bonjour", "commercial", "sales"}
    return {"email": email, "status": "risky" if generic else "valid", "checks": checks,
            "reason": "Adresse générique : à vérifier." if generic else "Domaine et syntaxe valides."}


def guess_email_patterns(first: str, last: str, domain: str) -> list[dict]:
    f = re.sub(r"[^a-z]", "", strip_accents(first.lower()))
    lst = re.sub(r"[^a-z]", "", strip_accents(last.lower()))
    if not f or not lst or not domain:
        return []
    patterns = [
        (f"{f}.{lst}@{domain}", 55), (f"{f[0]}{lst}@{domain}", 18), (f"{f}@{domain}", 12),
        (f"{f}{lst}@{domain}", 8), (f"{lst}.{f}@{domain}", 7),
    ]
    return [{"email": e, "confidence": c, "status": "à vérifier"} for e, c in patterns]
