"""Démonstration : recharger les modèles exportés dans IA/models et faire des prédictions.

Chaque fichier est vérifié (empreinte SHA-256 du manifeste, version de scikit-learn) avant d'être chargé,
puis utilisé avec le code de production (app.ai.ml.predict pour le scoring : score en rang centile,
probabilité calibrée, intervalle et contributions expliquées).

Usage (depuis la racine du projet) :
    python IA/models/utiliser_modeles.py
    python IA/models/utiliser_modeles.py --texte "Merci de me retirer de votre liste"
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "evaluation"))

import numpy as np
import pandas as pd

from commun import JEUX, charger_modele, lire_manifeste

EXEMPLES = [
    "Bonjour, votre proposition m'intéresse, pouvez-vous m'appeler jeudi ?",
    "C'est trop cher pour nous en ce moment.",
    "Revenez vers moi au trimestre prochain, nous bouclons le budget.",
    "Je ne m'occupe pas de ce sujet, voyez plutôt avec notre DAF.",
    "Merci de ne plus m'envoyer de messages.",
    "Je suis en congé jusqu'au 3 décembre, réponse à mon retour.",
]


def scoring(n: int) -> None:
    from app.ai import features as feat
    from app.ai.ml import LoadedModel, predict

    manifeste = lire_manifeste()["modeles"]
    fichier = next(f for f, m in manifeste.items() if m.get("brique") == "scoring" and m.get("meilleur"))
    m = manifeste[fichier]
    modele = LoadedModel(m["version"], m["sha256"], charger_modele(fichier))
    print(f"\n== Scoring : {fichier} ({m['type']}, AUC test {m['metriquesTest']['auc']}) ==")
    df = pd.read_csv(JEUX / "prospects_synthetiques.csv", parse_dates=["created_at"]).sort_values("created_at").tail(n)
    lignes = df[feat.FEATURES].to_dict("records")
    for (_, prospect), res in zip(df.iterrows(), predict(modele, lignes), strict=True):
        top = ", ".join(f"{c['label']} {c['impact']:+.1f}" for c in res["contributions"][:2])
        print(f"{prospect['sector']:<14} {prospect['city']:<12} score {res['value']:>3}/100  proba {res['probability']:.2f} "
              f"[{res['ciLow']:.2f}–{res['ciHigh']:.2f}]  issue réelle {int(prospect['label'])}  | {top}")


def classification(textes: list[str]) -> None:
    from app.ai.classify import classify_local

    modele = charger_modele("classifieur_reponses.joblib")
    pipe = modele["pipeline"]
    print(f"\n== Classification des réponses : {modele['version']} ==")
    probas = pipe.predict_proba(textes)
    for texte, p in zip(textes, probas, strict=True):
        i = int(np.argmax(p))
        final = classify_local(texte)  # avec les garde-fous de production
        print(f"{pipe.classes_[i]:<18} {p[i]:.2f}  (production : {final.label}, {final.probabilities[final.label]:.2f})  « {texte} »")


def segmentation(n: int) -> None:
    from app.ai import segmentation as seg
    from evaluer_segmentation import comptes

    modele = charger_modele("segmentation_reference.joblib")
    df = pd.read_csv(JEUX / "prospects_synthetiques.csv").tail(n)
    X = np.array([[seg.FEATURES[f][1](a) for f in modele["features"]] for a in comptes(df)], dtype=float)
    print(f"\n== Segmentation de référence : {len(modele['traits'])} segments ==")
    for (_, prospect), s in zip(df.iterrows(), modele["pipeline"].predict(X), strict=True):
        print(f"{prospect['sector']:<14} → segment {s} ({modele['traits'][int(s)]})")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--texte", action="append", help="réponse à classer (option répétable)")
    parser.add_argument("-n", type=int, default=5, help="nombre de prospects récents à scorer")
    args = parser.parse_args()
    scoring(args.n)
    classification(args.texte or EXEMPLES)
    segmentation(args.n)


if __name__ == "__main__":
    main()
