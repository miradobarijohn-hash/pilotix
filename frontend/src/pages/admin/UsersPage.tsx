import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowRightLeft, Copy, KeyRound, MailPlus, Pencil, Send, ShieldCheck, Trash2, UserCheck, UserPlus, UserX, Users } from "lucide-react";
import { useApi, useApiMutation } from "../../api/hooks";
import type { Page } from "../../api/client";
import { ROLE_LABELS, useAuth, type Role, type User } from "../../auth/AuthProvider";
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  Drawer,
  ErrorState,
  FormError,
  IconButton,
  Input,
  KeyValues,
  Modal,
  PageHeader,
  Segmented,
  Select,
  Stat,
  StatusBadge,
  confirm,
  toast,
  type Column,
  type Tone,
} from "../../components/ui";
import { cx, dateTime, initials, money, num, relative } from "../../lib/format";
import "./admin.css";

type Member = User & { mustChangePassword?: boolean };
type Created = { user: Member; temporaryPassword: string };

const ROLE_TONE: Record<Role, Tone> = { responsable: "primary", commercial: "info", evaluateur: "accent" };
const ROLE_HELP: Record<Role, string> = {
  responsable: "Tous les droits : équipe, paramètres, conformité, modèles.",
  commercial: "Ses prospects, devis, messages et séquences.",
  evaluateur: "Lecture seule, données personnelles pseudonymisées.",
};
const ROLE_OPTIONS = (Object.keys(ROLE_LABELS) as Role[]).map((r) => ({ value: r, label: ROLE_LABELS[r] }));
const parseAmount = (s: string) => Number(s.replace(/\s/g, "") || "0");

type SettingsLite = { sending?: { provider: string } };

