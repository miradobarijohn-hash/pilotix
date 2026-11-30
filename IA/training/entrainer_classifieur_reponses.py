"""Entraîne le classifieur local des réponses de prospects (7 classes).

Pourquoi : sans LLM (quota épuisé, clé absente, panne), le backend se rabattait sur des expressions
régulières. Ce modèle léger (TF-IDF mots + caractères, régression logistique) s'intercale entre le LLM et
les règles : plus robuste aux fautes, aux phrases sans accents et aux formulations imprévues.

- Entraînement : IA/data/datasets/reponses_entrainement.csv (généré, ~1 300 phrases).
- Choix de la régularisation : validation croisée stratifiée à 5 plis (F1 macro).
- Test : IA/data/annotations/reponses_test_manuelles.jsonl (140 réponses écrites à la main, jamais vues).
- Sortie : backend/app/ai/assets/reply_classifier.joblib + reply_classifier.json (empreinte SHA-256,
  métriques, version). Le backend vérifie l'empreinte avant de charger le fichier.

Usage : python IA/training/entrainer_classifieur_reponses.py
"""

import hashlib
import io
import sys
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import joblib
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import cohen_kappa_score, f1_score, recall_score
from sklearn.model_selection import GridSearchCV, StratifiedKFold
from sklearn.pipeline import FeatureUnion, Pipeline

from commun import (
    ASSETS_BACKEND,
    DONNEES,
    FICHES,
    GRAINE,
    JEUX,
    ecrire_json,
    enregistrer_modele,
    environnement,
    lire_jsonl,
)
from commun import (
    empreinte as empreinte_fichier,
)

VERSION = "reponses-tfidf-v1"


def construire_pipeline() -> Pipeline:
    # La normalisation vient du backend : le fichier joblib référence cette fonction, qui doit être importable en production.
    from app.ai.classify import normalize_reply as normaliser

    vecteurs = FeatureUnion([
        ("mots", TfidfVectorizer(preprocessor=normaliser, ngram_range=(1, 2), min_df=1, sublinear_tf=True)),
        ("caracteres", TfidfVectorizer(preprocessor=normaliser, analyzer="char_wb", ngram_range=(3, 5), min_df=2, sublinear_tf=True)),
    ])
    return Pipeline([("vecteurs", vecteurs), ("clf", LogisticRegression(max_iter=3000, class_weight="balanced"))])


def controle_fuite(train_textes, test_textes) -> list[str]:
    """Phrases de test retrouvées dans l'entraînement (après normalisation et retrait de la ponctuation)."""
    import re

    from app.ai.classify import normalize_reply

    def cle(t: str) -> str:
        return re.sub(r"[^a-z0-9 ]", "", normalize_reply(t)).strip()

    coeurs = " || ".join(cle(t) for t in train_textes)
    return [t for t in test_textes if len(cle(t)) > 12 and cle(t) in coeurs]


def evaluer(y_vrai, y_pred, labels) -> dict:
    return {
        "f1Macro": round(float(f1_score(y_vrai, y_pred, average="macro", labels=labels)), 4),
        "exactitude": round(float(np.mean(np.array(y_vrai) == np.array(y_pred))), 4),
        "kappa": round(float(cohen_kappa_score(y_vrai, y_pred)), 4),
        "rappelDesinscription": round(float(recall_score(y_vrai, y_pred, labels=["désinscription"], average="macro", zero_division=0)), 4),
        "f1ParClasse": {lab: round(float(v), 4) for lab, v in zip(labels, f1_score(y_vrai, y_pred, average=None, labels=labels), strict=True)},
    }


