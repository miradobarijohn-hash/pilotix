"""Entraînement et évaluation des modèles de scoring (utilisé par IA/training/train.py et par la tâche
« Réentraîner »).

Méthode : séparation temporelle (les plus anciens pour l'entraînement, les plus récents pour le test),
validation croisée stratifiée à 5 plis, calibration isotonique sur une tranche réservée, métriques sur le
test, comparaison avec des références simples (hasard, ancienneté, règles), équité par groupe,
intervalle de confiance par bootstrap.

Les données synthétiques démontrent que la chaîne fonctionne ; elles ne prouvent pas que le modèle
serait bon sur des données réelles."""

import hashlib
import io
import math
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    brier_score_loss,
    f1_score,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
    roc_curve,
)
from sklearn.model_selection import StratifiedKFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from app.ai import features as feat
from app.services.scoring_rules import IcpLike, icp_match, score_rules

SECTORS = ["Technologie", "Finance", "Banque", "Santé", "Éducation", "Transport", "Logistique", "Hôtellerie", "Agriculture", "Commerce", "Industrie", "ONG"]
CITIES = ["Antananarivo", "Toamasina", "Antsirabe", "Mahajanga", "Fianarantsoa", "Toliara", "Nosy Be"]
ORIGINS = ["Salon professionnel", "Site web", "Recommandation", "Prospection commerciale", "Partenaire", "Import annuaire"]
ICPS = {
    "Produit": IcpLike(["Finance", "Technologie", "Santé", "Éducation"], 20, 600, 5_000_000, ["matériel", "licence", "réseau", "sécurité"]),
    "Service": IcpLike(["Finance", "Technologie", "Santé", "Transport"], 10, 450, 8_000_000, ["cloud", "migration", "support", "cybersécurité"]),
}
NEEDS = ["migration cloud", "renouvellement matériel", "sécurité réseau", "support informatique", "licences logicielles", "site web",
         "formation", "téléphonie", "cybersécurité", "sauvegarde"]
MODEL_TYPES = ["régression logistique", "forêt aléatoire", "gradient boosting"]
DATASET_LABEL = "Données d'exemple fictives — générateur Pilotix v1 (graine 42)"


def size_bucket(employees: int) -> str:
    return "TPE (< 20)" if employees < 20 else "PME (20-249)" if employees < 250 else "ETI (≥ 250)"


