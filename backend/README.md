# Pilotix — backend

API de Pilotix : gestion commerciale (ventes, devis, factures, stock, pipeline) et prospection assistée par l'IA
(enrichissement, scoring expliqué, rédaction sourcée, séquences, analyse des réponses, laboratoire IA, conformité).
Elle implémente le cahier des charges `documentation/Cahier_des_charges_Pilotix.docx`.

- **Stack** : Python 3.12, FastAPI, SQLAlchemy 2 (asynchrone), Alembic, PostgreSQL 16 + pgvector + pg_trgm, Redis, arq,
  scikit-learn, SHAP, Gemini (google-genai), Brevo, Cloudinary.
- **246 routes** sous `/api/v1`, documentation interactive sur `/api/docs` (désactivée en production).
- **41 tests** de bout en bout (pytest), dont les scénarios de recette R1 à R11 du cahier des charges.

## Démarrer en local

Prérequis : Docker. Depuis la racine du projet :

```bash
cp backend/.env.example backend/.env
docker compose up -d --build   # db, redis, mailpit, api, worker et frontend
docker compose exec api python -m scripts.charger_donnees --confirmer   # données du dossier IA + 3 comptes + modèles (≈ 15 min)
```

- API : http://localhost:8001/api/docs (le `docker-compose.yml` publie le port 8001)
- E-mails envoyés (capturés par Mailpit, jamais distribués) : http://localhost:8025
- Frontend : http://localhost:3000 (service `frontend` : build Vite servi par Nginx, `/api` relayé vers l'API ; voir `frontend/README.md`).

Le script `charger_donnees` efface toute la base, charge les 3 000 prospects de `IA/data/datasets` (ceux sur lesquels
les modèles du dossier IA sont entraînés), rejoue leur historique (messages, réponses classées, devis, factures, ventes,
opportunités), entraîne et active le modèle de scoring, puis crée **trois comptes** : `responsable@`, `commercial@` et
`evaluateur@nexatech.example`. Leurs mots de passe sont **provisoires**, affichés une seule fois, et doivent être changés
à la première connexion (le serveur refuse toute autre action avant). Le Responsable gère ensuite les comptes depuis
l'écran Utilisateurs : création avec mot de passe provisoire ou invitation par e-mail, modification (nom, e-mail, rôle,
objectif, statut), réinitialisation du mot de passe, suppression (anonymisation et transfert du portefeuille).

`scripts/seed_demo.py` reste disponible pour un petit jeu de démonstration rapide (tests manuels).

Pour un vrai déploiement, on ne charge pas la démonstration : on crée le premier Responsable, qui invite ensuite son équipe.

```bash
docker compose exec api python -m scripts.create_admin --email dg@entreprise.mg --name "Nom Prénom" --org "Entreprise"
```

### Sans Docker (développement)

```bash
python3.12 -m venv .venv && . .venv/bin/activate
pip install -e ".[dev,explain]"
alembic upgrade head
uvicorn app.main:app --reload            # API
arq app.workers.settings.WorkerSettings  # tâches de fond (autre terminal)
pytest -q                                # tests (base pilotix_test créée par scripts/init-db.sql)
```

## Fonctionnement sans clé d'API

Toutes les fonctions marchent sans aucun service payant ni clé : c'est voulu pour la démonstration et les tests.

| Service absent | Repli utilisé | Signalé à l'écran |
|---|---|---|
| Gemini / LLM | Modèles de phrases sourcés, classification et intentions par règles, copilote par mots-clés | `method: "template"`, `"règles"`, `"mots-clés"`, `simulation: true` |
| Embeddings Gemini | Embedding local par hachage (recherche hybride toujours active) | `embeddingModel: "local-hash-768"` |
| Brevo | SMTP vers Mailpit (local) ou console (tests) | état des intégrations |
| Cloudinary | Stockage local, liens signés à durée limitée | état des intégrations |
| SHAP | Contributions par ablation (additivité exacte conservée) | — |

Dès que `GEMINI_API_KEY` est renseignée, la passerelle IA (`app/ai/gateway.py`) l'utilise, avec bascule vers le
fournisseur de secours (`FALLBACK_LLM_*`, format OpenAI : Groq, Mistral…) puis vers les replis ci-dessus.

## Architecture

