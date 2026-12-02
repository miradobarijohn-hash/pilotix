/**
 * Relation client : types des réponses de l'API, listes de référence et petits composants partagés
 * entre les pages Prospects, Clients, Pipeline, Activités, Scoring et Signaux.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useApi } from "../../api/hooks";
import type { Page } from "../../api/client";
import { Badge, SearchInput, Spinner } from "../../components/ui";
import { cx, initials } from "../../lib/format";

/* ---------- Types ---------- */
export type Consent = {
  id: string;
  basis: string;
  source: string;
  collectedAt: string;
  optedOut: boolean;
  optedOutAt: string | null;
  retentionUntil: string;
};

export type Contact = {
  id: string;
  accountId: string;
  firstName: string | null;
  lastName: string | null;
  fullName: string;
  jobTitle: string | null;
  email: string | null;
  emailStatus: string;
  phone: string | null;
  linkedinUrl: string | null;
  isPrimary: boolean;
  unsubscribed: boolean;
  consents: Consent[];
};

export type Account = {
  id: string;
  name: string;
  kind: "prospect" | "client";
  status: string;
  sector: string | null;
  city: string | null;
  address: string | null;
  website: string | null;
  domain: string | null;
  employees: number | null;
  estimatedBudget: number | null;
  offerType: string | null;
  expectedOffer: string | null;
  origin: string | null;
  stage: string;
  engagement: number;
  needIntensity: number;
  urgency: number;
  needSummary: string | null;
  nextAction: string | null;
  qualification: Record<string, boolean>;
  tags: string[];
  dataQuality: number;
  segmentId: string | null;
  lastContactAt: string | null;
  aiSummary: string | null;
  aiSummaryAt: string | null;
  scoreValue: number | null;
  scoreTier: string | null;
  ownerId: string | null;
  lifetimeRevenue: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  contacts: Contact[];
  primaryContact: Contact | null;
};

export type ScoreContribution = { label: string; impact: number; feature: string; explanation: string; value?: number | string };
export type ScoreResult = {
  value: number;
  tier: string;
  method: "rules" | "ml";
  modelVersion: string;
  probability: number | null;
  ciLow: number | null;
  ciHigh: number | null;
  baseValue: number;
  contributions: ScoreContribution[];
  computedAt?: string;
};

export type AccountDetail = Account & {
  scores: { rules?: ScoreResult; ml?: ScoreResult | null };
  qualificationItems: Record<string, string>;
  dataQualityDetail: { score: number; missing: string[] };
};

export type Opportunity = {
  id: string;
  accountId: string;
  ownerId: string | null;
  name: string;
  stage: string;
  amount: number;
  probability: number;
  dueDate: string | null;
  offerType: string | null;
  source: string | null;
  lostReason: string | null;
  closedAt: string | null;
  stageChangedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  accountName: string | null;
  weightedAmount: number;
  stale: boolean;
  dueSoon: boolean;
  /** Probabilité estimée par le modèle actif (PIP-06), indicative ; null si le compte n'a pas été scoré par le modèle. */
  mlWinProbability?: { probability: number; ciLow: number | null; ciHigh: number | null; modelVersion: string } | null;
};

export type Task = {
  id: string;
  title: string;
  type: string;
  accountId: string | null;
  ownerId: string | null;
  dueAt: string | null;
  priority: string;
  done: boolean;
  doneAt: string | null;
  origin: string;
  notes: string | null;
  createdAt: string;
  accountName?: string | null;
  overdue?: boolean;
};

export type Signal = {
  id: string;
  accountId: string;
  accountName: string | null;
  type: string;
  title: string;
  excerpt: string | null;
  sourceLabel: string | null;
  sourceUrl: string | null;
  strength: number;
  confidence: number;
  verified: boolean | null;
  detectedAt: string;
  method: string;
};

export type Job = { id: string; kind: string; status: string; progress: number; total: number; result?: Record<string, unknown> | null; error?: string | null };

export type TeamUser = { id: string; fullName: string; email: string; role: string; status: string };

export type Segment = {
  id: string;
  label: number;
  name: string;
  description: string;
  size: number;
  topTraits: string[];
  responseRate: number;
  recommendedMessage: string | null;
};

