import { useSearchParams, Link } from "react-router-dom";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Badge, Button, ButtonLink, Callout, Card, PageHeader, Progress } from "../../components/ui";

/** TRV-06 — Parcours guidé en 6 étapes pour la soutenance. Chaque étape ouvre l'écran réel correspondant. */
const STEPS = [
  { title: "Import", to: "/prospects/import", say: "Déposez un CSV : colonnes détectées, doublons et e-mails invalides signalés avant confirmation, source obligatoire.",
    check: "Les doublons et e-mails invalides sont listés ligne par ligne avant toute création." },
  { title: "Scoring", to: "/scoring", say: "Deux méthodes coexistent : règles pondérées et modèle ML. Déplacez les curseurs de poids : le classement se met à jour en direct.",
    check: "Le tableau de comparaison règles / ML montre les désaccords." },
  { title: "Explication", to: "/labo", say: "Ouvrez un prospect chaud : cascade SHAP du score de base au score final, avec une phrase par facteur.",
    check: "La somme des contributions est égale au score affiché." },
  { title: "Message", to: "/messages", say: "Générez un message appuyé sur un signal d'achat : sources citées, score qualité, alertes, bouton d'envoi bloqué tant qu'un humain n'a pas validé.",
    check: "Retirez une source et ajoutez une promesse chiffrée : l'alerte « non sourcée » désactive l'envoi." },
  { title: "Réponse", to: "/inbox", say: "Une réponse arrive : classée (intéressé, objection, désinscription…), avec action suggérée et brouillon à valider.",
    check: "« Merci de ne plus me contacter » désinscrit le contact et l'inscrit au journal d'audit." },
  { title: "Résultats", to: "/analyses", say: "Tableau de bord, analyses, laboratoire IA, conformité et journal d'audit : tout ce qui permet au jury de juger les modèles.",
    check: "Chaque modèle affiche ses métriques, ses limites et sa comparaison au hasard." },
] as const;

export default function DemoTourPage() {
  const [params, setParams] = useSearchParams();
  const i = Math.min(STEPS.length - 1, Math.max(0, Number(params.get("etape") ?? 1) - 1));
  const step = STEPS[i]!;
  const go = (n: number) => setParams({ etape: String(n + 1) }, { replace: true });
  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader title="Démo guidée" subtitle="Six étapes pour présenter Pilotix, de l'import des prospects aux résultats." />
      <Progress value={((i + 1) / STEPS.length) * 100} />
      <nav aria-label="Étapes de la démo" className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        {STEPS.map((s, n) => (
          <Button key={s.title} size="sm" variant={n === i ? "primary" : "ghost"} onClick={() => go(n)} aria-current={n === i ? "step" : undefined}>
            {n + 1}. {s.title}
          </Button>
        ))}
      </nav>
      <Card title={<span className="row"><Badge tone="info">Étape {i + 1} sur {STEPS.length}</Badge> {step.title}</span>} bodyClassName="stack">
        <p style={{ margin: 0 }}>{step.say}</p>
        <Callout tone="success" title="À montrer au jury">{step.check}</Callout>
        <div className="row">
          <ButtonLink to={step.to} variant="primary" icon={<ArrowRight />}>Ouvrir l'écran « {step.title} »</ButtonLink>
        </div>
      </Card>
      <div className="spread">
        <Button icon={<ArrowLeft />} disabled={i === 0} onClick={() => go(i - 1)}>Précédent</Button>
        {i < STEPS.length - 1 ? <Button variant="primary" onClick={() => go(i + 1)}>Étape suivante</Button> : <Link to="/a-propos">Voir les limites connues</Link>}
      </div>
    </div>
  );
}
