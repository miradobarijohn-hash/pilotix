"""Évaluation complète du scoring : modèles, références sans IA, calibration, gain, importance, équité, dérive.

Entraîne les trois modèles avec le code de production (app/ai/training.py) sur prospects_synthetiques.csv,
puis teste la détection de dérive sur prospects_derive.csv (marché qui change) et la robustesse sur
prospects_incomplets.csv (valeurs manquantes). Écrit les figures, le rapport et les fiches modèles.

Usage : python IA/evaluation/evaluer_scoring.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score

from commun import FICHES, JEUX, RAPPORTS, ecrire_json, figure, tableau_md

STYLES = {"régression logistique": "-", "forêt aléatoire": "--", "gradient boosting": "-."}


def psi_jeu(baseline: dict, df: pd.DataFrame, features: list[str]) -> dict:
    from app.ai import training

    out = {}
    for f in features:
        b = baseline.get(f)
        if not b or "edges" not in b or len(b["edges"]) < 2:
            continue
        vals = np.clip(df[f].values.astype(float), b["edges"][0], b["edges"][-1])
        counts, _ = np.histogram(vals, bins=b["edges"])
        out[f] = round(training.psi(b["dist"], list(counts / len(vals))), 4)
    return out


def main() -> dict:
    from app.ai import features as feat
    from app.ai import ml, training

    df = pd.read_csv(JEUX / "prospects_synthetiques.csv", parse_dates=["created_at"])
    derive = pd.read_csv(JEUX / "prospects_derive.csv", parse_dates=["created_at"])
    incomplets = pd.read_csv(JEUX / "prospects_incomplets.csv", parse_dates=["created_at"])
    modeles = training.train_all(df)
    meilleur = max(modeles, key=lambda t: t.metrics["auc"])

    # Courbes ROC et précision-rappel
    fig, ax, enr = figure("scoring_roc")
    for t in modeles:
        pts = t.curves["roc"]
        ax.plot([p["x"] for p in pts], [p["y"] for p in pts], STYLES[t.kind], color="black", label=f"{t.kind} (AUC {t.metrics['auc']:.3f})")
    ax.plot([0, 1], [0, 1], ":", color="0.6", label="hasard")
    ax.set(xlabel="Taux de faux positifs", ylabel="Taux de vrais positifs", title="Courbes ROC (test temporel)")
    ax.legend()
    enr()
    fig, ax, enr = figure("scoring_precision_rappel")
    for t in modeles:
        pts = t.curves["pr"]
        ax.plot([p["x"] for p in pts], [p["y"] for p in pts], STYLES[t.kind], color="black", label=f"{t.kind} (AP {t.metrics['prAuc']:.3f})")
    ax.axhline(meilleur.metrics["positiveRate"]["test"], color="0.6", linestyle=":", label="taux de base")
    ax.set(xlabel="Rappel", ylabel="Précision", title="Courbes précision-rappel")
    ax.legend()
    enr()
    fig, ax, enr = figure("scoring_calibration")
    for t in modeles:
        pts = t.curves["calibration"]
        ax.plot([p["predicted"] for p in pts], [p["observed"] for p in pts], STYLES[t.kind] + "o", color="black", label=f"{t.kind} (Brier {t.metrics['brierScore']:.3f})")
    ax.plot([0, 1], [0, 1], ":", color="0.6", label="calibration parfaite")
    ax.set(xlabel="Probabilité prédite", ylabel="Fréquence observée", title="Calibration")
    ax.legend()
    enr()
    fig, ax, enr = figure("scoring_gain")
    for t in modeles:
        pts = t.curves["gain"]
        ax.plot([p["contacted"] for p in pts], [p["responses"] for p in pts], STYLES[t.kind], color="black", label=t.kind)
    ax.plot([0, 100], [0, 100], ":", color="0.6", label="hasard")
    ax.set(xlabel="% des prospects contactés (les mieux notés d'abord)", ylabel="% des réponses positives obtenues", title="Gain cumulé")
    ax.legend()
    enr()
    imp = meilleur.curves["importance"][:12]
    fig, ax, enr = figure("scoring_importance")
    ax.barh([i["label"] for i in imp][::-1], [i["importance"] for i in imp][::-1], color="0.4")
    ax.set(xlabel="Importance moyenne |contribution|", title=f"Importance des variables — {meilleur.kind}")
    enr()
    gain20 = next(p["responses"] for p in meilleur.curves["gain"] if p["contacted"] == 20)

    # Dérive et robustesse
    base = meilleur.curves["driftBaseline"]
    psi_derive = psi_jeu(base, derive, feat.NUMERIC)
    psi_stable = psi_jeu(base, df.sort_values("created_at").iloc[int(len(df) * 0.75):], feat.NUMERIC)
    modele = ml.LoadedModel(meilleur.name, meilleur.sha256, meilleur.bundle)

    def auc_sur(jeu: pd.DataFrame) -> float:
        p = modele.bundle["pipeline"].predict_proba(jeu[feat.FEATURES])[:, 1]
        return round(float(roc_auc_score(jeu["label"], p)), 4)

    derive_res = {
        "psiMaxStable": max(psi_stable.values()), "psiMaxDerive": max(psi_derive.values()),
        "variablesEnAlerte": sorted([f for f, v in psi_derive.items() if v > 0.2], key=lambda f: -psi_derive[f]),
        "alerteDeclenchee": any(v > 0.2 for v in psi_derive.values()), "fausseAlerteSurPeriodeStable": any(v > 0.2 for v in psi_stable.values()),
        "aucTest": meilleur.metrics["auc"], "aucJeuDerive": auc_sur(derive), "aucJeuIncomplet": auc_sur(incomplets),
        "tauxPositifsDerive": round(float(derive["label"].mean()), 4),
    }
    fig, ax, enr = figure("scoring_derive_psi")
    noms = list(psi_derive)
    x = np.arange(len(noms))
    ax.bar(x - 0.2, [psi_stable.get(n, 0) for n in noms], 0.4, color="0.75", label="période récente (stable)")
    ax.bar(x + 0.2, [psi_derive[n] for n in noms], 0.4, color="0.25", label="marché changé")
    ax.axhline(0.2, color="black", linestyle=":", label="seuil d'alerte 0,2")
    ax.set_xticks(x, [feat.LABELS[n] for n in noms], rotation=60, ha="right")
    ax.set(ylabel="PSI", title="Indice de stabilité des variables")
    ax.legend()
    enr()

    for t in modeles:
        (FICHES / f"scoring_{t.kind.replace(' ', '_')}.md").write_text(t.card_md, encoding="utf-8")
    b = meilleur.metrics["baselines"]
    resume = {
        "modeles": [{"nom": t.name, "type": t.kind, **{k: t.metrics[k] for k in ("auc", "prAuc", "brierScore", "precision", "recall", "f1")},
                     "precisionTop20": t.metrics["precisionAtK"]["20"], "cv": t.cv, "equite": {k: t.fairness[k] for k in ("demographicParityGap", "equalOpportunityGap", "alert")}}
                    for t in modeles],
        "meilleur": meilleur.kind, "references": b, "gainTop20Pct": gain20, "derive": derive_res,
        "psiDerive": psi_derive, "psiStable": psi_stable,
    }
    ecrire_json(RAPPORTS / "scoring.json", resume)
    lignes = [[t.kind, t.metrics["auc"], t.metrics["prAuc"], t.metrics["brierScore"], f"{t.cv['mean']:.3f} ± {t.cv['std']:.3f}",
               t.metrics["precisionAtK"]["20"], t.fairness["equalOpportunityGap"]] for t in modeles]
    (RAPPORTS / "scoring.md").write_text(f"""# Évaluation du scoring

