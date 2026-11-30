# Livraison — ce qui a été corrigé et ajouté

## Correction bloquante
Le backend **ne démarrait pas** : `app/api/v1/__init__.py` importait un module inexistant (`prospecting_import`) et des fichiers
écrits pour une autre structure (`commerce_actions`, `lab_endpoints`, `compliance_copilot`, `services/commerce_engine`,
`services/sequence_dispatcher`, `ai/rag_engine`) qui importent des modèles absents. Ces six fichiers sont déplacés dans
`backend/_orphelins/` (leurs routes existent déjà ailleurs). Après correction : l'application s'importe, 254 opérations
OpenAPI, aucun doublon, `ruff` sans erreur.

## Ajouts (cahier des charges)
- AUTH-09 double authentification TOTP (API + connexion + carte dans le profil)
- §4.11 Idempotency-Key sur factures, avoirs, ventes, envois de devis, factures, relances et messages
- PRO-05 recherche en langage naturel (API + barre dans Prospects)
- TRV-05 aide des raccourcis (touche `?`) · TRV-06 démo guidée `/demo` · TRV-07 page `/a-propos`
- §3 test de charge Locust, tests Playwright + axe-core, couverture en CI
- Tests : `backend/tests/test_extras.py`

## Non vérifié ici
Les tests qui utilisent la base (pytest) n'ont pas pu être exécutés : pas de PostgreSQL avec pgvector dans l'environnement de travail.
À lancer : `docker compose up -d db redis && cd backend && pytest -q`.
