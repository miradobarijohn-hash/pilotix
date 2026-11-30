# PROSPECT PILOT — Cahier des charges complet pour Lovable

> **Mode d'emploi.** Ce fichier contient le prompt complet pour générer le frontend React de Prospect Pilot, une plateforme de prospection commerciale boostée par l'IA (projet de master professionnel IA).
>
> **Ne collez pas tout d'un seul coup.** Lovable donne de meilleurs résultats par étapes :
> 1. Collez la **PARTIE A** (contexte, stack, design, modèle de données) en premier.
> 2. Collez ensuite les **phases de la PARTIE C**, une par une, en vérifiant le résultat entre chaque phase.
> 3. La **PARTIE B** est la référence détaillée de toutes les pages et fonctions. Les phases y renvoient.

---

# PARTIE A — CONTEXTE, STACK, DESIGN, DONNÉES

## A1. Le produit

Construis **Prospect Pilot**, une application web de prospection commerciale B2B assistée par l'IA. Elle couvre toute la chaîne : **trouver des prospects → les enrichir → les noter → rédiger des messages personnalisés → envoyer des séquences → analyser les réponses → mesurer les résultats**, avec un humain qui valide chaque étape.

Public : commerciaux, responsables commerciaux, et un évaluateur de master qui doit comprendre et juger la qualité des modèles d'IA. L'application a donc deux faces : un **outil de travail** (prospects, messages, séquences) et un **laboratoire IA** (évaluation des modèles, explicabilité, éthique).

**Langue de l'interface : français.** Dates et nombres au format français (22/10/2026, 1 234,5). Le code, les noms de variables et les types restent en anglais.

## A2. Stack technique (à respecter)

- React 18 + TypeScript + Vite
- Tailwind CSS + shadcn/ui (composants Radix)
- React Router (routes séparées par page)
- TanStack Query pour les données, Zustand pour l'état local de l'interface
- React Hook Form + Zod pour les formulaires et validations
- Recharts pour tous les graphiques
- Lucide pour les icônes
- date-fns (locale `fr`) pour les dates
- Thème clair et sombre, avec bascule dans l'en-tête

## A3. Architecture de données et d'IA (important)

L'application est **100 % frontend pour l'instant**, mais elle doit être prête à brancher un backend. Applique ces règles :

1. Toutes les données passent par une **couche de services** dans `src/services/` (`leadsService`, `scoringService`, `messageService`, `replyService`, `signalService`, `segmentService`, `experimentService`, `complianceService`, `knowledgeService`, `analyticsService`).
2. Chaque service expose des fonctions asynchrones (`Promise`) et a une **implémentation simulée** (`mock*.ts`) qui lit des données d'exemple et ajoute un délai de 300 à 900 ms pour imiter le réseau.
3. Un fichier `src/services/index.ts` choisit l'implémentation. Un commentaire indique où remplacer chaque mock par un appel réel (API REST ou fonction serveur).
4. Les fonctions IA (scoring ML, génération de texte, classification, RAG) sont des **simulations déterministes** côté client. Chaque écran qui les affiche porte un petit badge discret « Simulation » avec une infobulle : « Cette fonction utilise des données et un modèle simulés. Elle sera reliée à un vrai modèle côté serveur. »
5. Ne jamais afficher de faux résultats comme s'ils étaient réels. Les jeux de données d'exemple portent le libellé « Données d'exemple fictives ».
6. Aucune clé d'API dans le code frontend.

## A4. Direction visuelle

- Ambiance : outil de travail sobre et dense, lisible, pas de page marketing. Interface de type tableau de bord professionnel.
- **Couleur principale** : vert pétrole (`#0B6E5E` en clair, `#3FBFA6` en sombre). Neutres légèrement teintés de vert (fond `#EEF1EF` en clair, `#0F1614` en sombre).
- **Couleurs sémantiques** (distinctes de la couleur principale) : chaud = orange brûlé (`#B93C0A`), tiède = ambre (`#8A5A00`), froid = gris ardoise (`#475569`), succès = vert (`#15803D`), erreur = rouge.
- **Polices** : Familjen Grotesk pour les titres, IBM Plex Sans pour le texte, IBM Plex Mono pour les chiffres et les identifiants. Chiffres alignés (tabular-nums) dans les tableaux.
- Coins peu arrondis (4 à 6 px), bordures fines, pas d'ombres lourdes, pas de dégradés violets.
- Tous les états doivent exister : chargement (squelettes), vide (message qui explique quoi faire), erreur (message qui explique comment corriger).
- Responsive : utilisable à 390 px de large. Les tableaux défilent horizontalement dans leur conteneur.
- Accessibilité : focus visible, contrastes suffisants, libellés sur tous les champs, navigation clavier dans les tableaux et les menus.

