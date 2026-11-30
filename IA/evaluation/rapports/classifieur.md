# Évaluation de la classification des réponses

Jeu de test : 140 réponses écrites à la main (20 par classe).

| Système | F1 macro | Exactitude | Kappa | Rappel désinscription | Désinscriptions auto à tort |
|---|---|---|---|---|---|
| Règles (expressions régulières) | 0.615 | 0.579 | 0.508 | 0.900 | 0 |
| Modèle local + garde-fous (production sans LLM) | 0.935 | 0.936 | 0.925 | 1.000 | 0 |

## F1 par classe

| Classe | Règles (expressions régulières) | Modèle local + garde-fous (production sans LLM) |
|---|---|---|
| intéressé | 0.645 | 0.974 |
| objection | 0.519 | 0.927 |
| pas maintenant | 0.519 | 0.909 |
| mauvaise personne | 0.519 | 0.952 |
| désinscription | 0.947 | 0.976 |
| absence | 0.750 | 0.947 |
| autre | 0.408 | 0.857 |

LLM non évalué : aucune clé GEMINI_API_KEY configurée.


## Erreurs restantes du modèle local (9)

- [intéressé → objection] Merci pour votre message. Nous avons justement un projet de renouvellement des postes, discutons-en.
- [objection → pas maintenant] Cela ne correspond pas à nos besoins actuels.
- [absence → pas maintenant] Bureau fermé pour les fêtes, réouverture le 3 janvier.
- [absence → pas maintenant] En arrêt maladie, je reviens vers vous à mon retour.
- [autre → mauvaise personne] Je ne comprends pas votre message.
- [autre → objection] Votre lien ne fonctionne pas.
- [autre → désinscription] Bonjour, de quelle société parlez-vous ?
- [autre → pas maintenant] Je vais en parler en interne.
- [autre → mauvaise personne] Je prends connaissance de votre message.

![Matrice de confusion](figures/classifieur_confusion.png)