/* ---------- Listes de référence (identiques aux valeurs acceptées par l'API) ---------- */
export const ACCOUNT_STAGES = ["Nouveau", "À qualifier", "Qualifié", "En nurturing", "Converti", "Perdu"] as const;
export const SECTORS = [
  "Administration", "Agriculture", "Banque", "Commerce", "Construction", "E-commerce", "Éducation", "Énergie", "Finance",
  "Hôtellerie", "Immobilier", "Industrie", "Logistique", "ONG", "Restauration", "Santé", "Services", "Technologie",
  "Télécommunications", "Tourisme", "Transport",
];
export const OFFER_TYPES = ["Produit", "Service"] as const;
export const OPEN_STAGES = ["Découverte", "Qualification", "Proposition", "Négociation"] as const;
export const CLOSED_STAGES = ["Gagnée", "Perdue"] as const;
export const LOST_REASONS = [
  { value: "prix", label: "Prix" },
  { value: "concurrent", label: "Concurrent retenu" },
  { value: "pas de budget", label: "Pas de budget" },
  { value: "pas de réponse", label: "Pas de réponse" },
  { value: "autre", label: "Autre" },
];
export const TASK_TYPES = ["Appel", "Rendez-vous", "Relance", "Proposition", "LinkedIn", "E-mail", "Autre"] as const;
export const PRIORITIES = ["Haute", "Normale", "Basse"] as const;
export const SIGNAL_TYPES = [
  "recrutement", "levée de fonds", "lancement produit", "ouverture site", "refonte site", "changement de poste", "appel d'offres", "actualité",
] as const;
export const TIERS = [
  { value: "chaud", label: "Chaud" },
  { value: "tiède", label: "Tiède" },
  { value: "froid", label: "Froid" },
];
export const CONSENT_FILTERS = [
  { value: "valid", label: "Base légale documentée" },
  { value: "missing", label: "Base légale manquante" },
  { value: "opted_out", label: "Désinscrit" },
];
export const BASES = ["intérêt légitime", "consentement", "contrat"] as const;

export const capitalize = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Libellés des champs manquants renvoyés par le calcul de qualité des données. */
export const FIELD_LABELS: Record<string, string> = {
  name: "Nom",
  sector: "Secteur",
  city: "Ville",
  website: "Site web",
  employees: "Effectif",
  estimated_budget: "Budget estimé",
  estimatedBudget: "Budget estimé",
  need_summary: "Besoin",
  needSummary: "Besoin",
  contact: "Contact",
  email: "E-mail",
  phone: "Téléphone",
  job_title: "Fonction",
  consent: "Base légale",
  description: "Description",
  address: "Adresse",
  linkedin: "LinkedIn",
  naf: "Code d'activité (NAF)",
};

/* ---------- Équipe (choix d'un propriétaire) ---------- */
export function useTeam() {
  const q = useApi<TeamUser[]>("/users", undefined, { staleTime: 5 * 60_000 });
  const byId = useMemo(() => new Map((q.data ?? []).map((u) => [u.id, u])), [q.data]);
  const sellers = useMemo(() => (q.data ?? []).filter((u) => u.role !== "evaluateur" && u.status !== "disabled"), [q.data]);
  return { users: q.data ?? [], sellers, byId, name: (id: string | null | undefined) => (id ? byId.get(id)?.fullName ?? "—" : "Non attribué") };
}

export function OwnerChip({ name }: { name: string }) {
  return (
    <span className="row" style={{ gap: 6, minWidth: 0 }}>
      <span className="avatar avatar-sm" aria-hidden>
        {initials(name)}
      </span>
      <span className="truncate small">{name}</span>
    </span>
  );
}

/** Saisie avec délai : évite une requête à chaque frappe. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/* ---------- Sélecteur de compte (recherche serveur) ---------- */
type AccountLite = Pick<Account, "id" | "name" | "kind" | "city" | "sector">;

