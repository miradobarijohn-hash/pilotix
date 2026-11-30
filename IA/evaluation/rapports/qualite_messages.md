# Évaluation du contrôle qualité des messages

30 messages annotés ; 29 entièrement corrects (97%).

Après une première passe, 2 annotations ont été corrigées (« garanti » est aussi un mot à risque de spam) et deux défauts du détecteur ont été corrigés (jetons [CONTACT_n] pris pour des chiffres ; slogan « gagnez du temps » pris pour une affirmation). Le jeu a donc servi à améliorer le détecteur : un nouveau jeu indépendant est souhaitable.

| Alerte | Cas attendus | Vrais positifs | Faux positifs | Oubliés | Précision | Rappel |
|---|---|---|---|---|---|---|
| affirmation non sourcée | 13 | 13 | 1 | 0 | 0.929 | 1.000 |
| donnée manquante | 3 | 3 | 0 | 0 | 1.000 | 1.000 |
| mot spam | 5 | 5 | 0 | 0 | 1.000 | 1.000 |

## Écarts (1)

- attendu ['donnée manquante'], détecté ['affirmation non sourcée', 'donnée manquante'] : Bonjour [CONTACT_1],  Avez-vous un projet cloud cette année ?
