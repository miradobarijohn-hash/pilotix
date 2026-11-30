import { useEffect, useMemo, useState, type FormEvent } from "react";
import { BellRing, KeyRound, LogOut, Save, ShieldCheck, UserRound } from "lucide-react";
import { api, type ApiError } from "../../api/client";
import { useApiMutation } from "../../api/hooks";
import { ROLE_LABELS, useAuth, type User } from "../../auth/AuthProvider";
import { Badge, Button, Callout, Card, Checkbox, FormError, Input, KeyValues, PageHeader, Select, Textarea, confirm } from "../../components/ui";
import { dateTime, initials } from "../../lib/format";
import "./admin.css";

const FALLBACK_ZONES = ["Indian/Antananarivo", "Indian/Mauritius", "Indian/Reunion", "Africa/Nairobi", "Africa/Johannesburg", "Europe/Paris", "UTC"];

function timeZones(current: string): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  const all = intl.supportedValuesOf?.("timeZone") ?? FALLBACK_ZONES;
  return all.includes(current) ? all : [current, ...all];
}

/** Indice de robustesse simple (affichage uniquement ; le serveur applique ses propres règles). */
function strength(pw: string): { score: number; label: string; color: string } {
  let s = 0;
  if (pw.length >= 12) s++;
  if (pw.length >= 16) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
  if (pw.length < 12) s = Math.min(s, 1);
  const labels = ["Trop court", "Faible", "Correct", "Bon", "Excellent"];
  const colors = ["var(--danger)", "var(--danger)", "var(--warning)", "var(--success)", "var(--success)"];
  return { score: s, label: labels[s]!, color: colors[s]! };
}

export default function ProfilePage() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader title="Mon profil" subtitle="Vos informations personnelles, vos préférences et la sécurité de votre compte." />
      <div className="grid-3">
        <div className="span-2 stack" style={{ gap: 20 }}>
          <ProfileForm user={user} />
          <PasswordForm />
          <TwoFactorCard />
        </div>
        <div className="stack" style={{ gap: 20 }}>
          <AccountCard user={user} />
          <SessionsCard />
        </div>
      </div>
    </div>
  );
}

function AccountCard({ user }: { user: User }) {
  return (
    <Card>
      <div className="row" style={{ gap: 12, marginBottom: 14 }}>
        <span className="avatar" style={{ width: 48, height: 48, fontSize: 18 }}>{initials(user.fullName)}</span>
        <div style={{ minWidth: 0 }}>
          <div className="strong truncate">{user.fullName}</div>
          <div className="muted small truncate">{user.email}</div>
        </div>
      </div>
      <KeyValues
        items={[
          ["Rôle", <Badge tone="primary">{ROLE_LABELS[user.role]}</Badge>],
          ["Membre depuis", dateTime(user.createdAt)],
          ["Dernière connexion", dateTime(user.lastLoginAt)],
        ]}
      />
      <p className="xs muted" style={{ margin: "12px 0 0" }}>
        L'adresse e-mail et le rôle sont gérés par un Responsable depuis la page Utilisateurs.
      </p>
    </Card>
  );
}

