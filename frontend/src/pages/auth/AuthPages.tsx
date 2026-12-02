import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Eye, EyeOff, KeyRound, LogIn, MailCheck } from "lucide-react";
import { api, ApiError, type TokenResponse } from "../../api/client";
import { useApi } from "../../api/hooks";
import { ROLE_LABELS, useAuth, type Role, type User } from "../../auth/AuthProvider";
import { Button, Callout, FormError, Input, PageLoader } from "../../components/ui";
import { AuthShell, Honeypot } from "./AuthShell";

function PasswordInput({ label, value, onChange, autoComplete, hint, error }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  hint?: string;
  error?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div style={{ position: "relative" }}>
      <Input
        label={label}
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        required
        hint={hint}
        error={error}
        style={{ paddingRight: 40 }}
      />
      <button
        type="button"
        className="btn btn-ghost btn-icon btn-sm"
        style={{ position: "absolute", right: 4, top: 27 }}
        onClick={() => setShow((s) => !s)}
        aria-label={show ? "Masquer le mot de passe" : "Afficher le mot de passe"}
      >
        {show ? <EyeOff /> : <Eye />}
      </button>
    </div>
  );
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const emailProblem = (v: string) => (!v.trim() ? "Saisissez votre adresse e-mail." : !EMAIL_RE.test(v.trim()) ? "Cette adresse e-mail semble invalide (exemple : nom@entreprise.mg)." : null);

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [needTotp, setNeedTotp] = useState(false);
  const [trap, setTrap] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(false);
  const from = (location.state as { from?: string } | null)?.from ?? "/";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (trap) return; // robot : on ignore sans rien signaler
    const problem = emailProblem(email);
    setEmailError(problem);
    if (problem) return;
    setLoading(true);
    setError(null);
    try {
      await login(email.trim(), password, needTotp ? totp.trim() : undefined);
      navigate(from, { replace: true });
    } catch (err) {
      const e = err as ApiError;
      // Double authentification (AUTH-09) : le serveur demande le code après vérification du mot de passe.
      if (e.code === "totp_required") {
        setNeedTotp(true);
        setError(null);
      } else {
        if (e.code === "totp_invalid") setTotp("");
        setError(e);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell title="Connexion">
      <h1>Connexion</h1>
      <p className="muted" style={{ marginBottom: 24 }}>
        Accédez à votre espace commercial.
      </p>
      <form className="stack" onSubmit={submit} noValidate>
        {error && <FormError error={error} />}
        <Honeypot value={trap} onChange={setTrap} />
        <Input label="Adresse e-mail" type="email" value={email} onChange={(e) => { setEmail(e.target.value); setEmailError(null); }} error={emailError} autoComplete="username" required autoFocus />
        <PasswordInput label="Mot de passe" value={password} onChange={setPassword} autoComplete="current-password" />
        {needTotp && (
          <Input label="Code d'authentification (6 chiffres)" value={totp} onChange={(e) => setTotp(e.target.value)} inputMode="numeric"
                 autoComplete="one-time-code" maxLength={6} required autoFocus hint="Ouvrez votre application d'authentification." />
        )}
        <div className="spread small">
          <span />
          <Link to="/mot-de-passe/oublie">Mot de passe oublié ?</Link>
        </div>
        <Button type="submit" variant="gradient" size="lg" block loading={loading} icon={<LogIn />}>
          Se connecter
        </Button>
      </form>
      <p className="muted xs" style={{ marginTop: 20 }}>
        Pas encore de compte ? Votre responsable vous crée un accès ou vous envoie une invitation.
      </p>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [trap, setTrap] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (trap) {
      setSent("Si cette adresse existe, un lien de réinitialisation vient d'être envoyé."); // réponse neutre pour un robot
      return;
    }
    const problem = emailProblem(email);
    setEmailError(problem);
    if (problem) return;
    setLoading(true);
    setError(null);
    try {
      const r = await api.post<{ message: string }>("/auth/password/forgot", { email: email.trim() });
      setSent(r.message);
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setLoading(false);
    }
  };
  return (
    <AuthShell title="Mot de passe oublié">
      <h1>Mot de passe oublié</h1>
      <p className="muted" style={{ marginBottom: 24 }}>
        Indiquez votre adresse : vous recevrez un lien valable une heure.
      </p>
      {sent ? (
        <Callout tone="success" icon={<MailCheck />} title="Demande enregistrée">
          {sent}
        </Callout>
      ) : (
        <form className="stack" onSubmit={submit} noValidate>
          {error && <FormError error={error} />}
          <Honeypot value={trap} onChange={setTrap} />
          <Input label="Adresse e-mail" type="email" value={email} onChange={(e) => { setEmail(e.target.value); setEmailError(null); }} error={emailError} autoComplete="email" required autoFocus />
          <Button type="submit" variant="primary" size="lg" block loading={loading}>
            Envoyer le lien
          </Button>
        </form>
      )}
      <p style={{ marginTop: 20 }} className="small">
        <Link to="/connexion" className="row" style={{ display: "inline-flex" }}>
          <ArrowLeft size={14} /> Retour à la connexion
        </Link>
      </p>
    </AuthShell>
  );
}