## A5. Mise en page générale

- **Barre latérale gauche** repliable, avec les groupes de navigation :
  - *Travail* : Tableau de bord, Prospects, Messages, Séquences, Boîte de réception
  - *Intelligence* : Scoring, Signaux d'achat, Segments, Expériences A/B, Base de connaissances
  - *Laboratoire IA* : Évaluation des modèles, Explicabilité, Qualité des messages
  - *Conformité* : RGPD et éthique, Journal d'audit
  - *Configuration* : Client idéal, Intégrations, Paramètres
- **En-tête** : recherche globale (raccourci Ctrl+K, palette de commandes), bouton « Nouveau prospect », bascule de thème, menu utilisateur.
- Fil d'Ariane sur les pages de détail.

## A6. Modèle de données (types TypeScript à créer dans `src/types/`)

```ts
type Sector = 'E-commerce' | 'Industrie' | 'Services B2B' | 'Santé' | 'Immobilier' | 'Logistique' | 'Formation' | 'Restauration';
type LeadStatus = 'nouveau' | 'enrichi' | 'contacté' | 'répondu' | 'rdv' | 'gagné' | 'perdu' | 'désinscrit';
type Tier = 'chaud' | 'tiède' | 'froid';

interface Lead {
  id: string; fullName: string; jobTitle: string; company: string; sector: Sector;
  headcount: number; city: string; email: string; linkedinUrl?: string; phone?: string;
  source: 'import' | 'manuel' | 'enrichissement' | 'api';
  status: LeadStatus; ownerId: string; tags: string[];
  createdAt: string; lastContactAt?: string;
  score?: ScoreResult; segmentId?: string; signals: BuyingSignal[];
  consent: ConsentRecord; duplicateOf?: string; dataQuality: number; // 0-100
}

interface ScoreResult {
  value: number; tier: Tier; modelVersion: string; method: 'règles' | 'ml';
  probability: number; // probabilité estimée de réponse, 0-1
  confidenceInterval: [number, number];
  contributions: { feature: string; label: string; impact: number }[]; // impact positif ou négatif, style SHAP
  computedAt: string;
}

interface BuyingSignal {
  id: string; leadId: string; type: 'recrutement' | 'levée de fonds' | 'lancement produit' | 'ouverture site' | 'refonte site' | 'changement de poste' | 'actualité' | 'appel d\'offres';
  title: string; sourceLabel: string; detectedAt: string; strength: number; // 0-1
  excerpt: string; confidence: number; verified: boolean;
}

interface KnowledgeDoc { id: string; title: string; kind: 'offre' | 'argumentaire' | 'cas client' | 'objection' | 'FAQ'; content: string; tags: string[]; updatedAt: string; chunks: number; }

interface Message {
  id: string; leadId: string; channel: 'email' | 'linkedin'; tone: 'direct' | 'formel' | 'chaleureux' | 'expert';
  subject?: string; body: string; language: 'fr' | 'en';
  status: 'brouillon' | 'à valider' | 'validé' | 'envoyé' | 'rejeté';
  variant?: 'A' | 'B' | 'C'; experimentId?: string;
  citations: { docId: string; docTitle: string; quote: string }[]; // sources RAG
  quality: MessageQuality; promptUsed: string; generatedAt: string; editedByHuman: boolean;
}

interface MessageQuality {
  personalization: number; accuracy: number; tone: number; length: number; spamRisk: number; // 0-100
  flags: { kind: 'hallucination' | 'promesse chiffrée' | 'mot spam' | 'trop long' | 'donnée manquante'; text: string }[];
  readability: number; globalScore: number;
}

interface Sequence { id: string; name: string; steps: SequenceStep[]; stopOnReply: boolean; sendWindow: { days: number[]; from: string; to: string; timezone: string }; active: boolean; }
interface SequenceStep { id: string; order: number; channel: 'email' | 'linkedin'; delayDays: number; templateId?: string; condition?: 'toujours' | 'sans réponse' | 'a ouvert' | 'a cliqué'; }

interface Reply {
  id: string; leadId: string; messageId: string; receivedAt: string; body: string;
  classification: { label: 'intéressé' | 'objection' | 'pas maintenant' | 'mauvaise personne' | 'désinscription' | 'absence' | 'autre'; confidence: number; probabilities: Record<string, number> };
  sentiment: number; // -1 à 1
  extracted: { objection?: string; proposedDate?: string; referral?: { name: string; email?: string } };
  suggestedAction: { kind: 'proposer rdv' | 'répondre objection' | 'relancer plus tard' | 'rediriger' | 'désinscrire' | 'aucune'; draftReply?: string };
  handledByHuman: boolean;
}

interface Experiment {
  id: string; name: string; hypothesis: string; metric: 'taux de réponse' | 'taux de rdv'; algorithm: 'A/B classique' | 'bandit Thompson';
  variants: { id: string; label: string; sent: number; replies: number; meetings: number; allocation: number }[];
  status: 'brouillon' | 'en cours' | 'terminée'; startedAt?: string; winner?: string;
  stats: { pValue?: number; probabilityToBeBest: Record<string, number>; lift?: number };
}

interface Segment { id: string; name: string; description: string; size: number; centroid: Record<string, number>; topTraits: string[]; responseRate: number; color: string; }

interface ModelVersion {
  id: string; name: string; type: 'règles' | 'régression logistique' | 'forêt aléatoire' | 'gradient boosting'; trainedAt: string;
  datasetLabel: string; trainRows: number; testRows: number;
  metrics: { auc: number; precision: number; recall: number; f1: number; accuracy: number; precisionAtK: Record<string, number>; brierScore: number; };
  roc: { fpr: number; tpr: number }[]; pr: { recall: number; precision: number }[];
  confusion: { tp: number; fp: number; tn: number; fn: number };
  calibration: { predicted: number; observed: number; count: number }[];
  featureImportance: { feature: string; importance: number }[];
  fairness: FairnessReport; isActive: boolean;
}
interface FairnessReport { groups: { attribute: 'secteur' | 'taille' | 'ville'; value: string; selectionRate: number; truePositiveRate: number; count: number }[]; demographicParityGap: number; equalOpportunityGap: number; }

interface ConsentRecord { basis: 'intérêt légitime' | 'consentement' | 'contrat'; collectedAt: string; source: string; optedOut: boolean; optedOutAt?: string; retentionUntil: string; }
interface AuditEvent { id: string; at: string; actor: string; action: string; entity: string; entityId: string; detail?: string; aiInvolved: boolean; }
```

