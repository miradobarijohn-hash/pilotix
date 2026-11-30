# Dossier IA — Pilotix

Ce dossier rassemble tout ce qui permet d'**entraîner, évaluer et expliquer** l'intelligence artificielle de Pilotix :
données de test, scripts d'entraînement, évaluations chiffrées, notebooks pour le mémoire et fiches modèles.

Il ne contient pas une seconde implémentation de l'IA : les scripts importent directement le code de production
(`backend/app/ai/`). Ce qui est mesuré ici est donc exactement ce qui tourne dans l'application.

## Organisation

```
IA/
├── commun.py                     chemins, accès au backend, figures, rapports
├── requirements.txt              dépendances en plus de celles du backend
├── data/
│   ├── generer_donnees.py        génère les jeux synthétiques (graine fixe)
│   ├── FICHE_DONNEES.md          description, construction et biais des données
│   ├── datasets/                 prospects (base, dérive, incomplets), réponses d'entraînement
│   └── annotations/              jeux de TEST annotés à la main (réponses, RAG, signaux, messages)
├── training/
│   ├── train.py                          entraîne et enregistre les modèles de scoring
│   ├── optimiser_hyperparametres.py      réglage par validation croisée temporelle
│   ├── courbe_apprentissage.py           combien d'issues réelles faut-il ?
│   └── entrainer_classifieur_reponses.py classifieur local des réponses (intégré au backend)
├── evaluation/
│   ├── executer_tout.py          lance tout, écrit la synthèse, vérifie les seuils (CI)
│   ├── seuils.json               seuils de non-régression
│   ├── evaluer_scoring.py        modèles, références, calibration, gain, équité, dérive
│   ├── evaluer_classifieur.py    règles / modèle local / LLM sur 140 réponses manuelles
│   ├── evaluer_rag.py            vecteurs / mots-clés / hybride sur 32 questions
│   ├── evaluer_signaux.py        détection des signaux d'achat sur 45 textes
│   ├── evaluer_qualite_messages.py  alertes du contrôle qualité sur 30 messages
│   ├── simuler_bandit.py         bandit de Thompson contre A/B classique (Monte-Carlo)
│   ├── evaluer_segmentation.py   choix de k et stabilité des segments
│   └── rapports/                 rapports Markdown, JSON et figures (générés)
├── models/                       MODÈLES ENTRAÎNÉS (.joblib) + manifeste.json (empreintes, métriques, versions)
│   └── utiliser_modeles.py       recharge les modèles (empreinte vérifiée) et fait des prédictions
├── notebooks/                    7 notebooks exécutés (graphiques inclus) + construire_notebooks.py
├── model_cards/                  fiches modèles (générées)
└── tests/test_ia.py              tests rapides : reproductibilité, fuite, garde-fous, artefacts
```

## Tout relancer

Depuis la racine du projet, avec l'environnement du backend :

```bash
pip install -e "backend[dev,explain]" -r IA/requirements.txt

python IA/data/generer_donnees.py                    # 1. données (quelques secondes)
python IA/training/entrainer_classifieur_reponses.py # 2. classifieur de réponses → backend/app/ai/assets/ + IA/models/
python IA/training/optimiser_hyperparametres.py      # 3. hyperparamètres du scoring (≈ 4 min) → backend/app/ai/assets/
python IA/training/courbe_apprentissage.py           # 4. courbe d'apprentissage (≈ 30 s)
python IA/training/train.py                          # 5. modèles de scoring → IA/models/ (≈ 1 min)
python IA/evaluation/executer_tout.py                # 6. toutes les évaluations + seuils (≈ 2 min) ; exporte la segmentation
python IA/notebooks/construire_notebooks.py          # 7. notebooks exécutés (≈ 2 min)
pytest IA/tests -q                                   # 8. tests rapides (dont le rechargement des modèles exportés)
python IA/models/utiliser_modeles.py                 # démonstration : prédictions avec les fichiers exportés
python IA/training/train.py --register --activate-best   # enregistre aussi les modèles de scoring dans la base
```

Aucune clé d'API n'est nécessaire. Si `GEMINI_API_KEY` est définie, les évaluations ajoutent automatiquement le LLM
(classification, signaux) et les embeddings Gemini (RAG) à la comparaison.

## Résultats (données synthétiques ou annotées)

