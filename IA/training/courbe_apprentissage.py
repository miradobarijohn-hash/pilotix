"""Courbe d'apprentissage : combien d'issues réelles faut-il pour que le modèle ML batte le scoring par règles ?

Pour chaque taille d'entraînement (tirée parmi les prospects les plus anciens) et 5 tirages, on entraîne le
modèle et on mesure l'AUC sur le même test temporel (les 25 % les plus récents). Le scoring par règles sert
de référence (il ne s'entraîne pas). Sert d'argument pour le mémoire : « réentraîner dès que l'on dispose
de N issues réelles ».

Usage : python IA/training/courbe_apprentissage.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score

from commun import JEUX, RAPPORTS, ecrire_json, figure, tableau_md

TAILLES = [100, 200, 400, 800, 1600, 2250]
TIRAGES = 5
MODELES = ["régression logistique", "gradient boosting"]


def main() -> dict:
    from app.ai import features as feat
    from app.ai import training

    df = pd.read_csv(JEUX / "prospects_synthetiques.csv", parse_dates=["created_at"]).sort_values("created_at").reset_index(drop=True)
    fin = int(len(df) * 0.75)
    train, test = df.iloc[:fin], df.iloc[fin:]
    regles = float(roc_auc_score(test["label"], test["rules_score"]))
    resultats = {m: [] for m in MODELES}
    for m in MODELES:
        for n in TAILLES:
            aucs = []
            for t in range(TIRAGES):
                echantillon = train.sample(n=min(n, len(train)), random_state=100 + t)
                if echantillon["label"].nunique() < 2:
                    continue
                pipe = training.make_pipeline(m).fit(echantillon[feat.FEATURES], echantillon["label"])
                aucs.append(roc_auc_score(test["label"], pipe.predict_proba(test[feat.FEATURES])[:, 1]))
            resultats[m].append({"taille": n, "positifs": int(round(n * train["label"].mean())), "auc": round(float(np.mean(aucs)), 4),
                                 "ecartType": round(float(np.std(aucs)), 4)})
            print(f"{m:<22} n={n:<5} AUC {np.mean(aucs):.3f} ± {np.std(aucs):.3f}")

    fig, ax, enregistrer = figure("courbe_apprentissage")
    styles = {"régression logistique": "-o", "gradient boosting": "--s"}
    for m in MODELES:
        xs = [r["taille"] for r in resultats[m]]
        ys = np.array([r["auc"] for r in resultats[m]])
        es = np.array([r["ecartType"] for r in resultats[m]])
        ax.plot(xs, ys, styles[m], color="black", label=m)
        ax.fill_between(xs, ys - es, ys + es, color="0.85")
    ax.axhline(regles, color="0.4", linestyle=":", label=f"règles ({regles:.3f})")
    ax.axhline(0.5, color="0.7", linestyle=":", label="hasard")
    ax.set_xscale("log")
    ax.set_xlabel("Prospects avec issue connue (entraînement)")
    ax.set_ylabel("AUC sur le test temporel")
    ax.set_title("Courbe d'apprentissage du scoring")
    ax.legend()
    chemin = enregistrer()

    seuils = {}
    for m in MODELES:
        depasse = next((r for r in resultats[m] if r["auc"] - r["ecartType"] > regles), None)
        seuils[m] = depasse["taille"] if depasse else None
    conclusion = {m: (f"bat les règles de façon stable à partir d'environ {seuils[m]} issues ({round(seuils[m] * train['label'].mean())} réponses positives)"
                      if seuils[m] else "ne bat pas les règles de façon stable sur ces tailles") for m in MODELES}
    sortie = {"aucRegles": round(regles, 4), "resultats": resultats, "seuils": seuils, "conclusion": conclusion, "figure": str(chemin)}
    ecrire_json(RAPPORTS / "courbe_apprentissage.json", sortie)
    lignes = [[m, r["taille"], r["positifs"], r["auc"], r["ecartType"]] for m in MODELES for r in resultats[m]]
    (RAPPORTS / "courbe_apprentissage.md").write_text(
        "# Courbe d'apprentissage du scoring\n\n"
        f"Test temporel fixe ({len(test)} prospects les plus récents) ; {TIRAGES} tirages par taille. AUC du scoring par règles : {regles:.3f}.\n\n"
        + tableau_md(["Modèle", "Taille d'entraînement", "Réponses positives (≈)", "AUC moyenne", "Écart-type"], lignes)
        + "\n\n## Conclusion\n\n" + "\n".join(f"- **{m}** : {c}." for m, c in conclusion.items())
        + "\n\n![Courbe d'apprentissage](figures/courbe_apprentissage.png)\n", encoding="utf-8")
    for m, c in conclusion.items():
        print(f"→ {m} : {c}")
    return sortie


if __name__ == "__main__":
    main()
