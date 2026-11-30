import { useMemo, useState } from "react";
import { Bot, CheckCircle2, Download, FilterX, Link2, ShieldAlert, ShieldCheck } from "lucide-react";
import { api, download, type ApiError, type Page } from "../../api/client";
import { useApi } from "../../api/hooks";
import { useAuth, type User } from "../../auth/AuthProvider";
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  Input,
  KeyValues,
  PageHeader,
  Pagination,
  Segmented,
  Select,
  toast,
  type Column,
} from "../../components/ui";
import { dateTime, num, relative } from "../../lib/format";
import { useDebounced } from "../insights/common";
import "./admin.css";

type AuditEvent = {
  seq: number;
  id: string;
  at: string;
  actorId: string | null;
  actor: string;
  action: string;
  entity: string;
  entityId: string | null;
  detail: string | null;
  before: unknown;
  after: unknown;
  aiInvolved: boolean;
  aiMeta: Record<string, unknown> | null;
  ip: string | null;
  hash: string;
};
type VerifyRes = { valid: boolean; checked: number; brokenAt: number | null };

const ENTITY_LABELS: Record<string, string> = {
  account: "Compte",
  contact: "Contact",
  user: "Utilisateur",
  message: "Message",
  reply: "Réponse",
  quote: "Devis",
  invoice: "Facture",
  sale: "Vente",
  opportunity: "Opportunité",
  product: "Produit",
  stock: "Stock",
  sequence: "Séquence",
  experiment: "Test A/B",
  knowledge: "Base de connaissances",
  model: "Modèle IA",
  scoring: "Scoring",
  segment: "Segment",
  signal: "Signal",
  icp: "Profil client idéal",
  conversation: "Conversation",
  compliance: "Conformité",
  dsr: "Demande de droits",
  settings: "Paramètres",
};
const ACTION_DOMAINS: Record<string, string> = {
  "auth.": "Connexions et mots de passe",
  "user.": "Gestion des utilisateurs",
  "account.": "Comptes",
  "contact.": "Contacts",
  "message.": "Messages",
  "reply.": "Réponses",
  "quote.": "Devis",
  "invoice.": "Factures",
  "sale.": "Ventes",
  "opportunity.": "Pipeline",
  "model.": "Modèles IA",
  "scoring.": "Scoring",
  "settings.": "Paramètres",
  "compliance.": "Registre de conformité",
  "dsr.": "Demandes de droits",
  "suppression.": "Liste d'exclusion",
  "retention.": "Conservation",
};
const ACTION_LABELS: Record<string, string> = {
  "auth.login": "Connexion",
  "auth.login_failed": "Échec de connexion",
  "auth.password_changed": "Mot de passe modifié",
  "auth.password_reset": "Mot de passe réinitialisé",
  "auth.password_reset_requested": "Réinitialisation demandée",
  "auth.refresh_reuse_detected": "Réutilisation de session détectée",
  "user.invited": "Invitation envoyée",
  "user.activated": "Compte activé",
  "user.updated": "Utilisateur modifié",
  "user.portfolio_reassigned": "Portefeuille transféré",
  "message.generated": "Message généré",
  "message.sent": "Message envoyé",
  "message.rewritten": "Message réécrit",
  "message.human_scored": "Message noté par un humain",
  "reply.received": "Réponse reçue",
  "reply.label_corrected": "Étiquette corrigée",
  "model.activated": "Modèle activé",
  "model.registered": "Modèle enregistré",
  "contact.erased": "Contact effacé",
  "contact.exported": "Données exportées",
  "contact.unsubscribed": "Désinscription",
  "dsr.opened": "Demande ouverte",
  "dsr.closed": "Demande clôturée",
  "retention.purged": "Purge de conservation",
  "demo.cleared": "Données de démo effacées",
};
const AI_OPTIONS = [
  { value: "", label: "Toutes" },
  { value: "true", label: "Avec IA" },
  { value: "false", label: "Sans IA" },
] as const;
const PAGE_SIZE = 25;

type Filters = { actorId: string; action: string; entity: string; aiInvolved: "" | "true" | "false"; start: string; end: string };
const EMPTY: Filters = { actorId: "", action: "", entity: "", aiInvolved: "", start: "", end: "" };

