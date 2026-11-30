# Évaluation du scoring

Jeu : prospects_synthetiques.csv (3 000 prospects fictifs), séparation temporelle (test = 25 % les plus récents).
Le générateur synthétique repose sur une relation logistique : il favorise mécaniquement la régression logistique.

| Modèle | AUC | AUC-PR | Brier | Validation croisée | Précision top 20 | Écart égalité des chances |
|---|---|---|---|---|---|---|
| régression logistique | 0.667 | 0.242 | 0.120 | 0.720 ± 0.034 | 0.500 | 0.500 |
| forêt aléatoire | 0.637 | 0.219 | 0.122 | 0.685 ± 0.030 | 0.450 | 0.778 |
| gradient boosting | 0.614 | 0.209 | 0.123 | 0.679 ± 0.038 | 0.450 | 0.778 |

Références sans IA (AUC) : hasard 0.4909, ancienneté du contact 0.5288, scoring par règles 0.6545.

**Lecture métier** : en contactant les 20 % de prospects les mieux notés par le meilleur modèle (régression logistique), on obtient
34 % des réponses positives (contre 20 % au hasard).

## Dérive

| | Valeur |
|---|---|
| PSI maximal, période récente stable | 0.0256 |
| PSI maximal, marché changé | 0.5833 |
| Alerte déclenchée sur le marché changé | oui (Engagement) |
| Fausse alerte sur la période stable | non |
| AUC test / marché changé / fiches incomplètes | 0.6667 / 0.7308 / 0.6639 |
| Taux de réponses positives : entraînement / marché changé | 0.1627 / 0.0493 |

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
