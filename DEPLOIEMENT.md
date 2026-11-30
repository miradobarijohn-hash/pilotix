# Pilotix — lancer en local puis déployer (Render + Vercel)

Trois étapes, dans cet ordre : **(1)** tout lancer en local avec Docker, **(2)** tester en local avec vos services
en ligne (Neon, Upstash, Brevo, Gemini, Cloudinary), **(3)** déployer l'API sur Render et le frontend sur Vercel.
Les étapes 2 et 3 utilisent exactement la même image Docker : ce qui marche en local marchera sur Render.

```
Navigateur ──► Vercel (frontend, réécrit /api/*) ──► Render (API + worker, image Docker)
                                                        ├── Neon (PostgreSQL + pgvector)
                                                        ├── Upstash (Redis : file de tâches, limites, notifications)
                                                        ├── Cloudinary (PDF, fichiers, modèles ML)
                                                        ├── Brevo (e-mails)        └── Gemini (IA)
```

## 1. Tout en local (aucun compte en ligne nécessaire)

```bash
cp backend/.env.example backend/.env          # une seule fois
docker compose up -d --build                  # base, Redis, API, worker, Mailpit, frontend
docker compose exec api python -m scripts.charger_donnees --confirmer   # ≈ 15 min, une seule fois
```

| Adresse | Contenu |
|---|---|
| http://localhost:3000 | application (Nginx sert le frontend et relaie `/api`) |
| http://localhost:8000/api/docs | documentation de l'API |
| http://localhost:8025 | e-mails envoyés (capturés par Mailpit, jamais distribués) |

`charger_donnees` efface tout, charge les 3 000 prospects de `IA/data/datasets` avec leur historique, entraîne le
modèle de scoring et affiche **une seule fois** les trois comptes (Responsable, Commercial, Évaluateur) avec leurs
mots de passe provisoires, à changer à la première connexion.

