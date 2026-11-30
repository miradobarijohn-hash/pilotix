# Frontend Pilotix — architecture et conventions

React 19, TypeScript strict, Vite 7, React Router 7, TanStack Query 5, d3 7. Polices IBM Plex Sans / Mono
(texte, chiffres) et Pacifico (logo et touches d'accent uniquement). Pas de framework CSS : variables de thème
dans `src/styles/tokens.css` (clair / sombre), classes utilitaires dans `base.css`, composants dans `components.css`.

## Arborescence

```
src/
├── api/client.ts        fetch + jeton en mémoire + renouvellement de session + erreurs RFC 9457 + SSE + téléchargements
├── api/hooks.ts         useApi (lecture, cache) et useApiMutation (écriture, invalidation, toasts)
├── api/schema.d.ts      types générés depuis l'OpenAPI du backend (npm run api:types) — référence des corps de requête
├── auth/AuthProvider    session, rôle, canWrite / isManager / hasRole
├── components/ui/       Button, Card, Stat, Badge, StatusBadge, TierBadge, ScoreRing, Modal, Drawer, confirm(),
│                        Input, Select, Textarea, Checkbox, SearchInput, FormError, DataTable, Pagination, Tabs,
│                        useTabParam, Segmented, Chips, PageHeader, Dropdown, EmptyState, ErrorState, Callout, toast…
├── components/charts/   d3 : LineChart, BarChart, DonutChart, Sparkline, Gauge, FunnelChart, ScatterPlot,
│                        ContributionChart (explication d'un score), Heatmap
├── layout/              coquille (barre latérale, barre du haut, notifications en direct, recherche Ctrl+K)
├── lib/                 format (money, moneyShort, pct, date, relative, cx…), theme, images (illustrations en ligne)
└── pages/<domaine>/     une page par route (chargée à la demande) ; composants propres au domaine à côté
```

## Règles

1. **Données** : toujours via `useApi(path, query)` et `useApiMutation(method, path, { invalidate, success })`.
   Jamais de données fictives dans le code : tout vient de l'API (`/api/v1`). Les réponses sont en camelCase.
2. **Droits** : le backend applique les rôles (Responsable, Commercial, Évaluateur). Le frontend masque les boutons
   d'écriture si `!canWrite`, et les actions de gestion si `!isManager`. Un 403/404 s'affiche avec `ErrorState`.
3. **Routage** : une liste et sa fiche partagent la même page (`/devis/:id?`) ; la fiche s'ouvre dans un `Drawer`
   et l'URL change (lien partageable, bouton retour du navigateur). Onglets mémorisés avec `useTabParam`.
4. **IA** : toute sortie d'IA indique sa méthode (`method`, `simulation`, `model`), sa confiance et ses sources ;
   rien n'est envoyé sans validation humaine. Les données d'entraînement synthétiques sont signalées.
5. **États** : chargement (squelettes), vide (`EmptyState`, éventuellement avec une illustration de `lib/images`),
   erreur (`ErrorState` + réessayer). Confirmation (`confirm({ danger: true })`) avant toute action irréversible.
6. **Formats** : montants en ariary (`money`, `moneyShort`), dates françaises (`date`, `dateTime`, `relative`),
   chiffres en police à chasse fixe (`.num`).
7. **Responsive** : grilles `.grid-2/3/4` et `.form-grid` ; tableaux `DataTable` transformés en cartes sous 720 px ;
   colonnes secondaires masquées avec `hideBelow`.
8. **Accessibilité** : libellés sur tous les champs, `IconButton` avec `label`, contrastes des deux thèmes,
   animations désactivées si `prefers-reduced-motion`.

## Lancer

```bash
npm install
npm run dev          # http://localhost:3000, /api relayé vers http://localhost:8000
npm run build        # vérification des types + build de production (dist/)
npm run api:types    # régénère src/api/schema.d.ts depuis le backend en marche
```
