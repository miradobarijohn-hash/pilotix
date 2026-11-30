"""Exécution du modèle de scoring ML actif.

Le fichier du modèle (joblib) peut exécuter du code au chargement : on vérifie son empreinte
SHA-256, enregistrée à l'entraînement, avant de le désérialiser. Seuls nos propres artefacts
sont acceptés.
"""

import hashlib
import io
import logging
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from app.ai.features import CATEGORICAL, FEATURES, LABELS, NUMERIC
from app.core.config import settings

log = logging.getLogger("pilotix.ml")


@dataclass
class LoadedModel:
    name: str
    sha256: str
    bundle: dict  # {"pipeline", "type", "ci_bins", "explainer"(optionnel)}


_cache: dict[str, LoadedModel] = {}


class ModelIntegrityError(Exception):
    pass


def load_bytes(name: str, data: bytes, expected_sha: str) -> LoadedModel:
    if name in _cache and _cache[name].sha256 == expected_sha:
        return _cache[name]
    digest = hashlib.sha256(data).hexdigest()
    if digest != expected_sha:
        raise ModelIntegrityError(f"Empreinte du modèle {name} invalide : chargement refusé.")
    import joblib

    bundle = joblib.load(io.BytesIO(data))
    model = LoadedModel(name, digest, bundle)
    _cache.clear()
    _cache[name] = model
    return model


async def load_active(version) -> LoadedModel | None:
    if version is None or not version.artifact_path or not version.artifact_sha256:
        return None
    if version.name in _cache and _cache[version.name].sha256 == version.artifact_sha256:
        return _cache[version.name]
    if version.artifact_path.startswith("local:"):
        path = Path(version.artifact_path[6:])
        if not path.exists():  # base copiée depuis une autre machine ou un conteneur : même nom dans MODEL_DIR
            path = model_dir() / path.name
        data = path.read_bytes()
    else:
        from app.integrations import storage

        storage_kind, _, public_id = version.artifact_path.partition(":")
        data = await storage.get_bytes(public_id, storage_kind)
    return load_bytes(version.name, data, version.artifact_sha256)


def _frame(rows: list[dict]):
    import pandas as pd

    return pd.DataFrame([{k: r[k] for k in FEATURES} for r in rows])


def _sigmoid(x: float) -> float:
    return 1 / (1 + math.exp(-x))


def _contributions_logodds(model: LoadedModel, X) -> tuple[np.ndarray, float, list[str]]:
    """Contributions par variable d'origine (échelle du modèle) et probabilité de base (non calibrée)."""
    pipe = model.bundle["pipeline"]
    pre = pipe.named_steps["pre"]
    clf = pipe.named_steps["clf"]
    Xt = pre.transform(X)
    if hasattr(Xt, "toarray"):
        Xt = Xt.toarray()
    names = list(pre.get_feature_names_out())
    kind = model.bundle["type"]
    if kind == "régression logistique":
        means = model.bundle.get("transformed_means")
        values = (Xt - means) * clf.coef_[0]
        base = _sigmoid(float(clf.intercept_[0] + np.dot(means, clf.coef_[0])))
    else:
        explainer = model.bundle.get("explainer")
        if explainer is None:
            try:
                import shap
            except ImportError:
                return _ablation(model, X)
            explainer = shap.TreeExplainer(clf)
            model.bundle["explainer"] = explainer
        sv = explainer.shap_values(Xt)
        if isinstance(sv, list):
            sv = sv[1]
        sv = np.asarray(sv)
        if sv.ndim == 3:
            sv = sv[:, :, 1]
        values = sv
        ev = explainer.expected_value
        base = float(ev[1] if np.ndim(ev) and np.size(ev) > 1 else np.ravel([ev])[0])
        # Forêt aléatoire : SHAP travaille en probabilité ; gradient boosting : en log-odds.
        if kind != "forêt aléatoire":
            base = _sigmoid(base)
    # Regroupe les colonnes encodées (one-hot) vers la variable d'origine.
    grouped = np.zeros((values.shape[0], len(FEATURES)))
    for j, n in enumerate(names):
        raw = n.split("__", 1)[-1]
        for i, f in enumerate(FEATURES):
            if raw == f or (f in CATEGORICAL and raw.startswith(f + "_")):
                grouped[:, i] += values[:, j]
                break
    return grouped, base, FEATURES


