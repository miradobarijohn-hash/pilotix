"""Simulation Monte-Carlo : bandit de Thompson contre test A/B à répartition fixe.

Questions pour le mémoire :
1. Combien de réponses perd-on pendant le test (regret) ?
2. Trouve-t-on le bon gagnant à la fin ?
3. Quand il n'y a aucune différence, déclare-t-on à tort un gagnant ?

Utilise le code de production (app/ai/bandit.py). Scénarios réalistes pour Pilotix : taux de réponse de 6 % à 10 %,
200 envois par jour au maximum.

Usage : python IA/evaluation/simuler_bandit.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np

from commun import GRAINE, RAPPORTS, ecrire_json, figure, tableau_md

SCENARIOS = {"écart réel (6 % contre 9 %)": [0.06, 0.09], "trois variantes (6 %, 7 %, 9 %)": [0.06, 0.07, 0.09], "aucune différence (7 % partout)": [0.07, 0.07]}
ENVOIS = 2000
SIMULATIONS = 300
POINTS = 20


def simuler(taux: list[float], algo: str, rng: np.random.Generator) -> dict:
    from app.ai import bandit

    labels = "ABC"[: len(taux)]
    v = [{"label": lab, "sent": 0, "replies": 0} for lab in labels]
    regret, courbe, part_meilleure = 0.0, [], []
    meilleur = int(np.argmax(taux))
    for k in range(1, ENVOIS + 1):
        choix = bandit.choose_variant(v, algo, "replies", rng)
        i = labels.index(choix)
        v[i]["sent"] += 1
        v[i]["replies"] += int(rng.random() < taux[i])
        regret += max(taux) - taux[i]
        if k % (ENVOIS // POINTS) == 0:
            courbe.append(regret)
            part_meilleure.append(v[meilleur]["sent"] / k)
    res = bandit.results(v, "replies", target_sample=ENVOIS // len(taux) // 2, algorithm=algo)
    gagnant = res["leader"] if res["conclusive"] else None
    return {"final": v, "regret": regret, "courbe": courbe, "partMeilleure": part_meilleure, "gagnant": gagnant,
            "bonGagnant": gagnant == labels[meilleur] if len(set(taux)) > 1 else None, "fauxGagnant": gagnant is not None and len(set(taux)) == 1}


def main() -> dict:
    rng = np.random.default_rng(GRAINE)
    sortie, lignes = {}, []
    for nom, taux in SCENARIOS.items():
        sortie[nom] = {}
        for algo in ("A/B classique", "bandit Thompson"):
            runs = [simuler(taux, algo, rng) for _ in range(SIMULATIONS)]
            for x in runs:
                x.pop("final")
            r = {"regretMoyen": round(float(np.mean([x["regret"] for x in runs])), 1),
                 "conclusif": round(float(np.mean([x["gagnant"] is not None for x in runs])), 3),
                 "bonGagnant": round(float(np.mean([bool(x["bonGagnant"]) for x in runs])), 3) if len(set(taux)) > 1 else None,
                 "fauxGagnant": round(float(np.mean([x["fauxGagnant"] for x in runs])), 3) if len(set(taux)) == 1 else None,
                 "courbeRegret": list(np.mean([x["courbe"] for x in runs], axis=0).round(2)),
                 "partMeilleure": list(np.mean([x["partMeilleure"] for x in runs], axis=0).round(3))}
            sortie[nom][algo] = r
            lignes.append([nom, algo, r["regretMoyen"], r["conclusif"], r["bonGagnant"], r["fauxGagnant"]])
            print(f"{nom:<34} {algo:<16} réponses perdues {r['regretMoyen']:>5}  conclusif {r['conclusif']:.2f}  "
                  f"bon gagnant {r['bonGagnant']}  faux gagnant {r['fauxGagnant']}")
    # Sensibilité du seuil de conclusion du bandit (même simulations rejouées, seuil seul modifié)
    from app.ai import bandit

    sensibilite = []
    rng2 = np.random.default_rng(GRAINE + 1)
    for nom_s, taux in (("écart réel (6 % contre 9 %)", SCENARIOS["écart réel (6 % contre 9 %)"]), ("aucune différence (7 % partout)", SCENARIOS["aucune différence (7 % partout)"])):
        finals = [simuler(taux, "bandit Thompson", rng2)["final"] for _ in range(SIMULATIONS)]
        for seuil in (0.95, 0.98, 0.99):
            concl = [bandit.results(f, "replies", ENVOIS // len(taux) // 2, "bandit Thompson", seuil) for f in finals]
            taux_concl = float(np.mean([c["conclusive"] for c in concl]))
            sensibilite.append([nom_s, seuil, round(taux_concl, 3)])
    sortie["sensibiliteSeuilBandit"] = sensibilite
    for ligne in sensibilite:
        print(f"seuil {ligne[1]:.2f}  {ligne[0]:<34} part de tests concluants {ligne[2]:.3f}")
    nom = "écart réel (6 % contre 9 %)"
    xs = np.linspace(ENVOIS / POINTS, ENVOIS, POINTS)
    fig, ax, enr = figure("bandit_regret")
    for algo, style in (("A/B classique", "--"), ("bandit Thompson", "-")):
        ax.plot(xs, sortie[nom][algo]["courbeRegret"], style, color="black", label=algo)
    ax.set(xlabel="Envois", ylabel="Réponses perdues (cumul)", title=f"Coût du test — {nom}")
    ax.legend()
    enr()
    fig, ax, enr = figure("bandit_allocation")
    for algo, style in (("A/B classique", "--"), ("bandit Thompson", "-")):
        ax.plot(xs, sortie[nom][algo]["partMeilleure"], style, color="black", label=algo)
    ax.set(xlabel="Envois", ylabel="Part des envois vers la meilleure variante", ylim=(0, 1), title="Évolution de la répartition")
    ax.legend()
    enr()
    ecrire_json(RAPPORTS / "bandit.json", sortie)
    (RAPPORTS / "bandit.md").write_text(
        f"# Simulation : bandit de Thompson contre A/B classique\n\n{SIMULATIONS} simulations de {ENVOIS} envois par scénario "
        f"(environ 10 jours au plafond de 200 envois par jour).\n\n"
        + tableau_md(["Scénario", "Méthode", "Réponses perdues", "Part de tests concluants", "Bon gagnant", "Faux gagnant"], lignes)
        + "\n\n**Lecture** : le bandit perd moins de réponses pendant le test, au prix d'un test qui conclut moins souvent "
          "(il envoie peu à la variante faible, donc l'écart est moins bien mesuré). Règles de conclusion : A/B classique, p < 0,05, "
          "probabilité d'être la meilleure ≥ 95 % et volume minimal par variante ; bandit, probabilité d'être la meilleure ≥ 95 % "
          "et volume total atteint (règle bayésienne : exiger un minimum par variante empêcherait le bandit de conclure).\n\n"
        + "## Sensibilité du seuil du bandit\n\nAvec un écart réel, « concluant » = bon gagnant trouvé ; sans différence, « concluant » = faux gagnant.\n\n"
        + tableau_md(["Scénario", "Seuil de probabilité d'être la meilleure", "Part de tests concluants"], sensibilite)
        + "\n\nRecommandation : le seuil est un compromis entre rapidité et risque de faux gagnant ; le produit l'expose comme paramètre "
          "et impose de toute façon une validation humaine avant de déclarer un gagnant.\n\n"
        + "![Regret](figures/bandit_regret.png)\n![Répartition](figures/bandit_allocation.png)\n", encoding="utf-8")
    return sortie


if __name__ == "__main__":
    main()
