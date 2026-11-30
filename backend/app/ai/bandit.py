"""Tests A/B : répartition fixe ou bandit de Thompson, statistiques et taille d'échantillon."""

import math

import numpy as np
from scipy import stats

MIN_SHARE = 0.10  # chaque variante garde au moins 10 % des envois pour continuer à explorer


def wilson(successes: int, n: int, z: float = 1.96) -> tuple[float, float]:
    if n == 0:
        return 0.0, 0.0
    p = successes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return round(max(0.0, centre - half), 4), round(min(1.0, centre + half), 4)


def prob_best(variants: list[dict], metric: str = "replies", draws: int = 10_000, seed: int = 42) -> dict[str, float]:
    rng = np.random.default_rng(seed)
    samples = np.column_stack([rng.beta(1 + v[metric], 1 + max(0, v["sent"] - v[metric]), draws) for v in variants])
    best = samples.argmax(axis=1)
    return {v["label"]: round(float((best == i).mean()), 4) for i, v in enumerate(variants)}


def thompson_allocation(variants: list[dict], metric: str = "replies") -> dict[str, float]:
    pb = prob_best(variants, metric)
    k = len(variants)
    floor = MIN_SHARE if k * MIN_SHARE < 1 else 1 / k
    alloc = {lab: floor + (1 - floor * k) * p for lab, p in pb.items()}
    return {lab: round(a, 4) for lab, a in alloc.items()}


def choose_variant(variants: list[dict], algorithm: str, metric: str = "replies", rng: np.random.Generator | None = None) -> str:
    rng = rng or np.random.default_rng()
    if algorithm == "bandit Thompson":
        draws = [rng.beta(1 + v[metric], 1 + max(0, v["sent"] - v[metric])) for v in variants]
        if rng.random() < MIN_SHARE:  # exploration minimale
            return variants[int(rng.integers(len(variants)))]["label"]
        return variants[int(np.argmax(draws))]["label"]
    # A/B classique : la variante la moins envoyée reçoit le prochain message (répartition égale)
    return min(variants, key=lambda v: (v["sent"], v["label"]))["label"]


def two_proportion_p(s1: int, n1: int, s2: int, n2: int) -> float | None:
    if min(n1, n2) == 0:
        return None
    p = (s1 + s2) / (n1 + n2)
    se = math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2))
    if se == 0:
        return 1.0
    z = (s1 / n1 - s2 / n2) / se
    return round(float(2 * (1 - stats.norm.cdf(abs(z)))), 4)


def sample_size(baseline: float, mde: float, power: float = 0.8, alpha: float = 0.05) -> int:
    """Envois nécessaires par variante pour détecter un écart absolu `mde` sur un taux de base `baseline`."""
    p1, p2 = baseline, min(0.999, baseline + mde)
    z_a, z_b = stats.norm.ppf(1 - alpha / 2), stats.norm.ppf(power)
    pbar = (p1 + p2) / 2
    n = ((z_a * math.sqrt(2 * pbar * (1 - pbar)) + z_b * math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) ** 2) / (mde ** 2)
    return math.ceil(n)


def results(variants: list[dict], metric_key: str, target_sample: int, algorithm: str = "A/B classique", threshold: float | None = None) -> dict:
    out = []
    for v in variants:
        lo, hi = wilson(v[metric_key], v["sent"])
        out.append({**v, "rate": round(v[metric_key] / v["sent"], 4) if v["sent"] else 0.0, "ciLow": lo, "ciHigh": hi})
    pb = prob_best(variants, metric_key) if any(v["sent"] for v in variants) else {v["label"]: round(1 / len(variants), 4) for v in variants}
    leader = max(out, key=lambda v: (v["rate"], v["sent"]))
    others = [v for v in out if v["label"] != leader["label"]]
    runner = max(others, key=lambda v: v["rate"]) if others else None
    p_value = two_proportion_p(leader[metric_key], leader["sent"], runner[metric_key], runner["sent"]) if runner else None
    lift = round((leader["rate"] - runner["rate"]) / runner["rate"] * 100, 1) if runner and runner["rate"] else None
    if algorithm == "bandit Thompson":
        # Règle bayésienne : le bandit envoie volontairement peu à la variante faible ; on conclut sur la probabilité
        # d'être la meilleure (≥ 95 %) une fois le volume total atteint, pas sur un minimum par variante.
        enough = sum(v["sent"] for v in out) >= target_sample * len(out)
        # Seuil 0,98 : choisi par simulation (IA/evaluation/simuler_bandit.py) pour garder ~3 % de faux gagnants,
        # comparable à l'A/B classique (~4 %) ; 0,95 donnait 12 %.
        conclusive = bool(enough and pb.get(leader["label"], 0) >= (threshold or 0.98))
    else:
        enough = all(v["sent"] >= target_sample for v in out)
        conclusive = bool(enough and p_value is not None and p_value < 0.05 and pb.get(leader["label"], 0) >= 0.95)
    return {"variants": [{**v, "probabilityToBeBest": pb.get(v["label"], 0)} for v in out], "leader": leader["label"],
            "pValue": p_value, "lift": lift, "conclusive": conclusive,
            "warning": None if conclusive else "Résultat non concluant : échantillon insuffisant ou écart non significatif."}
