import math
from typing import Any

import numpy as np


def compute_psi(expected: list[float], actual: list[float], bins: int = 10) -> dict[str, Any]:
    """
    LAB-08 & 4.8.3 : Calcule l'indice de stabilité de population (PSI).
    Une alerte est levée si PSI > 0.20 (dérive significative des données).
    """
    if not expected or not actual:
        return {"psi": 0.0, "alert": False, "status": "donnees_insuffisantes"}

    exp_arr = np.asarray(expected, dtype=float)
    act_arr = np.asarray(actual, dtype=float)

    quantiles = np.linspace(0, 100, bins + 1)
    breakpoints = np.unique(np.percentile(exp_arr, quantiles))
    if len(breakpoints) < 3:
        return {"psi": 0.0, "alert": False, "status": "variance_nulle"}

    exp_counts, _ = np.histogram(exp_arr, bins=breakpoints)
    act_counts, _ = np.histogram(act_arr, bins=breakpoints)

    exp_pct = np.clip(exp_counts / len(exp_arr), 1e-6, 1.0)
    act_pct = np.clip(act_counts / len(act_arr), 1e-6, 1.0)

    psi_value = float(np.sum((act_pct - exp_pct) * np.log(act_pct / exp_pct)))
    return {
        "psi": round(psi_value, 4),
        "alert": psi_value > 0.20,
        "threshold": 0.20,
        "status": "derive_detectee" if psi_value > 0.20 else "stable",
    }


def compute_fairness_audit(
    records: list[dict[str, Any]],
    group_key: str,
    threshold: float = 0.70,
    max_disparity: float = 0.10,
) -> dict[str, Any]:
    """
    RGP-07 & 4.8.3 : Audit d'équité par secteur, taille ou ville.
    Calcule le taux de sélection (score >= seuil) et le taux de vrais positifs (TPR).
    Lève une alerte si l'écart max entre groupes dépasse 0.10.
    """
    groups: dict[str, list[dict[str, Any]]] = {}
    for rec in records:
        grp = str(rec.get(group_key) or "Non renseigné")
        groups.setdefault(grp, []).append(rec)

    breakdown = []
    selection_rates = []
    tpr_rates = []

    for grp, items in groups.items():
        n = len(items)
        selected = sum(1 for x in items if float(x.get("score", 0)) >= threshold * 100)
        sel_rate = selected / n if n > 0 else 0.0

        positives = [x for x in items if x.get("actual_positive") is True]
        true_positives = sum(1 for x in positives if float(x.get("score", 0)) >= threshold * 100)
        tpr = (true_positives / len(positives)) if positives else None

        if n >= 5:
            selection_rates.append(sel_rate)
            if tpr is not None:
                tpr_rates.append(tpr)

        breakdown.append(
            {
                "group": grp,
                "count": n,
                "selectionRate": round(sel_rate, 3),
                "truePositiveRate": round(tpr, 3) if tpr is not None else None,
            }
        )

    sel_gap = (max(selection_rates) - min(selection_rates)) if len(selection_rates) >= 2 else 0.0
    tpr_gap = (max(tpr_rates) - min(tpr_rates)) if len(tpr_rates) >= 2 else 0.0
    alert = sel_gap > max_disparity or tpr_gap > max_disparity

    return {
        "dimension": group_key,
        "selectionRateGap": round(sel_gap, 3),
        "tprGap": round(tpr_gap, 3),
        "maxAllowedGap": max_disparity,
        "alert": alert,
        "groups": breakdown,
    }


def compute_threshold_confusion_matrix(
    y_true: list[int], y_prob: list[float], threshold: float = 0.50
) -> dict[str, Any]:
    """
    LAB-04 : Recalcule en direct précision, rappel, F1 et matrice de confusion
    lorsque le jury déplace le curseur du seuil de décision.
    """
    tp = fp = tn = fn = 0
    for actual, prob in zip(y_true, y_prob, strict=False):
        pred = 1 if prob >= threshold else 0
        if actual == 1 and pred == 1:
            tp += 1
        elif actual == 0 and pred == 1:
            fp += 1
        elif actual == 0 and pred == 0:
            tn += 1
        else:
            fn += 1

    precision = tp / (tp + fp) if (tp + fp) > 0 else 0.0
    recall = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0

    return {
        "threshold": round(threshold, 2),
        "tp": tp,
        "fp": fp,
        "tn": tn,
        "fn": fn,
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
    }


def thompson_sampling_allocation(
    variants: list[dict[str, Any]], n_simulations: int = 10_000, min_exploration: float = 0.10
) -> list[dict[str, Any]]:
    """
    EXP-02, EXP-03 & 4.8.6 : Bandit de Thompson (loi Beta(1 + succès, 1 + échecs)).
    Estime la probabilité d'être la meilleure variante et garantit au moins 10% d'exploration.
    """
    if not variants:
        return []

    rng = np.random.default_rng(42)
    samples = []
    for v in variants:
        sent = int(v.get("sent", 0))
        successes = int(v.get("successes", 0))
        failures = max(0, sent - successes)
        alpha = 1 + successes
        beta = 1 + failures
        samples.append(rng.beta(alpha, beta, size=n_simulations))

    matrix = np.vstack(samples)  # shape: (k_variants, n_simulations)
    winners = np.argmax(matrix, axis=0)
    k = len(variants)

    win_probs = [float(np.mean(winners == i)) for i in range(k)]
    # Plancher d'exploration de 10 % par variante (4.8.6)
    remaining_mass = max(0.0, 1.0 - k * min_exploration)
    allocations = [round(min_exploration + remaining_mass * p, 4) for p in win_probs]

    results = []
    for i, v in enumerate(variants):
        sent = int(v.get("sent", 0))
        succ = int(v.get("successes", 0))
        rate = (succ / sent) if sent > 0 else 0.0
        # Intervalle de confiance de Wilson à 95 %
        z = 1.96
        if sent > 0:
            denom = 1 + z**2 / sent
            center = (rate + z**2 / (2 * sent)) / denom
            half = (z * math.sqrt((rate * (1 - rate) + z**2 / (4 * sent)) / sent)) / denom
            ci = [round(max(0.0, center - half), 4), round(min(1.0, center + half), 4)]
        else:
            ci = [0.0, 1.0]

        results.append(
            {
                "id": v["id"],
                "name": v["name"],
                "sent": sent,
                "successes": succ,
                "conversionRate": round(rate, 4),
                "confidenceInterval95": ci,
                "probBest": round(win_probs[i], 4),
                "recommendedAllocation": allocations[i],
                "conclusive": sent >= int(v.get("required_sample_size", 250)),
            }
        )
    return results