function ProfileForm({ user }: { user: User }) {
  const { setUser } = useAuth();
  const prefs = (user.notificationPrefs ?? {}) as Record<string, unknown>;
  const init = () => ({ fullName: user.fullName, timezone: user.timezone, emailSignature: user.emailSignature ?? "", dailyDigest: !!prefs.dailyDigest });
  const [form, setForm] = useState(init);
  useEffect(() => setForm(init()), [user]); // eslint-disable-line react-hooks/exhaustive-deps
  const zones = useMemo(() => timeZones(user.timezone), [user.timezone]);
  const save = useApiMutation<User, { body: Record<string, unknown> }>("patch", "/auth/me", {
    success: "Profil enregistré.",
    silentError: true,
    invalidate: ["/users"],
    onSuccess: (u) => setUser(u),
  });
  const dirty =
    form.fullName.trim() !== user.fullName ||
    form.timezone !== user.timezone ||
    form.emailSignature !== (user.emailSignature ?? "") ||
    form.dailyDigest !== !!prefs.dailyDigest;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({
      body: {
        fullName: form.fullName.trim(),
        timezone: form.timezone,
        emailSignature: form.emailSignature.trim() || null,
        // Les autres préférences éventuelles sont conservées.
        notificationPrefs: { ...prefs, dailyDigest: form.dailyDigest },
      },
    });
  };

  return (
    <Card title={<span className="row"><UserRound size={16} color="var(--primary)" /> Informations personnelles</span>}>
      <form className="stack" onSubmit={submit}>
        <FormError error={save.error} />
        <div className="form-grid">
          <Input label="Nom complet" required minLength={2} maxLength={160} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} error={save.error?.fieldError("fullName")} />
          <Select
            label="Fuseau horaire"
            value={form.timezone}
            onChange={(e) => setForm({ ...form, timezone: e.target.value })}
            options={zones}
            hint="Utilisé pour les heures d'envoi conseillées et les rappels."
          />
          <Textarea
            label="Signature des e-mails"
            fieldClassName="full"
            rows={5}
            maxLength={2000}
            placeholder={`${user.fullName}\nVotre fonction\nTéléphone`}
            value={form.emailSignature}
            onChange={(e) => setForm({ ...form, emailSignature: e.target.value })}
            hint={`Ajoutée à la fin des messages et des devis envoyés en votre nom (${form.emailSignature.length}/2000).`}
          />
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="row strong small" style={{ marginBottom: 8 }}>
            <BellRing size={15} color="var(--primary)" /> Notifications
          </div>
          <Checkbox
            label="Recevoir chaque matin un récapitulatif par e-mail (tâches du jour et alertes)"
            checked={form.dailyDigest}
            onChange={(e) => setForm({ ...form, dailyDigest: e.target.checked })}
          />
          <p className="xs muted" style={{ margin: "6px 0 0 24px" }}>
            Les notifications dans l'application (cloche en haut de l'écran) restent toujours actives.
          </p>
        </div>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <Button type="button" variant="ghost" disabled={!dirty} onClick={() => setForm(init())}>
            Annuler
          </Button>
          <Button type="submit" variant="primary" icon={<Save size={15} />} disabled={!dirty || form.fullName.trim().length < 2} loading={save.isPending}>
            Enregistrer
          </Button>
        </div>
      </form>
    </Card>
  );
}