def main() -> dict:
    from app.ai.classify import LABELS, classify_rules

    train = pd.read_csv(JEUX / "reponses_entrainement.csv")
    test = pd.DataFrame(lire_jsonl(DONNEES / "annotations" / "reponses_test_manuelles.jsonl"))
    fuite = controle_fuite(train["texte"], test["texte"])
    if fuite:
        raise SystemExit(f"Fuite de données : {len(fuite)} phrase(s) du test présentes dans l'entraînement, ex. « {fuite[0]} ».")

    recherche = GridSearchCV(construire_pipeline(), {"clf__C": [0.5, 1, 2, 5, 10, 20]}, scoring="f1_macro",
                             cv=StratifiedKFold(5, shuffle=True, random_state=GRAINE), n_jobs=1)
    recherche.fit(train["texte"], train["label"])
    modele = recherche.best_estimator_

    pred_modele = modele.predict(test["texte"])
    pred_regles = [classify_rules(t).label for t in test["texte"]]
    res_modele = evaluer(test["label"], pred_modele, LABELS)
    res_regles = evaluer(test["label"], pred_regles, LABELS)

    buffer = io.BytesIO()
    joblib.dump({"pipeline": modele, "labels": list(modele.classes_), "version": VERSION}, buffer, compress=3)
    contenu = buffer.getvalue()
    empreinte = hashlib.sha256(contenu).hexdigest()
    (ASSETS_BACKEND / "reply_classifier.joblib").write_bytes(contenu)
    meta = {
        "version": VERSION, "entraineLe": datetime.now(UTC).isoformat(), "sha256": empreinte, "taille": len(contenu),
        "donneesEntrainement": f"{len(train)} réponses générées (reponses_entrainement.csv)",
        "donneesTest": f"{len(test)} réponses annotées à la main (reponses_test_manuelles.jsonl)",
        "controleFuite": "aucune phrase du test présente dans l'entraînement",
        "analyseErreurs": "Les gabarits ont été enrichis après une analyse d'erreurs sur ce jeu de test : le score est donc "
                          "optimiste ; une validation sur de vraies réponses (corrections de la boîte de réception) est nécessaire.",
        "regularisationC": recherche.best_params_["clf__C"], "f1MacroValidationCroisee": round(float(recherche.best_score_), 4),
        "test": {"modele": res_modele, "regles": res_regles},
        "environnement": environnement(),  # vérifié au chargement par app.ai.classify.local_model
    }
    ecrire_json(ASSETS_BACKEND / "reply_classifier.json", meta)
    # Copie de référence dans IA/models (même octets, même empreinte que le fichier utilisé en production).
    enregistrer_modele("classifieur_reponses.joblib", contenu, {
        "brique": "classification des réponses", "version": VERSION, "type": "TF-IDF (mots + caractères) + régression logistique",
        "contenu": "dict joblib : pipeline, labels, version", "entree": "texte brut de la réponse", "sortie": f"une des {len(LABELS)} classes",
        "copieDe": "backend/app/ai/assets/reply_classifier.joblib (fichier chargé par l'application)",
        "donnees": {"entrainement": meta["donneesEntrainement"], "test": meta["donneesTest"],
                    "sha256Entrainement": empreinte_fichier(JEUX / "reponses_entrainement.csv")},
        "metriquesTest": {k: res_modele[k] for k in ("f1Macro", "exactitude", "kappa", "rappelDesinscription")},
        "regularisationC": meta["regularisationC"], "ficheModele": "model_cards/classifieur_reponses.md",
        "dependance": "app.ai.classify.normalize_reply doit être importable (référencée par le pipeline)",
        "utilisation": "commun.charger_modele(fichier)['pipeline'].predict([texte])",
    })
    ecrire_fiche(meta)
    print(f"C retenu : {meta['regularisationC']} — F1 macro en validation croisée : {meta['f1MacroValidationCroisee']}")
    print(f"Test (140 réponses manuelles) : modèle F1 {res_modele['f1Macro']} / κ {res_modele['kappa']} / rappel désinscription "
          f"{res_modele['rappelDesinscription']}  —  règles F1 {res_regles['f1Macro']} / κ {res_regles['kappa']} / rappel désinscription "
          f"{res_regles['rappelDesinscription']}")
    return meta


def ecrire_fiche(meta: dict) -> None:
    m, r = meta["test"]["modele"], meta["test"]["regles"]
    lignes = "\n".join(f"| {lab} | {m['f1ParClasse'][lab]:.3f} | {r['f1ParClasse'][lab]:.3f} |" for lab in m["f1ParClasse"])
    (FICHES / "classifieur_reponses.md").write_text(f"""# Fiche modèle — classifieur local des réponses ({meta['version']})

## Usage prévu
Classer la réponse d'un prospect (intéressé, objection, pas maintenant, mauvaise personne, désinscription, absence, autre)
quand le LLM n'est pas disponible. Ordre en production : LLM → ce modèle → expressions régulières.
Garde-fou : si les règles détectent une désinscription explicite, elle l'emporte (manquer une désinscription est la pire erreur).

## Modèle
TF-IDF sur les mots (1-2 grammes) et les caractères (3-5 grammes), régression logistique équilibrée, C = {meta['regularisationC']}
(choisi par validation croisée à 5 plis, F1 macro {meta['f1MacroValidationCroisee']}). Taille : {meta['taille'] // 1024} Ko.

## Données
- Entraînement : {meta['donneesEntrainement']}.
- Test : {meta['donneesTest']}, formulations différentes des gabarits d'entraînement.

## Résultats sur le test
| Indicateur | Modèle | Règles |
|---|---|---|
| F1 macro | {m['f1Macro']} | {r['f1Macro']} |
| Exactitude | {m['exactitude']} | {r['exactitude']} |
| Kappa de Cohen | {m['kappa']} | {r['kappa']} |
| Rappel « désinscription » | {m['rappelDesinscription']} | {r['rappelDesinscription']} |

| Classe | F1 modèle | F1 règles |
|---|---|---|
{lignes}

## Limites
{meta['analyseErreurs']}
Contrôle de fuite : {meta['controleFuite']}.
Corpus d'entraînement généré : le modèle doit être réentraîné avec les corrections humaines de la boîte de réception
(exportables) dès qu'il y en a quelques centaines. Les probabilités ne sont pas calibrées : le seuil d'action automatique
sur la désinscription (0,8) s'applique avec le garde-fou par règles.
""", encoding="utf-8")


if __name__ == "__main__":
    main()
