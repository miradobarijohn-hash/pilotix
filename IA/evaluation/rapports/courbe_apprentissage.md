# Courbe d'apprentissage du scoring

Test temporel fixe (750 prospects les plus récents) ; 5 tirages par taille. AUC du scoring par règles : 0.655.

| Modèle | Taille d'entraînement | Réponses positives (≈) | AUC moyenne | Écart-type |
|---|---|---|---|---|
| régression logistique | 100 | 16 | 0.588 | 0.042 |
| régression logistique | 200 | 32 | 0.608 | 0.037 |
| régression logistique | 400 | 64 | 0.641 | 0.025 |
| régression logistique | 800 | 128 | 0.653 | 0.014 |
| régression logistique | 1600 | 255 | 0.670 | 0.007 |
| régression logistique | 2250 | 359 | 0.671 | 0.000 |
| gradient boosting | 100 | 16 | 0.500 | 0.000 |
| gradient boosting | 200 | 32 | 0.582 | 0.035 |
| gradient boosting | 400 | 64 | 0.602 | 0.043 |
| gradient boosting | 800 | 128 | 0.608 | 0.033 |
| gradient boosting | 1600 | 255 | 0.635 | 0.013 |
| gradient boosting | 2250 | 359 | 0.621 | 0.000 |

## Conclusion

- **régression logistique** : bat les règles de façon stable à partir d'environ 1600 issues (255 réponses positives).
- **gradient boosting** : ne bat pas les règles de façon stable sur ces tailles.

![Courbe d'apprentissage](figures/courbe_apprentissage.png)
