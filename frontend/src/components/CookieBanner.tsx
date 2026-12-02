import { Link } from "react-router-dom";
import { Cookie } from "lucide-react";
import { Button } from "./ui";
import { saveConsent, useConsent } from "../lib/consent";
import "../pages/public/public.css";

/**
 * Bandeau de consentement : « Accepter » et « Refuser » ont le même poids visuel.
 * Les cookies indispensables (session de connexion) n'ont pas besoin de consentement ; seule la mesure d'audience est facultative.
 */
export function CookieBanner() {
  const consent = useConsent();
  if (consent) return null;
  return (
    <section className="cookie-banner" role="dialog" aria-modal="false" aria-labelledby="cookie-title">
      <Cookie aria-hidden size={20} />
      <div>
        <h2 id="cookie-title">Cookies et confidentialité</h2>
        <p>
          Pilotix utilise un cookie indispensable pour garder votre session ouverte. Avec votre accord, nous mesurons aussi l'audience du site de façon anonyme pour l'améliorer.{" "}
          <Link to="/confidentialite">En savoir plus</Link>
        </p>
      </div>
      <div className="cookie-actions">
        <Button onClick={() => saveConsent(false)}>Refuser</Button>
        <Button variant="primary" onClick={() => saveConsent(true)}>Accepter</Button>
      </div>
    </section>
  );
}