def generate_synthetic(n: int = 3000, seed: int = 42, drift: float = 0.0, missing_rate: float = 0.0,
                       start: datetime | None = None) -> pd.DataFrame:
    """Prospects fictifs et leur issue (réponse positive dans les 30 jours), avec une structure causale
    plausible : signaux récents, adéquation au profil idéal et engagement augmentent la probabilité.

    drift (0 à 1) simule un marché qui change : plus de secteurs hors profil idéal, engagement plus faible,
    taux de réponse en baisse. missing_rate simule des fiches incomplètes (effectif ou budget inconnus)."""
    rng = np.random.default_rng(seed)
    start = start or datetime(2025, 1, 1, tzinfo=UTC)
    sector_weights = np.ones(len(SECTORS))
    if drift:
        for i, sct in enumerate(SECTORS):
            if sct in ("Agriculture", "Commerce", "Hôtellerie", "ONG"):
                sector_weights[i] += 4 * drift
    sector_weights /= sector_weights.sum()
    rows = []
    for i in range(n):
        offer = rng.choice(["Produit", "Service"])
        sector = rng.choice(SECTORS, p=sector_weights)
        employees = int(np.clip(rng.lognormal(3.6, 1.0), 3, 2000))
        budget = int(np.clip(rng.lognormal(16.0, 0.8), 500_000, 300_000_000))
        if missing_rate and rng.random() < missing_rate:
            employees = 0  # effectif inconnu
        if missing_rate and rng.random() < missing_rate:
            budget = 0  # budget inconnu
        need = " ".join(rng.choice(NEEDS, size=int(rng.integers(1, 3)), replace=False))
        match = icp_match(sector, employees, budget, need, ICPS[offer])
        n_signals = int(rng.poisson(0.9))
        strength = float(rng.uniform(0.3, 1.0)) if n_signals else 0.0
        days_signal = int(rng.integers(0, 120)) if n_signals else 180
        engagement = int(np.clip(rng.normal(35 + 0.25 * match["total"] - 15 * drift, 20), 0, 100))
        need_intensity = int(np.clip(rng.normal(45, 22), 0, 100))
        urgency = int(np.clip(rng.normal(30 + 40 * strength * math.exp(-days_signal / 60), 18), 0, 100))
        quality = int(np.clip(rng.normal(65, 18), 10, 100))
        days_contact = int(rng.integers(0, 400))
        origin = rng.choice(ORIGINS)
        logit = (-3.1 - 0.6 * drift + 0.022 * (match["total"] - 50) + 0.028 * (engagement - 35) + 0.012 * (need_intensity - 45)
                 + 1.3 * strength * math.exp(-days_signal / 60) + 0.25 * min(n_signals, 3) + 0.008 * (quality - 65)
                 - 0.002 * days_contact + (0.5 if origin == "Recommandation" else 0) + (0.3 if sector in ("Technologie", "Finance") else 0)
                 + rng.normal(0, 0.6))
        label = int(rng.random() < 1 / (1 + math.exp(-logit)))
        account = {"sector": sector, "employees": employees, "estimated_budget": budget, "need_summary": need, "expected_offer": None,
                   "engagement": engagement, "need_intensity": need_intensity, "urgency": urgency, "offer_type": offer, "origin": origin,
                   "data_quality": quality, "last_contact_at": None}
        f = {"sector": sector, "offer_type": offer, "origin": origin, "log_employees": math.log1p(employees),
             "log_budget": math.log1p(budget / 1e6), "icp_sector": match["sector"], "icp_size": match["size"], "icp_budget": match["budget"],
             "icp_needs": match["needs"], "engagement": engagement, "need_intensity": need_intensity, "urgency": urgency,
             "n_signals": n_signals, "max_signal_strength": strength, "days_since_signal": days_signal, "data_quality": quality,
             "days_since_contact": days_contact}
        signals = [{"title": "signal", "strength": strength, "verified": True, "detected_at": datetime.now(UTC) - timedelta(days=days_signal)}] if n_signals else []
        rules = score_rules(account, ICPS[offer], signals, {"hotThreshold": 70, "warmThreshold": 45})["value"]
        rows.append({**f, "label": label, "created_at": start + timedelta(hours=3 * i), "city": rng.choice(CITIES),
                     "size_bucket": size_bucket(employees), "rules_score": rules})
    return pd.DataFrame(rows)


PARAMS_FILE = __import__("pathlib").Path(__file__).resolve().parent / "assets" / "scoring_hyperparametres.json"


def tuned_params(kind: str) -> dict:
    """Hyperparamètres retenus par IA/training/optimiser_hyperparametres.py (s'ils améliorent la validation)."""
    if not PARAMS_FILE.exists():
        return {}
    import json

    data = json.loads(PARAMS_FILE.read_text(encoding="utf-8"))
    entry = data.get("modeles", {}).get(kind) or {}
    return entry.get("parametres", {}) if entry.get("retenu") else {}


def make_pipeline(kind: str, params: dict | None = None) -> Pipeline:
    pipe = _base_pipeline(kind)
    chosen = tuned_params(kind) if params is None else params
    if chosen:
        pipe.set_params(**{f"clf__{k}": v for k, v in chosen.items()})
    return pipe


