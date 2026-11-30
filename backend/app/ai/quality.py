"""Qualité d'un message de prospection : critères notés de 0 à 100 et alertes.

- personnalisation : éléments propres au prospect présents dans le texte ;
- exactitude : part des affirmations (chiffres, promesses, références clients) reliées à une source vérifiée ;
- ton : IA juge si disponible, sinon heuristique ;
- longueur : écart à la longueur cible ;
- risque de spam : mots à risque, majuscules, points d'exclamation, liens ;
- lisibilité : Kandel-Moles (français), Flesch (anglais), longueur des phrases (malgache).
"""

import re

from pydantic import BaseModel, Field

SPAM_WORDS = [
    "gratuit", "100 %", "100%", "garanti", "urgent", "offre exclusive", "cliquez ici", "promo", "promotion", "gagnez",
    "dernière chance", "sans engagement", "meilleur prix", "argent", "remise exceptionnelle", "free", "click here",
    "act now", "limited time", "guaranteed", "!!!", "€€", "$$",
]
PROMISE_WORDS = (r"(garanti|assur|réduis|réduction|économis|augment|divis|multipli|gagn|baisse|hausse|retour sur investissement|roi"
                 r"|guarantee|reduc|sav(e|ing)|increas|boost|multipl|doubl|cut your|return on investment"
                 r"|azo antoka|ahena|mitsitsy|hampitombo|mampihena)")
TARGET_WORDS = {"court": 80, "moyen": 130, "long": 200}
WEIGHTS = {"personalization": 25, "accuracy": 25, "tone": 15, "length": 10, "spam": 15, "readability": 10}
VARIABLE_RE = re.compile(r"\{\{\s*[\w-]+\s*\}\}|\[(?:CONTACT|EMAIL|TEL)_\d+\]")
CITATION_RE = re.compile(r"\[(\d{1,2})\]")


def sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?])\s+|\n+", text)
    return [p.strip() for p in parts if len(p.strip()) > 2]


def words(text: str) -> list[str]:
    return re.findall(r"[A-Za-zÀ-ÿ0-9'-]+", text)


def syllables(word: str) -> int:
    w = word.lower()
    groups = re.findall(r"[aeiouyàâäéèêëîïôöùûüœ]+", w)
    n = len(groups)
    if w.endswith("e") and n > 1 and not w.endswith(("ée", "ie", "ue")):
        n -= 1
    return max(1, n)


def readability(text: str, language: str = "fr") -> int:
    """Lisibilité 0-100. Français : Kandel-Moles ; anglais : Flesch ; malgache : seule la longueur des phrases est fiable."""
    ws, ss = words(text), sentences(text)
    if not ws or not ss:
        return 0
    asl = len(ws) / len(ss)
    if language == "mg":
        return max(0, min(100, round(100 - max(0, asl - 12) * 4)))
    asw = sum(syllables(w) for w in ws) / len(ws)
    score = 206.835 - 1.015 * asl - 84.6 * asw if language == "en" else 207 - 1.015 * asl - 73.6 * asw
    return max(0, min(100, round(score)))


def _tokens(text: str) -> set[str]:
    return {w.lower() for w in words(text) if len(w) > 3}


QUANTITY = r"\d|%|moitié|double|\bpar (deux|trois|quatre|dix)\b|\bfois\b|garanti|\bhalf\b|\btimes\b|guarantee|antoka"


def is_claim(sentence: str) -> bool:
    s = VARIABLE_RE.sub("", sentence.lower()).strip()  # les champs à remplir ne sont pas des affirmations
    if s.endswith("?"):
        return False  # une question (appel à l'action) n'affirme rien
    if re.search(r"\d", s) or re.search(r"\b(client|références?|cas client|certifi|leader|n°\s?1|customers?|case stud|certified|reference|mpanjifa)", s):
        return True
    # Un verbe de promesse n'est une affirmation vérifiable que s'il porte sur une quantité (« gagnez du temps » est un slogan).
    return bool(re.search(PROMISE_WORDS, s) and re.search(QUANTITY, s))


def verify_citations(body: str, sources: list[dict], ignore: list[str] | None = None) -> tuple[list[dict], list[dict]]:
    """Relie chaque [n] à sa source et vérifie que le passage existe vraiment dans le morceau cité.
    Renvoie (citations, alertes)."""
    citations, flags = [], []
    for sent in sentences(body):
        nums = [int(n) for n in CITATION_RE.findall(sent)]
        clean = CITATION_RE.sub("", sent).strip()
        if not nums:
            probe = clean
            for term in ignore or []:  # noms d'offres ou d'entreprises : leurs chiffres ne sont pas des affirmations
                if term:
                    probe = re.sub(re.escape(term), "", probe, flags=re.I)
            if is_claim(probe):
                kind = "promesse chiffrée" if re.search(r"\d", clean) and re.search(PROMISE_WORDS, clean.lower()) else "hallucination"
                flags.append({"kind": kind, "text": f"Affirmation non sourcée : « {clean[:140]} »"})
            continue
        for n in nums:
            if not 1 <= n <= len(sources):
                flags.append({"kind": "hallucination", "text": f"La source [{n}] n'existe pas."})
                continue
            src = sources[n - 1]
            best, best_score = None, 0.0
            sent_tokens = _tokens(clean)
            for cand in sentences(src["text"]):
                ct = _tokens(cand)
                if not ct or not sent_tokens:
                    continue
                score = len(sent_tokens & ct) / len(sent_tokens | ct)
                if score > best_score:
                    best, best_score = cand, score
            numbers_ok = all(num in src["text"].replace(" ", "") for num in re.findall(r"\d+(?:[.,]\d+)?", clean.replace(" ", "")))
            verified = best_score >= 0.12 and numbers_ok
            citations.append({"n": n, "docId": str(src.get("docId")), "chunkId": str(src.get("chunkId")), "docTitle": src.get("docTitle"),
                              "quote": best or "", "sentence": clean, "verified": verified, "overlap": round(best_score, 2)})
            if not verified:
                flags.append({"kind": "hallucination",
                              "text": f"Citation [{n}] non vérifiée : la source ne contient pas cette information" + ("" if numbers_ok else " (chiffre absent de la source)") + "."})
    return citations, flags