export default function UsersPage() {
  const { user: me } = useAuth();
  const q = useApi<Member[]>("/users");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<{ title: string; created: Created } | null>(null);
  const resend = useApiMutation<{ message: string }, { id: string }>("post", (v) => `/users/${v.id}/resend-invitation`, {
    success: "Invitation renvoyée avec un nouveau lien.",
    invalidate: ["/users"],
  });

  const users = q.data;
  const counts = useMemo(() => {
    const c = { active: 0, invited: 0, disabled: 0, commercial: 0 };
    users?.forEach((u) => {
      if (u.status === "active" || u.status === "invited" || u.status === "disabled") c[u.status]++;
      if (u.role === "commercial" && u.status === "active") c.commercial++;
    });
    return c;
  }, [users]);
  const current = editingId ? (users?.find((u) => u.id === editingId) ?? null) : null;

  const cols: Column<Member>[] = [
    {
      key: "fullName",
      header: "Membre",
      sortValue: (u) => u.fullName,
      render: (u) => (
        <div className="row" style={{ minWidth: 0 }}>
          <span className={cx("avatar avatar-sm", u.status === "disabled" && "avatar-off")}>{initials(u.fullName)}</span>
          <div style={{ minWidth: 0 }}>
            <div className="cell-main truncate">
              {u.fullName}
              {u.id === me?.id && <span className="muted xs"> (vous)</span>}
            </div>
            <div className="cell-sub truncate">{u.email}</div>
          </div>
        </div>
      ),
    },
    { key: "role", header: "Rôle", sortValue: (u) => u.role, render: (u) => <Badge tone={ROLE_TONE[u.role]}>{ROLE_LABELS[u.role] ?? u.role}</Badge> },
    {
      key: "status",
      header: "Statut",
      sortValue: (u) => u.status,
      render: (u) => (
        <span className="row-wrap" style={{ gap: 4 }}>
          <StatusBadge status={u.status} />
          {u.mustChangePassword && u.status === "active" && (
            <Badge tone="warning" icon={<KeyRound size={11} />}>
              Mot de passe provisoire
            </Badge>
          )}
        </span>
      ),
    },
    {
      key: "lastLoginAt",
      header: "Dernière connexion",
      hideBelow: 900,
      sortValue: (u) => u.lastLoginAt ?? "",
      render: (u) => (u.lastLoginAt ? <span title={dateTime(u.lastLoginAt)}>{relative(u.lastLoginAt)}</span> : <span className="faint">Jamais</span>),
    },
    {
      key: "salesTarget",
      header: "Objectif de ventes",
      align: "right",
      hideBelow: 700,
      sortValue: (u) => u.salesTarget ?? 0,
      render: (u) => (u.role === "commercial" ? money(u.salesTarget ?? 0) : <span className="faint">—</span>),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (u) => (
        <span className="row" style={{ justifyContent: "flex-end", gap: 2 }} onClick={(e) => e.stopPropagation()}>
          {u.status === "invited" && (
            <IconButton
              size="sm"
              label="Renvoyer l'invitation"
              icon={<Send size={15} />}
              loading={resend.isPending && resend.variables?.id === u.id}
              onClick={() => resend.mutate({ id: u.id })}
            />
          )}
          <IconButton size="sm" label="Modifier" icon={<Pencil size={15} />} onClick={() => setEditingId(u.id)} />
        </span>
      ),
    },
  ];

  if (q.error && !users) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader
        title="Utilisateurs"
        subtitle="Membres de l'équipe, rôles, objectifs de ventes et accès. Chaque modification est tracée dans le journal d'audit."
        actions={
          <Button variant="primary" icon={<UserPlus size={16} />} onClick={() => setAdding(true)}>
            Ajouter un membre
          </Button>
        }
      />
      <div className="grid-4">
        <Stat loading={!users} label="Comptes actifs" icon={<UserCheck />} value={num(counts.active)} />
        <Stat loading={!users} label="Invitations en attente" icon={<MailPlus />} value={num(counts.invited)} />
        <Stat loading={!users} label="Commerciaux actifs" icon={<Users />} value={num(counts.commercial)} />
        <Stat loading={!users} label="Comptes désactivés" icon={<UserX />} value={num(counts.disabled)} />
      </div>
      <Card flush>
        <DataTable columns={cols} rows={users} rowKey={(u) => u.id} loading={q.isLoading} onRowClick={(u) => setEditingId(u.id)} selectedKey={editingId} />
      </Card>
      <div className="grid-3">
        {(Object.keys(ROLE_HELP) as Role[]).map((r) => (
          <div key={r} className="card" style={{ padding: 14 }}>
            <Badge tone={ROLE_TONE[r]} icon={<ShieldCheck size={12} />}>
              {ROLE_LABELS[r]}
            </Badge>
            <p className="small muted" style={{ margin: "8px 0 0" }}>
              {ROLE_HELP[r]}
            </p>
          </div>
        ))}
      </div>
      <AddMemberModal open={adding} onClose={() => setAdding(false)} onCreated={(c) => setSecret({ title: `Compte créé pour ${c.user.fullName}`, created: c })} />
      {current && (
        <UserDrawer
          user={current}
          users={users ?? []}
          meId={me?.id ?? ""}
          onClose={() => setEditingId(null)}
          onPassword={(c) => setSecret({ title: `Nouveau mot de passe pour ${c.user.fullName}`, created: c })}
        />
      )}
      {secret && <TemporaryPasswordModal title={secret.title} created={secret.created} onClose={() => setSecret(null)} />}
    </div>
  );
}

/* ---------- Ajout : compte avec mot de passe provisoire ou invitation par e-mail ---------- */
type Mode = "create" | "invite";
const EMPTY_FORM = { email: "", fullName: "", role: "commercial" as Role, salesTarget: "" };

function AddMemberModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (c: Created) => void }) {
  const [mode, setMode] = useState<Mode>("create");
  const [form, setForm] = useState(EMPTY_FORM);
  const settings = useApi<SettingsLite>(open && mode === "invite" ? "/settings" : null);
  const done = () => {
    setForm(EMPTY_FORM);
    onClose();
  };
  const create = useApiMutation<Created, { body: Record<string, unknown> }>("post", "/users", {
    invalidate: ["/users"],
    silentError: true,
    onSuccess: (c) => {
      done();
      onCreated(c);
    },
  });
  const invite = useApiMutation<Member, { body: Record<string, unknown> }>("post", "/users/invitations", {
    invalidate: ["/users"],
    success: (u) => `Invitation envoyée à ${u.email}.`,
    silentError: true,
    onSuccess: done,
  });
  const m = mode === "create" ? create : invite;
  useEffect(() => {
    if (!open) {
      create.reset();
      invite.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode]);
  const provider = settings.data?.sending?.provider;
  const err = m.error;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const base = { email: form.email.trim(), fullName: form.fullName.trim(), role: form.role };
    if (mode === "create") create.mutate({ body: { ...base, ...(form.role === "commercial" && form.salesTarget ? { salesTarget: parseAmount(form.salesTarget) } : {}) } });
    else invite.mutate({ body: base });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Ajouter un membre"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" type="submit" form="add-member" icon={mode === "create" ? <UserPlus size={15} /> : <Send size={15} />} loading={m.isPending}>
            {mode === "create" ? "Créer le compte" : "Envoyer l'invitation"}
          </Button>
        </>
      }
    >
      <form id="add-member" className="stack" onSubmit={submit}>
        <Segmented
          label="Mode d'ajout"
          value={mode}
          onChange={setMode}
          options={[
            { value: "create", label: "Créer avec mot de passe provisoire" },
            { value: "invite", label: "Inviter par e-mail" },
          ]}
        />
        <FormError error={err} />
        <div className="form-grid">
          <Input label="Nom complet" required minLength={2} maxLength={160} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} autoFocus error={err?.fieldError("fullName")} />
          <Input label="Adresse e-mail" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} error={err?.fieldError("email")} />
          <Select label="Rôle" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })} options={ROLE_OPTIONS} hint={ROLE_HELP[form.role]} />
          {mode === "create" && form.role === "commercial" && (
            <Input
              label="Objectif de ventes (Ar)"
              inputMode="numeric"
              value={form.salesTarget}
              placeholder="facultatif"
              onChange={(e) => setForm({ ...form, salesTarget: e.target.value.replace(/[^\d\s]/g, "") })}
            />
          )}
        </div>
        {mode === "create" ? (
          <Callout tone="info" title="Mot de passe provisoire">
            Le compte est actif tout de suite. Un mot de passe provisoire s'affichera <b>une seule fois</b> après la création : transmettez-le par un
            canal sûr. La personne devra le remplacer par son propre mot de passe à sa première connexion.
          </Callout>
        ) : (
          <Callout tone="info" title="Comment fonctionne l'activation">
            Un e-mail contenant un lien personnel, valable 72 heures, est envoyé à l'adresse indiquée. En le suivant, la personne choisit son mot de passe
            (12 caractères minimum) et son compte passe à « Actif ». Si le lien expire, renvoyez l'invitation depuis la liste : l'ancien lien n'est plus
            utilisable.
            {provider && provider !== "brevo" && (
              <b> Envoi actuellement {provider === "console" ? "simulé : le lien apparaît dans les journaux du serveur" : "local (boîte de test Mailpit)"}.</b>
            )}
          </Callout>
        )}
      </form>
    </Modal>
  );
}

