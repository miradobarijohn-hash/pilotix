import re
from typing import Any

UNSUBSCRIBE_PATTERNS = [
    r"\bne plus me contacter\b",
    r"\bdesinscri",
    r"\bdésinscri",
    r"\bunsubscribe\b",
    r"\bsupprimer de votre liste\b",
    r"\bstop\b",
    r"\bretirez[- ]moi\b",
]

OOO_PATTERNS = [
    r"\babsence\b",
    r"\babsent(?:e)?\b",
    r"\ben cong[ée]s?\b",
    r"\bout of office\b",
    r"\br[ée]ponse automatique\b",
    r"\bde retour le\b",
]

INTERESTED_PATTERNS = [
    r"\bint[ée]ress[ée]",
    r"\bdisponible\b",
    r"\bappel\b",
    r"\brdv\b",
    r"\brendez[- ]vous\b",
    r"\bd[ée]mo\b",
    r"\bparlons[- ]en\b",
]

OBJECTION_PATTERNS = [
    r"\btrop cher\b",
    r"\bbudget\b",
    r"\bd[ée]j[àa] un prestataire\b",
    r"\bd[ée]j[àa] [ée]quip[ée]",
    r"\bpas le bon moment\b",
    r"\bplus tard\b",
]


def classify_reply_by_rules(text: str) -> dict[str, Any]:
    """
    R10 : Solution de repli déterministe lorsque le LLM est indisponible.
    Priorité absolue donnée à la détection de désinscription.
    """
    low = text.lower()

    if any(re.search(pat, low) for pat in UNSUBSCRIBE_PATTERNS):
        return {
            "label": "desinscription",
            "confidence": 0.95,
            "sentiment": -0.6,
            "suggestedAction": "desinscrire",
            "method": "rules_fallback",
            "notice": "Analyse par règles (LLM indisponible)",
        }

    if any(re.search(pat, low) for pat in OOO_PATTERNS):
        return {
            "label": "absence",
            "confidence": 0.90,
            "sentiment": 0.0,
            "suggestedAction": "decaler_sequence",
            "method": "rules_fallback",
            "notice": "Analyse par règles (LLM indisponible)",
        }

    if any(re.search(pat, low) for pat in INTERESTED_PATTERNS):
        return {
            "label": "interesse",
            "confidence": 0.80,
            "sentiment": 0.7,
            "suggestedAction": "proposer_rdv",
            "method": "rules_fallback",
            "notice": "Analyse par règles (LLM indisponible)",
        }

    if any(re.search(pat, low) for pat in OBJECTION_PATTERNS):
        return {
            "label": "objection",
            "confidence": 0.75,
            "sentiment": -0.2,
            "suggestedAction": "repondre_objection",
            "method": "rules_fallback",
            "notice": "Analyse par règles (LLM indisponible)",
        }

    return {
        "label": "autre",
        "confidence": 0.50,
        "sentiment": 0.0,
        "suggestedAction": "relire_manuellement",
        "method": "rules_fallback",
        "notice": "Analyse par règles (LLM indisponible)",
    }