function PasswordForm() {
  const empty = { currentPassword: "", newPassword: "", confirm: "" };
  const [f, setF] = useState(empty);
  const change = useApiMutation<{ message: string }, { body: { currentPassword: string; newPassword: string } }>("post", "/auth/password/change", {
    success: "Mot de passe modifié.",
    silentError: true,
    onSuccess: () => setF(empty),
  });
  const s = strength(f.newPassword);
  const tooShort = f.newPassword.length > 0 && f.newPassword.length < 12;
  const mismatch = f.confirm.length > 0 && f.confirm !== f.newPassword;
  const same = f.newPassword.length > 0 && f.newPassword === f.currentPassword;
  const valid = f.currentPassword && f.newPassword.length >= 12 && f.confirm === f.newPassword && !same;
  const err = change.error;
  const currentErr = err?.code === "wrong_password" ? err.detail ?? "Mot de passe actuel incorrect." : undefined;
  const newErr = err?.code === "weak_password" || err?.code === "same_password" ? err.detail : undefined;

  return (
    <Card title={<span className="row"><KeyRound size={16} color="var(--primary)" /> Changer de mot de passe</span>} subtitle="12 caractères minimum, en mélangeant lettres, chiffres ou symboles.">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) change.mutate({ body: { currentPassword: f.currentPassword, newPassword: f.newPassword } });
        }}
      >
        {err && !currentErr && !newErr && <FormError error={err} />}
        <div className="form-grid">
          <Input
            label="Mot de passe actuel"
            type="password"
            autoComplete="current-password"
            fieldClassName="full"
            required
            value={f.currentPassword}
            onChange={(e) => setF({ ...f, currentPassword: e.target.value })}
            error={currentErr}
          />
          <div>
            <Input
              label="Nouveau mot de passe"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              value={f.newPassword}
              onChange={(e) => setF({ ...f, newPassword: e.target.value })}
              error={newErr ?? (tooShort ? "Au moins 12 caractères." : same ? "Choisissez un mot de passe différent de l'actuel." : undefined)}
            />
            {f.newPassword && (
              <>
                <div className="pw-meter" aria-hidden>
                  {[0, 1, 2, 3].map((i) => (
                    <span key={i} style={{ background: i < s.score ? s.color : undefined }} />
                  ))}
                </div>
                <div className="xs" style={{ color: s.color, marginTop: 4 }}>{s.label}</div>
              </>
            )}
          </div>
          <Input
            label="Confirmer le nouveau mot de passe"
            type="password"
            autoComplete="new-password"
            required
            value={f.confirm}
            onChange={(e) => setF({ ...f, confirm: e.target.value })}
            error={mismatch ? "Les deux saisies ne correspondent pas." : undefined}
          />
        </div>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <Button type="submit" variant="primary" disabled={!valid} loading={change.isPending}>
            Changer le mot de passe
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** AUTH-09 — Double authentification par application (TOTP). Saisie manuelle de la clé ou lien otpauth. */
function TwoFactorCard() {
  const { user, setUser } = useAuth();
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;
  const enabled = !!user.totpEnabled;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as ApiError).userMessage);
    } finally {
      setBusy(false);
    }
  };
  const start = () => run(async () => setSetup(await api.post<{ secret: string; otpauthUri: string }>("/auth/2fa/setup")));
  const enable = () =>
    run(async () => {
      await api.post("/auth/2fa/enable", { code });
      setUser({ ...user, totpEnabled: true });
      setSetup(null);
      setCode("");
    });
  const disable = () =>
    run(async () => {
      await api.post("/auth/2fa/disable", { code, password });
      setUser({ ...user, totpEnabled: false });
      setCode("");
      setPassword("");
    });

  return (
    <Card title={<span className="row"><ShieldCheck size={16} color="var(--primary)" /> Double authentification</span>}
          subtitle="Un code à 6 chiffres, généré par une application (Google Authenticator, Authy…), est demandé à chaque connexion."
          bodyClassName="stack">
      {error && <Callout tone="danger">{error}</Callout>}
      <div className="row">
        <Badge tone={enabled ? "success" : "default"}>{enabled ? "Activée" : "Désactivée"}</Badge>
        {user.role === "responsable" && !enabled && <span className="muted xs">Recommandée pour le Responsable.</span>}
      </div>
      {!enabled && !setup && <Button icon={<ShieldCheck size={15} />} onClick={start} loading={busy}>Activer la double authentification</Button>}
      {!enabled && setup && (
        <div className="stack">
          <p className="small" style={{ margin: 0 }}>
            Dans votre application, ajoutez un compte <b>par clé</b> (saisie manuelle), type « basé sur le temps », puis saisissez le code affiché.
          </p>
          <Input label="Clé secrète" value={setup.secret} readOnly onFocus={(e) => e.currentTarget.select()} />
          <p className="xs muted" style={{ margin: 0 }}>
            Lien d'enrôlement (pour les applications qui l'acceptent) : <a href={setup.otpauthUri}>ouvrir dans l'application</a>
          </p>
          <Input label="Code à 6 chiffres" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" maxLength={6} autoComplete="one-time-code" />
          <div className="row">
            <Button variant="primary" onClick={enable} loading={busy} disabled={code.length < 6}>Confirmer et activer</Button>
            <Button variant="ghost" onClick={() => setSetup(null)}>Annuler</Button>
          </div>
        </div>
      )}
      {enabled && (
        <div className="stack">
          <Input label="Mot de passe actuel" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          <Input label="Code à 6 chiffres" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" maxLength={6} autoComplete="one-time-code" />
          <Button variant="danger" onClick={disable} loading={busy} disabled={code.length < 6 || !password}>Désactiver</Button>
        </div>
      )}
    </Card>
  );
}

function SessionsCard() {
  const { logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const closeAll = async () => {
    const ok = await confirm({
      title: "Fermer toutes vos sessions ?",
      danger: true,
      confirmLabel: "Fermer toutes les sessions",
      message:
        "Vous serez déconnecté de tous vos appareils et navigateurs, y compris celui-ci. Utile si vous avez oublié de vous déconnecter d'un poste partagé ou si vous soupçonnez un accès non autorisé.",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await logout(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Sessions" bodyClassName="stack">
      <p className="small muted" style={{ margin: 0 }}>
        Une session reste ouverte jusqu'à 14 jours sans activité sur chaque appareil où vous vous êtes connecté.
      </p>
      <Button variant="danger" icon={<LogOut size={15} />} loading={busy} onClick={closeAll} block>
        Fermer toutes les sessions
      </Button>
      <Callout tone="info">
        Après un changement de mot de passe, fermez vos autres sessions pour forcer une reconnexion partout.
      </Callout>
    </Card>
  );
}
