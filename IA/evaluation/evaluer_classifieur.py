"""Évaluation de la classification des réponses : règles, modèle local, LLM (si une clé est configurée).

Jeu : IA/data/annotations/reponses_test_manuelles.jsonl (140 réponses écrites à la main, 20 par classe).
Indicateurs : F1 macro, exactitude, kappa de Cohen, rappel « désinscription » (la pire erreur est d'en manquer une),
et désinscriptions automatiques à tort (confiance ≥ 0,8 sur une réponse qui n'en est pas une : doit valoir 0).

Usage : python IA/evaluation/evaluer_classifieur.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np
from sklearn.metrics import cohen_kappa_score, confusion_matrix, f1_score, recall_score

from commun import (
    DONNEES,
    RAPPORTS,
    ecrire_json,
    executer_async,
    figure,
    lire_jsonl,
    tableau_md,
)

SEUIL_AUTO = 0.8


def mesures(vrai, pred, probas_desinscription, labels) -> dict:
    fausses_auto = sum(1 for v, p, pr in zip(vrai, pred, probas_desinscription, strict=True)
                       if p == "désinscription" and v != "désinscription" and pr >= SEUIL_AUTO)
    return {"f1Macro": round(float(f1_score(vrai, pred, average="macro", labels=labels)), 4),
            "exactitude": round(float(np.mean(np.array(vrai) == np.array(pred))), 4),
            "kappa": round(float(cohen_kappa_score(vrai, pred)), 4),
            "rappelDesinscription": round(float(recall_score(vrai, pred, labels=["désinscription"], average="macro", zero_division=0)), 4),
            "desinscriptionsAutoATort": fausses_auto,
            "f1ParClasse": dict(zip(labels, [round(float(x), 3) for x in f1_score(vrai, pred, average=None, labels=labels)], strict=True))}


async def predire_llm(textes: list[str]):
    from app.ai import classify, gateway

    if not gateway.is_available():
        return None
    out = []
    for t in textes:
        r, methode, _ = await classify.classify_reply(t, names=[], sender=None)
        out.append((r.label, r.probabilities.get("désinscription", 0), methode))
    return out


def main() -> dict:
    from app.ai import classify

    test = lire_jsonl(DONNEES / "annotations" / "reponses_test_manuelles.jsonl")
    textes, vrai = [r["texte"] for r in test], [r["label"] for r in test]
    systemes = {}
    regles = [classify.classify_rules(t) for t in textes]
    systemes["Règles (expressions régulières)"] = ([r.label for r in regles], [r.probabilities["désinscription"] for r in regles])
    if classify.local_model() is None:
        raise SystemExit("Modèle local absent : lancez d'abord IA/training/entrainer_classifieur_reponses.py")
    local = [classify.classify_local(t) for t in textes]
    systemes["Modèle local + garde-fous (production sans LLM)"] = ([r.label for r in local], [r.probabilities["désinscription"] for r in local])
    llm = executer_async(predire_llm(textes))
    if llm:
        systemes["LLM (Gemini)"] = ([x[0] for x in llm], [x[1] for x in llm])
    resultats = {nom: mesures(vrai, p, pr, classify.LABELS) for nom, (p, pr) in systemes.items()}

    pred_local = systemes["Modèle local + garde-fous (production sans LLM)"][0]
    mat = confusion_matrix(vrai, pred_local, labels=classify.LABELS)
    fig, ax, enr = figure("classifieur_confusion")
    ax.imshow(mat, cmap="Greys")
    ax.set_xticks(range(7), classify.LABELS, rotation=45, ha="right")
    ax.set_yticks(range(7), classify.LABELS)
    for i in range(7):
        for j in range(7):
            ax.text(j, i, mat[i, j], ha="center", va="center", color="white" if mat[i, j] > mat.max() / 2 else "black", fontsize=8)
    ax.set(xlabel="Classe prédite", ylabel="Classe réelle", title="Matrice de confusion — modèle local")
    ax.grid(False)
    enr()
    erreurs = [{"texte": t, "attendu": v, "predit": p} for t, v, p in zip(textes, vrai, pred_local, strict=True) if v != p]
    ecrire_json(RAPPORTS / "classifieur.json", {"systemes": resultats, "erreursModeleLocal": erreurs, "taille": len(test)})
    lignes = [[nom, r["f1Macro"], r["exactitude"], r["kappa"], r["rappelDesinscription"], r["desinscriptionsAutoATort"]] for nom, r in resultats.items()]
    classes = [[lab] + [resultats[n]["f1ParClasse"][lab] for n in resultats] for lab in classify.LABELS]
    (RAPPORTS / "classifieur.md").write_text(
        f"# Évaluation de la classification des réponses\n\nJeu de test : {len(test)} réponses écrites à la main (20 par classe).\n\n"
        + tableau_md(["Système", "F1 macro", "Exactitude", "Kappa", "Rappel désinscription", "Désinscriptions auto à tort"], lignes)
        + "\n\n## F1 par classe\n\n" + tableau_md(["Classe", *resultats.keys()], classes)
        + ("\n\nLLM non évalué : aucune clé GEMINI_API_KEY configurée.\n" if not llm else "")
        + f"\n\n## Erreurs restantes du modèle local ({len(erreurs)})\n\n" + "\n".join(f"- [{e['attendu']} → {e['predit']}] {e['texte']}" for e in erreurs)
        + "\n\n![Matrice de confusion](figures/classifieur_confusion.png)\n", encoding="utf-8")
    for nom, r in resultats.items():
        print(f"{nom:<50} F1 {r['f1Macro']:.3f}  κ {r['kappa']:.3f}  rappel désinscription {r['rappelDesinscription']:.2f}  auto à tort {r['desinscriptionsAutoATort']}")
    return resultats


if __name__ == "__main__":
    main()
