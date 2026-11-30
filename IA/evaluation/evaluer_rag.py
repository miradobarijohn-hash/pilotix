"""Évaluation de la recherche du RAG (le maillon qui conditionne la qualité des citations).

Reproduit hors ligne l'algorithme de production (app/services/knowledge.py) sur la base de connaissances de
démonstration (6 documents + 20 fiches produits) : même découpage, même texte embarqué (titre + section + morceau),
même fusion par rang réciproque (K = 60, 20 candidats par méthode). Le plein texte PostgreSQL (ts_rank) est
approché par un score BM25 sur les mots non vides.

Compare : vecteurs seuls, mots-clés seuls, hybride. Embeddings locaux (hachage) ; Gemini en plus si une clé est
configurée. Indicateurs au niveau du document : hit@1, hit@3, MRR.

Usage : python IA/evaluation/evaluer_rag.py
"""

import math
import re
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np

from commun import (
    DONNEES,
    RAPPORTS,
    ecrire_json,
    executer_async,
    figure,
    lire_jsonl,
    tableau_md,
)

K_RRF = 60
CANDIDATS = 20


def corpus() -> list[dict]:
    from app.services import knowledge
    from scripts.seed_demo import KB, PRODUCTS

    docs = [{"titre": t, "contenu": c} for t, _, c in KB]
    for ref, nom, cat, kind, prix, _ in PRODUCTS:
        docs.append({"titre": f"Fiche produit : {nom}", "contenu": f"# {nom}\n\nRéférence : {ref}\nCatégorie : {cat}\nType : {kind}\n"
                                                                     f"Prix indicatif : {prix:,} Ar par unité\n\n{nom} — offre de démonstration ({cat.lower()}).".replace(",", " ")})
    morceaux = []
    for d in docs:
        for m in knowledge.chunk(knowledge.clean(d["contenu"]), d["titre"]):
            morceaux.append({"doc": d["titre"], "titre_section": m.heading, "texte": m.text})
    return morceaux


def jetons(texte: str) -> list[str]:
    from app.services.knowledge import STOPWORDS

    mots = re.findall(r"[a-zà-ÿ0-9]+", texte.lower())
    return [m[:6] for m in mots if len(m) > 2 and m not in STOPWORDS]  # racine grossière, proche du stemming français de PostgreSQL


class BM25:
    def __init__(self, docs: list[list[str]], k1: float = 1.4, b: float = 0.75):
        self.docs, self.k1, self.b = docs, k1, b
        self.avg = sum(len(d) for d in docs) / len(docs)
        self.df = Counter(t for d in docs for t in set(d))
        self.n = len(docs)

    def scores(self, requete: list[str]) -> np.ndarray:
        out = np.zeros(self.n)
        for i, d in enumerate(self.docs):
            tf = Counter(d)
            for t in requete:
                if t in tf:
                    idf = math.log(1 + (self.n - self.df[t] + 0.5) / (self.df[t] + 0.5))
                    out[i] += idf * tf[t] * (self.k1 + 1) / (tf[t] + self.k1 * (1 - self.b + self.b * len(d) / self.avg))
        return out


def classer_docs(ordre: list[int], morceaux: list[dict]) -> list[str]:
    vus = []
    for i in ordre:
        if morceaux[i]["doc"] not in vus:
            vus.append(morceaux[i]["doc"])
    return vus


def mesures(classements: list[list[str]], attendus: list[str]) -> dict:
    rangs = [(c.index(a) + 1) if a in c else None for c, a in zip(classements, attendus, strict=True)]
    return {"hit@1": round(sum(1 for r in rangs if r == 1) / len(rangs), 3), "hit@3": round(sum(1 for r in rangs if r and r <= 3) / len(rangs), 3),
            "mrr": round(sum(1 / r for r in rangs if r) / len(rangs), 3)}


async def vecteurs(textes: list[str], tache: str, local: bool) -> tuple[np.ndarray, str]:
    from app.ai import gateway

    v, modele = await gateway.embed(textes, tache, prefer_local=local)
    return np.array(v), modele