```
app/
├── main.py            application, middlewares (identifiant de requête, en-têtes de sécurité, CORS)
├── core/              configuration, sécurité (Argon2, JWT, jetons signés), erreurs RFC 9457, Redis, logs JSON masqués
├── db/                session asynchrone, base déclarative, crochets « après validation » pour les tâches
├── models/            53 tables (core, crm, sales, outreach, compliance)
├── repositories/      filtrage automatique par organisation et par propriétaire (404 hors périmètre)
├── services/          logique métier : comptes, scoring, documents, stock, messages, séquences, réponses, conformité…
├── ai/                passerelle LLM, pseudonymisation, RAG, qualité, génération, classification, ML, SHAP, bandit, segments
├── integrations/      e-mail (Brevo/SMTP/console), stockage (Cloudinary/local), fournisseurs LLM, lecture web (robots.txt)
├── workers/           tâches arq et planification
└── templates/         e-mails transactionnels (Jinja2)
scripts/               seed_demo.py, create_admin.py, start.sh, init-db.sql
../IA/training/        train.py : entraînement, évaluation et fiches modèles hors serveur
```

Principes appliqués partout :

- **Droits côté serveur** : Responsable, Commercial (ses comptes et ceux non attribués), Évaluateur (lecture seule,
  données personnelles pseudonymisées). Une ressource hors périmètre renvoie 404, pas 403.
- **Aucun envoi sans validation humaine** ; garde-fous à l'envoi : qualité minimale, alertes bloquantes, désinscription,
  liste d'exclusion, base légale, e-mail invalide, 3 messages maximum par contact sur 14 jours, plafond quotidien Brevo.
- **Journal d'audit en ajout seul, chaîné par hash** (`GET /api/v1/audit/verify` détecte toute altération).
- **Factures immuables après émission** (correction par avoir), numérotation continue sans trou (verrou de ligne).
- **Pseudonymisation** des noms, e-mails et téléphones avant tout envoi à un service d'IA externe.
- **Tâches mises en file après la validation** de la transaction (le worker voit toujours des données enregistrées).

## L'IA en bref

- **Scoring par règles** : barème du prototype Pilotix (ICP 40 %, engagement 25 %, besoin 20 %, urgence 15 %), signaux
  d'achat (poids divisé par deux tant qu'ils ne sont pas vérifiés). La somme des contributions égale exactement le score.
- **Scoring ML** : régression logistique, forêt aléatoire, gradient boosting ; séparation temporelle, validation croisée
  à 5 plis, calibration isotonique, intervalle de confiance par bootstrap, équité par secteur, taille et ville,
  comparaison au hasard, à l'ancienneté du contact et aux règles, dérive (PSI). Le score affiché est le **rang centile**
  de la probabilité parmi les prospects de référence (85 = mieux classé que 85 %) ; la probabilité calibrée est affichée
  à côté. Les données d'entraînement sont **synthétiques** (graine fixe) et signalées comme telles partout.
- **RAG** : découpage ~500 mots avec chevauchement, embeddings 768 dimensions, recherche hybride vecteurs + plein texte
  français fusionnée par rang réciproque, citations [n] vérifiées dans le texte source (chiffres compris).
- **Classification des réponses** : 7 classes ; LLM (sortie JSON contrainte), puis **classifieur local entraîné**
  (TF-IDF + régression logistique, `app/ai/assets/reply_classifier.joblib`, empreinte vérifiée), puis règles.
  Désinscription appliquée si confiance ≥ 0,8 et formulation explicite, sinon relecture humaine et envois suspendus.
  Sur 140 réponses annotées à la main : F1 0,94 (règles seules : 0,62), aucune désinscription automatique à tort.
