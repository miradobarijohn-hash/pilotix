"""Tests rapides du dossier IA (moins d'une minute) : reproductibilité, absence de fuite, garde-fous, artefacts.

Usage : pytest IA/tests -q   (depuis la racine du projet)
"""

import hashlib
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "training"))

import pandas as pd  # noqa: E402

from commun import ASSETS_BACKEND, DONNEES, JEUX, MODELES, charger_modele, lire_jsonl, lire_manifeste  # noqa: E402


def test_generateur_reproductible():
    from app.ai import training

    a, b = training.generate_synthetic(200), training.generate_synthetic(200)
    assert a.drop(columns="created_at").equals(b.drop(columns="created_at"))
    assert 0.08 < a["label"].mean() < 0.3


def test_derive_change_la_distribution():
    from app.ai import training

    base, derive = training.generate_synthetic(800), training.generate_synthetic(800, seed=3, drift=1.0)
    assert derive["label"].mean() < base["label"].mean()


def test_aucune_fuite_entre_entrainement_et_test():
    from entrainer_classifieur_reponses import controle_fuite

    train = pd.read_csv(JEUX / "reponses_entrainement.csv")
    test = [r["texte"] for r in lire_jsonl(DONNEES / "annotations" / "reponses_test_manuelles.jsonl")]
    assert controle_fuite(train["texte"], test) == []


def test_artefact_classifieur_integre():
    meta = json.loads((ASSETS_BACKEND / "reply_classifier.json").read_text(encoding="utf-8"))
    assert hashlib.sha256((ASSETS_BACKEND / "reply_classifier.joblib").read_bytes()).hexdigest() == meta["sha256"]


def test_garde_fous_desinscription():
    from app.ai import classify

    # Formulations explicites, dont l'élision (« m'écrire », « m'envoyer ») longtemps manquée par la règle.
    for texte in ("Merci de ne plus me contacter.", "Merci de ne plus m'envoyer de messages.", "Merci de ne plus m'écrire.",
                  "Pouvez-vous me retirer de votre liste ?"):
        explicite = classify.classify_local(texte)
        assert explicite.label == "désinscription" and explicite.probabilities["désinscription"] >= 0.8, texte
    ambigu = classify.classify_local("Je souhaite en savoir plus sur votre contrat de maintenance.")
    assert not (ambigu.label == "désinscription" and ambigu.probabilities["désinscription"] >= 0.8)


def test_jeux_annotes_complets():
    rep = lire_jsonl(DONNEES / "annotations" / "reponses_test_manuelles.jsonl")
    assert len(rep) == 140 and len({r["label"] for r in rep}) == 7
    assert len(lire_jsonl(DONNEES / "annotations" / "rag_questions.jsonl")) >= 30
    assert len(lire_jsonl(DONNEES / "annotations" / "signaux_textes.jsonl")) >= 40
    assert len(lire_jsonl(DONNEES / "annotations" / "messages_cas_test.jsonl")) >= 30


def test_contributions_additives():
    from app.ai import features as feat
    from app.ai import ml, training

    df = training.generate_synthetic(500)
    t = training.train_one("régression logistique", df, "test", params={})
    res = ml.predict(ml.LoadedModel("t", "", t.bundle), df[feat.FEATURES].iloc[:5].to_dict("records"))
    for r in res:
        assert round(r["baseValue"] + sum(c["impact"] for c in r["contributions"])) == r["value"]


def test_modeles_exportes_rechargeables():
    """Chaque fichier de IA/models correspond au manifeste (empreinte) et produit des prédictions valides."""
    import numpy as np

    from app.ai import features as feat
    from app.ai.ml import LoadedModel, predict

    manifeste = lire_manifeste()["modeles"]
    attendus = {"classifieur_reponses.joblib", "segmentation_reference.joblib", "scoring_regression_logistique.joblib",
                "scoring_foret_aleatoire.joblib", "scoring_gradient_boosting.joblib"}
    assert attendus <= set(manifeste)
    assert sum(1 for m in manifeste.values() if m.get("meilleur")) == 1
    lignes = pd.read_csv(JEUX / "prospects_synthetiques.csv").head(20)
    for fichier, meta in manifeste.items():
        assert hashlib.sha256((MODELES / fichier).read_bytes()).hexdigest() == meta["sha256"], fichier
        modele = charger_modele(fichier)
        if meta["brique"] == "scoring":
            res = predict(LoadedModel(meta["version"], meta["sha256"], modele), lignes[feat.FEATURES].to_dict("records"))
            assert all(0 <= r["value"] <= 100 and r["ciLow"] <= r["probability"] <= r["ciHigh"] for r in res)
    copie = (MODELES / "classifieur_reponses.joblib").read_bytes()
    assert copie == (ASSETS_BACKEND / "reply_classifier.joblib").read_bytes(), "copie IA/models différente du fichier de production"
    seg = charger_modele("segmentation_reference.joblib")
    assert set(np.unique(seg["pipeline"].predict(np.random.default_rng(0).normal(size=(30, len(seg["features"])))))) <= set(seg["traits"])
