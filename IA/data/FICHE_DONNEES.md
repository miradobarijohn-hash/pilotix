# Fiche des données — dossier IA

Toutes les données de ce dossier sont **fictives**. NexaTech Solutions est une entreprise de démonstration ; aucune
donnée personnelle réelle n'est utilisée. Les e-mails éventuels utilisent le domaine réservé `.example`.

## Jeux générés (`datasets/`, reproductibles : `python IA/data/generer_donnees.py`, graine 42)

| Fichier | Lignes | Usage | Construction |
|---|---|---|---|
| `prospects_synthetiques.csv` | 3 000 | Entraînement et test du scoring | Prospects tirés au hasard (secteur, taille, budget, signaux, engagement…) ; issue « réponse positive sous 30 jours » tirée selon une relation logistique bruitée (≈ 16 % de positifs). |
| `prospects_derive.csv` | 1 500 | Test de la détection de dérive | Même générateur, marché changé : plus de secteurs hors profil idéal, engagement plus faible, taux de réponse divisé par trois. |
| `prospects_incomplets.csv` | 1 500 | Robustesse | 20 % d'effectifs ou de budgets inconnus. |
| `reponses_entrainement.csv` | ≈ 1 345 | Entraînement du classifieur de réponses | Gabarits par classe (début, cœur, fin) + bruit : sans accents, minuscules, majuscules, fautes de frappe, anglais. |

Colonnes du scoring : voir `backend/app/ai/features.py` (17 variables : secteur, type d'offre, origine, effectif et
budget en logarithme, sous-scores d'adéquation au profil idéal, engagement, besoin, urgence, signaux, qualité des
données, ancienneté du contact). Colonnes de contrôle : `label`, `created_at` (ordre temporel), `city`, `size_bucket`
(équité), `rules_score` (référence du scoring par règles).

**Biais connus**
- La relation logistique du générateur avantage mécaniquement la régression logistique.
- Les effets (engagement, signaux…) ont été choisis par l'équipe : les modèles retrouvent ce qu'on y a mis.
- Les gabarits de réponses sont plus réguliers que de vraies réponses (validation croisée à 1,0 : non significative).

## Jeux annotés à la main (`annotations/`, jamais générés)

| Fichier | Taille | Contenu |
|---|---|---|
| `reponses_test_manuelles.jsonl` | 140 | Réponses de prospects, 20 par classe, formulées différemment des gabarits (cas difficiles, anglais, sans accents). Contrôle automatique : aucune phrase présente à l'entraînement. |
| `rag_questions.jsonl` | 32 | Questions et document attendu dans la base de connaissances de démonstration. |
| `signaux_textes.jsonl` | 45 | Extraits d'articles, offres d'emploi, annonces ; types de signaux attendus (dont 11 textes sans signal). |
| `messages_cas_test.jsonl` | 30 | Messages avec sources et alertes attendues (affirmation non sourcée, promesse chiffrée, mot de spam, champ vide). |

**Limites** : annotations faites par l'équipe du projet, qui connaît aussi les règles et les modèles. Les jeux de
signaux et de messages ont servi à corriger le système (analyse d'erreurs) : leurs scores sont optimistes. Avant un
usage réel, constituer de nouveaux jeux à partir de données réelles anonymisées (corrections de la boîte de
réception, signaux validés ou rejetés dans l'application, notes humaines des messages).
