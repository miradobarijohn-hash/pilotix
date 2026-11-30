# Simulation : bandit de Thompson contre A/B classique

300 simulations de 2000 envois par scénario (environ 10 jours au plafond de 200 envois par jour).

| Scénario | Méthode | Réponses perdues | Part de tests concluants | Bon gagnant | Faux gagnant |
|---|---|---|---|---|---|
| écart réel (6 % contre 9 %) | A/B classique | 30.000 | 0.767 | 0.767 |  |
| écart réel (6 % contre 9 %) | bandit Thompson | 11.400 | 0.420 | 0.420 |  |
| trois variantes (6 %, 7 %, 9 %) | A/B classique | 33.400 | 0.263 | 0.263 |  |
| trois variantes (6 %, 7 %, 9 %) | bandit Thompson | 18.800 | 0.063 | 0.063 |  |
| aucune différence (7 % partout) | A/B classique | 0.000 | 0.043 |  | 0.043 |
| aucune différence (7 % partout) | bandit Thompson | 0.000 | 0.043 |  | 0.043 |

**Lecture** : le bandit perd moins de réponses pendant le test, au prix d'un test qui conclut moins souvent (il envoie peu à la variante faible, donc l'écart est moins bien mesuré). Règles de conclusion : A/B classique, p < 0,05, probabilité d'être la meilleure ≥ 95 % et volume minimal par variante ; bandit, probabilité d'être la meilleure ≥ 95 % et volume total atteint (règle bayésienne : exiger un minimum par variante empêcherait le bandit de conclure).

## Sensibilité du seuil du bandit

Avec un écart réel, « concluant » = bon gagnant trouvé ; sans différence, « concluant » = faux gagnant.

| Scénario | Seuil de probabilité d'être la meilleure | Part de tests concluants |
|---|---|---|
| écart réel (6 % contre 9 %) | 0.950 | 0.677 |
| écart réel (6 % contre 9 %) | 0.980 | 0.387 |
| écart réel (6 % contre 9 %) | 0.990 | 0.223 |
| aucune différence (7 % partout) | 0.950 | 0.120 |
| aucune différence (7 % partout) | 0.980 | 0.033 |
| aucune différence (7 % partout) | 0.990 | 0.020 |

Recommandation : le seuil est un compromis entre rapidité et risque de faux gagnant ; le produit l'expose comme paramètre et impose de toute façon une validation humaine avant de déclarer un gagnant.

![Regret](figures/bandit_regret.png)
![Répartition](figures/bandit_allocation.png)
