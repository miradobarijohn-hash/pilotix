import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { CheckCircle2, Download, FileJson, Plus, ShieldOff, Trash2, UserX } from "lucide-react";
import { download, type ApiError, type Page } from "../../../api/client";
import { useApi, useApiMutation } from "../../../api/hooks";
import { useAuth } from "../../../auth/AuthProvider";
import {
  Badge,
  Button,
  Callout,
  Card,
  Checkbox,
  Chips,
  DataTable,
  Drawer,
  EmptyState,
  FormError,
  Input,
  KeyValues,
  Modal,
  Pagination,
  Select,
  StatusBadge,
  Textarea,
  confirm,
  toast,
  type Column,
} from "../../../components/ui";
import { date, dateTime, isoDay, num } from "../../../lib/format";
import { AccountPicker, type AccountLite } from "../../insights/common";

/* ================================================================== Consentements */
type ConsentRow = {
  contactId: string;
  name: string;
  company: string;
  basis: string;
  source: string;
  collectedAt: string;
  optedOut: boolean;
  optedOutAt: string | null;
  retentionUntil: string;
};
type ConsentStatus = "" | "actif" | "opposition" | "expiré";
const PAGE = 25;

function consentState(r: ConsentRow): { label: string; tone: "success" | "danger" | "warning" } {
  if (r.optedOut) return { label: "Opposition", tone: "danger" };
  if (r.retentionUntil < isoDay()) return { label: "Conservation dépassée", tone: "warning" };
  return { label: "Actif", tone: "success" };
}

