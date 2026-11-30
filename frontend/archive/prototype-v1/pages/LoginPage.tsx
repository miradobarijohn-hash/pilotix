import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  BarChart3,
  BriefcaseBusiness,
  Building2,
  LockKeyhole,
  Sparkles,
  Target,
  UserRound,
} from "lucide-react";
import type { DemoUser } from "../data/operations-demo";

const DEMO_PASSWORD = "PilotixDemo2026!";
type Props = { users: DemoUser[]; onLogin: (user: DemoUser) => void };

export default function LoginPage({ users, onLogin }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const fillDemo = (accountEmail: string) => {
    setEmail(accountEmail);
    setPassword(DEMO_PASSWORD);
    setError("");
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const user = users.find(
      (item) => item.email.toLowerCase() === email.trim().toLowerCase(),
    );
    if (!user || user.status !== "Actif · démo" || password !== DEMO_PASSWORD) {
      setError(
        "Compte de démonstration inconnu ou mot de passe incorrect. Utilisez un accès fictif actif ci-dessous.",
      );
      return;
    }
    onLogin(user);
  };

  return (
    <main className="login-page">
      <section className="login-story">
        <div className="login-brand">
          <span className="login-brand-mark">
            <BriefcaseBusiness size={20} />
          </span>
          <span>
            <b>PILOTIX</b>
            <small>INTELLIGENCE COMMERCIALE</small>
          </span>
        </div>
        <div className="login-story-content">
          <span className="login-eyebrow">
            <Sparkles size={13} /> PILOTAGE COMMERCIAL
          </span>
          <h1>
            Les bons signaux.
            <br />
            <em>De meilleures décisions.</em>
          </h1>
          <p>
            Connectez-vous à l’espace de démonstration pour explorer les ventes,
            qualifier les prospects et piloter l’activité commerciale.
          </p>
          <div className="login-feature-list">
            <span>
              <BarChart3 size={15} /> Ventes, devis et facturation
            </span>
            <span>
              <Target size={15} /> Prospects et performance commerciale
            </span>
            <span>
              <LockKeyhole size={15} /> Accès de test — aucune donnée réelle
            </span>
          </div>
        </div>
        <div
          className="login-mini-dashboard"
          aria-label="Indicateurs de démonstration"
        >
          <div className="login-mini-top">
            <span>APERÇU · DONNÉES DE DÉMO</span>
            <span>
              <i /> ACTIF
            </span>
          </div>
          <div className="login-mini-metrics">
            <div>
              <small>Pipeline pondéré</small>
              <b>148,6 M Ar</b>
            </div>
            <div>
              <small>Prospects prioritaires</small>
              <b>
                03 <i>sur 05</i>
              </b>
            </div>
          </div>
          <div className="login-mini-bars">
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
        </div>
        <div className="login-story-footer">
          © 2026 Pilotix · Prototype académique
        </div>
      </section>

      <section className="login-access">
        <div className="login-access-inner">
          <span className="login-access-tag">
            <span className="demo-dot" /> CONNEXION
          </span>
          <h2>Connexion à Pilotix</h2>
          <p className="login-subtitle">
            Saisissez l’adresse e-mail et le mot de passe du compte de
            démonstration.
          </p>
          <form className="login-form" onSubmit={submit}>
            <label htmlFor="login-email">Adresse e-mail</label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="username"
              placeholder="nom@entreprise.mg"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            <div className="login-password-label">
              <label htmlFor="login-password">Mot de passe</label>
              <span>Fictif · test local</span>
            </div>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              placeholder="Votre mot de passe"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            {error && (
              <div className="login-error" role="alert">
                {error}
              </div>
            )}
            <button className="login-submit" type="submit">
              Se connecter <ArrowRight size={15} />
            </button>
          </form>
          <div className="login-demo-accounts">
            <div className="login-demo-heading">
              <span>COMPTES DE TEST</span>
              <small>
                mot de passe commun : <code>{DEMO_PASSWORD}</code>
              </small>
            </div>
            <button
              type="button"
              className="login-demo-account"
              onClick={() => fillDemo("responsable@pilotix.demo")}
            >
              <span className="login-role-icon manager">
                <Building2 size={16} />
              </span>
              <span>
                <b>Responsable</b>
                <small>responsable@pilotix.demo</small>
              </span>
              <ArrowRight size={14} />
            </button>
            <button
              type="button"
              className="login-demo-account"
              onClick={() => fillDemo("miora@pilotix.demo")}
            >
              <span className="login-role-icon seller">
                <UserRound size={16} />
              </span>
              <span>
                <b>Commercial</b>
                <small>miora@pilotix.demo</small>
              </span>
              <ArrowRight size={14} />
            </button>
          </div>
          <div className="login-demo-notice">
            <LockKeyhole size={15} />
            <p>
              <b>Connexion simulée pour cette phase frontend.</b> Le formulaire
              vérifie seulement les comptes de test inclus dans la maquette. Il
              ne vérifie aucun compte réel et ne protège pas les données.
            </p>
          </div>
          <div className="login-next-step">
            À raccorder au backend : validation serveur, sessions sécurisées,
            rôles/permissions et création des comptes commerciaux par le
            Responsable. Aucun mot de passe n’est enregistré par cette
            interface.
          </div>
          <div className="login-mobile-footer">
            Pilotix · Prototype académique
          </div>
        </div>
      </section>
    </main>
  );
}