def _ablation(model: LoadedModel, X) -> tuple[np.ndarray, float, list[str]]:
    """Repli sans SHAP : effet de chaque variable mesuré en la remplaçant par sa valeur de référence
    (médiane ou modalité la plus fréquente du jeu d'entraînement), dans l'espace log-odds."""
    pipe = model.bundle["pipeline"]
    ref = model.bundle.get("reference_row") or {f: (X[f].mode().iloc[0] if f in CATEGORICAL else float(X[f].median())) for f in FEATURES}

    def logodds(frame) -> np.ndarray:
        p = np.clip(pipe.predict_proba(frame)[:, 1], 1e-6, 1 - 1e-6)
        return np.log(p / (1 - p))

    full = logodds(X)
    import pandas as pd

    base = _sigmoid(float(logodds(pd.DataFrame([ref]))[0]))
    out = np.zeros((len(X), len(FEATURES)))
    for i, f in enumerate(FEATURES):
        Xa = X.copy()
        Xa[f] = ref[f]
        out[:, i] = full - logodds(Xa)
    return out, base, FEATURES


def predict(model: LoadedModel, feature_rows: list[dict]) -> list[dict[str, Any]]:
    X = _frame(feature_rows)
    proba = model.bundle["pipeline"].predict_proba(X)[:, 1]
    calibrator = model.bundle.get("calibrator")
    if calibrator is not None:
        proba = calibrator.predict(proba)
    contrib, base_raw_prob, names = _contributions_logodds(model, X)
    bins = model.bundle.get("ci_bins") or []
    ref = model.bundle.get("reference_probs")
    base_prob = base_raw_prob
    if calibrator is not None:  # même échelle que les probabilités affichées
        base_prob = float(calibrator.predict([base_prob])[0])
    out = []
    for i, p in enumerate(proba):
        p = float(np.clip(p, 0.001, 0.999))
        value = to_points(p, ref)
        base_points = to_points(base_prob, ref, exact=True)
        row = contrib[i]
        total = row.sum()
        # Conversion en points : additivité exacte entre score de base et score final.
        scale = (value - base_points) / total if abs(total) > 1e-9 else 0.0
        contributions = []
        for j, f in enumerate(names):
            pts = float(row[j] * scale)
            if abs(pts) < 0.05:
                continue
            raw_value = feature_rows[i][f]
            contributions.append({
                "feature": f, "label": LABELS[f], "impact": round(pts, 2),
                "value": raw_value if isinstance(raw_value, str) else round(float(raw_value), 2),
                "explanation": _phrase(f, raw_value, pts),
            })
        diff = round(value - base_points - sum(c["impact"] for c in contributions), 2)
        if contributions and diff:
            top = max(contributions, key=lambda c: abs(c["impact"]))
            top["impact"] = round(top["impact"] + diff, 2)
        half = next((b["half_width"] for b in bins if b["low"] <= p <= b["high"]), 0.08)
        out.append({
            "value": value, "probability": round(p, 4), "ciLow": round(max(0.0, p - half), 4), "ciHigh": round(min(1.0, p + half), 4),
            "baseValue": round(base_points, 2), "contributions": sorted(contributions, key=lambda c: -abs(c["impact"])),
        })
    return out


def to_points(p: float, ref, exact: bool = False) -> float:
    """Score affiché = rang centile de la probabilité parmi les prospects de référence (jeu de test) :
    « 85 » signifie « mieux classé que 85 % des prospects ». Sans référence : probabilité × 100."""
    if ref is None or len(ref) == 0:
        value = p * 100
    else:
        value = 100 * float(np.searchsorted(ref, p, side="right")) / len(ref)
    return value if exact else round(value)


def _phrase(feature: str, value, points: float) -> str:
    """Phrase générée par gabarit (pas par le LLM) : toujours exacte."""
    direction = "augmente" if points >= 0 else "diminue"
    shown = value
    if feature == "log_employees":
        shown = f"{round(math.expm1(value))} salariés"
    elif feature == "log_budget":
        shown = f"{math.expm1(value):.1f} M Ar"
    elif feature == "days_since_contact":
        shown = f"{int(value)} jours"
    elif feature == "days_since_signal":
        shown = f"{int(value)} jours" if value < 180 else "aucun signal récent"
    elif feature in NUMERIC and isinstance(value, float):
        shown = f"{value:.2f}" if value < 1 else f"{value:.0f}"
    return f"{LABELS[feature]} ({shown}) {direction} le score de {abs(points):.1f} point{'s' if abs(points) >= 2 else ''}."


def model_dir() -> Path:
    path = Path(settings.model_dir)
    path.mkdir(parents=True, exist_ok=True)
    return path
