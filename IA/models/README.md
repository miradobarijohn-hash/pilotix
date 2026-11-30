# Modèles entraînés — Pilotix

Ce dossier contient les **modèles entraînés, sérialisés et prêts à recharger**, avec leur manifeste.
Ils sont produits par les scripts du dossier `IA/` : on ne les modifie jamais à la main.

| Fichier | Brique | Modèle | Taille | Résultat sur le test | Produit par |
|---|---|---|---|---|---|
| `scoring_regression_logistique.joblib` | Scoring | Régression logistique calibrée (**meilleur**, actif en démonstration) | 4 Ko | AUC 0,667 | `training/train.py` |
| `scoring_foret_aleatoire.joblib` | Scoring | Forêt aléatoire calibrée | 356 Ko | AUC 0,637 | `training/train.py` |
| `scoring_gradient_boosting.joblib` | Scoring | Gradient boosting calibré | 105 Ko | AUC 0,614 | `training/train.py` |
| `classifieur_reponses.joblib` | Réponses | TF-IDF mots + caractères, régression logistique | 228 Ko | F1 macro 0,935 | `training/entrainer_classifieur_reponses.py` |
| `segmentation_reference.joblib` | Segmentation | Standardisation + k-means (k = 3) + ACP | 3 Ko | silhouette 0,12 | `evaluation/evaluer_segmentation.py` |
| `manifeste.json` | — | empreinte SHA-256, taille, métriques, données, versions des bibliothèques | — | — | automatique |

Le RAG, le bandit et le contrôle qualité n'ont pas de fichier de modèle : le RAG utilise des embeddings (Gemini ou
hachage local, sans apprentissage), le bandit tient des compteurs en base et le contrôle qualité applique des règles.

## Pourquoi `.joblib` et pas `.pkl`

C'est le même format : joblib est du pickle, optimisé pour les gros tableaux numpy et compressé. C'est le format
recommandé par scikit-learn. Renommer un fichier en `.pkl` ne changerait rien à son contenu.

## Recharger et utiliser un modèle

```bash
python IA/models/utiliser_modeles.py                                   # démonstration des trois briques
python IA/models/utiliser_modeles.py --texte "Merci de ne plus m'écrire"
```

```python
from commun import charger_modele          # depuis IA/ ; vérifie l'empreinte et la version de scikit-learn
from app.ai.ml import LoadedModel, predict

bundle = charger_modele("scoring_regression_logistique.joblib")
resultats = predict(LoadedModel("lr", "", bundle), lignes)   # score (rang centile), probabilité, intervalle, contributions

clf = charger_modele("classifieur_reponses.joblib")["pipeline"]
clf.predict(["Rappelez-moi en janvier"])                      # → ['pas maintenant']
```

Le contenu de chaque fichier est un dictionnaire.
- **Scoring** : `pipeline` (préparation des variables + modèle), `calibrator` (isotonique), `ci_bins` (intervalles),
  `reference_probs` (pour le rang centile), `features`, `reference_row`.
- **Réponses** : `pipeline`, `labels`, `version`.
- **Segmentation** : `pipeline`, `pca`, `features`, `traits`.

## Précautions

- **Sécurité** : charger un fichier pickle peut exécuter du code. `charger_modele` refuse tout fichier dont
  l'empreinte diffère du manifeste. Ne jamais charger un `.joblib` reçu d'une source extérieure.
- **Compatibilité** : un pickle scikit-learn n'est garanti qu'avec la même version. Ces fichiers ont été entraînés
  avec scikit-learn 1.9.1, version désormais figée dans `backend/pyproject.toml` (`>=1.9.1,<1.10`). En cas de montée de
  version, réentraîner (quelques minutes) plutôt que convertir. Le backend refuse le classifieur si la version mineure
  diffère et se replie sur les règles.
- **Dépendance au code** : le classifieur référence `app.ai.classify.normalize_reply`. Le backend doit donc être
  importable (`commun.py` s'en charge).
- **Reproductibilité** : à données et versions identiques, le réentraînement redonne exactement le même fichier,
  octet pour octet (même empreinte).

## Lien avec l'application

- **Classifieur de réponses** : `classifieur_reponses.joblib` est la copie exacte de
  `backend/app/ai/assets/reply_classifier.joblib`, le fichier embarqué dans l'image Docker et chargé par l'API.
  Un test vérifie que les deux sont identiques.
- **Scoring** : l'application garde ses propres versions dans le registre du laboratoire IA (table `model_versions`,
  fichiers dans `backend/models/` en local ou sur Cloudinary en production). `python IA/training/train.py --register
  --activate-best` y enregistre les mêmes octets que ceux exportés ici.
- **Segmentation** : en production, elle est recalculée à chaque demande sur les prospects de l'organisation. Le
  fichier exporté ici est une référence pour les notebooks et la démonstration.

Toutes ces données sont **synthétiques** : ces modèles démontrent la chaîne de traitement. Ils devront être
réentraînés sur des issues réelles avant tout usage commercial (voir `../README.md`, « Prochaines étapes »).