export function ConsentsTab() {
  const { isManager } = useAuth();
  const [status, setStatus] = useState<ConsentStatus>("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<ConsentRow | null>(null);
  const q = useApi<Page<ConsentRow>>("/compliance/consents", { status: status || undefined, page, pageSize: PAGE });
  const cols: Column<ConsentRow>[] = [
    {
      key: "name",
      header: "Contact",
      render: (r) => (
        <div>
          <div className="cell-main">{r.name}</div>
          <div className="cell-sub">{r.company}</div>
        </div>
      ),
    },
    { key: "basis", header: "Base légale", render: (r) => <Badge tone="outline">{r.basis}</Badge> },
    { key: "source", header: "Origine des données", hideBelow: 900, render: (r) => <span className="small">{r.source}</span> },
    { key: "collectedAt", header: "Collecte", hideBelow: 1100, className: "nowrap", render: (r) => date(r.collectedAt) },
    { key: "retentionUntil", header: "Conserver jusqu'au", hideBelow: 700, className: "nowrap", render: (r) => date(r.retentionUntil) },
    {
      key: "state",
      header: "État",
      render: (r) => {
        const s = consentState(r);
        return <StatusBadge status={s.label} tone={s.tone} />;
      },
    },
  ];
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="spread" style={{ flexWrap: "wrap", gap: 10 }}>
        <Chips
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={[
            { value: "", label: "Tous" },
            { value: "actif", label: "Actifs" },
            { value: "opposition", label: "Oppositions" },
            { value: "expiré", label: "Conservation dépassée" },
          ]}
        />
        {isManager && <span className="xs muted">Cliquez sur un contact pour exporter ou effacer ses données.</span>}
      </div>
      <Card flush>
        <DataTable
          columns={cols}
          rows={q.data?.items}
          rowKey={(r) => r.contactId + r.collectedAt}
          loading={q.isFetching}
          error={q.error}
          onRetry={() => q.refetch()}
          onRowClick={isManager ? setOpen : undefined}
          empty={<EmptyState title="Aucun contact">Aucun consentement ne correspond à ce filtre.</EmptyState>}
        />
        {q.data && <Pagination page={page} pageSize={PAGE} total={q.data.total} onPage={setPage} />}
      </Card>
      {open && <ContactDataDrawer contact={{ id: open.contactId, name: open.name, company: open.company }} extra={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/* ---------- Export / effacement d'un contact ---------- */
const ERASE_WORD = "EFFACER";

export function ContactDataDrawer({
  contact,
  extra,
  onClose,
}: {
  contact: { id: string; name: string; company?: string };
  extra?: ConsentRow;
  onClose: () => void;
}) {
  const [eraseOpen, setEraseOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const erase = useApiMutation<{ message: string }, void>("post", `/contacts/${contact.id}/erase`, {
    invalidate: ["/compliance", "/suppression-list", "/accounts", "/contacts", "/messages"],
    success: (r) => r.message,
    onSuccess: onClose,
  });
  const exp = async (format: "json" | "csv") => {
    try {
      await download(`/contacts/${contact.id}/export`, `donnees-contact-${contact.id.slice(0, 8)}.${format}`, { format });
      toast.success("Export téléchargé", "L'export est tracé dans le journal d'audit.");
    } catch (e) {
      toast.error("Export impossible", (e as ApiError).userMessage ?? String(e));
    }
  };
  return (
    <Drawer open onClose={onClose} title={contact.name} subtitle={contact.company}>
      <div className="stack" style={{ gap: 18 }}>
        {extra && (
          <KeyValues
            items={[
              ["Base légale", extra.basis],
              ["Origine", extra.source],
              ["Collecte", dateTime(extra.collectedAt)],
              ["Opposition", extra.optedOut ? `Oui, le ${date(extra.optedOutAt)}` : "Non"],
              ["Conservation jusqu'au", date(extra.retentionUntil)],
            ]}
          />
        )}
        <Card title="Droit d'accès et portabilité" subtitle="Toutes les données détenues sur la personne : identité, entreprise, base légale, messages, réponses, séquences.">
          <div className="row-wrap">
            <Button icon={<FileJson size={15} />} onClick={() => exp("json")}>Exporter en JSON</Button>
            <Button icon={<Download size={15} />} onClick={() => exp("csv")}>Exporter en CSV</Button>
          </div>
        </Card>
        <section className="danger-zone">
          <h4>Droit à l'effacement</h4>
          <ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
            <li>La fiche du contact, ses consentements, les messages qui lui ont été adressés et ses réponses sont supprimés définitivement.</li>
            <li>Une empreinte non réversible de son e-mail est ajoutée à la liste d'exclusion : il ne pourra plus être réimporté ni contacté.</li>
            <li>L'entreprise (compte) est conservée ; l'opération est tracée dans le journal d'audit.</li>
          </ul>
          <div>
            <Button variant="danger" icon={<Trash2 size={15} />} onClick={() => setEraseOpen(true)}>
              Effacer les données de ce contact…
            </Button>
          </div>
        </section>
      </div>
      <Modal
        open={eraseOpen}
        onClose={() => setEraseOpen(false)}
        title={`Effacer définitivement ${contact.name} ?`}
        footer={
          <>
            <Button onClick={() => setEraseOpen(false)}>Annuler</Button>
            <Button variant="danger" icon={<Trash2 size={15} />} disabled={typed !== ERASE_WORD} loading={erase.isPending} onClick={() => erase.mutate()}>
              Effacer définitivement
            </Button>
          </>
        }
      >
        <div className="stack">
          <Callout tone="danger" title="Action irréversible">
            Aucune restauration n'est possible. Pensez à exporter les données d'abord si la personne a aussi exercé son droit d'accès.
          </Callout>
          <Input label={<>Pour confirmer, saisissez <b className="mono">{ERASE_WORD}</b></>} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </div>
      </Modal>
    </Drawer>
  );
}

/* ================================================================== Demandes d'exercice des droits */
type DsrType = "accès" | "rectification" | "effacement" | "opposition";
type Dsr = {
  id: string;
  contactId: string | null;
  requesterEmail: string;
  type: DsrType;
  receivedAt: string;
  dueAt: string;
  daysLeft: number;
  status: string;
  response: string | null;
  closedAt: string | null;
};
const DSR_TYPES: { value: DsrType; label: string; effect: ReactNode }[] = [
  { value: "accès", label: "Accès", effect: "La clôture produit l'export complet des données du contact, à transmettre à la personne." },
  { value: "rectification", label: "Rectification", effect: "Corrigez la fiche du contact vous-même ; la clôture enregistre seulement la réponse." },
  {
    value: "effacement",
    label: "Effacement",
    effect: (
      <>
        <b>La clôture avec exécution efface définitivement le contact</b> (fiche, messages, réponses) et ajoute l'empreinte de son e-mail à la liste
        d'exclusion.
      </>
    ),
  },
  { value: "opposition", label: "Opposition", effect: "La clôture avec exécution désinscrit le contact : il ne recevra plus aucun message de prospection." },
];

export function RequestsTab() {
  const [status, setStatus] = useState<"" | "ouverte" | "close">("ouverte");
  const q = useApi<Dsr[]>("/compliance/requests", { status: status || undefined });
  const [creating, setCreating] = useState(false);
  const [closing, setClosing] = useState<Dsr | null>(null);
  const cols: Column<Dsr>[] = [
    {
      key: "requester",
      header: "Demandeur",
      render: (r) => (
        <div>
          <div className="cell-main">{r.requesterEmail}</div>
          <div className="cell-sub">{r.contactId ? "Contact identifié dans la base" : "Aucun contact correspondant"}</div>
        </div>
      ),
    },
    { key: "type", header: "Droit", render: (r) => <Badge tone={r.type === "effacement" ? "danger" : r.type === "opposition" ? "warning" : "info"}>{r.type}</Badge> },
    { key: "receivedAt", header: "Reçue le", hideBelow: 800, className: "nowrap", render: (r) => date(r.receivedAt), sortValue: (r) => r.receivedAt },
    {
      key: "due",
      header: "Échéance",
      className: "nowrap",
      sortValue: (r) => r.dueAt,
      render: (r) =>
        r.status === "close" ? (
          <span className="small muted">Clôturée le {date(r.closedAt)}</span>
        ) : (
          <div>
            <div>{date(r.dueAt)}</div>
            <div className="xs" style={{ color: r.daysLeft < 0 ? "var(--danger)" : r.daysLeft <= 7 ? "var(--warning)" : "var(--muted)" }}>
              {r.daysLeft < 0 ? `en retard de ${-r.daysLeft} j` : `${r.daysLeft} j restants`}
            </div>
          </div>
        ),
    },
    { key: "status", header: "Statut", render: (r) => <StatusBadge status={r.status} /> },
    {
      key: "act",
      header: "",
      align: "right",
      render: (r) =>
        r.status !== "close" ? (
          <Button size="sm" variant="soft" icon={<CheckCircle2 size={14} />} onClick={() => setClosing(r)}>
            Clôturer
          </Button>
        ) : (
          <span className="xs muted truncate" style={{ maxWidth: 200, display: "inline-block" }} title={r.response ?? ""}>{r.response}</span>
        ),
    },
  ];
  const late = q.data?.filter((r) => r.status !== "close" && r.daysLeft < 0).length ?? 0;
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="spread" style={{ flexWrap: "wrap", gap: 10 }}>
        <Chips
          value={status}
          onChange={setStatus}
          options={[
            { value: "ouverte", label: "Ouvertes" },
            { value: "close", label: "Clôturées" },
            { value: "", label: "Toutes" },
          ]}
        />
        <Button variant="primary" icon={<Plus size={15} />} onClick={() => setCreating(true)}>
          Enregistrer une demande
        </Button>
      </div>
      {late > 0 && <Callout tone="danger" title={`${late} demande(s) en retard`}>Le délai de réponse est d'un mois à compter de la réception.</Callout>}
      <Card flush>
        <DataTable
          columns={cols}
          rows={q.data}
          rowKey={(r) => r.id}
          loading={q.isFetching}
          error={q.error}
          onRetry={() => q.refetch()}
          empty={<EmptyState icon={<UserX />} title="Aucune demande">Les demandes d'accès, de rectification, d'effacement ou d'opposition reçues apparaîtront ici avec leur échéance.</EmptyState>}
        />
      </Card>
      {creating && <NewRequestModal onClose={() => setCreating(false)} />}
      {closing && <CloseRequestModal r={closing} onClose={() => setClosing(null)} />}
    </div>
  );
}

type ContactLite = { id: string; fullName: string; email: string | null };

function NewRequestModal({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ requesterEmail: "", type: "accès" as DsrType, receivedAt: isoDay(), contactId: "" });
  const [account, setAccount] = useState<AccountLite | null>(null);
  const acc = useApi<{ contacts: ContactLite[] }>(account ? `/accounts/${account.id}` : null);
  useEffect(() => setF((x) => ({ ...x, contactId: "" })), [account]);
  const create = useApiMutation<Dsr, { body: Record<string, unknown> }>("post", "/compliance/requests", {
    invalidate: ["/compliance/requests"],
    success: (r) => `Demande enregistrée : réponse attendue avant le ${date(r.dueAt)}.`,
    silentError: true,
    onSuccess: onClose,
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate({ body: { requesterEmail: f.requesterEmail.trim(), type: f.type, receivedAt: f.receivedAt || null, contactId: f.contactId || null } });
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Enregistrer une demande"
      subtitle="Le délai légal de réponse (30 jours) court à partir de la date de réception."
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" type="submit" form="dsr-form" loading={create.isPending}>
            Enregistrer
          </Button>
        </>
      }
    >
      <form id="dsr-form" className="stack" onSubmit={submit}>
        <FormError error={create.error} />
        <div className="form-grid">
          <Input label="E-mail du demandeur" type="email" required value={f.requesterEmail} onChange={(e) => setF({ ...f, requesterEmail: e.target.value })} error={create.error?.fieldError("requesterEmail")} />
          <Input label="Reçue le" type="date" max={isoDay()} value={f.receivedAt} onChange={(e) => setF({ ...f, receivedAt: e.target.value })} />
          <Select label="Droit exercé" fieldClassName="full" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as DsrType })} options={DSR_TYPES.map((t) => ({ value: t.value, label: t.label }))} hint={DSR_TYPES.find((t) => t.value === f.type)?.effect} />
        </div>
        <div className="field">
          <span className="field-label">Contact concerné (facultatif)</span>
          <AccountPicker value={account} onChange={setAccount} placeholder="Entreprise du contact…" />
          {account && (
            <Select
              aria-label="Contact"
              value={f.contactId}
              onChange={(e) => setF({ ...f, contactId: e.target.value })}
              placeholder={acc.isLoading ? "Chargement…" : "Choisir le contact"}
              options={(acc.data?.contacts ?? []).map((c) => ({ value: c.id, label: `${c.fullName}${c.email ? ` · ${c.email}` : ""}` }))}
              style={{ marginTop: 6 }}
            />
          )}
          <span className="field-hint">Sans contact choisi, la demande est rattachée automatiquement au contact ayant cet e-mail, s'il existe.</span>
        </div>
      </form>
    </Modal>
  );
}

function CloseRequestModal({ r, onClose }: { r: Dsr; onClose: () => void }) {
  const [response, setResponse] = useState("");
  const [execute, setExecute] = useState(r.type !== "rectification");
  const [exportData, setExportData] = useState<unknown>(null);
  const close = useApiMutation<Dsr & { export: unknown }, { body: { response: string; execute: boolean } }>("post", `/compliance/requests/${r.id}/close`, {
    invalidate: ["/compliance", "/suppression-list", "/accounts"],
    success: "Demande clôturée.",
    silentError: true,
    onSuccess: (res) => (res.export ? setExportData(res.export) : onClose()),
  });
  const meta = DSR_TYPES.find((t) => t.value === r.type)!;
  const destructive = execute && !!r.contactId && (r.type === "effacement" || r.type === "opposition");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (destructive) {
      const ok = await confirm({
        title: r.type === "effacement" ? "Effacer définitivement ce contact ?" : "Désinscrire ce contact ?",
        danger: true,
        confirmLabel: r.type === "effacement" ? "Clôturer et effacer" : "Clôturer et désinscrire",
        message: meta.effect,
      });
      if (!ok) return;
    }
    close.mutate({ body: { response: response.trim(), execute } });
  };
  const saveExport = () => {
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `demande-acces-${r.id.slice(0, 8)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  if (exportData)
    return (
      <Modal open onClose={onClose} title="Demande d'accès clôturée" footer={<><Button onClick={onClose}>Fermer</Button><Button variant="primary" icon={<Download size={15} />} onClick={saveExport}>Télécharger l'export</Button></>}>
        <Callout tone="success">Transmettez cet export à {r.requesterEmail} par un canal sûr. Il ne sera plus proposé après fermeture (vous pourrez le régénérer depuis les consentements).</Callout>
      </Modal>
    );
  return (
    <Modal
      open
      onClose={onClose}
      title={`Clôturer la demande ${meta.label.toLowerCase()}`}
      subtitle={`${r.requesterEmail} · reçue le ${date(r.receivedAt)}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant={destructive ? "danger" : "primary"} type="submit" form="dsr-close" loading={close.isPending} disabled={response.trim().length < 3}>
            Clôturer
          </Button>
        </>
      }
    >
      <form id="dsr-close" className="stack" onSubmit={submit}>
        <FormError error={close.error} />
        <Textarea label="Réponse apportée" required rows={4} value={response} onChange={(e) => setResponse(e.target.value)} placeholder="Ce qui a été fait et communiqué à la personne, avec la date." hint="Conservée comme preuve du traitement de la demande." />
        {r.type !== "rectification" && (
          <Checkbox
            label={r.contactId ? "Exécuter automatiquement la demande à la clôture" : "Aucun contact rattaché : rien ne sera exécuté automatiquement"}
            checked={execute && !!r.contactId}
            disabled={!r.contactId}
            onChange={(e) => setExecute(e.target.checked)}
          />
        )}
        <Callout tone={destructive && r.type === "effacement" ? "danger" : "info"}>{meta.effect}</Callout>
      </form>
    </Modal>
  );
}

