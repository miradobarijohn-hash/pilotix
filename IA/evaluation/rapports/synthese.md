# Synthèse des évaluations de l'IA

Générée le 19/11/2026 à 19:34 (UTC). Tous les seuils sont atteints.

| Indicateur | Valeur | Seuil | Statut |
|---|---|---|---|
| Classifieur — F1 macro | 0.935 | ≥ 0.85 | OK |
| Classifieur — rappel désinscription | 1.000 | ≥ 0.95 | OK |
| Classifieur — désinscriptions auto à tort | 0 | ≤ 0 | OK |
| Scoring — meilleure AUC | 0.667 | ≥ 0.6 | OK |
| Scoring — gain sur le hasard | 0.176 | ≥ 0.08 | OK |
| Scoring — alerte de dérive (sans fausse alerte) | True | oui | OK |
| RAG — hit@3 hybride | 0.938 | ≥ 0.85 | OK |
| Signaux — F1 (règles) | 1.000 | ≥ 0.8 | OK |
| Qualité — rappel affirmations non sourcées | 1.000 | ≥ 0.95 | OK |
| Qualité — cas entièrement corrects | 0.967 | ≥ 0.85 | OK |
| Bandit — faux gagnant sans différence | 0.043 | ≤ 0.06 | OK |

## Rapports détaillés

- [classifieur](classifieur.md)
- [scoring](scoring.md)
- [rag](rag.md)
- [signaux](signaux.md)
- [qualite_messages](qualite_messages.md)
- [bandit](bandit.md)
- [segmentation](segmentation.md)
- [courbe_apprentissage](courbe_apprentissage.md)
- [optimisation_hyperparametres](optimisation_hyperparametres.md)

**Rappel** : toutes ces mesures portent sur des données synthétiques ou annotées par l'équipe. Elles montrent que les chaînes fonctionnent et permettent de détecter une régression ; elles ne remplacent pas une validation sur des données réelles.
