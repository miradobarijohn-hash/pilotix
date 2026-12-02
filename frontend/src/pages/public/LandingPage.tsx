import { BrainCircuit, FileCheck2, LogIn, Mail, ShieldCheck, Target } from "lucide-react";
import { ButtonLink } from "../../components/ui";
import { demoMailto, SITE } from "../../config/site";
import { usePageMeta } from "../../lib/meta";
import { PublicLayout } from "./PublicLayout";

const FEATURES = [
  { icon: Target, title: "Scoring expliqué", text: "Chaque note de prospect est détaillée, facteur par facteur, avec sa marge d'incertitude." },
  { icon: BrainCircuit, title: "Messages sourcés", text: "L'IA rédige en français, anglais ou malagasy et cite ses sources. Un humain valide avant tout envoi." },
  { icon: FileCheck2, title: "Devis et factures", text: "PDF, paiements, relances et avoirs, reliés à vos clients et à votre stock." },
  { icon: ShieldCheck, title: "Conformité intégrée", text: "Consentements, liste d'exclusion, désinscription en un clic et journal d'audit où toute altération est détectable." },
];

export default function LandingPage() {
  usePageMeta({
    title: "Pilotage commercial et prospection assistée par l'IA",
    description: SITE.description,
    path: "/accueil",
  });
  return (
    <PublicLayout>
      <section className="hero" aria-labelledby="titre">
        <h1 id="titre">Pilotez vos ventes et prospectez avec une IA qui cite ses sources</h1>
        <p className="lead">
          Pilotix réunit votre CRM, vos devis et factures et une prospection assistée par l'IA, avec validation humaine et conformité intégrée, pour les PME de Madagascar.
        </p>
        <div className="cta-row">
          <ButtonLink to="/connexion" variant="gradient" size="lg" icon={<LogIn size={18} />}>Se connecter</ButtonLink>
          <a className="btn btn-lg" href={demoMailto()}><Mail size={18} aria-hidden /> Demander une démonstration</a>
        </div>
        <p className="hero-note">Accès sur invitation de votre responsable. Aucune carte bancaire demandée.</p>
      </section>

      <section className="pub-section" aria-labelledby="atouts">
        <h2 id="atouts">Ce que vous obtenez</h2>
        <div className="feature-grid">
          {FEATURES.map((f) => (
            <article className="feature" key={f.title}>
              <f.icon aria-hidden size={24} />
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="pub-section" aria-labelledby="etapes">
        <h2 id="etapes">Comment ça marche</h2>
        <ol className="steps">
          <li><span><strong>Importez vos prospects.</strong> Le système vérifie les doublons et les e-mails, puis note chaque prospect.</span></li>
          <li><span><strong>Générez des messages.</strong> Un brouillon sourcé et personnalisé est préparé dans la langue choisie.</span></li>
          <li><span><strong>Validez et suivez.</strong> Vous approuvez, envoyez et suivez les réponses, jusqu'au devis et à la facture.</span></li>
        </ol>
      </section>

      <section className="cta-band" aria-labelledby="final">
        <div>
          <h2 id="final">Prêt à gagner du temps sur la prospection ?</h2>
          <p style={{ margin: "4px 0 0" }}>Connectez-vous à votre espace ou demandez une démonstration à notre équipe.</p>
        </div>
        <div className="cta-row">
          <ButtonLink to="/connexion" variant="primary" size="lg" icon={<LogIn size={18} />}>Se connecter</ButtonLink>
          <a className="btn btn-lg" href={demoMailto()}>Demander une démo</a>
        </div>
      </section>
    </PublicLayout>
  );
}
