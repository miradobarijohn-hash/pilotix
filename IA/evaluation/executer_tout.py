"""Exécute toutes les évaluations de l'IA, écrit la synthèse et vérifie les seuils de non-régression.

Sorties : IA/evaluation/rapports/synthese.md et synthese.json (+ rapports détaillés et figures de chaque brique).
Code de sortie 1 si un seuil de seuils.json n'est pas atteint (utilisé par la CI).

Usage : python IA/evaluation/executer_tout.py [--sans-scoring]
"""

import argparse
import importlib
import json
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from commun import RAPPORTS, ecrire_json, tableau_md

SEUILS = json.loads((Path(__file__).parent / "seuils.json").read_text(encoding="utf-8"))


def lancer(module: str):
    debut = time.perf_counter()
    res = importlib.import_module(module).main()
    print(f"  ✓ {module} ({time.perf_counter() - debut:.0f} s)")
    return res


def main(sans_scoring: bool = False) -> int:
    print("Évaluations de l'IA Pilotix")
    r = {}
    r["classifieur"] = lancer("evaluer_classifieur")
    if not sans_scoring:
        r["scoring"] = lancer("evaluer_scoring")
    r["rag"] = lancer("evaluer_rag")
    r["signaux"] = lancer("evaluer_signaux")
    r["qualite"] = lancer("evaluer_qualite_messages")
    r["bandit"] = lancer("simuler_bandit")
    r["segmentation"] = lancer("evaluer_segmentation")

    local = r["classifieur"]["Modèle local + garde-fous (production sans LLM)"]
    controles = [
        ("Classifieur — F1 macro", local["f1Macro"], f"≥ {SEUILS['classifieur_f1_macro_min']}", local["f1Macro"] >= SEUILS["classifieur_f1_macro_min"]),
        ("Classifieur — rappel désinscription", local["rappelDesinscription"], f"≥ {SEUILS['classifieur_rappel_desinscription_min']}",
         local["rappelDesinscription"] >= SEUILS["classifieur_rappel_desinscription_min"]),
        ("Classifieur — désinscriptions auto à tort", local["desinscriptionsAutoATort"], f"≤ {SEUILS['classifieur_desinscriptions_auto_a_tort_max']}",
         local["desinscriptionsAutoATort"] <= SEUILS["classifieur_desinscriptions_auto_a_tort_max"]),
    ]
    if "scoring" in r:
        best = max(r["scoring"]["modeles"], key=lambda m: m["auc"])
        hasard = r["scoring"]["references"]["hasard"]
        controles += [
            ("Scoring — meilleure AUC", best["auc"], f"≥ {SEUILS['scoring_auc_min']}", best["auc"] >= SEUILS["scoring_auc_min"]),
            ("Scoring — gain sur le hasard", round(best["auc"] - hasard, 3), f"≥ {SEUILS['scoring_gain_sur_hasard_min']}",
             best["auc"] - hasard >= SEUILS["scoring_gain_sur_hasard_min"]),
            ("Scoring — alerte de dérive (sans fausse alerte)", r["scoring"]["derive"]["alerteDeclenchee"], "oui",
             r["scoring"]["derive"]["alerteDeclenchee"] and not r["scoring"]["derive"]["fausseAlerteSurPeriodeStable"]),
        ]
    hit3 = r["rag"]["resultats"]["local"]["hybride (production)"]["hit@3"]
    sig = r["signaux"]["Règles"]["f1"]
    bandit_fp = r["bandit"]["aucune différence (7 % partout)"]["bandit Thompson"]["fauxGagnant"]
    controles += [
        ("RAG — hit@3 hybride", hit3, f"≥ {SEUILS['rag_hit3_hybride_min']}", hit3 >= SEUILS["rag_hit3_hybride_min"]),
        ("Signaux — F1 (règles)", sig, f"≥ {SEUILS['signaux_f1_min']}", sig >= SEUILS["signaux_f1_min"]),
        ("Qualité — rappel affirmations non sourcées", r["qualite"]["affirmation non sourcée"]["rappel"], f"≥ {SEUILS['qualite_rappel_affirmations_min']}",
         r["qualite"]["affirmation non sourcée"]["rappel"] >= SEUILS["qualite_rappel_affirmations_min"]),
        ("Qualité — cas entièrement corrects", r["qualite"]["casEntierementCorrects"], f"≥ {SEUILS['qualite_cas_corrects_min']}",
         r["qualite"]["casEntierementCorrects"] >= SEUILS["qualite_cas_corrects_min"]),
        ("Bandit — faux gagnant sans différence", bandit_fp, f"≤ {SEUILS['bandit_faux_gagnant_max']}", bandit_fp <= SEUILS["bandit_faux_gagnant_max"]),
    ]
    echecs = [c for c in controles if not c[3]]
    ecrire_json(RAPPORTS / "synthese.json", {"date": datetime.now(UTC).isoformat(), "controles": [
        {"indicateur": c[0], "valeur": c[1], "seuil": c[2], "ok": c[3]} for c in controles], "ok": not echecs})
    (RAPPORTS / "synthese.md").write_text(
        f"# Synthèse des évaluations de l'IA\n\nGénérée le {datetime.now(UTC):%d/%m/%Y à %H:%M} (UTC). "
        f"{'Tous les seuils sont atteints.' if not echecs else f'{len(echecs)} seuil(s) non atteint(s).'}\n\n"
        + tableau_md(["Indicateur", "Valeur", "Seuil", "Statut"], [[c[0], c[1], c[2], "OK" if c[3] else "ÉCHEC"] for c in controles])
        + "\n\n## Rapports détaillés\n\n" + "\n".join(f"- [{n}]({n}.md)" for n in
          ("classifieur", "scoring", "rag", "signaux", "qualite_messages", "bandit", "segmentation", "courbe_apprentissage", "optimisation_hyperparametres"))
        + "\n\n**Rappel** : toutes ces mesures portent sur des données synthétiques ou annotées par l'équipe. Elles montrent que les "
          "chaînes fonctionnent et permettent de détecter une régression ; elles ne remplacent pas une validation sur des données réelles.\n",
        encoding="utf-8")
    print()
    for c in controles:
        print(f"  {'OK    ' if c[3] else 'ÉCHEC '} {c[0]:<48} {c[1]}  (seuil {c[2]})")
    return 1 if echecs else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sans-scoring", action="store_true", help="saute l'entraînement du scoring (le plus long)")
    sys.exit(main(parser.parse_args().sans_scoring))