export function AccountPicker({
  value,
  onChange,
  label = "Compte",
  required,
  kind,
  error,
}: {
  value: { id: string; name: string } | null;
  onChange: (v: { id: string; name: string } | null) => void;
  label?: string;
  required?: boolean;
  kind?: "prospect" | "client";
  error?: string | null;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const dq = useDebounced(q, 250);
  const res = useApi<Page<AccountLite>>(value || !open ? null : "/accounts", { q: dq || undefined, pageSize: 8, kind, sort: dq ? undefined : "-updatedAt" });
  return (
    <div className="field">
      <span className="field-label">
        {label}
        {required && <span className="req" aria-hidden>*</span>}
      </span>
      {value ? (
        <div className="row crm-picked">
          <span className="strong truncate grow">{value.name}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(null)}>
            Changer
          </button>
        </div>
      ) : (
        <div
          className="crm-picker"
          onFocus={() => setOpen(true)}
          onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOpen(false)}
        >
          <SearchInput value={q} onChange={setQ} placeholder="Rechercher un compte…" />
          {open && (
          <div className="crm-picker-list" role="listbox" aria-label="Résultats">
            {res.isLoading && (
              <div className="row muted small" style={{ padding: 8 }}>
                <Spinner size={14} /> Recherche…
              </div>
            )}
            {res.data?.items.map((a) => (
              <button
                key={a.id}
                type="button"
                role="option"
                aria-selected={false}
                className="menu-item"
                onClick={() => {
                  onChange({ id: a.id, name: a.name });
                  setOpen(false);
                }}
              >
                <span className="grow truncate" style={{ textAlign: "left" }}>
                  {a.name}
                  <span className="muted xs"> · {[a.sector, a.city].filter(Boolean).join(", ") || "—"}</span>
                </span>
                <Badge tone={a.kind === "client" ? "success" : "outline"}>{a.kind === "client" ? "Client" : "Prospect"}</Badge>
              </button>
            ))}
            {res.data && res.data.items.length === 0 && <div className="muted small" style={{ padding: 8 }}>Aucun compte trouvé.</div>}
          </div>
          )}
        </div>
      )}
      {error && <span className="field-error" role="alert">{error}</span>}
    </div>
  );
}

/** Statut du consentement d'un compte, déduit de ses contacts. */
export function consentState(contacts: Contact[]): { tone: "success" | "warning" | "danger"; label: string } {
  if (!contacts.length) return { tone: "warning", label: "Aucun contact" };
  if (contacts.some((c) => c.unsubscribed)) return { tone: "danger", label: "Opposition enregistrée" };
  if (contacts.some((c) => c.consents.some((x) => !x.optedOut))) return { tone: "success", label: "Base légale documentée" };
  return { tone: "warning", label: "Base légale manquante" };
}

export function EmailStatus({ status }: { status: string }) {
  const map: Record<string, { tone: "success" | "warning" | "danger" | "outline"; label: string }> = {
    valid: { tone: "success", label: "E-mail valide" },
    risky: { tone: "warning", label: "E-mail risqué" },
    invalid: { tone: "danger", label: "E-mail invalide" },
    unknown: { tone: "outline", label: "Non vérifié" },
  };
  const m = map[status] ?? { tone: "outline" as const, label: capitalize(status) };
  return <Badge tone={m.tone}>{m.label}</Badge>;
}

/** Petit bandeau de méthode d'IA : méthode, simulation, modèle. */
export function AiMeta({ method, simulation, extra }: { method?: string | null; simulation?: boolean; extra?: ReactNode }) {
  const labels: Record<string, string> = { llm: "Modèle de langage", template: "Modèle de texte (sans IA)", "règles": "Règles", rules: "Règles", ml: "Apprentissage automatique", manuel: "Saisie manuelle" };
  return (
    <span className="row-wrap" style={{ gap: 6 }}>
      {method && <Badge tone="primary">{labels[method] ?? capitalize(method)}</Badge>}
      {simulation && <Badge tone="warning">Simulation</Badge>}
      {extra}
    </span>
  );
}

export function Meter({ value, max = 100, className }: { value: number; max?: number; className?: string }) {
  const w = Math.max(0, Math.min(100, (value / (max || 1)) * 100));
  const tone = w >= 70 ? "var(--success)" : w >= 45 ? "var(--warning)" : "var(--danger)";
  return (
    <span className={cx("crm-meter", className)} aria-hidden>
      <span style={{ width: `${w}%`, background: tone }} />
    </span>
  );
}