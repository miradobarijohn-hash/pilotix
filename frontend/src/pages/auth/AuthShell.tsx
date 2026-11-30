import type { ReactNode } from "react";
import { BrainCircuit, FileCheck2, ShieldCheck, Target } from "lucide-react";
import { IMAGES } from "../../lib/images";
import { BrandLogo } from "../../components/BrandLogo";

/** Mise en page des écrans publics : formulaire à gauche, visuel de marque à droite. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <div className="auth-panel">
        <div className="auth-card">
          <BrandLogo height={40} />
          {children}
        </div>
      </div>
      <div className="auth-visual" aria-hidden>
        <img className="photo" src={IMAGES.login} alt="" onError={(e) => (e.currentTarget.style.display = "none")} />
        <span className="script gradient-text">Bienvenue</span>
        <h2>Pilotez vos ventes, prospectez avec une IA qui explique et cite ses sources.</h2>
        <div className="auth-features">
          <div className="auth-feature">
            <Target />
            <span>
              <b>Scoring expliqué</b>Chaque note détaillée, facteur par facteur.
            </span>
          </div>
          <div className="auth-feature">
            <BrainCircuit />
            <span>
              <b>Rédaction sourcée</b>Messages vérifiés avant tout envoi.
            </span>
          </div>
          <div className="auth-feature">
            <FileCheck2 />
            <span>
              <b>Devis et factures</b>PDF, paiements, relances, avoirs.
            </span>
          </div>
          <div className="auth-feature">
            <ShieldCheck />
            <span>
              <b>Conformité</b>Consentements, exclusions, journal d'audit.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
