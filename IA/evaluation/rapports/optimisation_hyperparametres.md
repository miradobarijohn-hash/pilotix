# Réglage des hyperparamètres du scoring

Validation : TimeSeriesSplit(5) sur les 75 % les plus anciens. Paramètres retenus seulement si le gain de validation atteint 0.005.

| Modèle | AUC validation (défaut) | AUC validation (réglé) | Retenu | Paramètres | AUC test (défaut) | AUC test (appliqué) |
|---|---|---|---|---|---|---|
| régression logistique | 0.698 | 0.704 | oui | {'C': 0.05} | 0.656 | 0.667 |
| forêt aléatoire | 0.669 | 0.675 | oui | {'max_depth': 8, 'max_features': 0.4703, 'min_samples_leaf': 20, 'n_estimators': 188} | 0.659 | 0.637 |
| gradient boosting | 0.661 | 0.676 | oui | {'l2_regularization': 2.2674, 'learning_rate': 0.03167, 'max_depth': 4, 'max_iter': 323, 'min_samples_leaf': 73} | 0.610 | 0.614 |

L'AUC de test n'a pas servi au choix : elle mesure l'effet réel sur la période la plus récente.