---

# PARTIE B — RÉFÉRENCE DÉTAILLÉE DES PAGES ET FONCTIONS

## B1. Tableau de bord (`/`)

- **Rangée d'indicateurs** : prospects actifs, leads chauds, messages envoyés (7 jours), taux de réponse, rendez-vous obtenus, temps économisé estimé. Chaque indicateur affiche la variation par rapport à la période précédente.
- **Sélecteur de période** : 7 jours, 30 jours, 90 jours, personnalisée.
- **Entonnoir** : importés → enrichis → qualifiés → contactés → réponses → rendez-vous → gagnés, avec taux de passage entre étapes.
- **Courbe** des messages envoyés et des réponses dans le temps.
- **Répartition des scores** (histogramme coloré par palier).
- **Carte « À faire aujourd'hui »** (prochaines meilleures actions proposées par l'IA) : voir B9.
- **Carte « Alertes »** : réponses à traiter, signaux d'achat récents, dérive du modèle détectée, désinscriptions.
- **Comparaison manuel et assisté par IA** : minutes par prospect avec et sans IA (valeurs modifiables), temps gagné, gain en pourcentage.
- **Classement des segments** par taux de réponse.

## B2. Prospects (`/prospects`, `/prospects/:id`)

**Liste**
- Tableau dense avec tri, pagination, sélection multiple, colonnes configurables, recherche plein texte.
- Filtres : statut, palier, secteur, segment, ville, effectif, propriétaire, tags, signal d'achat présent, qualité des données, consentement.
- **Vues enregistrées** (ex. « Chauds sans contact depuis 7 jours »).
- **Actions groupées** : rédiger des messages, ajouter à une séquence, changer le statut, ajouter un tag, exporter, supprimer, vérifier les doublons.
- **Import** (assistant en 4 étapes) : déposer un CSV ou coller du texte → associer les colonnes (détection automatique) → aperçu avec erreurs ligne par ligne → confirmer. Détection automatique des doublons et des emails invalides. Le secteur est normalisé.
- **Export** CSV.
- Bouton « Ajouter un prospect » (formulaire validé avec Zod).