/** Affichage unique du mot de passe provisoire. */
function TemporaryPasswordModal({ title, created, onClose }: { title: string; created: Created; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(created.temporaryPassword);
      setCopied(true);
      toast.success("Mot de passe copié dans le presse-papiers.");
    } catch {
      toast.error("Copie impossible", "Sélectionnez le mot de passe et copiez-le manuellement.");
    }
  };
  const close = async () => {
    if (!copied && !(await confirm({ title: "Fermer sans copier ?", message: "Ce mot de passe ne sera plus jamais affiché. Il faudra en générer un nouveau.", confirmLabel: "Fermer" }))) return;
    onClose();
  };
  return (
    <Modal
      open
      onClose={close}
      title={title}
      subtitle={`${created.user.email} · ${ROLE_LABELS[created.user.role]}`}
      footer={
        <>
          <Button icon={<Copy size={15} />} onClick={copy}>
            {copied ? "Copié" : "Copier"}
          </Button>
          <Button variant="primary" onClick={onClose}>
            J'ai transmis le mot de passe
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="field">
          <span className="field-label">Mot de passe provisoire</span>
          <code className="secret" onClick={(e) => window.getSelection()?.selectAllChildren(e.currentTarget)}>
            {created.temporaryPassword}
          </code>
        </div>
        <Callout tone="warning" title="Il ne sera plus affiché">
          Communiquez-le par un canal sûr (de vive voix, messagerie chiffrée), jamais dans le même e-mail que l'identifiant. La personne devra le changer à
          sa première connexion.
        </Callout>
      </div>
    </Modal>
  );
}