Jeu : prospects_synthetiques.csv (3 000 prospects fictifs), séparation temporelle (test = 25 % les plus récents).
Le générateur synthétique repose sur une relation logistique : il favorise mécaniquement la régression logistique.

{tableau_md(["Modèle", "AUC", "AUC-PR", "Brier", "Validation croisée", "Précision top 20", "Écart égalité des chances"], lignes)}

Références sans IA (AUC) : hasard {b['hasard']}, ancienneté du contact {b['ancienneté du contact']}, scoring par règles {b['scoring par règles']}.

**Lecture métier** : en contactant les 20 % de prospects les mieux notés par le meilleur modèle ({meilleur.kind}), on obtient
{gain20:.0f} % des réponses positives (contre 20 % au hasard).

## Dérive

| | Valeur |
|---|---|
| PSI maximal, période récente stable | {derive_res['psiMaxStable']} |
| PSI maximal, marché changé | {derive_res['psiMaxDerive']} |
| Alerte déclenchée sur le marché changé | {'oui' if derive_res['alerteDeclenchee'] else 'non'} ({', '.join(feat.LABELS[v] for v in derive_res['variablesEnAlerte'][:4])}) |
| Fausse alerte sur la période stable | {'oui' if derive_res['fausseAlerteSurPeriodeStable'] else 'non'} |
| AUC test / marché changé / fiches incomplètes | {derive_res['aucTest']} / {derive_res['aucJeuDerive']} / {derive_res['aucJeuIncomplet']} |
| Taux de réponses positives : entraînement / marché changé | {meilleur.metrics['positiveRate']['train']} / {derive_res['tauxPositifsDerive']} |

**À retenir** : sous dérive, le classement peut rester correct (AUC stable) alors que les probabilités deviennent fausses :
le taux de réponse réel s'effondre et la calibration apprise n'est plus valable. L'alerte PSI sert justement à déclencher
un réentraînement avant que les probabilités affichées n'induisent en erreur.

## Figures

![ROC](figures/scoring_roc.png)
![Précision-rappel](figures/scoring_precision_rappel.png)
![Calibration](figures/scoring_calibration.png)
![Gain](figures/scoring_gain.png)
![Importance](figures/scoring_importance.png)
![Dérive](figures/scoring_derive_psi.png)
""", encoding="utf-8")
    for t in modeles:
        print(f"{t.kind:<22} AUC {t.metrics['auc']:.3f}  Brier {t.metrics['brierScore']:.3f}  CV {t.cv['mean']:.3f}±{t.cv['std']:.3f}")
    print("références :", b, "| gain top 20 % :", gain20, "%")
    print("dérive :", {k: derive_res[k] for k in ("psiMaxStable", "psiMaxDerive", "alerteDeclenchee", "fausseAlerteSurPeriodeStable", "aucJeuDerive", "aucJeuIncomplet")})
    return resume


if __name__ == "__main__":
    main()