/* ================================================================== Liste d'exclusion */
type Suppression = { id: string; kind: "email" | "domain"; display: string; reason: string; createdAt: string };

export function SuppressionTab() {
  const q = useApi<Suppression[]>("/suppression-list");
  const [f, setF] = useState({ kind: "email" as "email" | "domain", value: "", reason: "ajout manuel" });
  const add = useApiMutation<unknown, { body: typeof f }>("post", "/suppression-list", {
    invalidate: ["/suppression-list"],
    success: "Ajouté à la liste d'exclusion.",
    silentError: true,
    onSuccess: () => setF((x) => ({ ...x, value: "" })),
  });
  const del = useApiMutation<{ message: string }, { id: string }>("del", (v) => `/suppression-list/${v.id}`, {
    invalidate: ["/suppression-list"],
    success: (r) => r.message,
  });
  const remove = async (s: Suppression) => {
    if (await confirm({ title: "Retirer cette entrée ?", danger: true, confirmLabel: "Retirer", message: `${s.kind === "domain" ? "Ce domaine" : "Cette adresse"} pourra de nouveau recevoir des messages de prospection. Ne le faites que si la personne vous l'a demandé explicitement.` }))
      del.mutate({ id: s.id });
  };
  const cols: Column<Suppression>[] = [
    { key: "kind", header: "Type", render: (s) => <Badge tone={s.kind === "domain" ? "accent" : "outline"}>{s.kind === "domain" ? "Domaine" : "E-mail"}</Badge> },
    { key: "display", header: "Valeur", render: (s) => <span className="mono small">{s.display}</span> },
    { key: "reason", header: "Motif", render: (s) => s.reason },
    { key: "createdAt", header: "Ajouté le", hideBelow: 700, className: "nowrap", render: (s) => date(s.createdAt), sortValue: (s) => s.createdAt },
    { key: "act", header: "", align: "right", render: (s) => <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} onClick={() => remove(s)}>Retirer</Button> },
  ];
  return (
    <div className="stack" style={{ gap: 16 }}>
      <Card title="Ajouter une exclusion" subtitle="Aucun message de prospection ne part vers une adresse ou un domaine exclu. Les adresses sont stockées sous forme d'empreinte, jamais en clair.">
        <form
          className="row-wrap"
          style={{ alignItems: "flex-end" }}
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate({ body: { ...f, value: f.value.trim().toLowerCase() } });
          }}
        >
          <Select label="Type" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as "email" | "domain" })} options={[{ value: "email", label: "Adresse e-mail" }, { value: "domain", label: "Domaine entier" }]} />
          <Input
            label={f.kind === "email" ? "Adresse" : "Domaine"}
            required
            minLength={3}
            type={f.kind === "email" ? "email" : "text"}
            placeholder={f.kind === "email" ? "nom@entreprise.mg" : "entreprise.mg"}
            value={f.value}
            onChange={(e) => setF({ ...f, value: e.target.value })}
            fieldClassName="grow"
          />
          <Input label="Motif" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
          <Button type="submit" variant="primary" icon={<ShieldOff size={15} />} loading={add.isPending}>
            Exclure
          </Button>
        </form>
        {add.error && <div style={{ marginTop: 10 }}><FormError error={add.error} /></div>}
      </Card>
      <Card flush title={`Liste d'exclusion${q.data ? ` (${num(q.data.length)})` : ""}`}>
        <div style={{ marginTop: 12 }}>
          <DataTable columns={cols} rows={q.data} rowKey={(s) => s.id} loading={q.isLoading} error={q.error} onRetry={() => q.refetch()} compact empty={<EmptyState icon={<ShieldOff />} title="Liste vide">Les désinscriptions et effacements y ajoutent automatiquement une empreinte.</EmptyState>} />
        </div>
      </Card>
    </div>
  );
}