FORMAL_MARKS = {"fr": (" vous ", "cordialement"), "en": (" you ", "sincerely|kind regards|best regards|yours"),
                "mg": (" ianao | tompoko ", "misaotra|haja|tompoko")}


def heuristic_tone(body: str, tone: str, language: str = "fr") -> int:
    b = body.lower()
    excl = body.count("!")
    pronoun, closing = FORMAL_MARKS.get(language, FORMAL_MARKS["fr"])
    if tone == "formel":
        score = 70 + (15 if re.search(pronoun, f" {b} ") else -10) - excl * 10 + (10 if re.search(closing, b) else 0)
    elif tone == "chaleureux":
        score = 60 + (15 if re.search(r"plaisir|ravi|heureux|belle journée|pleasure|glad|happy|delighted|faly|ravoravo", b) else 0) + (10 if excl <= 1 else -10)
    elif tone == "expert":
        score = 60 + min(30, 6 * len(re.findall(r"sécurit|security|infrastructure|cloud|réseau|network|migration|sauvegarde|backup|licen[cs]e|support|conformit|compliance|tolotra|tambajotra", b)))
    else:  # direct
        avg = len(words(body)) / max(1, len(sentences(body)))
        score = 90 - max(0, avg - 15) * 3
    return max(0, min(100, round(score)))


class JudgeOut(BaseModel):
    score: int = Field(ge=0, le=100)
    tone_score: int = Field(ge=0, le=100)
    justification: str


def evaluate(body: str, subject: str | None, *, tone: str, length: str, sources: list[dict], expected: dict,
             forbidden: list[str] | None = None, judge: JudgeOut | None = None, min_quality: int = 60,
             ignore: list[str] | None = None, language: str = "fr") -> dict:
    flags: list[dict] = []
    text_all = f"{subject or ''}\n{body}"
    lower = text_all.lower()

    # Personnalisation
    present = {k: bool(v and str(v).lower() in lower) for k, v in expected.items() if v}
    personalization = round(100 * sum(present.values()) / len(present)) if present else 50

    # Exactitude
    citations, cite_flags = verify_citations(body, sources, ignore)
    flags += cite_flags
    unsourced = sum(1 for f in cite_flags if f["kind"] in ("hallucination", "promesse chiffrée"))
    verified = sum(1 for c in citations if c["verified"])
    checked = verified + unsourced
    accuracy = 100 if checked == 0 else max(0, round(100 * verified / checked))

    # Longueur
    target = TARGET_WORDS.get(length, 130)
    n_words = len(words(body))
    length_score = max(0, round(100 - abs(n_words - target) / target * 100))
    if n_words > target * 1.6:
        flags.append({"kind": "trop long", "text": f"{n_words} mots pour une cible d'environ {target}."})

    # Spam
    hits = [w for w in SPAM_WORDS if w in lower]
    letters = [c for c in text_all if c.isalpha()]
    caps = sum(1 for c in letters if c.isupper()) / max(1, len(letters))
    links = len(re.findall(r"https?://", text_all))
    spam = min(100, len(hits) * 18 + max(0, body.count("!") - 1) * 10 + (25 if caps > 0.25 else 0) + max(0, links - 1) * 15)
    for w in hits:
        flags.append({"kind": "mot spam", "text": f"Mot à risque : « {w} »."})
    for w in forbidden or []:
        if w and w.lower() in lower:
            flags.append({"kind": "mot interdit", "text": f"Mot interdit par les règles de marque : « {w} »."})

    # Variables non remplies
    for var in set(VARIABLE_RE.findall(text_all)):
        flags.append({"kind": "donnée manquante", "text": f"Champ non rempli : {var}"})

    tone_score = judge.tone_score if judge else heuristic_tone(body, tone, language)
    read = readability(body, language)
    scores = {"personalization": personalization, "accuracy": accuracy, "tone": tone_score, "length": length_score,
              "spam": 100 - spam, "readability": read}
    global_score = round(sum(scores[k] * w for k, w in WEIGHTS.items()) / sum(WEIGHTS.values()))
    if judge:
        global_score = round(0.7 * global_score + 0.3 * judge.score)
    blocking_kinds = {"donnée manquante", "promesse chiffrée", "mot interdit"}
    blocking = [f for f in flags if f["kind"] in blocking_kinds]
    return {
        "personalization": personalization, "accuracy": accuracy, "tone": tone_score, "length": length_score,
        "spamRisk": spam, "readability": read, "globalScore": global_score, "wordCount": n_words,
        "flags": flags, "blocking": blocking, "citations": citations, "personalizationDetail": present,
        "judge": judge.model_dump() if judge else None, "minQuality": min_quality,
        "sendable": global_score >= min_quality and not blocking,
    }