"""Segmentation des prospects : standardisation, k-means (k de 3 à 8), courbe du coude, silhouette,
projection ACP en 2D. Le LLM ne fait que proposer un nom lisible à partir des traits dominants."""

import math

import numpy as np
from pydantic import BaseModel
from sklearn.cluster import KMeans
from sklearn.decomposition import PCA
from sklearn.metrics import silhouette_score
from sklearn.preprocessing import StandardScaler

from app.ai import gateway

FEATURES = {
    "log_employees": ("Effectif", lambda a: math.log1p(a.employees or 0)),
    "log_budget": ("Budget", lambda a: math.log1p((a.estimated_budget or 0) / 1e6)),
    "engagement": ("Engagement", lambda a: a.engagement or 0),
    "need_intensity": ("Intensité du besoin", lambda a: a.need_intensity or 0),
    "urgency": ("Urgence", lambda a: a.urgency or 0),
    "data_quality": ("Qualité des données", lambda a: a.data_quality or 0),
    "score": ("Score", lambda a: a.score_value or 0),
}
DEFAULT_FEATURES = list(FEATURES)


class _Name(BaseModel):
    name: str
    message_angle: str


def run(accounts: list, features: list[str], k: int | None) -> dict:
    features = [f for f in features if f in FEATURES] or DEFAULT_FEATURES
    X = np.array([[FEATURES[f][1](a) for f in features] for a in accounts], dtype=float)
    if len(X) < 10:
        raise ValueError("Au moins 10 prospects sont nécessaires pour segmenter.")
    scaler = StandardScaler()
    Z = scaler.fit_transform(X)
    elbow, sil = [], {}
    for kk in range(2, min(8, len(X) - 1) + 1):
        km = KMeans(n_clusters=kk, n_init=10, random_state=42).fit(Z)
        elbow.append({"k": kk, "inertia": round(float(km.inertia_), 2)})
        if kk >= 3:
            sample = min(len(Z), 2000)
            sil[kk] = float(silhouette_score(Z, km.labels_, sample_size=sample, random_state=42))
    chosen = k or max(sil, key=sil.get)
    km = KMeans(n_clusters=chosen, n_init=10, random_state=42).fit(Z)
    coords = PCA(n_components=2, random_state=42).fit_transform(Z)
    clusters = []
    for label in range(chosen):
        mask = km.labels_ == label
        centroid = {f: round(float(X[mask, i].mean()), 2) for i, f in enumerate(features)}
        z_mean = Z[mask].mean(axis=0)
        order = np.argsort(-np.abs(z_mean))[:3]
        traits = [f"{FEATURES[features[i]][0]} {'élevé(e)' if z_mean[i] > 0 else 'faible'}" for i in order if abs(z_mean[i]) > 0.3]
        clusters.append({"label": label, "size": int(mask.sum()), "centroid": centroid, "traits": traits or ["profil moyen"],
                         "members": [accounts[i] for i in np.where(mask)[0]]})
    return {"k": chosen, "features": features, "silhouette": round(sil.get(chosen, float(silhouette_score(Z, km.labels_))), 3),
            "silhouettes": {str(kk): round(v, 3) for kk, v in sil.items()}, "elbow": elbow, "clusters": clusters,
            "points": [{"accountId": str(accounts[i].id), "x": round(float(coords[i, 0]), 3), "y": round(float(coords[i, 1]), 3),
                        "segment": int(km.labels_[i])} for i in range(min(len(accounts), 2000))]}


def dominant(values: list[str | None]) -> str | None:
    vals = [v for v in values if v]
    return max(set(vals), key=vals.count) if vals else None


async def name_cluster(cluster: dict, user_id=None) -> tuple[str, str]:
    sector = dominant([a.sector for a in cluster["members"]])
    city = dominant([a.city for a in cluster["members"]])
    fallback = (" · ".join(cluster["traits"][:2]) + (f" — {sector}" if sector else ""),
                "Partir du besoin principal du segment et proposer un échange court.")
    try:
        res = await gateway.complete(
            "segment_naming", f"Traits : {', '.join(cluster['traits'])}\nSecteur dominant : {sector}\nVille dominante : {city}\n"
                              f"Profil moyen : {cluster['centroid']}", schema=_Name, fast=True, temperature=0.2, user_id=user_id,
            prompt_version="segments-v1", use_cache=True,
            system="Propose un nom court (5 mots maximum, en français) pour ce segment de prospects B2B et un angle de message recommandé en une phrase. N'invente rien au-delà des traits fournis.")
        return res.data.name[:120], res.data.message_angle
    except gateway.LlmUnavailable:
        return fallback
