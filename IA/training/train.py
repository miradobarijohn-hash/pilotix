"""Entraînement, évaluation et enregistrement des modèles de scoring Pilotix.

Usage (depuis le dossier backend, avec l'environnement de l'API) :
    python ../IA/training/train.py --rows 3000 --out ../IA/model_cards        # évaluation seule
    python ../IA/training/train.py --register --activate-best                   # + enregistrement en base

Chaque modèle est aussi exporté dans IA/models/ (fichier joblib + entrée du manifeste avec empreinte SHA-256).

Les données sont synthétiques (graine fixe) tant que l'entreprise n'a pas assez d'issues réelles :
les résultats démontrent la chaîne de traitement, pas la performance en conditions réelles."""

import argparse
import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.ai import training
from commun import empreinte, enregistrer_modele

FICHIERS = {"régression logistique": "scoring_regression_logistique.joblib", "forêt aléatoire": "scoring_foret_aleatoire.joblib",
            "gradient boosting": "scoring_gradient_boosting.joblib"}


async def register(trained, activate_best: bool) -> None:
    from app.db.session import SessionLocal
    from app.services import lab

    best = max(trained, key=lambda t: t.metrics["auc"])
    async with SessionLocal() as db:
        for t in trained:
            await lab.register(db, t, activate=activate_best and t is best, actor_label="IA/training/train.py")
        await db.commit()


def exporter(trained, source: Path | None, lignes: int) -> None:
    """Écrit les modèles dans IA/models : c'est exactement l'octet près ce que le laboratoire enregistre en base."""
    meilleur = max(trained, key=lambda t: t.metrics["auc"])
    for t in trained:
        m = t.metrics
        chemin = enregistrer_modele(FICHIERS[t.kind], t.payload, {
            "brique": "scoring", "version": t.name, "type": t.kind, "meilleur": t is meilleur,
            "contenu": "dict joblib : pipeline (préparation + modèle), calibrator (isotonique), ci_bins, features, "
                       "reference_probs (rang centile), reference_row",
            "entree": "DataFrame avec les colonnes de app.ai.features.FEATURES", "sortie": "probabilité de réponse positive",
            "donnees": {"fichier": source.name if source else "généré à la volée (graine 42)", "lignes": lignes,
                        "sha256": empreinte(source) if source else None, "synthetiques": True,
                        "decoupage": "temporel : 64 % entraînement, 11 % calibration, 25 % test"},
            "metriquesTest": {"auc": m["auc"], "prAuc": m["prAuc"], "brier": m["brierScore"], "f1": m["f1"], "seuil": m["threshold"]},
            "validationCroisee": t.cv, "ficheModele": f"model_cards/scoring_{t.kind.replace(' ', '_')}.md",
            "utilisation": "commun.charger_modele(fichier) puis app.ai.ml.predict(LoadedModel(nom, sha, bundle), lignes)",
        })
        print(f"exporté : {chemin.relative_to(Path(__file__).resolve().parents[2])} ({len(t.payload) // 1024} Ko)")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--donnees", default=str(Path(__file__).resolve().parents[1] / "data" / "datasets" / "prospects_synthetiques.csv"),
                        help="CSV d'entraînement (par défaut le jeu versionné ; s'il est absent, génération à la volée)")
    parser.add_argument("--rows", type=int, default=3000)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--out", default=str(Path(__file__).resolve().parents[1] / "model_cards"))
    parser.add_argument("--sans-export", action="store_true", help="ne pas écrire les fichiers joblib dans IA/models")
    parser.add_argument("--register", action="store_true")
    parser.add_argument("--activate-best", action="store_true")
    args = parser.parse_args()

    import pandas as pd

    source = Path(args.donnees)
    df = pd.read_csv(source, parse_dates=["created_at"]) if source.exists() else training.generate_synthetic(args.rows, args.seed)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    # Les hyperparamètres retenus par optimiser_hyperparametres.py sont appliqués automatiquement.
    trained = training.train_all(df)
    summary = []
    for t in trained:
        (out / f"scoring_{t.kind.replace(' ', '_')}.md").write_text(t.card_md, encoding="utf-8")
        summary.append({"name": t.name, "type": t.kind, **{k: t.metrics[k] for k in ("auc", "prAuc", "f1", "brierScore")},
                        "cv": t.cv, "baselines": t.metrics["baselines"], "fairnessAlert": t.fairness["alert"]})
    (out / "evaluation_summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    if not args.sans_export:
        exporter(trained, source if source.exists() else None, len(df))
    for s in summary:
        print(f"{s['name']:<22} AUC {s['auc']:.3f}  PR-AUC {s['prAuc']:.3f}  Brier {s['brierScore']:.3f}  CV {s['cv']['mean']:.3f}±{s['cv']['std']:.3f}")
    print("Références :", summary[0]["baselines"])
    if args.register:
        asyncio.run(register(trained, args.activate_best))
        print("Modèles enregistrés.")


if __name__ == "__main__":
    main()
