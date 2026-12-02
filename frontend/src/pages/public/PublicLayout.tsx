import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { LogIn } from "lucide-react";
import { BrandLogo } from "../../components/BrandLogo";
import { ButtonLink } from "../../components/ui";
import { SITE } from "../../config/site";
import { resetConsent } from "../../lib/consent";
import "./public.css";

/** Cadre des pages publiques : en-tête avec appel à l'action, contenu, pied de page avec les liens légaux. */
export function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="pub">
      <a href="#contenu" className="pub-skip">Aller au contenu</a>
      <header className="pub-header">
        <div className="pub-header-in">
          <Link to="/accueil" aria-label="Pilotix, accueil">
            <BrandLogo height={32} />
          </Link>
          <nav className="pub-nav" aria-label="Navigation principale">
            <Link className="nav-link" to="/confidentialite">Confidentialité</Link>
            <Link className="nav-link" to="/conditions">Conditions</Link>
            <ButtonLink to="/connexion" variant="primary" icon={<LogIn size={16} />}>Se connecter</ButtonLink>
          </nav>
        </div>
      </header>
      <main id="contenu" className="pub-main">{children}</main>
      <footer className="pub-footer">
        <div className="pub-footer-in">
          <span>© {new Date().getFullYear()} {SITE.company} · {SITE.name}</span>
          <ul aria-label="Informations légales">
            <li><Link to="/confidentialite">Politique de confidentialité</Link></li>
            <li><Link to="/conditions">Conditions générales d'utilisation</Link></li>
            <li><Link to="/conditions#mentions">Mentions légales</Link></li>
            <li><button type="button" className="linklike" onClick={resetConsent}>Gérer mes cookies</button></li>
            <li><a href={`mailto:${SITE.contactEmail}`}>Contact</a></li>
          </ul>
        </div>
      </footer>
    </div>
  );
}
