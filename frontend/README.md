# Pilotix — frontend

Interface web de Pilotix : gestion commerciale (ventes, devis, factures, catalogue, stock, pipeline) et prospection
assistée par l'IA (scoring expliqué, rédaction sourcée, réponses classées, séquences et tests A/B, base de
connaissances, laboratoire IA, conformité). Elle est entièrement branchée sur l'API du dossier `backend/` :
aucune donnée n'est codée en dur.

- **Stack** : React 19, TypeScript strict, Vite 7, React Router 7, TanStack Query 5, **d3.js** 7 pour les graphiques,
  lucide-react pour les icônes.
- **Typographie** : IBM Plex Sans (texte), IBM Plex Mono (chiffres et références), Pacifico (logo et touches
  d'accent) — polices auto-hébergées (`@fontsource`), aucune requête vers un service tiers.
- **Thèmes** : clair, sombre ou automatique (préférence du système), mémorisé dans le navigateur.
- **Responsive** : barre latérale repliable, tableaux transformés en cartes sur mobile (≥ 360 px).
- **Rôles** : Responsable, Commercial et Évaluateur (lecture seule, données pseudonymisées). Les droits sont
  appliqués par le backend ; l'interface masque simplement ce qui n'est pas permis.

## Lancer

### Avec Docker (tout le projet)

Depuis la racine :

```bash
cp backend/.env.example backend/.env
docker compose up -d --build                    # base, Redis, API, worker, Mailpit et frontend
docker compose exec api python -m scripts.seed_demo --reset --with-model
```

- Application : http://localhost:3000 (Nginx sert le build et relaie `/api` vers l'API)
- API : http://localhost:8000/api/docs — e-mails capturés : http://localhost:8025
- Variante avec rechargement à chaud : `docker compose --profile dev up frontend-dev` → http://localhost:5173

### En développement local

```bash
cd frontend
npm install
npm run dev        # http://localhost:3000 ; /api est relayé vers http://localhost:8000 (API_PROXY_TARGET)
npm run build      # vérification des types + build de production dans dist/
```

Comptes de démonstration : `responsable@pilotix.demo`, `miora@pilotix.demo` (commercial), `jury@pilotix.demo`
(évaluateur). Le mot de passe est celui de `DEMO_PASSWORD` au chargement de la démonstration.

## Sécurité

- Jeton d'accès (15 min) **en mémoire uniquement** ; session longue par cookie `httpOnly` limité à `/api/v1/auth`,
  renouvelé avec l'en-tête `X-Requested-With: pilotix` (protection CSRF exigée par le backend).
- Même origine pour le navigateur (proxy Vite, Nginx ou réécriture Vercel) : pas de CORS, cookie « first-party ».
- Nginx : CSP stricte (`script-src 'self'`, sans script en ligne), `X-Frame-Options: DENY`, `nosniff`,
  `X-Forwarded-For` réécrit (une IP ne peut pas être usurpée pour contourner les limites de connexion).
- Flux en direct (notifications, génération de messages) lus avec `fetch` : le jeton passe dans l'en-tête, jamais
  dans l'URL.

## Identité visuelle

Fichiers dans `public/`, générés par `python scripts/generer_identite.py` (Chrome sans interface, Pillow, fontTools) :

| Fichier | Usage |
|---|---|
| `logo.svg`, `logo.png` (512 px) | symbole seul (P et flèche montante, dégradé magenta → violet → cyan) |
| `logo-full.svg/.png`, `logo-full-dark.svg/.png` | symbole + « Pilotix » en Pacifico (fond clair / fond sombre) |
| `favicon.ico` (16 à 64 px), `favicon.svg`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png` | onglet, mobile, application installable (`manifest.webmanifest`) |
| `loader.svg` (animé), `loader.gif`, `loader-dark.gif` | chargement (application, e-mails, documents) |
| `og-image.png` | aperçu lors d'un partage de lien |

Les illustrations des pages viennent d'Unsplash (licence libre), chargées en ligne avec un repli silencieux.

## Mise en ligne gratuite (Vercel)

Importer le dossier `frontend/` dans Vercel : `vercel.json` réécrit `/api/*` vers l'API Render (remplacer
`pilotix-api.onrender.com` par l'adresse réelle) et renvoie toutes les autres routes vers `index.html`. Côté
backend, `FRONTEND_ORIGIN` doit pointer vers l'adresse Vercel (liens d'activation et de réinitialisation).

## Organisation du code

Voir [ARCHITECTURE.md](ARCHITECTURE.md). L'ancien prototype (données fictives en mémoire) est conservé dans
`archive/prototype-v1/` pour référence ; il n'est plus compilé.
