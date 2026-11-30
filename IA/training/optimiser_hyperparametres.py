"""Réglage des hyperparamètres des modèles de scoring, sans toucher au jeu de test.

- Partie entraînement uniquement (75 % les plus anciens), validation croisée TEMPORELLE (TimeSeriesSplit) :
  chaque pli valide sur une période postérieure à son entraînement, comme en production.
- Recherche aléatoire (RandomizedSearchCV) pour la forêt et le gradient boosting, grille pour la régression logistique.
- Les paramètres ne sont « retenus » que s'ils améliorent l'AUC de validation d'au moins 0,005 ;
  ils sont alors écrits dans backend/app/ai/assets/scoring_hyperparametres.json et appliqués par l'entraînement.
- L'AUC sur le test temporel est rapportée pour information (elle ne sert pas au choix).

Usage : python IA/training/optimiser_hyperparametres.py [--iterations 15]
"""

import argparse
import sys
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pandas as pd
from scipy.stats import loguniform, randint, uniform
from sklearn.model_selection import (
    GridSearchCV,
    RandomizedSearchCV,
    TimeSeriesSplit,
    cross_val_score,
)

from commun import ASSETS_BACKEND, GRAINE, JEUX, RAPPORTS, ecrire_json, tableau_md

ESPACES = {
    "régression logistique": ("grille", {"C": [0.05, 0.1, 0.3, 0.5, 1.0, 3.0]}),
    "forêt aléatoire": ("aléatoire", {"n_estimators": randint(100, 400), "max_depth": randint(4, 14), "min_samples_leaf": randint(3, 40),
                                      "max_features": uniform(0.2, 0.6)}),
    "gradient boosting": ("aléatoire", {"learning_rate": loguniform(0.02, 0.2), "max_depth": randint(2, 6), "max_iter": randint(80, 400),
                                        "l2_regularization": loguniform(0.01, 10), "min_samples_leaf": randint(10, 80)}),
}
GAIN_MINIMAL = 0.005


def main(iterations: int = 15) -> dict:
    from app.ai import features as feat
    from app.ai import training

    df = pd.read_csv(JEUX / "prospects_synthetiques.csv", parse_dates=["created_at"]).sort_values("created_at").reset_index(drop=True)
    fin_train = int(len(df) * 0.75)
    X, y = df.iloc[:fin_train][feat.FEATURES], df.iloc[:fin_train]["label"].values
    cv = TimeSeriesSplit(n_splits=5)
    resultat = {"date": datetime.now(UTC).isoformat(), "validation": "TimeSeriesSplit(5) sur les 75 % les plus anciens", "modeles": {}}
    lignes = []
    for kind, (mode, espace) in ESPACES.items():
        base = training.make_pipeline(kind, params={})
        auc_defaut = cross_val_score(base, X, y, cv=cv, scoring="roc_auc").mean()
        grille = {f"clf__{k}": v for k, v in espace.items()}
        recherche = (GridSearchCV(base, grille, cv=cv, scoring="roc_auc", n_jobs=1) if mode == "grille" else
                     RandomizedSearchCV(base, grille, n_iter=iterations, cv=cv, scoring="roc_auc", random_state=GRAINE, n_jobs=1))
        recherche.fit(X, y)
        params = {k.replace("clf__", ""): (round(float(v), 5) if isinstance(v, float) else int(v)) for k, v in recherche.best_params_.items()}
        retenu = recherche.best_score_ - auc_defaut >= GAIN_MINIMAL
        resultat["modeles"][kind] = {"parametres": params, "aucValidationDefaut": round(float(auc_defaut), 4),
                                     "aucValidationRegle": round(float(recherche.best_score_), 4), "retenu": bool(retenu)}
        lignes.append([kind, round(float(auc_defaut), 4), round(float(recherche.best_score_), 4), "oui" if retenu else "non", str(params)])
        print(f"{kind:<22} validation : défaut {auc_defaut:.4f} → réglé {recherche.best_score_:.4f}  retenu={retenu}")
    ecrire_json(ASSETS_BACKEND / "scoring_hyperparametres.json", resultat)
    # Effet sur le test temporel (information seulement, ne sert pas au choix)
    for kind in ESPACES:
        defaut = training.train_one(kind, df, "defaut", params={}).metrics["auc"]
        regle = training.train_one(kind, df, "regle").metrics["auc"]  # paramètres retenus (ou défaut si non retenus)
        resultat["modeles"][kind].update({"aucTestDefaut": defaut, "aucTestApresReglage": regle})
        for ligne in lignes:
            if ligne[0] == kind:
                ligne += [defaut, regle]
    ecrire_json(ASSETS_BACKEND / "scoring_hyperparametres.json", resultat)
    (RAPPORTS / "optimisation_hyperparametres.md").write_text(
        "# Réglage des hyperparamètres du scoring\n\n"
        f"Validation : {resultat['validation']}. Paramètres retenus seulement si le gain de validation atteint {GAIN_MINIMAL}.\n\n"
        + tableau_md(["Modèle", "AUC validation (défaut)", "AUC validation (réglé)", "Retenu", "Paramètres", "AUC test (défaut)", "AUC test (appliqué)"], lignes)
        + "\n\nL'AUC de test n'a pas servi au choix : elle mesure l'effet réel sur la période la plus récente.\n", encoding="utf-8")
    return resultat


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--iterations", type=int, default=15)
    main(parser.parse_args().iterations)