def _base_pipeline(kind: str) -> Pipeline:
    if kind == "régression logistique":
        pre = ColumnTransformer([("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), feat.CATEGORICAL),
                                 ("num", StandardScaler(), feat.NUMERIC)])
        clf = LogisticRegression(max_iter=2000, C=0.5, class_weight="balanced")
    elif kind == "forêt aléatoire":
        pre = ColumnTransformer([("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), feat.CATEGORICAL),
                                 ("num", "passthrough", feat.NUMERIC)])
        clf = RandomForestClassifier(n_estimators=150, max_depth=8, min_samples_leaf=10, class_weight="balanced", random_state=42, n_jobs=1)
    else:
        pre = ColumnTransformer([("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), feat.CATEGORICAL),
                                 ("num", "passthrough", feat.NUMERIC)])
        clf = HistGradientBoostingClassifier(max_iter=200, learning_rate=0.06, max_depth=4, l2_regularization=1.0, class_weight="balanced",
                                             random_state=42)
    return Pipeline([("pre", pre), ("clf", clf)])


def _curve(xs, ys, n: int = 60) -> list[dict]:
    idx = np.unique(np.linspace(0, len(xs) - 1, min(n, len(xs))).astype(int))
    return [{"x": round(float(xs[i]), 4), "y": round(float(ys[i]), 4)} for i in idx]


def precision_at_k(y, p, k: int) -> float:
    order = np.argsort(-p)[:k]
    return round(float(y[order].mean()), 4) if len(order) else 0.0


def gain_curve(y, p) -> list[dict]:
    order = np.argsort(-p)
    cum = np.cumsum(y[order]) / max(1, y.sum())
    pts = []
    for pct in range(0, 101, 5):
        k = int(round(len(y) * pct / 100))
        pts.append({"contacted": pct, "responses": round(float(cum[k - 1] * 100) if k else 0.0, 1)})
    return pts


def threshold_metrics(y, p, t: float) -> dict:
    pred = (p >= t).astype(int)
    tp = int(((pred == 1) & (y == 1)).sum())
    fp = int(((pred == 1) & (y == 0)).sum())
    tn = int(((pred == 0) & (y == 0)).sum())
    fn = int(((pred == 0) & (y == 1)).sum())
    prec = tp / (tp + fp) if tp + fp else 0.0
    rec = tp / (tp + fn) if tp + fn else 0.0
    return {"threshold": t, "precision": round(prec, 4), "recall": round(rec, 4), "f1": round(2 * prec * rec / (prec + rec), 4) if prec + rec else 0.0,
            "accuracy": round((tp + tn) / len(y), 4), "confusion": {"tp": tp, "fp": fp, "tn": tn, "fn": fn}}


def fairness(df: pd.DataFrame, p: np.ndarray, threshold: float) -> dict:
    groups = []
    pred = p >= threshold
    for attr, col in (("secteur", "sector"), ("taille", "size_bucket"), ("ville", "city")):
        for value, idx in df.groupby(col).groups.items():
            ix = df.index.get_indexer(idx)
            yy, pp = df["label"].values[ix], pred[ix]
            pos = yy == 1
            groups.append({"attribute": attr, "value": str(value), "count": int(len(ix)), "selectionRate": round(float(pp.mean()), 4),
                           "truePositiveRate": round(float(pp[pos].mean()), 4) if pos.any() else None})
    out = {"groups": groups, "threshold": threshold}
    for attr in ("secteur", "taille", "ville"):
        g = [x for x in groups if x["attribute"] == attr and x["count"] >= 20]
        sel = [x["selectionRate"] for x in g]
        tpr = [x["truePositiveRate"] for x in g if x["truePositiveRate"] is not None]
        out[attr] = {"demographicParityGap": round(max(sel) - min(sel), 4) if sel else None,
                     "equalOpportunityGap": round(max(tpr) - min(tpr), 4) if tpr else None}
    out["demographicParityGap"] = max((out[a]["demographicParityGap"] or 0) for a in ("secteur", "taille", "ville"))
    out["equalOpportunityGap"] = max((out[a]["equalOpportunityGap"] or 0) for a in ("secteur", "taille", "ville"))
    out["alert"] = out["equalOpportunityGap"] > 0.1 or out["demographicParityGap"] > 0.1
    return out


def drift_baseline(X: pd.DataFrame) -> dict:
    base = {}
    for f in feat.NUMERIC:
        edges = np.unique(np.quantile(X[f], np.linspace(0, 1, 11)))
        counts, _ = np.histogram(X[f], bins=edges)
        base[f] = {"edges": [float(e) for e in edges], "dist": [float(c) / len(X) for c in counts]}
    for f in feat.CATEGORICAL:
        vc = X[f].value_counts(normalize=True)
        base[f] = {"categories": {str(k): float(v) for k, v in vc.items()}}
    return base


def psi(expected: list[float], actual: list[float]) -> float:
    eps = 1e-4
    return float(sum((a - e) * math.log((a + eps) / (e + eps)) for e, a in zip(expected, actual, strict=False)))


@dataclass
class Trained:
    name: str
    kind: str
    bundle: dict
    payload: bytes
    sha256: str
    metrics: dict
    curves: dict
    fairness: dict
    cv: dict
    train_rows: int
    test_rows: int
    card_md: str


def train_one(kind: str, df: pd.DataFrame, version_tag: str, params: dict | None = None) -> Trained:
    df = df.sort_values("created_at").reset_index(drop=True)
    n = len(df)
    train_end = int(n * 0.75)
    fit_end = int(train_end * 0.85)  # la fin de l'entraînement sert à la calibration
    fit, calib, test = df.iloc[:fit_end], df.iloc[fit_end:train_end], df.iloc[train_end:]
    X_fit, y_fit = fit[feat.FEATURES], fit["label"].values

    # Validation croisée stratifiée sur la partie entraînement.
    folds = []
    train_all = df.iloc[:train_end]
    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    for tr, va in skf.split(train_all[feat.FEATURES], train_all["label"]):
        m = make_pipeline(kind, params).fit(train_all[feat.FEATURES].iloc[tr], train_all["label"].values[tr])
        folds.append(roc_auc_score(train_all["label"].values[va], m.predict_proba(train_all[feat.FEATURES].iloc[va])[:, 1]))

    pipe = make_pipeline(kind, params).fit(X_fit, y_fit)
    calibrator = IsotonicRegression(out_of_bounds="clip", y_min=0.001, y_max=0.999).fit(
        pipe.predict_proba(calib[feat.FEATURES])[:, 1], calib["label"].values)
    raw_test = pipe.predict_proba(test[feat.FEATURES])[:, 1]
    p = calibrator.predict(raw_test)
    y = test["label"].values
    # Seuil opérationnel : les 30 % de prospects les mieux notés (ceux qu'un commercial contacterait).
    threshold = round(float(np.quantile(p, 0.7)), 4)
    t05 = threshold_metrics(y, p, threshold)
    fpr, tpr, _ = roc_curve(y, p)
    prec, rec, _ = precision_recall_curve(y, p)
    bins = []
    edges = np.linspace(0, 1, 11)
    for lo, hi in zip(edges[:-1], edges[1:], strict=True):
        mask = (p >= lo) & (p < hi if hi < 1 else p <= hi)
        if mask.sum():
            bins.append({"predicted": round(float(p[mask].mean()), 4), "observed": round(float(y[mask].mean()), 4), "count": int(mask.sum())})

    # Références sans IA
    rng = np.random.default_rng(0)
    baselines = {
        "hasard": round(float(roc_auc_score(y, rng.random(len(y)))), 4),
        "ancienneté du contact": round(float(roc_auc_score(y, -test["days_since_contact"].values)), 4),
        "scoring par règles": round(float(roc_auc_score(y, test["rules_score"].values)), 4),
    }

    # Intervalle de confiance : bootstrap (20 modèles rééchantillonnés), largeur moyenne par tranche de probabilité.
    boot = []
    for b in range(20):
        idx = np.random.default_rng(100 + b).integers(0, len(fit), len(fit))
        mb = make_pipeline(kind, params).fit(X_fit.iloc[idx], y_fit[idx])
        boot.append(calibrator.predict(mb.predict_proba(test[feat.FEATURES])[:, 1]))
    std = np.std(np.vstack(boot), axis=0)
    ci_bins = []
    for lo, hi in zip(edges[:-1], edges[1:], strict=True):
        mask = (p >= lo) & (p <= hi)
        ci_bins.append({"low": float(lo), "high": float(hi), "half_width": round(float(1.645 * std[mask].mean()) if mask.any() else 0.1, 4)})

    bundle = {"pipeline": pipe, "type": kind, "calibrator": calibrator, "ci_bins": ci_bins, "features": feat.FEATURES,
              "reference_probs": np.sort(p),
              "reference_row": {f: (X_fit[f].mode().iloc[0] if f in feat.CATEGORICAL else float(X_fit[f].median())) for f in feat.FEATURES}}
    if kind == "régression logistique":
        Xt = pipe.named_steps["pre"].transform(X_fit)
        bundle["transformed_means"] = np.asarray(Xt).mean(axis=0)

    # Importance des variables et dépendance : contributions sur un échantillon du test.
    from app.ai.ml import LoadedModel, _contributions_logodds

    sample = test.iloc[:300]
    contrib, base_lo, names = _contributions_logodds(LoadedModel("tmp", "", bundle), sample[feat.FEATURES])
    bundle.pop("explainer", None)  # recréé au chargement : évite de sérialiser l'explainer
    importance = sorted([{"feature": f, "label": feat.LABELS[f], "importance": round(float(np.abs(contrib[:, i]).mean()), 4)}
                         for i, f in enumerate(names)], key=lambda x: -x["importance"])
    dependence = {f: [{"value": round(float(v), 3) if not isinstance(v, str) else v, "impact": round(float(c), 4)}
                      for v, c in zip(sample[f].values, contrib[:, i], strict=True)] for i, f in enumerate(names)}

    buf = io.BytesIO()
    joblib.dump(bundle, buf, compress=3)
    payload = buf.getvalue()
    metrics = {
        "auc": round(float(roc_auc_score(y, p)), 4), "prAuc": round(float(average_precision_score(y, p)), 4),
        "threshold": threshold, "thresholdRule": "30 % des prospects les mieux notés",
        "precision": round(float(precision_score(y, p >= threshold, zero_division=0)), 4), "recall": round(float(recall_score(y, p >= threshold)), 4),
        "f1": round(float(f1_score(y, p >= threshold)), 4), "accuracy": round(float(accuracy_score(y, p >= threshold)), 4),
        "precisionAtK": {"20": precision_at_k(y, p, 20), "50": precision_at_k(y, p, 50)}, "brierScore": round(float(brier_score_loss(y, p)), 4),
        "baselines": baselines, "positiveRate": {"train": round(float(y_fit.mean()), 4), "test": round(float(y.mean()), 4)},
    }
    rng2 = np.random.default_rng(1)
    keep = rng2.choice(len(y), size=min(len(y), 1500), replace=False)
    curves = {"roc": _curve(fpr, tpr), "pr": _curve(rec, prec), "confusion": t05["confusion"], "calibration": bins, "gain": gain_curve(y, p),
              "importance": importance, "dependence": dependence, "testSample": {"y": y[keep].tolist(), "p": [round(float(x), 4) for x in p[keep]]},
              "driftBaseline": drift_baseline(df.iloc[:train_end][feat.FEATURES]),
              "dataset": {"label": DATASET_LABEL, "rows": n, "features": len(feat.FEATURES), "missing": 0,
                          "classBalance": {"positifs": int(df["label"].sum()), "négatifs": int(n - df["label"].sum())}, "synthetic": True,
                          "split": "temporel : 64 % entraînement, 11 % calibration, 25 % test (les plus récents)"}}
    fair = fairness(test.reset_index(drop=True), p, threshold)
    cv = {"folds": [round(float(a), 4) for a in folds], "mean": round(float(np.mean(folds)), 4), "std": round(float(np.std(folds)), 4)}
    short = {"régression logistique": "lr", "forêt aléatoire": "rf", "gradient boosting": "gb"}[kind]
    name = f"{short}-{version_tag}"
    card = model_card(name, kind, metrics, cv, fair, n, train_end, len(test))
    return Trained(name, kind, bundle, payload, hashlib.sha256(payload).hexdigest(), metrics, curves, fair, cv, train_end, len(test), card)


def model_card(name: str, kind: str, metrics: dict, cv: dict, fair: dict, n: int, train_rows: int, test_rows: int) -> str:
    b = metrics["baselines"]
    return f"""# Fiche modèle — {name}

## Usage prévu
Classer les prospects de NexaTech Solutions selon leur probabilité de réponse positive dans les 30 jours après un premier contact,
pour aider un commercial à choisir qui contacter en premier. **Aide au tri uniquement** : aucune exclusion ni décision automatique.

## Modèle
{kind}, calibré (régression isotonique). Le score affiché (0 à 100) est le rang centile de la probabilité parmi les
prospects de référence : 85 signifie « mieux classé que 85 % des prospects » ; la probabilité calibrée est affichée à côté. Variables : entreprise et comportement commercial uniquement (secteur, taille, budget,
adéquation au profil idéal, engagement, signaux d'achat, qualité des données, ancienneté du contact). Aucune donnée sur la personne.

## Données
{DATASET_LABEL}. {n} lignes ; séparation temporelle : {train_rows} pour l'entraînement et la calibration, {test_rows} pour le test.
**Les données sont synthétiques** : ces résultats démontrent la chaîne de traitement, pas la performance sur des données réelles.

## Métriques (jeu de test)
| Métrique | Valeur |
|---|---|
| AUC ROC | {metrics['auc']} |
| AUC précision-rappel | {metrics['prAuc']} |
| Précision / rappel / F1 (top 30 %) | {metrics['precision']} / {metrics['recall']} / {metrics['f1']} |
| Précision top 20 / top 50 | {metrics['precisionAtK']['20']} / {metrics['precisionAtK']['50']} |
| Score de Brier | {metrics['brierScore']} |
| Validation croisée (AUC, 5 plis) | {cv['mean']} ± {cv['std']} |

Références sans IA (AUC) : hasard {b['hasard']}, ancienneté du contact {b['ancienneté du contact']}, scoring par règles {b['scoring par règles']}.

## Équité
Écart de parité de sélection maximal : {fair['demographicParityGap']} ; écart d'égalité des chances maximal : {fair['equalOpportunityGap']}
(par secteur, taille et ville, groupes d'au moins 20 prospects). Alerte au-delà de 0,1 : {'oui' if fair['alert'] else 'non'}.

## Limites et risques
- Données synthétiques : à réentraîner sur des issues réelles dès que quelques centaines sont disponibles.
- Les probabilités sont calibrées sur la période d'entraînement ; la dérive est surveillée chaque semaine (PSI).
- Un score élevé ne remplace pas la qualification par un commercial.

_Généré le {datetime.now(UTC):%d/%m/%Y}._
"""


def train_all(df: pd.DataFrame | None = None, kinds: list[str] | None = None) -> list[Trained]:
    df = df if df is not None else generate_synthetic()
    tag = datetime.now(UTC).strftime("%Y%m%d%H%M")
    return [train_one(k, df, tag) for k in (kinds or MODEL_TYPES)]