/* ---------- Fiche utilisateur ---------- */
function UserDrawer({
  user,
  users,
  meId,
  onClose,
  onPassword,
}: {
  user: Member;
  users: Member[];
  meId: string;
  onClose: () => void;
  onPassword: (c: Created) => void;
}) {
  const isSelf = user.id === meId;
  const init = () => ({ fullName: user.fullName, email: user.email, role: user.role, salesTarget: String(user.salesTarget ?? 0) });
  const [form, setForm] = useState(init);
  useEffect(() => setForm(init()), [user]); // eslint-disable-line react-hooks/exhaustive-deps
  const portfolio = useApi<Page<unknown>>("/accounts", { ownerId: user.id, pageSize: 1 });
  const owned = portfolio.data?.total ?? null;
  const others = users.filter((u) => u.id !== user.id && u.status === "active" && u.role !== "evaluateur");
  const [target, setTarget] = useState("");

  const patch = useApiMutation<Member, { body: Record<string, unknown>; msg?: string }>("patch", `/users/${user.id}`, {
    invalidate: ["/users"],
    success: (_, v) => v.msg ?? "Modifications enregistrées.",
    silentError: true,
  });
  const reassign = useApiMutation<{ accounts: number; opportunities: number }, { body: { toUserId: string } }>("post", `/users/${user.id}/reassign`, {
    invalidate: ["/users", "/accounts", "/opportunities", "/dashboard"],
    success: (r) => `Portefeuille transféré : ${r.accounts} compte(s) et ${r.opportunities} opportunité(s).`,
  });
  const resend = useApiMutation<{ message: string }, void>("post", `/users/${user.id}/resend-invitation`, { success: "Invitation renvoyée avec un nouveau lien." });
  const resetPw = useApiMutation<Created, void>("post", `/users/${user.id}/reset-password`, { invalidate: ["/users"], onSuccess: onPassword });
  const remove = useApiMutation<{ message: string; accounts: number; opportunities: number }, { query: { transferToId?: string } }>("del", `/users/${user.id}`, {
    invalidate: ["/users", "/accounts", "/opportunities", "/dashboard"],
    success: (r) => `Compte supprimé. ${r.accounts} compte(s) et ${r.opportunities} opportunité(s) transférés.`,
    onSuccess: onClose,
  });

  const target0 = parseAmount(form.salesTarget);
  const changes: Record<string, unknown> = {};
  if (form.fullName.trim() !== user.fullName) changes.fullName = form.fullName.trim();
  if (form.email.trim().toLowerCase() !== user.email) changes.email = form.email.trim().toLowerCase();
  if (form.role !== user.role) changes.role = form.role;
  if (target0 !== (user.salesTarget ?? 0)) changes.salesTarget = target0;
  const dirty = Object.keys(changes).length > 0;

  const save = async () => {
    if (changes.role && !(await confirm({
      title: `Passer ${user.fullName} en ${ROLE_LABELS[form.role]} ?`,
      message: "Ses droits changent immédiatement et toutes ses sessions sont fermées : la personne devra se reconnecter.",
      confirmLabel: "Changer le rôle",
    })))
      return;
    if (changes.email && !(await confirm({
      title: "Changer l'adresse de connexion ?",
      message: <>La personne devra désormais se connecter avec <b>{String(changes.email)}</b>. Prévenez-la avant d'enregistrer.</>,
      confirmLabel: "Changer l'adresse",
    })))
      return;
    patch.mutate({ body: changes });
  };

  const disable = async () => {
    const dest = users.find((u) => u.id === target);
    const ok = await confirm({
      title: `Désactiver le compte de ${user.fullName} ?`,
      danger: true,
      confirmLabel: dest ? "Transférer puis désactiver" : "Désactiver",
      message: (
        <>
          La personne ne pourra plus se connecter et ses sessions ouvertes sont fermées immédiatement. Ses données et son historique sont conservés ; le
          compte peut être réactivé.
          {dest ? (
            <> Son portefeuille ({owned ?? "?"} compte(s) et ses opportunités) sera d'abord transféré à <b>{dest.fullName}</b>.</>
          ) : owned ? (
            <> <b>Attention :</b> ses {owned} compte(s) resteront attribués à un utilisateur désactivé.</>
          ) : null}
        </>
      ),
    });
    if (!ok) return;
    if (dest) await reassign.mutateAsync({ body: { toUserId: dest.id } });
    patch.mutate({ body: { status: "disabled" }, msg: "Compte désactivé." });
  };

  const doReassign = async () => {
    const dest = users.find((u) => u.id === target);
    if (!dest) return;
    const ok = await confirm({
      title: "Transférer le portefeuille ?",
      message: (
        <>
          Les {owned ?? ""} compte(s) et les opportunités de {user.fullName} seront attribués à <b>{dest.fullName}</b>. Les deux personnes verront leur liste
          changer immédiatement.
        </>
      ),
      confirmLabel: "Transférer",
    });
    if (ok) reassign.mutate({ body: { toUserId: dest.id } }, { onSuccess: () => setTarget("") });
  };

  const doReset = async () => {
    const ok = await confirm({
      title: `Réinitialiser le mot de passe de ${user.fullName} ?`,
      message: "Un mot de passe provisoire est généré et toutes ses sessions sont fermées. Il devra être changé à la prochaine connexion.",
      confirmLabel: "Générer un mot de passe",
    });
    if (ok) resetPw.mutate();
  };

  const doDelete = async () => {
    const dest = users.find((u) => u.id === target);
    const ok = await confirm({
      title: `Supprimer définitivement le compte de ${user.fullName} ?`,
      danger: true,
      confirmLabel: "Supprimer le compte",
      message: (
        <>
          Cette action est <b>irréversible</b>. Le compte disparaît de l'équipe, ses données personnelles (nom, e-mail, signature) sont anonymisées et ses
          sessions fermées. Son portefeuille ({owned ?? "?"} compte(s) et ses opportunités) est transféré à <b>{dest ? dest.fullName : "vous-même"}</b>. Le
          journal d'audit conserve la trace de ses actions passées.
        </>
      ),
    });
    if (ok) remove.mutate({ query: { transferToId: dest?.id } });
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={user.fullName}
      subtitle={
        <span className="row-wrap" style={{ gap: 6 }}>
          <Badge tone={ROLE_TONE[user.role]}>{ROLE_LABELS[user.role]}</Badge>
          <StatusBadge status={user.status} />
          {user.mustChangePassword && user.status === "active" && <Badge tone="warning">Mot de passe provisoire</Badge>}
        </span>
      }
      footer={
        <>
          <Button onClick={onClose}>Fermer</Button>
          <Button variant="primary" disabled={!dirty || form.fullName.trim().length < 2 || !form.email.includes("@")} loading={patch.isPending} onClick={save}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 18 }}>
        <FormError error={patch.error} />
        <div className="form-grid">
          <Input label="Nom complet" value={form.fullName} minLength={2} onChange={(e) => setForm({ ...form, fullName: e.target.value })} error={patch.error?.fieldError("fullName")} />
          <Input label="Adresse e-mail" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} error={patch.error?.fieldError("email")} />
          <Select
            label="Rôle"
            value={form.role}
            disabled={isSelf}
            onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
            options={ROLE_OPTIONS}
            hint={isSelf ? "Vous ne pouvez pas modifier votre propre rôle." : ROLE_HELP[form.role]}
          />
          <Input
            label="Objectif de ventes (Ar)"
            inputMode="numeric"
            value={form.salesTarget}
            onChange={(e) => setForm({ ...form, salesTarget: e.target.value.replace(/[^\d\s]/g, "") })}
            hint={`${money(target0)} sur la période du tableau de bord`}
          />
        </div>

        <KeyValues
          items={[
            ["Membre depuis", dateTime(user.createdAt)],
            ["Dernière connexion", user.lastLoginAt ? `${dateTime(user.lastLoginAt)} (${relative(user.lastLoginAt)})` : "Jamais connecté"],
            ["Fuseau horaire", user.timezone],
            ["Portefeuille", owned === null ? "…" : `${num(owned)} compte(s)`],
          ]}
        />

        {user.status === "invited" ? (
          <Callout tone="info" title="Invitation en attente">
            Le compte sera actif quand la personne aura suivi le lien reçu par e-mail (valable 72 h).{" "}
            <Button size="sm" variant="soft" icon={<Send size={14} />} loading={resend.isPending} onClick={() => resend.mutate()}>
              Renvoyer l'invitation
            </Button>
          </Callout>
        ) : (
          !isSelf && (
            <div className="spread card" style={{ padding: "12px 14px", flexWrap: "wrap", gap: 8 }}>
              <div style={{ minWidth: 200, flex: 1 }}>
                <div className="small strong">Mot de passe oublié ?</div>
                <div className="xs muted">Génère un mot de passe provisoire affiché une seule fois et ferme ses sessions.</div>
              </div>
              <Button size="sm" icon={<KeyRound size={14} />} loading={resetPw.isPending} onClick={doReset}>
                Réinitialiser
              </Button>
            </div>
          )
        )}

        {!isSelf && (
          <section className="danger-zone">
            <h4>Portefeuille, accès et suppression</h4>
            <Select
              label="Transférer le portefeuille à"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="Personne (ou vous-même en cas de suppression)"
              options={others.map((u) => ({ value: u.id, label: `${u.fullName} (${ROLE_LABELS[u.role]})${u.id === meId ? " — vous" : ""}` }))}
              hint="Comptes et opportunités dont la personne est propriétaire. Un évaluateur ne peut pas recevoir de portefeuille."
            />
            <div className="row-wrap">
              {(owned ?? 0) > 0 && (
                <Button icon={<ArrowRightLeft size={15} />} disabled={!target} loading={reassign.isPending} onClick={doReassign}>
                  Transférer seulement
                </Button>
              )}
              {user.status === "disabled" ? (
                <Button variant="soft" icon={<UserCheck size={15} />} loading={patch.isPending} onClick={() => patch.mutate({ body: { status: "active" }, msg: "Compte réactivé." })}>
                  Réactiver
                </Button>
              ) : (
                <Button icon={<UserX size={15} />} loading={patch.isPending} onClick={disable}>
                  {target ? "Transférer et désactiver" : "Désactiver"}
                </Button>
              )}
              <Button variant="danger" icon={<Trash2 size={15} />} loading={remove.isPending} onClick={doDelete}>
                Supprimer le compte
              </Button>
            </div>
            <p className="xs muted" style={{ margin: 0 }}>
              Désactiver est réversible ; supprimer anonymise le compte définitivement. Il doit toujours rester au moins un Responsable actif.
            </p>
          </section>
        )}
      </div>
    </Drawer>
  );
}