Commandes utiles : `docker compose logs -f api worker` · `docker compose restart api` · `docker compose down`
(les données restent dans le volume `pgdata`) · `docker compose --profile dev up frontend-dev` (frontend avec
rechargement à chaud sur http://localhost:5173).

## 2. Test local avec vos services en ligne

### 2.1 Renseigner les clés

```bash
cp backend/.env.cloud.example backend/.env.cloud
```

Remplissez `backend/.env.cloud` (le fichier explique où trouver chaque valeur). Il est ignoré par Git et par
Docker : **ne collez jamais ces clés dans le code, un ticket ou une conversation**.

| Variable | Service | Remarque |
|---|---|---|
| `DATABASE_URL` | Neon | collez l'URL telle quelle (`postgresql://…?sslmode=require…`) : elle est convertie automatiquement |
| `REDIS_URL` | Upstash | `rediss://default:…@….upstash.io:6379` (avec deux « s ») |
| `GEMINI_API_KEY` | Google AI Studio | facultatif : sans clé, l'IA utilise ses replis locaux |
| `BREVO_API_KEY`, `EMAIL_FROM` | Brevo | l'expéditeur doit être validé dans Brevo |
| `CLOUDINARY_URL` | Cloudinary | **obligatoire** pour Render (disque effacé à chaque redémarrage) |
| `JWT_SECRET`, `CRON_SECRET`, `BREVO_WEBHOOK_SECRET` | — | `openssl rand -hex 32`, une valeur par secret |
| `DEMO_EMAIL_ALLOWLIST` | — | vos adresses de test : tant que `DEMO_MODE=true`, seuls ces destinataires reçoivent vraiment les e-mails |

### 2.2 Copier les données vers Neon

Charger 3 000 prospects directement sur Neon prendrait des heures (une requête réseau par opération) : on copie la
base locale de l'étape 1 en une fois.

```bash
NEON_URL='postgresql://…(URL directe Neon, sans -pooler)…' sh deploiement/copier_base.sh
```

### 2.3 Lancer l'image de Render en local

```bash
docker compose stop api worker frontend        # libère les ports 8000 et 3000 (la base locale peut rester)
docker compose -f docker-compose.cloud.yml up -d --build
docker compose -f docker-compose.cloud.yml exec api python -m scripts.preparer_cloud
```

`preparer_cloud` teste chaque service (Neon et ses extensions, Upstash, Cloudinary, Brevo, Gemini), envoie les
modèles de scoring sur Cloudinary et réindexe la base de connaissances avec les embeddings Gemini. Il se termine par
« Tout est prêt pour Render » ou par la liste des points à corriger.

Vérifiez ensuite sur http://localhost:3000 : connexion et changement du mot de passe provisoire, génération d'un
message (méthode « LLM » affichée si Gemini répond), PDF d'un devis (servi par Cloudinary), envoi d'un message à une
adresse de `DEMO_EMAIL_ALLOWLIST` (reçu via Brevo), notifications en direct.

Retour au mode local : `docker compose -f docker-compose.cloud.yml down && docker compose up -d`.

## 3. Déploiement

Render et Vercel déploient depuis un dépôt GitHub : poussez le projet (les fichiers `.env*` sont exclus par
`.gitignore`).

### 3.1 API sur Render

1. Render > **New > Blueprint** > choisissez le dépôt : `backend/render.yaml` crée le service web Docker gratuit
   `pilotix-api` (migrations au démarrage, worker dans le même processus).
2. **Environment** : recopiez les valeurs de `backend/.env.cloud`, avec `COOKIE_SECURE=true`,
   `PUBLIC_API_URL=https://<votre-service>.onrender.com` et `FRONTEND_ORIGIN=https://<votre-projet>.vercel.app`.
3. Vérifiez `https://<votre-service>.onrender.com/health` → `{"status":"ok"}`.

### 3.2 Frontend sur Vercel

1. Dans `frontend/vercel.json`, remplacez `pilotix-api.onrender.com` par l'adresse de votre service Render.
2. Vercel > **Add New > Project** > le dépôt, **Root Directory : `frontend`** (Vite est détecté ; `vercel.json`
   fixe la commande de build et les réécritures).
3. Ouvrez l'adresse Vercel : `/api/*` est relayé vers Render, le cookie de session reste sur le domaine Vercel.

### 3.3 Finitions

- **Brevo** : authentifier le domaine d'envoi (SPF, DKIM, DMARC) ; webhook d'événements
  `https://<render>/api/v1/webhooks/brevo/<BREVO_WEBHOOK_SECRET>` ; réponses entrantes (facultatif)
  `https://<render>/api/v1/webhooks/brevo-inbound/<BREVO_WEBHOOK_SECRET>`.
- **GitHub > Settings > Secrets** : `API_URL`, `CRON_SECRET` (tâches planifiées toutes les 15 min, qui réveillent
  aussi le serveur gratuit), `RENDER_DEPLOY_HOOK` (déploiement après les tests), `DATABASE_URL_SYNC` et
  `AGE_PUBLIC_KEY` (sauvegarde chiffrée hebdomadaire).
- Production réelle : `DEMO_MODE=false`, mentions légales (NIF, STAT, RCS) dans Paramètres, et validation de la base
  légale de la prospection (loi n° 2014-038).

## Limites des offres gratuites

| Service | Limite | Effet |
|---|---|---|
| Render | mise en veille après 15 min sans requête, 512 Mo de RAM | premier appel ≈ 1 min ; les tâches planifiées le réveillent |
| Vercel | réécritures vers Render avec délai maximal | le flux de notifications en direct se reconnecte automatiquement |
| Neon | 0,5 Go | la base complète (3 000 prospects) tient largement |
| Upstash | quota mensuel de commandes | worker réglé à une interrogation toutes les 10 s (`WORKER_POLL_SECONDS`) |
| Brevo | 300 e-mails / jour | plafond applicatif à 200 (`EMAIL_DAILY_CAP`) |
| Gemini gratuit | quotas par minute ; contenus utilisables par Google | pseudonymisation activée ; replis locaux si quota atteint |

## Dépannage

- **502 sur `/api` en local** : l'API démarre encore (≈ 30 s) ; `docker compose logs api`.
- **« password authentication failed » / SSL** avec Neon : recopiez l'URL depuis Neon (« Connect ») sans la modifier.
- **Erreurs aléatoires « prepared statement »** : vous utilisez l'URL `-pooler` avec une ancienne version du code ;
  la version actuelle désactive le cache automatiquement.
- **Connexion impossible derrière Vercel** : `COOKIE_SECURE=true` est requis en HTTPS, et `FRONTEND_ORIGIN` doit être
  l'adresse Vercel exacte.