| Brique | Indicateur | Résultat | Référence |
|---|---|---|---|
| Classification des réponses | F1 macro / kappa | **0,935 / 0,925** (modèle local) | 0,615 / 0,508 (règles) |
| | Rappel « désinscription » | **1,00** | 0,90 (règles) |
| | Désinscriptions automatiques à tort | **0** | — |
| Scoring | AUC sur test temporel (meilleur : régression logistique) | **0,667** | hasard 0,49 ; ancienneté 0,53 ; règles 0,65 |
| | Réponses obtenues en contactant les 20 % mieux notés | **34 %** | 20 % au hasard |
| | Dérive : PSI maximal (marché changé / période stable) | **0,58 / 0,03** | alerte au-delà de 0,2 |
| RAG | hit@3 (hybride, embeddings locaux) | **0,94** | mots-clés seuls 0,97 |
| Signaux d'achat | F1 (règles) | 1,00 (jeu complaisant, voir limites) | — |
| Contrôle qualité | Rappel des affirmations non sourcées | **1,00** | 97 % des cas entièrement corrects |
| Tests A/B | Réponses perdues pendant le test (6 % contre 9 %) | **11** (bandit) | 30 (A/B classique) |
| | Faux gagnant quand il n'y a pas de différence | **4,3 %** (bandit, seuil 0,98) | 4,3 % (A/B) |
| Segmentation | Silhouette / stabilité (ARI) pour k = 3 | 0,12 / 0,52 | taux de réponse de 10 % à 21 % selon le segment |

Le détail, les figures et les erreurs restantes sont dans `evaluation/rapports/` (point d'entrée : `synthese.md`).

## Améliorations apportées par ce travail

1. **Classifieur de réponses entraîné** (TF-IDF mots et caractères + régression logistique), intégré au backend entre
   le LLM et les règles : F1 de 0,62 à 0,94, robuste aux fautes et aux phrases sans accents. Deux garde-fous : une
   désinscription explicite l'emporte toujours ; une désinscription « devinée » par le modèle n'est jamais appliquée
   automatiquement (relecture humaine).
2. **Règle d'arrêt bayésienne du bandit** : l'ancienne règle (minimum d'envois par variante) empêchait le bandit de
   conclure (4 % de tests concluants) ; la nouvelle (probabilité d'être la meilleure ≥ 0,98 et volume total atteint)
   conclut, avec un taux de faux gagnant aligné sur l'A/B classique (seuil choisi par simulation).
3. **Contrôle qualité des messages** : deux faux positifs corrigés (jetons `[CONTACT_n]` pris pour des chiffres,
   slogans pris pour des affirmations).
4. **Hyperparamètres du scoring** réglés par validation croisée temporelle et appliqués automatiquement à
   l'entraînement (`backend/app/ai/assets/scoring_hyperparametres.json`).
5. **Générateur enrichi** : scénario de dérive et valeurs manquantes, pour tester l'alerte PSI et la robustesse.
6. **Garde de non-régression** : `executer_tout.py` échoue si un indicateur passe sous son seuil (branché sur la CI).
7. **Contrôle automatique de fuite** entre données d'entraînement et de test du classifieur.
8. **Modèles exportés** dans `models/` avec manifeste (SHA-256, métriques, données, versions) et chargeur vérifié ;
   scikit-learn figé en version mineure, le backend refuse un classifieur entraîné avec une autre version.
9. **Règle de désinscription corrigée** : « ne plus m'écrire / m'envoyer » (élision) et « me retirer de votre liste »
   n'étaient pas reconnus ; et une désinscription explicite que le modèle voyait avec peu d'assurance n'était pas
   appliquée. Rappel des règles seules : 0,85 → 0,90.

## Ce que disent honnêtement ces résultats

- **Données synthétiques** : elles prouvent que les chaînes fonctionnent, pas que les modèles seraient bons en réel.
  Le générateur est logistique : il favorise la régression logistique.
- **Courbe d'apprentissage** : sur ces données, le modèle ML ne bat le scoring par règles de façon stable qu'à partir
  d'environ **1 600 prospects avec issue connue (≈ 255 réponses positives)**. D'ici là, le scoring par règles reste le
  bon choix par défaut ; c'est un argument pour la soutenance.
- **Réglage des hyperparamètres** : il améliore la validation des trois modèles mais dégrade la forêt aléatoire sur le
  test (0,659 → 0,637) : exemple concret de sur-ajustement à la validation, sur un test de 750 prospects (écart-type
  de l'AUC ≈ 0,03).
- **Dérive** : sous un marché changé, l'AUC peut rester bonne alors que les probabilités deviennent fausses (taux de
  réponse divisé par trois) : c'est la calibration qui casse, d'où l'alerte PSI et le réentraînement.
- **RAG** : avec des embeddings locaux, l'hybride n'apporte rien de plus que les mots-clés ; de vrais embeddings
  (Gemini) sont l'amélioration attendue pour gérer les reformulations.
- **Jeux annotés** : faits par l'équipe ; ceux des signaux et des messages ont servi à corriger le système. Leurs
  scores sont optimistes et doivent être revalidés sur des données réelles.

## Prochaines étapes conseillées

1. Exporter les corrections humaines de la boîte de réception et réentraîner le classifieur sur de vraies réponses.
2. Dès ~1 600 issues réelles, réentraîner le scoring et comparer aux règles avec `courbe_apprentissage.py`.
3. Évaluer le RAG avec les embeddings Gemini (il suffit de définir la clé) et ajuster la fusion si besoin.
4. Constituer un jeu de signaux à partir des signaux validés ou rejetés dans l'application.
5. Faire noter un échantillon de messages par des commerciaux pour valider l'IA juge (corrélation de Spearman,
   déjà calculée par le laboratoire de l'application).