- **Tests A/B** : bandit de Thompson (10 % d'exploration minimale) ou répartition fixe, intervalles de Wilson,
  probabilité d'être la meilleure, calcul de taille d'échantillon, refus de déclarer un gagnant non concluant.

Les évaluations détaillées (scoring, classifieur, RAG, signaux, qualité, bandit, segmentation), la courbe d'apprentissage,
les notebooks, les fiches modèles et les modèles entraînés exportés (`IA/models/*.joblib`, avec manifeste) sont dans le
dossier `IA/` (voir `IA/README.md`). Les hyperparamètres du scoring et le
seuil de conclusion du bandit (0,98) y ont été choisis par validation et simulation.

## Mise en ligne gratuite

1. **Neon** : créer la base ; l'URL devient `DATABASE_URL=postgresql+asyncpg://…?ssl=require`.
2. **Upstash** : créer un Redis ; `REDIS_URL=rediss://…`.
3. **Brevo** : authentifier le domaine d'envoi (SPF, DKIM, DMARC), créer la clé d'API, déclarer les webhooks
   `https://<api>/api/v1/webhooks/brevo/<BREVO_WEBHOOK_SECRET>` et, pour les réponses,
   `https://<api>/api/v1/webhooks/brevo-inbound/<BREVO_WEBHOOK_SECRET>` (MX du sous-domaine `EMAIL_REPLY_DOMAIN` vers Brevo).
4. **Cloudinary** : `CLOUDINARY_URL` ; autoriser la diffusion des PDF dans les paramètres de sécurité.
5. **Google AI Studio** : `GEMINI_API_KEY`.
6. **Render** : nouveau Blueprint à partir de `render.yaml` (service Docker gratuit, worker dans le même processus).
   Les migrations s'appliquent au démarrage. Créer ensuite le premier Responsable depuis le shell Render.
7. **GitHub** : secrets `RENDER_DEPLOY_HOOK`, `API_URL`, `CRON_SECRET` (tâches planifiées toutes les 15 minutes),
   `DATABASE_URL_SYNC` et `AGE_PUBLIC_KEY` (sauvegarde chiffrée hebdomadaire), `DATABASE_URL`, `REDIS_URL`,
   `CLOUDINARY_URL` (entraînement manuel des modèles).
8. **Vercel** (frontend) : réécrire `/api/*` vers l'adresse Render pour que le cookie de session soit « first-party ».

Le serveur gratuit s'endort après 15 minutes sans requête : le premier appel prend environ une minute.

## Écarts assumés par rapport au cahier des charges

- **PDF** : fpdf2 au lieu de WeasyPrint. Python pur, sans bibliothèque système, plus léger en mémoire sur Render
  (police DejaVu pour les accents).
- **Score ML** : affiché en rang centile (voir plus haut) ; la probabilité seule rendait les paliers inutilisables
  avec un taux de réponse de base d'environ 16 %.
- **Fonctions d'appel du LLM** : le copilote fait choisir l'outil par une sortie JSON contrainte plutôt que par l'API
  de « function calling », pour rester compatible avec le fournisseur de secours. Le principe (liste fermée d'outils,
  aucun SQL, droits appliqués) est inchangé.
- **Non réalisé côté serveur** : synchronisation
  réelle WhatsApp, agenda Google et CRM tiers (cartes « non configuré »), langue malgache pour la génération (paramètre
  accepté, qualité non évaluée).

## Points à valider avant un usage réel

Taux de TVA (20 % par défaut), mentions légales des factures (NIF, STAT, RCS), durée de conservation (3 ans sans
interaction), base légale de la prospection au regard de la loi n° 2014-038 : à faire valider par le comptable et un
juriste. Sur l'offre gratuite de Gemini, les contenus envoyés peuvent servir à Google : garder la pseudonymisation
activée ou passer à l'offre payante avant de traiter des données réelles.

## Compléments ajoutés avant livraison

| Réf. | Ajout | Où |
|---|---|---|
| AUTH-09 | Double authentification TOTP (RFC 6238, sans dépendance) : `POST /auth/2fa/setup`, `/2fa/enable`, `/2fa/disable` ; code demandé à la connexion (`totpCode`, erreur `totp_required`). Optionnelle pour tous (non imposée au Responsable, pour ne pas verrouiller un compte sans second facteur). | `app/services/totp.py`, `app/api/v1/auth.py` |
| §4.11 | `Idempotency-Key` étendue aux créations de facture et de vente, aux avoirs, et aux envois (devis, facture, relance, message) | `app/api/v1/documents.py`, `messages.py` |
| PRO-05 | Recherche en langage naturel : `POST /accounts/nl-search` traduit une phrase en filtres visibles (règles, sans LLM) | `app/services/nl_search.py` |
| §3 | Test de charge Locust (p95 < 500 ms) | `tests/load/locustfile.py` |
| §3 | Couverture mesurée en CI (seuil 70 % bloquant avec `COVERAGE_ENFORCE=true`) | `.github/workflows/backend-ci.yml` |

Frontend : pages « Démo guidée » (`/demo`, TRV-06) et « À propos » (`/a-propos`, TRV-07), aide des raccourcis (touche `?`, TRV-05),
carte 2FA dans le profil, barre de recherche en langage naturel dans Prospects, tests Playwright + axe-core (`frontend/e2e`, workflow `e2e.yml`).
