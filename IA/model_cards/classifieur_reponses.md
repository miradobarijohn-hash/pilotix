# Fiche modèle — classifieur local des réponses (reponses-tfidf-v1)

## Usage prévu
Classer la réponse d'un prospect (intéressé, objection, pas maintenant, mauvaise personne, désinscription, absence, autre)
quand le LLM n'est pas disponible. Ordre en production : LLM → ce modèle → expressions régulières.
Garde-fou : si les règles détectent une désinscription explicite, elle l'emporte (manquer une désinscription est la pire erreur).

## Modèle
TF-IDF sur les mots (1-2 grammes) et les caractères (3-5 grammes), régression logistique équilibrée, C = 0.5
(choisi par validation croisée à 5 plis, F1 macro 1.0). Taille : 228 Ko.

## Données
- Entraînement : 1345 réponses générées (reponses_entrainement.csv).
- Test : 140 réponses annotées à la main (reponses_test_manuelles.jsonl), formulations différentes des gabarits d'entraînement.

## Résultats sur le test
| Indicateur | Modèle | Règles |
|---|---|---|
| F1 macro | 0.9347 | 0.6152 |
| Exactitude | 0.9357 | 0.5786 |
| Kappa de Cohen | 0.925 | 0.5083 |
| Rappel « désinscription » | 1.0 | 0.9 |

| Classe | F1 modèle | F1 règles |
|---|---|---|
| intéressé | 0.974 | 0.645 |
| objection | 0.927 | 0.518 |
| pas maintenant | 0.909 | 0.518 |
| mauvaise personne | 0.952 | 0.518 |
| désinscription | 0.976 | 0.947 |
| absence | 0.947 | 0.750 |
| autre | 0.857 | 0.408 |

## Limites
Les gabarits ont été enrichis après une analyse d'erreurs sur ce jeu de test : le score est donc optimiste ; une validation sur de vraies réponses (corrections de la boîte de réception) est nécessaire.
Contrôle de fuite : aucune phrase du test présente dans l'entraînement.
Corpus d'entraînement généré : le modèle doit être réentraîné avec les corrections humaines de la boîte de réception
(exportables) dès qu'il y en a quelques centaines. Les probabilités ne sont pas calibrées : le seuil d'action automatique
sur la désinscription (0,8) s'applique avec le garde-fou par règles.
