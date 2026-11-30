"""Recherche en langage naturel dans les prospects (PRO-05).

« les leads chauds de Toamasina dans la logistique » → filtres visibles et modifiables
(tier=chaud, city=Toamasina, sector=Logistique). Analyse par règles : déterministe, sans appel à un LLM,
donc sans donnée personnelle envoyée à l'extérieur et sans risque d'injection de consignes.
La réponse liste chaque filtre reconnu avec sa justification, pour que l'utilisateur les corrige dans l'interface.
"""

import re

from app.services.normalize import SECTOR_SYNONYMS, SECTORS, strip_accents

TIERS = {"chaud": "chaud", "chauds": "chaud", "chaude": "chaud", "chaudes": "chaud", "hot": "chaud",
         "tiede": "tiède", "tiedes": "tiède", "froid": "froid", "froids": "froid", "froide": "froid", "froides": "froid"}
STAGES = [("a qualifier", "À qualifier"), ("qualifie", "Qualifié"), ("nurturing", "En nurturing"), ("nouveau", "Nouveau"),
          ("nouveaux", "Nouveau"), ("perdu", "Perdu"), ("perdus", "Perdu")]
SIZE_WORDS = {"petite": (1, 20), "petites": (1, 20), "pme": (10, 250), "moyenne": (50, 250), "moyennes": (50, 250),
              "grande": (250, None), "grandes": (250, None)}


def _norm(text: str) -> str:
    return strip_accents(text.lower())


def parse(query: str, known_cities: list[str] | None = None) -> dict:
    """Retourne {"filters": {...}, "explanations": [...], "freeText": str|None}. Les clés de `filters` sont celles de GET /accounts."""
    q = _norm(query or "")
    filters: dict = {}
    why: list[str] = []
    consumed: list[str] = []

    for word in re.findall(r"[a-z]+", q):
        if word in TIERS and "tier" not in filters:
            filters["tier"] = TIERS[word]
            why.append(f"« {word} » → palier de score {TIERS[word]}")
            consumed.append(word)

    for key, label in STAGES:
        if re.search(rf"\b{key}(?:e|s|es)?\b", q) and "stage" not in filters:
            filters["stage"] = label
            why.append(f"« {key} » → étape {label}")
            consumed.append(key)

    for city in sorted(known_cities or [], key=len, reverse=True):
        if city and re.search(rf"\b{re.escape(_norm(city))}\b", q):
            filters["city"] = city
            why.append(f"« {city} » → ville")
            consumed.append(_norm(city))
            break

    for sector in SECTORS:
        if re.search(rf"\b{re.escape(_norm(sector))}\b", q):
            filters["sector"] = sector
            why.append(f"« {sector} » → secteur")
            consumed.append(_norm(sector))
            break
    if "sector" not in filters:
        for word, sector in SECTOR_SYNONYMS.items():
            if re.search(rf"\b{re.escape(word)}\b", q):
                filters["sector"] = sector
                why.append(f"« {word} » → secteur {sector}")
                consumed.append(word)
                break

    for word, (lo, hi) in SIZE_WORDS.items():
        if re.search(rf"\b{word}\b", q):
            filters["minEmployees"] = lo
            if hi:
                filters["maxEmployees"] = hi
            why.append(f"« {word} » → effectif {lo}{'–' + str(hi) if hi else '+'}")
            consumed.append(word)
            break
    if (m := re.search(r"(?:plus de|au moins|>=?)\s*(\d{1,5})\s*(?:salaries|employes|personnes)?", q)):
        filters["minEmployees"] = int(m.group(1))
        why.append(f"« {m.group(0).strip()} » → effectif minimum {m.group(1)}")
    elif (m := re.search(r"(?:moins de|au plus|<=?)\s*(\d{1,5})\s*(?:salaries|employes|personnes)?", q)):
        filters["maxEmployees"] = int(m.group(1))
        why.append(f"« {m.group(0).strip()} » → effectif maximum {m.group(1)}")

    if re.search(r"\b(avec|ayant) (un )?signal", q):
        filters["hasSignal"] = True
        why.append("« avec signal » → présence d'un signal d'achat")
    if re.search(r"\bsans (consentement|base legale)", q):
        filters["consent"] = "missing"
        why.append("« sans consentement » → consentement manquant")
    if re.search(r"\b(desinscrits?|opposition)\b", q):
        filters["consent"] = "opted_out"
        why.append("« désinscrits » → opposition enregistrée")
    if (m := re.search(r"qualite (?:superieure a|>=?|d'au moins)\s*(\d{1,3})", q)):
        filters["minQuality"] = min(100, int(m.group(1)))
        why.append(f"« qualité ≥ {m.group(1)} » → qualité des données")

    # Reste du texte (mots non reconnus) : proposé comme recherche plein texte, jamais appliqué sans validation.
    stop = {"les", "des", "de", "du", "la", "le", "l", "dans", "a", "au", "aux", "et", "en", "avec", "sans", "leads", "lead",
            "prospects", "prospect", "entreprises", "entreprise", "societes", "comptes", "montre", "moi", "liste", "tous", "toutes",
            "qui", "sont", "dont", "pour", "sur", "un", "une", "plus", "moins", "salaries", "employes", "signal", "secteur", "ville"}
    rest = [w for w in re.findall(r"[a-z0-9']+", q) if w not in stop and w not in consumed and not w.isdigit()]
    free = " ".join(rest) or None
    return {"filters": filters, "explanations": why, "freeText": free}
