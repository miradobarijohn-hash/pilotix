Fichiers retirés de `app/` parce qu'ils empêchaient le démarrage de l'API : ils importent des modules qui n'existent pas
(`app.models.commerce`, `app.models.user`, `app.models.ml`, `app.models.stock`, `app.models.knowledge`, `app.models.compliance`) et doublonnent des routes déjà fournies
par `app/api/v1/documents.py` (paiements, avoirs, devis → facture), `compliance.py` (export/effacement), `insights.py` (copilote), `lab.py` (modèles, seuil, bandit), `services/knowledge.py` et `services/sequences.py`.
Conservés ici pour mémoire uniquement ; ne pas les remettre dans `app/`.