export default function AuditPage() {
  const { user } = useAuth();
  const [f, setF] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<AuditEvent | null>(null);
  const [verify, setVerify] = useState<{ res?: VerifyRes; err?: string; at?: string; loading: boolean } | null>(null);
  const [exporting, setExporting] = useState(false);
  const action = useDebounced(f.action.trim(), 350);
  const users = useApi<User[]>("/users");

  const query = {
    page,
    pageSize: PAGE_SIZE,
    actorId: f.actorId || undefined,
    action: action || undefined,
    entity: f.entity || undefined,
    aiInvolved: f.aiInvolved || undefined,
    start: f.start || undefined,
    end: f.end || undefined,
  };
  const q = useApi<Page<AuditEvent>>("/audit", query);
  const set = (patch: Partial<Filters>) => {
    setF((x) => ({ ...x, ...patch }));
    setPage(1);
  };
  const active = JSON.stringify(f) !== JSON.stringify(EMPTY);

  const runVerify = async () => {
    setVerify({ loading: true });
    try {
      const res = await api.get<VerifyRes>("/audit/verify");
      setVerify({ res, loading: false, at: new Date().toISOString() });
    } catch (e) {
      setVerify({ err: (e as ApiError).userMessage ?? String(e), loading: false });
    }
  };
  const runExport = async () => {
    setExporting(true);
    try {
      await download("/audit/export.csv", "journal-audit.csv", {
        action: action || undefined,
        entity: f.entity || undefined,
        aiInvolved: f.aiInvolved || undefined,
        start: f.start || undefined,
        end: f.end || undefined,
      });
    } catch (e) {
      toast.error("Export impossible", (e as ApiError).userMessage ?? String(e));
    } finally {
      setExporting(false);
    }
  };

  const cols: Column<AuditEvent>[] = useMemo(
    () => [
      { key: "seq", header: "N°", width: 70, render: (e) => <span className="num muted">{e.seq}</span> },
      {
        key: "at",
        header: "Date",
        className: "nowrap",
        render: (e) => (
          <span title={relative(e.at)}>{dateTime(e.at)}</span>
        ),
      },
      { key: "actor", header: "Acteur", render: (e) => <span className="cell-main">{e.actor}</span> },
      {
        key: "action",
        header: "Action",
        render: (e) => (
          <div>
            <div className="small strong row" style={{ gap: 6 }}>
              {ACTION_LABELS[e.action] ?? <span className="mono">{e.action}</span>}
              {e.aiInvolved && <Badge tone="primary" icon={<Bot size={11} />}>IA</Badge>}
            </div>
            {ACTION_LABELS[e.action] && <div className="mono xs muted">{e.action}</div>}
          </div>
        ),
      },
      {
        key: "entity",
        header: "Entité",
        hideBelow: 900,
        render: (e) => (
          <div>
            <div className="small">{ENTITY_LABELS[e.entity] ?? e.entity}</div>
            {e.entityId && <div className="mono xs faint">{e.entityId.slice(0, 8)}…</div>}
          </div>
        ),
      },
      { key: "detail", header: "Détail", hideBelow: 1200, render: (e) => <span className="small muted truncate" style={{ maxWidth: 220, display: "inline-block" }}>{e.detail ?? "—"}</span> },
    ],
    [],
  );

  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader
        title="Journal d'audit"
        subtitle="Toutes les actions sensibles, horodatées et chaînées par empreinte : une ligne modifiée ou supprimée casse la chaîne."
        actions={
          <>
            <Button icon={<Link2 size={16} />} loading={verify?.loading} onClick={runVerify}>
              Vérifier l'intégrité
            </Button>
            <Button icon={<Download size={16} />} loading={exporting} onClick={runExport}>
              Exporter en CSV
            </Button>
          </>
        }
      />

      {verify && !verify.loading && (verify.res || verify.err) && <VerifyBanner v={verify} onClose={() => setVerify(null)} />}
      {user?.role === "evaluateur" && (
        <Callout tone="info">Mode évaluateur : les adresses IP sont masquées et les noms de contacts pseudonymisés.</Callout>
      )}

      <Card>
        <div className="form-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
          <Select label="Acteur" value={f.actorId} onChange={(e) => set({ actorId: e.target.value })} placeholder="Tous" options={(users.data ?? []).map((u) => ({ value: u.id, label: u.fullName }))} />
          <Field2 label="Action">
            <Input list="audit-actions" value={f.action} placeholder="ex. auth. ou model.activated" onChange={(e) => set({ action: e.target.value })} aria-label="Action" />
            <datalist id="audit-actions">
              {Object.entries(ACTION_DOMAINS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
              {Object.entries(ACTION_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </datalist>
          </Field2>
          <Select label="Entité" value={f.entity} onChange={(e) => set({ entity: e.target.value })} placeholder="Toutes" options={Object.entries(ENTITY_LABELS).map(([k, v]) => ({ value: k, label: v })).sort((a, b) => a.label.localeCompare(b.label, "fr"))} />
          <Input label="Du" type="date" value={f.start} max={f.end || undefined} onChange={(e) => set({ start: e.target.value })} />
          <Input label="Au" type="date" value={f.end} min={f.start || undefined} onChange={(e) => set({ end: e.target.value })} />
        </div>
        <div className="spread" style={{ marginTop: 12, flexWrap: "wrap", gap: 8 }}>
          <div className="row-wrap" style={{ gap: 8 }}>
            <span className="small muted nowrap">Implication de l'IA</span>
            <Segmented label="Implication de l'IA" options={[...AI_OPTIONS]} value={f.aiInvolved} onChange={(v) => set({ aiInvolved: v })} />
          </div>
          <div className="row" style={{ gap: 8 }}>
            {q.data && <span className="small muted">{num(q.data.total)} événement{q.data.total > 1 ? "s" : ""}</span>}
            {active && (
              <Button size="sm" variant="ghost" icon={<FilterX size={14} />} onClick={() => { setF(EMPTY); setPage(1); }}>
                Réinitialiser
              </Button>
            )}
          </div>
        </div>
        <p className="xs muted" style={{ margin: "8px 0 0" }}>L'export CSV reprend les filtres (sauf l'acteur) ; il est lui-même tracé.</p>
      </Card>

      <Card flush>
        <DataTable
          columns={cols}
          rows={q.data?.items}
          rowKey={(e) => e.id}
          loading={q.isFetching}
          error={q.error}
          onRetry={() => q.refetch()}
          onRowClick={setOpen}
          selectedKey={open?.id}
          compact
          empty={<EmptyState icon={<ShieldCheck />} title="Aucun événement">Aucune action ne correspond à ces filtres.</EmptyState>}
        />
        {q.data && <Pagination page={page} pageSize={PAGE_SIZE} total={q.data.total} onPage={setPage} />}
      </Card>

      {open && <EventDrawer e={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Field2({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      {children}
    </div>
  );
}

function VerifyBanner({ v, onClose }: { v: { res?: VerifyRes; err?: string; at?: string }; onClose: () => void }) {
  if (v.err) return <ErrorState error={new Error(v.err)} />;
  const r = v.res!;
  return (
    <div className={`verify-result ${r.valid ? "verify-ok" : "verify-ko"}`} role="status">
      {r.valid ? <CheckCircle2 /> : <ShieldAlert />}
      <div className="grow" style={{ color: "var(--text)" }}>
        <div className="strong">{r.valid ? "Chaîne d'audit intacte" : `Chaîne rompue à l'événement n° ${r.brokenAt}`}</div>
        <div className="small muted">
          {r.valid
            ? `${num(r.checked)} événements recalculés : aucune ligne n'a été modifiée ni supprimée.`
            : `L'empreinte de l'événement n° ${r.brokenAt} ne correspond plus à son contenu ou à l'événement précédent : une ligne a été modifiée ou supprimée. Conservez un export et alertez l'administrateur.`}
          {v.at && ` Vérifié ${relative(v.at)}.`}
        </div>
      </div>
      <Button size="sm" variant="ghost" onClick={onClose}>Masquer</Button>
    </div>
  );
}

const pretty = (v: unknown) => (v == null ? null : JSON.stringify(v, null, 2));

function EventDrawer({ e, onClose }: { e: AuditEvent; onClose: () => void }) {
  return (
    <Drawer open onClose={onClose} title={ACTION_LABELS[e.action] ?? e.action} subtitle={`Événement n° ${e.seq} · ${dateTime(e.at)}`}>
      <div className="stack" style={{ gap: 16 }}>
        <KeyValues
          items={[
            ["Acteur", e.actor],
            ["Action", <span className="mono small">{e.action}</span>],
            ["Entité", `${ENTITY_LABELS[e.entity] ?? e.entity}${e.entityId ? ` · ${e.entityId}` : ""}`],
            ["IA impliquée", e.aiInvolved ? <Badge tone="primary" icon={<Bot size={11} />}>Oui</Badge> : "Non"],
            ["Adresse IP", e.ip ?? "—"],
            ["Détail", e.detail ?? "—"],
          ]}
        />
        {e.aiMeta && Object.keys(e.aiMeta).length > 0 && (
          <div>
            <div className="field-label">Métadonnées IA</div>
            <pre className="json-diff">{pretty(e.aiMeta)}</pre>
          </div>
        )}
        {e.before != null && (
          <div>
            <div className="field-label">Avant</div>
            <pre className="json-diff">{pretty(e.before)}</pre>
          </div>
        )}
        {e.after != null && (
          <div>
            <div className="field-label">Après</div>
            <pre className="json-diff">{pretty(e.after)}</pre>
          </div>
        )}
        <div>
          <div className="field-label">Empreinte (SHA-256 chaînée)</div>
          <code className="mono xs" style={{ wordBreak: "break-all" }}>{e.hash}</code>
        </div>
      </div>
    </Drawer>
  );
}