function passwordProblems(p: string, confirm: string): string | undefined {
  if (p.length < 12) return "12 caractères minimum.";
  if (confirm && p !== confirm) return "Les deux mots de passe sont différents.";
  return undefined;
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const navigate = useNavigate();
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const problem = p1 || p2 ? passwordProblems(p1, p2) : undefined;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (problem || p1 !== p2) return;
    setLoading(true);
    try {
      const r = await api.post<{ message: string }>("/auth/password/reset", { token, password: p1 });
      setDone(r.message);
      setTimeout(() => navigate("/connexion"), 2500);
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setLoading(false);
    }
  };
  return (
    <AuthShell title="Nouveau mot de passe">
      <h1>Nouveau mot de passe</h1>
      <p className="muted" style={{ marginBottom: 24 }}>
        Choisissez une phrase de passe d'au moins 12 caractères.
      </p>
      {!token && <Callout tone="danger">Lien incomplet : demandez un nouveau lien de réinitialisation.</Callout>}
      {done ? (
        <Callout tone="success" title="C'est fait">
          {done}
        </Callout>
      ) : (
        <form className="stack" onSubmit={submit}>
          {error && <FormError error={error} />}
          <PasswordInput label="Nouveau mot de passe" value={p1} onChange={setP1} autoComplete="new-password" hint="12 caractères minimum" />
          <PasswordInput label="Confirmation" value={p2} onChange={setP2} autoComplete="new-password" error={problem} />
          <Button type="submit" variant="primary" size="lg" block loading={loading} disabled={!token || !!problem || !p1} icon={<KeyRound />}>
            Enregistrer
          </Button>
        </form>
      )}
    </AuthShell>
  );
}

export function ActivationPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const info = useApi<{ email: string; fullName: string; role: Role }>(token ? `/auth/invitations/${encodeURIComponent(token)}` : null, undefined, { retry: false });
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(false);
  const problem = p1 || p2 ? passwordProblems(p1, p2) : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (problem || p1 !== p2) return;
    setLoading(true);
    try {
      const data = await api.post<TokenResponse>(`/auth/invitations/${encodeURIComponent(token)}/accept`, { password: p1 });
      setSession(data);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell title="Activation du compte">
      <h1>Activer votre compte</h1>
      {info.isLoading && <PageLoader label="Vérification de l'invitation…" />}
      {(info.error || !token) && (
        <Callout tone="danger" title="Invitation invalide ou expirée">
          Demandez à votre responsable de vous renvoyer une invitation.
        </Callout>
      )}
      {info.data && (
        <>
          <p className="muted" style={{ marginBottom: 20 }}>
            Bonjour {info.data.fullName}, vous rejoignez Pilotix en tant que <b>{ROLE_LABELS[info.data.role]}</b> ({info.data.email}).
          </p>
          <form className="stack" onSubmit={submit}>
            {error && <FormError error={error} />}
            <PasswordInput label="Choisissez un mot de passe" value={p1} onChange={setP1} autoComplete="new-password" hint="12 caractères minimum" />
            <PasswordInput label="Confirmation" value={p2} onChange={setP2} autoComplete="new-password" error={problem} />
            <Button type="submit" variant="gradient" size="lg" block loading={loading} disabled={!!problem || !p1}>
              Activer et me connecter
            </Button>
          </form>
        </>
      )}
    </AuthShell>
  );
}

/** Affiché tant que le compte utilise un mot de passe provisoire (le backend bloque les autres routes : 403). */
export function ForcePasswordChangePage() {
  const { user, setUser, logout } = useAuth();
  const [current, setCurrent] = useState("");
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(false);
  const problem = p1 || p2 ? passwordProblems(p1, p2) : undefined;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (problem || p1 !== p2) return;
    setLoading(true);
    setError(null);
    try {
      await api.post("/auth/password/change", { currentPassword: current, newPassword: p1 });
      const me = await api.get<User>("/auth/me");
      setUser(me);
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setLoading(false);
    }
  };
  return (
    <AuthShell title="Changer le mot de passe">
      <h1>Choisissez votre mot de passe</h1>
      <p className="muted" style={{ marginBottom: 20 }}>
        Bonjour {user?.fullName}, votre compte a été créé avec un mot de passe provisoire. Remplacez-le pour accéder à Pilotix.
      </p>
      <form className="stack" onSubmit={submit}>
        {error && <FormError error={error} />}
        <PasswordInput label="Mot de passe provisoire" value={current} onChange={setCurrent} autoComplete="current-password" />
        <PasswordInput label="Nouveau mot de passe" value={p1} onChange={setP1} autoComplete="new-password" hint="12 caractères minimum, lettres et chiffres ou symboles" />
        <PasswordInput label="Confirmation" value={p2} onChange={setP2} autoComplete="new-password" error={problem} />
        <Button type="submit" variant="gradient" size="lg" block loading={loading} disabled={!current || !p1 || !!problem} icon={<KeyRound />}>
          Enregistrer et continuer
        </Button>
        <Button variant="ghost" onClick={() => logout()}>
          Se déconnecter
        </Button>
      </form>
    </AuthShell>
  );
}
