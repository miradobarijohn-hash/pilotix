import { Link } from "react-router-dom";
import { Callout, Card, PageHeader } from "../../components/ui";

const ARCH = `Navigateur (ordinateur ou téléphone)
        │ HTTPS
        ▼
Frontend React + Vite (fichiers statiques)  ── /api/* ──►  réécriture vers l'API (même origine)
                                                           │
                                                           ▼
                              API FastAPI + worker arq (tâches de fond) + modules IA
                              (RAG · scoring ML · classification · SHAP · bandit)
                                │         │          │           │            │
                                ▼         ▼          ▼           ▼            ▼
                           PostgreSQL    Redis    LLM (Gemini)  Brevo     Cloudinary
                           + pgvector  (cache,   + embeddings  (e-mails,  (fichiers,
                                        files)   + secours     webhooks)    PDF)`;

const MODELS: { name: string; use: string }[] = [
  { name: "Règles pondérées (ICP 40 % · engagement 25 % · besoin 20 % · urgence 15 %)", use: "Score expliqué de chaque prospect ; référence de comparaison." },
  { name: "Régression logistique, forêt aléatoire, gradient boosting", use: "Probabilité de réponse positive ; calibrée, évaluée par validation croisée et comparée au hasard." },
  { name: "SHAP (ou ablation si SHAP est absent)", use: "Explication globale et locale : la somme des contributions égale le score affiché." },
  { name: "LLM Gemini (secours : fournisseur compatible OpenAI)", use: "Rédaction sourcée, résumés, copilote, IA juge. Repli sur modèles de phrases et règles sans clé." },
  { name: "Embeddings 768 dimensions + recherche hybride (pgvector + plein texte)", use: "Base de connaissances : extraits cités dans chaque message." },
  { name: "TF-IDF + régression logistique", use: "Classification locale des réponses (7 classes), si le LLM est indisponible." },
  { name: "Bandit de Thompson", use: "Tests A/B : répartition progressive vers la meilleure variante." },
  { name: "k-means + ACP", use: "Segmentation des prospects (3 à 8 segments)." },
];

const LIMITS = [
  "Les données d'entraînement sont synthétiques (graine fixe) : les métriques démontrent la méthode, pas une performance réelle.",
  "Avec 200 envois par jour au maximum, la plupart des expériences A/B restent non concluantes pendant plusieurs semaines ; l'application le dit plutôt que de désigner un gagnant fragile.",
  "Les ouvertures d'e-mail sont peu fiables (ouverture automatique par certaines messageries) : le meilleur moment d'envoi s'appuie d'abord sur les réponses et les clics.",
  "Le score est une aide au tri, jamais une décision : aucun prospect n'est exclu à cause de son score, et aucun envoi ne part sans validation humaine.",
  "Sur l'offre gratuite de l'API Gemini, Google peut réutiliser les contenus : les noms, e-mails et numéros sont remplacés par des jetons avant envoi.",
  "Non réalisés : WhatsApp Business, Google Calendar, CRM tiers, génération en malgache évaluée, application mobile native, paiement en ligne, comptabilité générale.",
  "L'hébergement gratuit s'endort après 15 minutes d'inactivité : le premier appel prend environ une minute (« Le serveur démarre… »).",
  "Les choix juridiques (loi n° 2014-038, RGPD) restent à valider par un juriste.",
];

export default function AboutPage() {
  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader title="À propos de Pilotix" subtitle="Architecture, modèles d'intelligence artificielle utilisés et limites connues." />
      <Callout tone="info" title="Projet de master professionnel en intelligence artificielle">
        Pilotix est la plateforme de gestion commerciale et de prospection assistée par l'IA de l'entreprise fictive NexaTech Solutions. Pour une présentation
        pas à pas, ouvrez la <Link to="/demo">démo guidée</Link>.
      </Callout>
      <Card title="Architecture">
        <pre style={{ margin: 0, overflowX: "auto", fontSize: 12, lineHeight: 1.5 }} aria-label="Schéma d'architecture : navigateur, frontend, API FastAPI, PostgreSQL, Redis, Gemini, Brevo, Cloudinary">{ARCH}</pre>
        <p className="small muted" style={{ marginBottom: 0 }}>
          Une seule API (pas de microservices) contient aussi les traitements d'IA. Les tâches planifiées sont déclenchées toutes les 15 minutes par GitHub Actions.
        </p>
      </Card>
      <Card title="Modèles d'IA utilisés" bodyClassName="stack">
        <ul className="stack-sm" style={{ margin: 0, paddingLeft: 18 }}>
          {MODELS.map((m) => (
            <li key={m.name}>
              <b>{m.name}</b> — <span className="muted">{m.use}</span>
            </li>
          ))}
        </ul>
        <p className="small muted" style={{ marginBottom: 0 }}>
          Détails, courbes et fiches modèles : <Link to="/labo">Laboratoire IA</Link>.
        </p>
      </Card>
      <Card title="Limites connues">
        <ul className="stack-sm" style={{ margin: 0, paddingLeft: 18 }}>
          {LIMITS.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
