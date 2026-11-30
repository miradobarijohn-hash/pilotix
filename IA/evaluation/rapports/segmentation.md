# Évaluation de la segmentation

1 500 prospects synthétiques, variables : log_employees, log_budget, engagement, need_intensity, urgency, data_quality, score.

| k | Silhouette | Stabilité (ARI moyen, 10 bootstraps) |
|---|---|---|
| 2 | 0.158 |  |
| 3 | 0.123 | 0.520 |
| 4 | 0.115 | 0.377 |
| 5 | 0.112 | 0.303 |
| 6 | 0.111 | 0.268 |
| 7 | 0.115 | 0.425 |
| 8 | 0.115 | 0.328 |

k proposé par le produit (meilleure silhouette entre 3 et 8) : **3**.

Une silhouette inférieure à 0,25 indique des segments peu séparés : sur ces données, les prospects forment un continuum plutôt que des groupes nets. Les segments restent utiles pour adapter le message, mais ne doivent pas être présentés comme des « types » naturels.

## Taux de réponse par segment (k proposé)

| Segment | Traits dominants | Taille | Taux de réponse |
|---|---|---|---|
| 0 | Score faible, Engagement faible, Budget faible | 483 | 0.101 |
| 1 | Qualité des données faible, Intensité du besoin faible, Effectif faible | 450 | 0.138 |
| 2 | Score élevé(e), Intensité du besoin élevé(e), Engagement élevé(e) | 567 | 0.206 |

![Choix de k](figures/segmentation_k.png)