**Fiche prospect**
- En-tête : identité, statut modifiable, score en jauge avec palier, qualité des données.
- Onglets :
  1. *Résumé IA* : synthèse en 3 phrases générée par l'IA (qui est cette personne, pourquoi la contacter, le meilleur angle), avec bouton « Régénérer ».
  2. *Score et explication* : voir B4 (contributions de chaque critère, intervalle de confiance).
  3. *Signaux d'achat* : liste chronologique avec source, extrait et confiance.
  4. *Messages* : historique des messages et des réponses (fil de conversation).
  5. *Enrichissement* : champs trouvés automatiquement avec leur niveau de confiance et un bouton « Accepter ».
  6. *Consentement et données* : base légale, source, date, durée de conservation, boutons « Exporter ses données » et « Supprimer ses données » (droits RGPD).
  7. *Historique* : journal des événements.
- **Prospects similaires** (lookalike) : liste des prospects les plus proches par profil, avec leur résultat.
- **Meilleur moment pour contacter** (voir B9).

## B3. Enrichissement et qualité des données (`/prospects/enrichissement`)

- **Enrichissement automatique** simulé : à partir du nom de l'entreprise et du site, propose secteur, effectif, ville, code NAF, site web, profil LinkedIn. Chaque champ a un niveau de confiance et une source.
- **Devinette d'email** : propose le format probable (prenom.nom@entreprise) avec un score de confiance et un état « à vérifier ».
- **Vérification de l'email** (syntaxe, domaine) avec statut valide, risqué ou invalide.
- **Détection de doublons** par similarité floue (nom + entreprise + email), avec écran de fusion côte à côte.
- **Score de qualité des données** par prospect et moyenne globale, avec la liste des champs manquants.
- **Normalisation** : majuscules, espaces, formats de téléphone.

## B4. Scoring (`/scoring`)

