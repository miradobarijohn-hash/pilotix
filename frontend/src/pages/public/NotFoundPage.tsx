import { Compass, Home, LogIn } from "lucide-react";
import { ButtonLink } from "../../components/ui";
import { useAuth } from "../../auth/AuthProvider";
import { usePageMeta } from "../../lib/meta";
import { PublicLayout } from "./PublicLayout";

/** Page 404 : explique, puis propose deux chemins clairs (retour à l'accueil, connexion ou tableau de bord). */
export default function NotFoundPage() {
  const { status } = useAuth();
  usePageMeta({ title: "Page introuvable", description: "Cette page n'existe pas ou a été déplacée.", noindex: true });
  return (
    <PublicLayout>
      <section className="notfound" aria-labelledby="t404">
        <Compass aria-hidden size={44} color="var(--primary)" />
        <p className="code" aria-hidden>404</p>
        <h1 id="t404" style={{ margin: 0 }}>Page introuvable</h1>
        <p style={{ margin: 0, color: "var(--text-2)", maxWidth: "46ch" }}>
          Le lien suivi n'existe pas ou plus. Vérifiez l'adresse, ou repartez de l'accueil.
        </p>
        <div className="cta-row" style={{ justifyContent: "center" }}>
          {status === "authenticated" ? (
            <ButtonLink to="/" variant="primary" size="lg" icon={<Home size={18} />}>Retour au tableau de bord</ButtonLink>
          ) : (
            <>
              <ButtonLink to="/accueil" variant="primary" size="lg" icon={<Home size={18} />}>Retour à l'accueil</ButtonLink>
              <ButtonLink to="/connexion" size="lg" icon={<LogIn size={18} />}>Se connecter</ButtonLink>
            </>
          )}
        </div>
      </section>
    </PublicLayout>
  );
}