def evaluer(morceaux: list[dict], questions: list[dict], local: bool) -> dict:
    textes = [f"{m['doc']}\n{m['titre_section'] or ''}\n{m['texte']}" for m in morceaux]
    E, modele = executer_async(vecteurs(textes, "RETRIEVAL_DOCUMENT", local))
    Q, _ = executer_async(vecteurs([q["question"] for q in questions], "RETRIEVAL_QUERY", local))
    bm25 = BM25([jetons(f"{m['titre_section'] or ''} {m['texte']}") for m in morceaux])
    res = {"vecteurs seuls": [], "mots-clés seuls": [], "hybride (production)": []}
    for qi, q in enumerate(questions):
        sim = E @ Q[qi]
        ordre_v = list(np.argsort(-sim)[:CANDIDATS])
        s_txt = bm25.scores(jetons(q["question"]))
        ordre_t = [i for i in np.argsort(-s_txt)[:CANDIDATS] if s_txt[i] > 0]
        rrf: dict[int, float] = {}
        for rang, i in enumerate(ordre_v):
            rrf[i] = rrf.get(i, 0) + 1 / (K_RRF + rang + 1)
        for rang, i in enumerate(ordre_t):
            rrf[i] = rrf.get(i, 0) + 1 / (K_RRF + rang + 1)
        res["vecteurs seuls"].append(classer_docs(ordre_v, morceaux))
        res["mots-clés seuls"].append(classer_docs(ordre_t, morceaux))
        res["hybride (production)"].append(classer_docs(sorted(rrf, key=lambda i: -rrf[i]), morceaux))
    attendus = [q["document_attendu"] for q in questions]
    return {"modeleEmbedding": modele, **{nom: mesures(c, attendus) for nom, c in res.items()},
            "echecsHybride": [q["question"] for q, c in zip(questions, res["hybride (production)"], strict=True) if q["document_attendu"] not in c[:3]]}


def main() -> dict:
    from app.ai import gateway

    morceaux = corpus()
    questions = lire_jsonl(DONNEES / "annotations" / "rag_questions.jsonl")
    resultats = {"local": evaluer(morceaux, questions, local=True)}
    if gateway.is_available():
        resultats["gemini"] = evaluer(morceaux, questions, local=False)
    lignes = []
    for r in resultats.values():
        for methode in ("vecteurs seuls", "mots-clés seuls", "hybride (production)"):
            lignes.append([r["modeleEmbedding"], methode, r[methode]["hit@1"], r[methode]["hit@3"], r[methode]["mrr"]])
    fig, ax, enr = figure("rag_methodes")
    r = resultats["local"]
    noms = ["vecteurs seuls", "mots-clés seuls", "hybride (production)"]
    x = np.arange(3)
    ax.bar(x - 0.2, [r[n]["hit@1"] for n in noms], 0.4, color="0.7", label="hit@1")
    ax.bar(x + 0.2, [r[n]["hit@3"] for n in noms], 0.4, color="0.25", label="hit@3")
    ax.set_xticks(x, noms)
    ax.set(ylim=(0, 1.05), ylabel="Part des questions", title=f"Recherche RAG ({len(questions)} questions, {r['modeleEmbedding']})")
    ax.legend()
    enr()
    sortie = {"questions": len(questions), "morceaux": len(morceaux), "resultats": resultats}
    ecrire_json(RAPPORTS / "rag.json", sortie)
    (RAPPORTS / "rag.md").write_text(
        f"# Évaluation de la recherche RAG\n\n{len(questions)} questions annotées, {len(morceaux)} morceaux issus de 26 documents.\n\n"
        + tableau_md(["Embeddings", "Méthode", "hit@1", "hit@3", "MRR"], lignes)
        + ("\n\nGemini non évalué : aucune clé configurée. Avec de vrais embeddings, la part « vecteurs » devrait nettement progresser.\n"
           if "gemini" not in resultats else "")
        + "\n\n## Questions où l'hybride échoue (hors des 3 premiers)\n\n" + "\n".join(f"- {q}" for q in resultats["local"]["echecsHybride"])
        + "\n\n![Méthodes](figures/rag_methodes.png)\n", encoding="utf-8")
    for ligne in lignes:
        print(f"{ligne[0]:<16} {ligne[1]:<22} hit@1 {ligne[2]:.2f}  hit@3 {ligne[3]:.2f}  MRR {ligne[4]:.2f}")
    return sortie


if __name__ == "__main__":
    main()