- **Deux méthodes affichées côte à côte** : scoring par règles pondérées et scoring par apprentissage automatique (ML). Interrupteur pour choisir la méthode active.
- **Règles** : curseurs de poids (secteur, taille, poste, signal d'achat, qualité des données, ancienneté du contact), secteurs visés, fourchette d'effectif. Mise à jour en direct du classement.
- **ML** : le modèle actif (voir B11), la probabilité de réponse estimée, l'intervalle de confiance.
- **Tableau de comparaison** : pour chaque prospect, score règles et score ML, écart entre les deux, et un filtre « désaccords » pour étudier les cas où les méthodes divergent.
- **Explication individuelle** (au clic sur un prospect) : graphique en cascade (waterfall) des contributions de chaque critère, du score de base vers le score final, avec des phrases en langage simple (« Le poste de directrice augmente le score de 12 points »).
- **Simulateur « et si »** : modifier un champ du prospect (effectif, poste, signal) et voir le score changer en direct.
- **Seuils des paliers** réglables (chaud à partir de 70, tiède à partir de 45 par défaut).
- **Recalcul** avec indication de la version du modèle utilisée.

## B5. Signaux d'achat (`/signaux`)

- **Flux chronologique** des signaux détectés : offres d'emploi, levées de fonds, lancements, ouvertures de sites, changements de poste, appels d'offres, actualités.
- Chaque signal : prospect concerné, extrait de texte surligné, source, force (0 à 1), confiance du modèle, bouton « Vérifier » (valide ou rejette, ce qui alimente l'apprentissage).
- **Filtres** par type, force, période, vérifié ou non.
- **Règles d'alerte** : « Prévenez-moi quand un prospect chaud reçoit un signal de recrutement ».
- **Détection par traitement du langage** (simulée) : zone « Tester sur un texte » où l'on colle un article ou une offre d'emploi, et l'application surligne les signaux détectés et les entités (entreprise, personne, montant, date).
- Lien depuis un signal vers un message pré-rédigé qui s'appuie dessus.

## B6. Segments (`/segments`)

- **Segmentation automatique** (simulée, type k-means) : choix du nombre de segments (3 à 8) et des variables utilisées.
- Nuage de points 2D (projection de type ACP) coloré par segment, avec survol.
- Carte par segment : nom proposé par l'IA, taille, profil moyen, traits dominants, taux de réponse, message recommandé.
- **Graphique radar** comparant les segments.
- **Courbe du coude** et score de silhouette pour justifier le nombre de segments.
- Renommer un segment, l'enregistrer comme filtre, lancer une séquence dédiée.

## B7. Messages (`/messages`)

**Atelier de rédaction** (écran en trois colonnes)
- Colonne gauche : liste des prospects classés par score, avec statut.
- Colonne centrale : éditeur du message.
- Colonne droite : panneau « IA » (sources, qualité, consigne).

**Génération**
- Canal : email ou LinkedIn. Ton : direct, formel, chaleureux, expert. Langue : français ou anglais. Longueur cible.
- **Offre à présenter** choisie dans la base de connaissances (voir B8) ou saisie à la main.
- Le message part du **signal d'achat** du prospect, ou à défaut du secteur.
- **Variantes A, B, C** générées en un clic, affichées en onglets, pour les tests A/B.
- Boutons : régénérer, raccourcir, rallonger, changer de ton, traduire, « rendre plus personnel ».
- **Mode streaming** simulé : le texte apparaît progressivement.
- **Champs variables** (`{{prénom}}`, `{{entreprise}}`, `{{signal}}`) surlignés dans l'éditeur.
- **Génération en lot** : sélectionner N prospects, générer, puis passer en revue un par un (valider, modifier, rejeter) avec raccourcis clavier.

**Panneau Sources (RAG)**
- Liste des extraits de la base de connaissances utilisés pour écrire le message, avec le passage cité.
- Chaque affirmation du message est reliée à sa source par un petit numéro. Une affirmation sans source est signalée en jaune : « Affirmation non sourcée ».

**Panneau Qualité** (voir B13 pour le détail) : score global, jauges, alertes.

**Consigne (prompt)**
- Volet déroulant montrant la consigne exacte envoyée au modèle, copiable.
- **Éditeur de consigne système** (paramètres) : règles de marque, mots interdits, longueur maximale.

**Validation humaine obligatoire**
- Statuts : brouillon → à valider → validé → envoyé. **Aucun envoi sans passage par « validé »**. Le bouton d'envoi reste inactif tant que la qualité est sous le seuil minimal ou qu'une alerte bloquante existe.
- Mention automatique optionnelle « Message rédigé avec l'aide d'une IA et relu par un humain ».

## B8. Base de connaissances (`/connaissances`)

- Liste de documents : offres, argumentaires, cas clients, réponses aux objections, FAQ.
- Ajout par copier-coller, import de fichier (texte, PDF, Markdown) ou formulaire.
- Étiquettes, date de mise à jour, nombre de morceaux (chunks) indexés.
- **Indexation simulée** : barre de progression, découpage en morceaux visible.
- **Test de recherche sémantique** : saisir une question, afficher les morceaux les plus proches avec leur score de similarité (0 à 1) et un surlignage.
- **Question-réponse sur la base** : poser une question, obtenir une réponse avec les citations de sources.
- Indicateur de fraîcheur : documents non mis à jour depuis plus de 90 jours signalés.

## B9. Meilleure action suivante et planification (`/actions`)

- **File « À faire aujourd'hui »** classée par priorité, chaque ligne indiquant l'action recommandée (écrire, relancer, répondre, appeler, attendre), la raison en une phrase et le gain attendu.
- **Meilleur moment d'envoi** par prospect : jour et créneau recommandés avec leur probabilité d'ouverture, représentés par une carte de chaleur (jours en lignes, heures en colonnes).
- **Fréquence maximale** : alerte quand un prospect est trop sollicité (règle réglable).
- **Probabilité de conversion** et valeur potentielle (si un montant moyen de contrat est saisi dans les paramètres).
- Prévision simple : combien de rendez-vous attendre sur 30 jours selon le rythme actuel, avec intervalle.

## B10. Séquences (`/sequences`)

- **Constructeur visuel** de séquences multi-étapes : canal, délai en jours, condition (toujours, sans réponse, a ouvert, a cliqué), modèle de message.
- Étapes ajoutées, déplacées et supprimées par glisser-déposer.
- Fenêtre d'envoi (jours, heures, fuseau horaire), arrêt automatique dès qu'une réponse arrive, plafond d'envois par jour.
- **Simulation** : « Que se passerait-il pour ces 50 prospects ? » avec calendrier prévisionnel des envois.
- Liste des séquences avec statistiques : prospects inscrits, envoyés, taux de réponse, rendez-vous.
- Pause, reprise, duplication.
- **Garde-fous** : exclusion automatique des prospects désinscrits, sans consentement valide ou déjà en rendez-vous.

## B11. Boîte de réception et analyse des réponses (`/inbox`)

- Fil de réponses reçues avec **classification automatique** : intéressé, objection, pas maintenant, mauvaise personne, désinscription, absence, autre.
- Pour chaque réponse : confiance du classifieur, probabilités par classe (barres), sentiment (jauge de −1 à +1).
- **Extraction d'informations** : objection formulée, date proposée, personne recommandée (contact à qui transférer).
- **Action suggérée** avec brouillon de réponse généré, modifiable puis validé.
- **Détection des désinscriptions** : un message de refus met automatiquement le prospect en « désinscrit » et le retire de toutes les séquences, avec trace dans le journal.
- **Correction humaine** : changer l'étiquette proposée. Ces corrections sont comptées et alimentent le tableau de qualité du classifieur (taux d'accord).
- **Détection d'objections fréquentes** : tableau de bord des objections les plus courantes avec réponses types issues de la base de connaissances.
- Raccourcis clavier pour traiter rapidement.

## B12. Expériences A/B (`/experiences`)

- Création d'une expérience : hypothèse, métrique, variantes (messages A, B, C), taille d'échantillon, algorithme.
- **Deux modes** : A/B classique (répartition fixe) et **bandit de Thompson** (répartition qui évolue vers la meilleure variante).
- Résultats : envoyés, réponses, rendez-vous, taux par variante avec **intervalle de confiance**, **probabilité d'être la meilleure variante**, valeur p, gain relatif.
- **Courbe de l'évolution de la répartition** dans le temps pour le bandit.
- Calculateur de **taille d'échantillon** nécessaire (puissance, effet minimal détectable).
- Avertissement quand l'échantillon est insuffisant : « Résultat non concluant ».
- Bouton « Déclarer le gagnant » qui l'enregistre dans la bibliothèque de modèles de messages.

## B13. Laboratoire IA — Évaluation des modèles (`/labo/modeles`)

Page centrale pour le jury de master.

- **Registre de modèles** : liste des versions (règles, régression logistique, forêt aléatoire, gradient boosting) avec date, jeu de données, tailles d'entraînement et de test, statut actif.
- **Comparaison de modèles** côte à côte : AUC, précision, rappel, F1, exactitude, précision au top 20 et top 50, score de Brier.
- Graphiques : **courbe ROC** avec ligne de hasard, **courbe précision-rappel**, **matrice de confusion** avec pourcentages, **courbe de calibration** (probabilité prédite et fréquence observée), **importance des variables**.
- **Seuil de décision interactif** : un curseur qui déplace le seuil et met à jour en direct précision, rappel, F1 et la matrice de confusion.
- **Courbe de gain cumulé** : « en contactant les 20 % de prospects les mieux notés, on obtient X % des réponses ».
- **Comparaison avec la méthode manuelle** (hasard ou tri par ancienneté) pour montrer l'apport réel du modèle.
- **Validation croisée** : résultats par pli avec écart-type.
- **Description du jeu de données** : nombre de lignes, variables, valeurs manquantes, équilibre des classes, avertissement si les données sont synthétiques.
- **Suivi de la dérive** : graphique de l'AUC et des distributions de variables dans le temps, avec alerte quand l'écart dépasse un seuil.
- Bouton « Réentraîner » (simulé) avec journal d'entraînement, puis promotion d'une version en modèle actif avec confirmation.
- Fiche modèle (« model card ») : usage prévu, limites, données, métriques, risques, téléchargeable en Markdown.

## B14. Laboratoire IA — Explicabilité (`/labo/explicabilite`)

- **Importance globale** des variables (barres).
- **Explication locale** pour un prospect choisi : cascade des contributions (style SHAP).
- **Nuage de dépendance** : pour une variable (ex. effectif), la relation entre sa valeur et son impact sur le score.
- **Prospects contrefactuels** : « Que faudrait-il changer pour que ce prospect devienne chaud ? » avec 2 ou 3 suggestions réalistes.
- **Comparer deux prospects** : pourquoi A est classé devant B.
- Textes en langage simple à côté de chaque graphique (« comment lire ce graphique »).

## B15. Laboratoire IA — Qualité des messages (`/labo/qualite`)

- **Grille d'évaluation** : personnalisation, exactitude des faits, ton, longueur, risque de spam, lisibilité, chacun noté de 0 à 100.
- **Détections** : promesses chiffrées, mots à risque de spam, affirmations non sourcées (hallucinations possibles), données manquantes (ex. « {{signal}} » resté vide), messages trop longs.
- **« IA juge » simulée** : un deuxième modèle note le message et justifie sa note en quelques lignes.
- **Notation manuelle** : l'évaluateur humain note un échantillon de messages, puis un graphique compare les notes humaines et celles de l'IA juge avec un **coefficient de corrélation** et un diagramme de dispersion.
- Distribution des scores de qualité sur tous les messages générés.
- Taux de messages envoyés tels quels, modifiés, rejetés.

## B16. RGPD et éthique (`/conformite`)

- **Registre des traitements** (finalité, base légale, catégories de données, durée de conservation, destinataires), éditable.
- **Gestion des consentements et oppositions** : liste des prospects avec base légale, source, date, statut d'opposition.
- **Droits des personnes** : formulaire de demande d'accès, d'effacement ou d'opposition, avec suivi du délai légal (30 jours).
- **Liste d'exclusion** globale (emails, domaines).
- **Durées de conservation** : alerte et purge simulée des données expirées.
- **Minimisation** : indicateur des champs collectés et non utilisés.
- **Audit des biais** : tableau d'équité du modèle par secteur et par taille (taux de sélection, taux de vrais positifs, écarts de parité), avec alerte au-delà d'un seuil réglable et recommandations en cas d'écart.
- **Registre d'usage de l'IA** : liste des décisions où une IA est intervenue, avec la part de validation humaine.
- **Évaluation d'impact simplifiée** (questionnaire guidé) exportable en Markdown.
- Rappels réglementaires sur une page d'aide : base légale de l'intérêt légitime en prospection B2B, droit d'opposition dès le premier message, information sur l'origine des données, transparence sur l'usage d'une IA.

## B17. Journal d'audit (`/audit`)

- Chronologie de tous les événements (création, import, score, génération, validation, envoi, réponse, désinscription, suppression, changement de modèle).
- Filtres par acteur, action, entité, période, **« IA impliquée »**.
- Détail de chaque événement, dont la consigne utilisée et la version du modèle.
- Export CSV.

## B18. Configuration (`/configuration`)

- **Client idéal** : secteurs, effectifs, postes visés, villes, mots-clés d'exclusion.
- **Intégrations** (cartes d'état, simulées) : messagerie (Gmail, Outlook), CRM (HubSpot, Pipedrive, Salesforce), LinkedIn, Brevo ou SendGrid, calendrier pour les rendez-vous. Chaque carte a un bouton « Connecter » qui ouvre une fenêtre explicative et affiche l'état « Non connecté ».
- **Paramètres IA** : modèle de langage choisi, température, consigne système, longueur maximale, seuil de qualité minimal pour l'envoi, langue par défaut.
- **Équipe** : utilisateurs, rôles (administrateur, commercial, évaluateur lecture seule), propriétaire des prospects.
- **Préférences** : thème, densité du tableau, notifications.
- **Données d'exemple** : bouton « Recharger les données d'exemple » et « Tout effacer ».

## B19. Fonctions transversales

- **Palette de commandes** (Ctrl+K) : aller à une page, chercher un prospect, créer un prospect, lancer une génération.
- **Assistant conversationnel** (bouton flottant) : question en langage naturel sur les données (« Quels sont mes 5 meilleurs leads chauds de Lyon ? »). Réponse en texte avec un tableau ou un graphique, et la requête traduite en filtres visible. Simulé.
- **Recherche en langage naturel** dans la liste des prospects (traduit en filtres).
- **Notifications** (cloche) : nouvelles réponses, signaux d'achat, alertes de dérive, demandes RGPD proches de l'échéance.
- **Raccourcis clavier** documentés dans une fenêtre d'aide (touche ?).
- **Export** CSV et rapport PDF imprimable de la page de résultats (version imprimable en CSS).
- **Mode démonstration** : un bouton qui déroule un parcours guidé en 6 étapes (import, scoring, explication, message, réponse, résultats), pour la soutenance.
- **Page « À propos du projet »** : schéma de l'architecture, liste des modèles d'IA utilisés, limites connues.

## B20. Données d'exemple (à générer dans `src/data/`)

- **150 prospects fictifs** réalistes (noms, postes, entreprises inventées avec le suffixe d'email `.example`, secteurs variés, effectifs de 8 à 400, villes françaises, signaux d'achat dans 55 % des cas, quelques doublons et emails invalides volontaires).
- 200 messages avec statuts variés, 60 réponses réparties dans les 7 classes.
- 12 signaux d'achat par semaine sur 8 semaines.
- 3 versions de modèle avec des métriques **cohérentes entre elles** (la matrice de confusion, la précision, le rappel et l'AUC doivent correspondre). L'AUC du gradient boosting est supérieure à celle de la régression logistique, elle-même supérieure aux règles. Chaque jeu de métriques porte le libellé « Données d'exemple fictives ».
- 6 documents de base de connaissances, 2 expériences (une en cours, une terminée), 5 segments, 2 séquences.
- Générateur avec graine fixe pour que les chiffres restent identiques d'un chargement à l'autre.

---

# PARTIE C — PHASES À COLLER UNE PAR UNE

## Phase 1 — Fondations et prospects
« Mets en place le projet selon la PARTIE A (stack, design, couche de services avec données simulées, types). Construis la mise en page (barre latérale, en-tête, thème clair et sombre, palette de commandes), la page Prospects avec liste, filtres, vues enregistrées, assistant d'import en 4 étapes et fiche prospect (onglets Résumé, Messages, Consentement, Historique), selon B2 et B20. Ajoute aussi l'enrichissement et la qualité des données (B3). Génère les 150 prospects d'exemple. Pas encore de scoring. »

## Phase 2 — Scoring et tableau de bord
« Ajoute la page Scoring (règles pondérées et ML simulé côte à côte, explication individuelle en cascade, simulateur « et si », tableau de comparaison) selon B4, et le Tableau de bord selon B1. Ajoute le badge « Simulation » sur chaque fonction IA simulée. »

## Phase 3 — Messages, base de connaissances et qualité
« Ajoute l'atelier Messages (génération, variantes A/B/C, sources RAG avec citations, panneau Qualité, consigne visible, validation humaine obligatoire, génération en lot) selon B7, la Base de connaissances (indexation simulée, recherche sémantique, question-réponse) selon B8, et la page Qualité des messages selon B15. »

## Phase 4 — Réponses, séquences, signaux, actions
« Ajoute la Boîte de réception avec classification des réponses et actions suggérées (B11), les Séquences avec constructeur visuel et simulation (B10), les Signaux d'achat avec détection de texte (B5) et la page Meilleure action suivante avec carte de chaleur du meilleur moment (B9). »

## Phase 5 — Segments et expériences
« Ajoute la page Segments (nuage de points, radar, courbe du coude) selon B6 et la page Expériences A/B avec bandit de Thompson, intervalles de confiance et calculateur de taille d'échantillon selon B12. »

## Phase 6 — Laboratoire IA
« Ajoute le Laboratoire IA : Évaluation des modèles avec registre, comparaison, ROC, précision-rappel, matrice de confusion, calibration, seuil interactif, gain cumulé, dérive et fiche modèle (B13), puis la page Explicabilité (B14). Les métriques doivent être cohérentes entre elles. »

## Phase 7 — Conformité, audit et finitions
« Ajoute RGPD et éthique avec audit des biais (B16), le Journal d'audit (B17), la Configuration (B18), l'assistant conversationnel, les notifications, le mode démonstration guidé et la page À propos (B19). Vérifie le responsive à 390 px, l'accessibilité clavier, tous les états vides, de chargement et d'erreur, et la cohérence du thème sombre. »

## Phase 8 — Branchement d'un vrai backend (plus tard)
« Remplace les implémentations simulées de `src/services/` par des appels à une API. Garde les mêmes signatures de fonctions. Aucune clé secrète dans le frontend : les appels aux modèles d'IA passent par des fonctions serveur. »

---

# ANNEXE — Ce qui est réel et ce qui est simulé

| Fonction | Dans Lovable (frontend seul) | Pour la version réelle |
|---|---|---|
| Scoring par règles | Réel (calcul côté navigateur) | Identique |
| Scoring ML, explicabilité, dérive, équité | Simulé avec des métriques d'exemple cohérentes | Entraînement Python (scikit-learn, XGBoost, SHAP) exposé par une API |
| Génération de messages | Simulée par modèles de phrases | Appel d'un LLM via fonction serveur |
| RAG et recherche sémantique | Simulés | Base vectorielle et embeddings côté serveur |
| Classification des réponses, extraction | Simulées | Classifieur ou LLM côté serveur |
| Signaux d'achat | Détection simulée sur texte collé | Veille automatisée, offres d'emploi, actualités |
| Segmentation | Simulée | k-means côté serveur |
| Envoi d'emails | Aucun envoi réel | Fournisseur d'envoi, avec suivi |

Dans le mémoire et à la soutenance, présentez clairement cette distinction : un résultat simulé ne doit jamais être présenté comme un résultat mesuré.
