# Fiche modèle — gb-202611191932

## Usage prévu
Classer les prospects de NexaTech Solutions selon leur probabilité de réponse positive dans les 30 jours après un premier contact,
pour aider un commercial à choisir qui contacter en premier. **Aide au tri uniquement** : aucune exclusion ni décision automatique.

## Modèle
gradient boosting, calibré (régression isotonique). Le score affiché (0 à 100) est le rang centile de la probabilité parmi les
prospects de référence : 85 signifie « mieux classé que 85 % des prospects » ; la probabilité calibrée est affichée à côté. Variables : entreprise et comportement commercial uniquement (secteur, taille, budget,
adéquation au profil idéal, engagement, signaux d'achat, qualité des données, ancienneté du contact). Aucune donnée sur la personne.

## Données
Données d'exemple fictives — générateur Pilotix v1 (graine 42). 3000 lignes ; séparation temporelle : 2250 pour l'entraînement et la calibration, 750 pour le test.
**Les données sont synthétiques** : ces résultats démontrent la chaîne de traitement, pas la performance sur des données réelles.

## Métriques (jeu de test)
| Métrique | Valeur |
|---|---|
| AUC ROC | 0.6137 |
| AUC précision-rappel | 0.2093 |
| Précision / rappel / F1 (top 30 %) | 0.1735 / 0.5413 / 0.2628 |
| Précision top 20 / top 50 | 0.45 / 0.28 |
| Score de Brier | 0.1228 |
| Validation croisée (AUC, 5 plis) | 0.6786 ± 0.0385 |

Références sans IA (AUC) : hasard 0.4909, ancienneté du contact 0.5288, scoring par règles 0.6545.

## Équité
Écart de parité de sélection maximal : 0.2806 ; écart d'égalité des chances maximal : 0.7778
(par secteur, taille et ville, groupes d'au moins 20 prospects). Alerte au-delà de 0,1 : oui.

## Limites et risques
- Données synthétiques : à réentraîner sur des issues réelles dès que quelques centaines sont disponibles.
- Les probabilités sont calibrées sur la période d'entraînement ; la dérive est surveillée chaque semaine (PSI).
- Un score élevé ne remplace pas la qualification par un commercial.

_Généré le 19/11/2026._
