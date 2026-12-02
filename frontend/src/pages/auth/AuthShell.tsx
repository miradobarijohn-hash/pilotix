import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { BrainCircuit, FileCheck2, ShieldCheck, Target } from "lucide-react";
import { IMAGES } from "../../lib/images";
import { BrandLogo } from "../../components/BrandLogo";
import { usePageMeta } from "../../lib/meta";
import "../public/public.css";

/**
 * Champ piège anti-spam : invisible pour une personne, mais rempli par la plupart des robots.
 * Une valeur non vide fait ignorer l'envoi du formulaire (le serveur limite aussi le nombre de tentatives par adresse IP).
 */
export function Honeypot({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="hp-field" aria-hidden="true">
      <label>
        Ne pas remplir ce champ
        <input type="text" name="website" tabIndex={-1} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
    </div>
  );
}

/** Mise en page des écrans publics : formulaire à gauche, visuel de marque à droite. */
export function AuthShell({ children, title = "Connexion" }: { children: ReactNode; title?: string }) {
  usePageMeta({ title, noindex: true });
  return (
    <div className="auth">
      <div className="auth-panel">
        <div className="auth-card">
          <Link to="/accueil" aria-label="Pilotix, page d'accueil"><BrandLogo height={40} /></Link>
          {children}
          <nav className="auth-legal" aria-label="Informations légales">
            <Link to="/accueil">Accueil</Link>
            <Link to="/confidentialite">Confidentialité</Link>
            <Link to="/conditions">Conditions d'utilisation</Link>
          </nav>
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
