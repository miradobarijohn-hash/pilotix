"""Évaluation de la segmentation (app/ai/segmentation.py) : nombre de segments et stabilité.

- Silhouette et inertie pour k = 2 à 8 (le produit propose le k de meilleure silhouette entre 3 et 8).
- Stabilité : 10 rééchantillonnages (bootstrap) ; on compare les segments obtenus sur les prospects communs avec
  l'indice de Rand ajusté (ARI : 1 = segments identiques, 0 = hasard). Des segments instables ne doivent pas être
  présentés comme des « types de clients ».
- Taux de réponse par segment sur les données synthétiques : les segments séparent-ils les comportements ?

Usage : python IA/evaluation/evaluer_segmentation.py
"""

import math
import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.metrics import adjusted_rand_score, silhouette_score
from sklearn.preprocessing import StandardScaler

from commun import GRAINE, JEUX, RAPPORTS, ecrire_json, enregistrer_modele, figure, tableau_md


def comptes(df: pd.DataFrame) -> list:
    return [SimpleNamespace(id=i, employees=int(math.expm1(r.log_employees)), estimated_budget=int(math.expm1(r.log_budget) * 1e6),
                            engagement=r.engagement, need_intensity=r.need_intensity, urgency=r.urgency, data_quality=r.data_quality,
                            score_value=r.rules_score, sector=r.sector, city=r.city) for i, r in enumerate(df.itertuples())]


def exporter_reference(accts: list, res: dict, traits: dict, sortie: dict) -> None:
    """Exporte la segmentation de référence (standardisation + k-means, mêmes réglages que le produit).

    En production la segmentation est recalculée à chaque demande sur les prospects de l'organisation : ce fichier
    sert aux notebooks et à la démonstration (affecter un nouveau prospect à un segment des données synthétiques)."""
    import io

    import joblib
    from sklearn.decomposition import PCA
    from sklearn.pipeline import Pipeline

    from app.ai import segmentation

    X = np.array([[segmentation.FEATURES[f][1](a) for f in res["features"]] for a in accts], dtype=float)
    modele = Pipeline([("standardisation", StandardScaler()), ("kmeans", KMeans(n_clusters=res["k"], n_init=10, random_state=42))]).fit(X)
    pca = PCA(n_components=2, random_state=42).fit(modele.named_steps["standardisation"].transform(X))
    buffer = io.BytesIO()
    joblib.dump({"pipeline": modele, "pca": pca, "features": res["features"], "traits": {int(k): v for k, v in traits.items()}}, buffer, compress=3)
    enregistrer_modele("segmentation_reference.joblib", buffer.getvalue(), {
        "brique": "segmentation", "version": f"kmeans-k{res['k']}", "type": "standardisation + k-means (+ ACP pour l'affichage)",
        "contenu": "dict joblib : pipeline, pca, features, traits", "entree": f"valeurs numériques des variables {res['features']}",
        "sortie": "numéro de segment", "donnees": {"fichier": "prospects_synthetiques.csv (échantillon de 1 500)", "synthetiques": True},
        "metriquesTest": {"silhouette": sortie["silhouette"].get(res["k"]), "stabiliteARI": sortie["stabiliteARI"].get(res["k"])},
        "remarque": "Référence uniquement : le produit recalcule les segments sur les prospects réels de chaque organisation.",
        "utilisation": "commun.charger_modele(fichier)['pipeline'].predict(X)",
    })


def main() -> dict:
    from app.ai import segmentation

    df = pd.read_csv(JEUX / "prospects_synthetiques.csv").sample(1500, random_state=GRAINE).reset_index(drop=True)
    accts = comptes(df)
    res = segmentation.run(accts, segmentation.DEFAULT_FEATURES, None)
    X = StandardScaler().fit_transform(np.array([[segmentation.FEATURES[f][1](a) for f in res["features"]] for a in accts]))
    stab = {}
    rng = np.random.default_rng(GRAINE)
    for k in range(3, 9):
        ref = KMeans(k, n_init=10, random_state=0).fit_predict(X)
        aris = []
        for b in range(10):
            idx = rng.choice(len(X), len(X), replace=True)
            lab = KMeans(k, n_init=10, random_state=b + 1).fit(X[idx]).predict(X)
            aris.append(adjusted_rand_score(ref, lab))
        stab[k] = round(float(np.mean(aris)), 3)
    sil = {k: round(float(silhouette_score(X, KMeans(k, n_init=10, random_state=GRAINE).fit_predict(X), sample_size=1500, random_state=0)), 3) for k in range(2, 9)}
    labels = {a.id: c["label"] for c in res["clusters"] for a in c["members"]}
    df["segment"] = [labels[i] for i in range(len(df))]
    taux = df.groupby("segment")["label"].agg(["mean", "size"]).reset_index()
    traits = {c["label"]: ", ".join(c["traits"]) for c in res["clusters"]}
    fig, ax, enr = figure("segmentation_k")
    ax2 = ax.twinx()
    ax.plot([e["k"] for e in res["elbow"]], [e["inertia"] for e in res["elbow"]], "-o", color="black", label="inertie (coude)")
    ax2.plot(list(sil), list(sil.values()), "--s", color="0.5", label="silhouette")
    ax.set(xlabel="Nombre de segments k", ylabel="Inertie", title="Choix du nombre de segments")
    ax2.set_ylabel("Silhouette")
    ax.legend(loc="upper right")
    ax2.legend(loc="center right")
    enr()
    sortie = {"kChoisi": res["k"], "silhouette": sil, "stabiliteARI": stab, "tauxReponseParSegment":
              [{"segment": int(r.segment), "traits": traits[r.segment], "taille": int(r.size), "tauxReponse": round(float(r.mean), 3)} for r in taux.itertuples()]}
    ecrire_json(RAPPORTS / "segmentation.json", sortie)
    exporter_reference(accts, res, traits, sortie)
    (RAPPORTS / "segmentation.md").write_text(
        f"# Évaluation de la segmentation\n\n1 500 prospects synthétiques, variables : {', '.join(res['features'])}.\n\n"
        + tableau_md(["k", "Silhouette", "Stabilité (ARI moyen, 10 bootstraps)"], [[k, sil.get(k), stab.get(k)] for k in range(2, 9)])
        + f"\n\nk proposé par le produit (meilleure silhouette entre 3 et 8) : **{res['k']}**.\n\n"
        + "Une silhouette inférieure à 0,25 indique des segments peu séparés : sur ces données, les prospects forment un continuum "
          "plutôt que des groupes nets. Les segments restent utiles pour adapter le message, mais ne doivent pas être présentés "
          "comme des « types » naturels.\n\n## Taux de réponse par segment (k proposé)\n\n"
        + tableau_md(["Segment", "Traits dominants", "Taille", "Taux de réponse"], [[s["segment"], s["traits"], s["taille"], s["tauxReponse"]] for s in sortie["tauxReponseParSegment"]])
        + "\n\n![Choix de k](figures/segmentation_k.png)\n", encoding="utf-8")
    print("k choisi", res["k"], "| silhouette", sil, "| stabilité", stab)
    print("taux de réponse par segment :", [(s["segment"], s["tauxReponse"]) for s in sortie["tauxReponseParSegment"]])
    return sortie


if __name__ == "__main__":
    main()
