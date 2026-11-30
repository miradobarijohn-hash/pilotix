/**
 * Éléments communs aux pages de prospection IA : types renvoyés par l'API, transparence de l'IA
 * (méthode, qualité, citations), sélecteurs de comptes et petites visualisations.
 */
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertOctagon, AlertTriangle, Bot, Check, CheckCircle2, Cpu, FileText, Info, ListChecks, PenLine, Sparkles, X } from "lucide-react";
import { useApi } from "../../api/hooks";
import type { Page } from "../../api/client";
import { Badge, Button, Callout, Chips, Pagination, ScoreRing, SearchInput, Select, Skeleton, TierBadge, type Tone } from "../../components/ui";
import { cx, num, pct } from "../../lib/format";
import "./outreach.css";

/* ------------------------------------------------------------------ types */
export type Flag = { kind: string; text: string };
export type Citation = {
  n: number;
  docId: string;
  chunkId: string;
  docTitle: string | null;
  quote: string;
  sentence: string;
  verified: boolean;
  overlap: number;
};
export type Quality = {
  personalization?: number;
  accuracy?: number;
  tone?: number;
  length?: number;
  spamRisk?: number;
  readability?: number;
  globalScore?: number;
  wordCount?: number;
  flags?: Flag[];
  blocking?: Flag[];
  personalizationDetail?: Record<string, boolean>;
  judge?: { score: number; tone_score?: number; toneScore?: number; justification: string } | null;
  minQuality?: number;
  sendable?: boolean;
  human?: boolean;
};
export type OutreachMessage = {
  id: string;
  accountId: string;
  contactId: string | null;
  accountName: string | null;
  channel: "email" | "linkedin";
  tone: string | null;
  language: string | null;
  subject: string | null;
  body: string;
  status: string;
  variant: string | null;
  experimentId: string | null;
  sequenceEnrollmentId: string | null;
  signalId: string | null;
  citations: Citation[] | null;
  quality: Quality | null;
  promptUsed: string | null;
  promptVersion: string | null;
  model: string | null;
  generationMethod: string | null;
  simulation: boolean;
  editedByHuman: boolean;
  validatedAt: string | null;
  sentAt: string | null;
  rejectedReason: string | null;
  version: number;
  createdAt: string;
  ownerId: string | null;
};
export type Consent = { id: string; basis: string; source: string | null; optedOut: boolean; retentionUntil: string };
export type Contact = {
  id: string;
  accountId: string;
  firstName: string | null;
  lastName: string | null;
  fullName: string;
  jobTitle: string | null;
  email: string | null;
  emailStatus: string | null;
  isPrimary: boolean;
  unsubscribed: boolean;
  linkedinUrl?: string | null;
  consents: Consent[];
};
export type AccountLite = {
  id: string;
  name: string;
  kind: string;
  sector: string | null;
  city: string | null;
  stage: string | null;
  expectedOffer: string | null;
  needSummary: string | null;
  scoreValue: number | null;
  scoreTier: string | null;
  contacts: Contact[];
  primaryContact: Contact | null;
};
export type JobOut = { id: string; kind: string; status: string; progress: number; total: number; result: Record<string, unknown> | null; error: string | null };

/* ------------------------------------------------------------------ libellés */
export const MESSAGE_STATUSES = ["brouillon", "à valider", "validé", "envoyé", "rejeté"] as const;

export const TONES = [
  { value: "direct", label: "Direct" },
  { value: "formel", label: "Formel" },
  { value: "chaleureux", label: "Chaleureux" },
  { value: "expert", label: "Expert" },
];
export const LENGTHS = [
  { value: "court", label: "Court (≈ 80 mots)" },
  { value: "moyen", label: "Moyen (≈ 130 mots)" },
  { value: "long", label: "Long (≈ 200 mots)" },
];
export const LANGUAGES = [
  { value: "fr", label: "Français" },
  { value: "en", label: "Anglais" },
  { value: "mg", label: "Malgache" },
];
export const CHANNELS = [
  { value: "email", label: "E-mail" },
  { value: "linkedin", label: "LinkedIn (envoi manuel)" },
];
export const channelLabel = (c: string | null | undefined) =>
  c === "email" ? "E-mail" : c === "linkedin" ? "LinkedIn" : c === "appel" ? "Appel" : (c ?? "—");

export const REPLY_LABELS = ["intéressé", "objection", "pas maintenant", "mauvaise personne", "désinscription", "absence", "autre"] as const;
export const LABEL_TONE: Record<string, Tone> = {
  intéressé: "success",
  objection: "warning",
  "pas maintenant": "info",
  "mauvaise personne": "accent",
  désinscription: "danger",
  absence: "outline",
  autre: "default",
};
export const cap = (s: string | null | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "—");

export function ReplyLabel({ label }: { label: string | null | undefined }) {
  return <Badge tone={LABEL_TONE[label ?? ""] ?? "default"}>{cap(label)}</Badge>;
}

/* ------------------------------------------------------------------ méthode de l'IA */
const METHODS: Record<string, { label: string; tone: Tone; hint: string; icon: ReactNode }> = {
  llm: { label: "IA générative (LLM)", tone: "primary", icon: <Sparkles />, hint: "Texte produit par un grand modèle de langage, à partir des sources citées." },
  template: {
    label: "Modèle de phrases",
    tone: "warning",
    icon: <FileText />,
    hint: "IA indisponible : texte assemblé à partir de phrases types et des données du prospect, sans LLM. Résultat de simulation.",
  },
  "modèle local": {
    label: "Modèle local",
    tone: "info",
    icon: <Cpu />,
    hint: "Classifieur entraîné sur les réponses de l'organisation, exécuté sur le serveur sans appel externe.",
  },
  règles: { label: "Règles", tone: "warning", icon: <ListChecks />, hint: "Règles déterministes (expressions), utilisées quand aucun modèle n'est disponible." },
  extractive: {
    label: "Extraction sans IA",
    tone: "warning",
    icon: <FileText />,
    hint: "IA indisponible : phrases reprises telles quelles dans la source la plus proche.",
  },
  "aucune source": { label: "Aucune source", tone: "outline", icon: <FileText />, hint: "Aucun passage pertinent dans la base de connaissances." },
  humain: { label: "Rédigé par un humain", tone: "success", icon: <PenLine />, hint: "Texte écrit ou envoyé par un utilisateur." },
};

/** Badge indiquant comment une sortie d'IA a été produite. */
export function MethodBadge({ method, model, simulation }: { method: string | null | undefined; model?: string | null; simulation?: boolean }) {
  const m = METHODS[method ?? ""] ?? { label: method ?? "Méthode inconnue", tone: "default" as Tone, icon: <Bot />, hint: "" };
  return (
    <span className="row-wrap" style={{ gap: 6 }}>
      <Badge tone={m.tone} icon={m.icon} title={m.hint}>
        {m.label}
        {model ? ` · ${model}` : ""}
      </Badge>
      {simulation && (
        <Badge tone="warning" title="Sortie produite sans IA générative : à considérer comme une simulation.">
          Simulation
        </Badge>
      )}
    </span>
  );
}
export const methodHint = (method: string | null | undefined) => METHODS[method ?? ""]?.hint ?? "";

/** Disponibilité de l'IA générative (Gemini ou LLM de secours). */
export function useLlmAvailable(): boolean | undefined {
  const q = useApi<{ key: string; status: string }[]>("/settings/integrations", undefined, { staleTime: 5 * 60_000 });
  if (!q.data) return undefined;
  return q.data.some((i) => (i.key === "gemini" || i.key === "fallback_llm") && i.status === "connecté");
}

/* ------------------------------------------------------------------ jauges */
export function scoreTone(v: number | null | undefined, inverse = false): "success" | "warning" | "danger" {
  const x = inverse ? 100 - (v ?? 0) : (v ?? 0);
  return x >= 70 ? "success" : x >= 45 ? "warning" : "danger";
}

export function Meter({
  label,
  value,
  max = 100,
  display,
  tone,
  top,
  title,
}: {
  label: ReactNode;
  value: number;
  max?: number;
  display?: ReactNode;
  tone?: "success" | "warning" | "danger" | "muted" | "primary";
  top?: boolean;
  title?: string;
}) {
  const w = Math.max(0, Math.min(100, (value / (max || 1)) * 100));
  return (
    <div className={cx("ox-meter", top && "is-top")} title={title}>
      <span className="ox-meter-label">{label}</span>
      <span className="ox-track" role="meter" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={max}>
        <span className={cx("ox-fill", tone && tone !== "primary" && tone)} style={{ width: `${w}%` }} />
      </span>
      <span className="ox-meter-value">{display ?? num(value)}</span>
    </div>
  );
}

/** Probabilités par classe, triées, la classe retenue en évidence. */
export function ProbBars({ probabilities, selected }: { probabilities: Record<string, number> | null | undefined; selected?: string | null }) {
  const rows = Object.entries(probabilities ?? {}).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return <p className="muted small">Aucune probabilité disponible.</p>;
  return (
    <div className="ox-meters">
      {rows.map(([label, p]) => (
        <Meter
          key={label}
          label={cap(label)}
          value={p * 100}
          display={pct(p, 0, true)}
          top={label === selected}
          tone={label === selected ? "primary" : "muted"}
        />
      ))}
    </div>
  );
}

export function SentimentBar({ value }: { value: number | null | undefined }) {
  const v = Math.max(-1, Math.min(1, value ?? 0));
  const label = v > 0.2 ? "Positif" : v < -0.2 ? "Négatif" : "Neutre";
  return (
    <div className="stack-sm" style={{ gap: 4 }}>
      <div className="spread small">
        <span className="muted xs">Négatif</span>
        <span className="strong">
          {label} <span className="num muted">({num(v, 2)})</span>
        </span>
        <span className="muted xs">Positif</span>
      </div>
      <div className="ox-sentiment" role="meter" aria-valuemin={-1} aria-valuemax={1} aria-valuenow={v} aria-label="Sentiment">
        <span className="ox-sentiment-dot" style={{ left: `${((v + 1) / 2) * 100}%` }} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ qualité d'un message */
const CRITERIA: { key: keyof Quality; label: string; hint: string; inverse?: boolean }[] = [
  { key: "personalization", label: "Personnalisation", hint: "Éléments propres au prospect présents (entreprise, prénom, secteur, signal)." },
  { key: "accuracy", label: "Exactitude", hint: "Part des affirmations (chiffres, références) reliées à une source vérifiée." },
  { key: "tone", label: "Ton", hint: "Adéquation au ton demandé (IA juge si disponible, sinon heuristique)." },
  { key: "length", label: "Longueur", hint: "Écart à la longueur cible." },
  { key: "spamRisk", label: "Risque de spam", hint: "Mots à risque, majuscules, points d'exclamation, liens. Plus bas = mieux.", inverse: true },
  { key: "readability", label: "Lisibilité", hint: "Indice de Kandel et Moles (adaptation française de Flesch)." },
];

export function QualityPanel({ quality, compact }: { quality: Quality | null | undefined; compact?: boolean }) {
  if (!quality || quality.globalScore === undefined) {
    return <p className="muted small">{quality?.human ? "Rédigé par un humain : pas d'évaluation automatique." : "Qualité non évaluée."}</p>;
  }
  const blocking = quality.blocking ?? [];
  const blockingTexts = new Set(blocking.map((b) => b.text));
  const warnings = (quality.flags ?? []).filter((f) => !blockingTexts.has(f.text));
  const min = quality.minQuality ?? 60;
  const judge = quality.judge;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row" style={{ gap: 14, alignItems: "center" }}>
        <ScoreRing value={quality.globalScore} size={compact ? 46 : 58} label={`Score global ${quality.globalScore}/100`} />
        <div className="grow">
          <div className="strong">
            Score global {quality.globalScore}/100 <span className="muted small">(seuil d'envoi {min})</span>
          </div>
          <div className="row-wrap" style={{ marginTop: 4 }}>
            {quality.sendable ? (
              <Badge tone="success" icon={<CheckCircle2 />}>
                Envoyable après validation
              </Badge>
            ) : (
              <Badge tone="danger" icon={<AlertOctagon />}>
                Bloqué : {blocking.length ? "alerte bloquante" : "sous le seuil"}
              </Badge>
            )}
            {quality.wordCount !== undefined && <span className="muted xs">{num(quality.wordCount)} mots</span>}
          </div>
        </div>
      </div>

      {blocking.length > 0 && (
        <Callout tone="danger" title={`${blocking.length} alerte${blocking.length > 1 ? "s" : ""} bloquante${blocking.length > 1 ? "s" : ""}`}>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
            {blocking.map((f, i) => (
              <li key={i}>
                <b>{cap(f.kind)}</b> : {f.text}
              </li>
            ))}
          </ul>
        </Callout>
      )}
      {warnings.length > 0 && (
        <Callout tone="warning" title={`${warnings.length} avertissement${warnings.length > 1 ? "s" : ""}`}>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
            {warnings.map((f, i) => (
              <li key={i}>
                <b>{cap(f.kind)}</b> : {f.text}
              </li>
            ))}
          </ul>
        </Callout>
      )}

      {!compact && (
        <div className="ox-meters">
          {CRITERIA.map((c) => {
            const v = quality[c.key] as number | undefined;
            if (v === undefined) return null;
            return <Meter key={c.key} label={c.label} value={v} tone={scoreTone(v, c.inverse)} title={c.hint} />;
          })}
        </div>
      )}

      {!compact && quality.personalizationDetail && Object.keys(quality.personalizationDetail).length > 0 && (
        <div>
          <div className="ox-section-title">Éléments de personnalisation</div>
          <div className="row-wrap">
            {Object.entries(quality.personalizationDetail).map(([k, ok]) => (
              <Badge key={k} tone={ok ? "success" : "outline"} icon={ok ? <Check /> : <X />}>
                {cap(k)}
              </Badge>
            ))}
          </div>
        </div>
      )}

      {!compact &&
        (judge ? (
          <div className="callout callout-ai">
            <Sparkles />
            <div className="small">
              <div className="strong">
                Avis de l'IA juge : {judge.score}/100 (ton {judge.toneScore ?? judge.tone_score ?? "—"}/100)
              </div>
              {judge.justification}
            </div>
          </div>
        ) : (
          <p className="muted xs">Ton évalué par heuristique : l'IA juge n'était pas disponible pour ce calcul.</p>
        ))}
    </div>
  );
}

/* ------------------------------------------------------------------ citations */
export type CiteInfo = { title: string; detail?: string; verified?: boolean };

/** Regroupe les citations d'un message par numéro [n]. */
export function citeMap(citations: Citation[] | null | undefined): Map<number, CiteInfo & { items: Citation[] }> {
  const m = new Map<number, CiteInfo & { items: Citation[] }>();
  for (const c of citations ?? []) {
    const cur = m.get(c.n);
    if (cur) {
      cur.items.push(c);
      cur.verified = cur.verified && c.verified;
    } else m.set(c.n, { title: c.docTitle ?? "Source", detail: c.quote, verified: c.verified, items: [c] });
  }
  return m;
}

/** Texte avec les marqueurs [n] rendus comme des pastilles cliquables reliées aux sources. */
export function CitedText({
  text,
  cites,
  active,
  onCite,
  streaming,
  className,
}: {
  text: string;
  cites?: Map<number, CiteInfo>;
  active?: number | null;
  onCite?: (n: number) => void;
  streaming?: boolean;
  className?: string;
}) {
  const parts = text.split(/(\[\d{1,2}\])/g);
  return (
    <div className={cx("ox-body", streaming && "ai-cursor", className)}>
      {parts.map((p, i) => {
        const m = /^\[(\d{1,2})\]$/.exec(p);
        if (!m) return <Fragment key={i}>{p}</Fragment>;
        const n = Number(m[1]);
        const s = cites?.get(n);
        return (
          <button
            key={i}
            type="button"
            className={cx("citation ox-cite", s?.verified === false && "is-bad", active === n && "is-active")}
            title={s ? `${s.title}${s.verified === false ? " (non vérifiée)" : ""}${s.detail ? ` — « ${s.detail.slice(0, 160)} »` : ""}` : "Source introuvable"}
            onClick={() => onCite?.(n)}
            aria-label={`Source ${n}`}
          >
            {n}
          </button>
        );
      })}
    </div>
  );
}

/** Liste des sources d'un message généré, avec vérification de chaque citation. */
export function SourceList({ citations, active, onSelect }: { citations: Citation[] | null | undefined; active?: number | null; onSelect?: (n: number) => void }) {
  const groups = useMemo(() => [...citeMap(citations).entries()].sort((a, b) => a[0] - b[0]), [citations]);
  if (!groups.length) return <p className="muted small">Aucune source citée : le message ne contient pas d'affirmation reliée à la base de connaissances.</p>;
  return (
    <div className="stack-sm">
      {groups.map(([n, g]) => {
        const first = g.items[0]!;
        return (
          <div key={n} id={`source-${n}`} className={cx("ox-source", active === n && "is-active")} onMouseEnter={() => onSelect?.(n)}>
            <div className="spread">
              <div className="row" style={{ minWidth: 0 }}>
                <span className="citation">{n}</span>
                <Link to={`/connaissances/${first.docId}`} className="strong small truncate">
                  {g.title}
                </Link>
              </div>
              {g.verified ? (
                <Badge tone="success" icon={<Check />}>
                  Vérifiée
                </Badge>
              ) : (
                <Badge tone="danger" icon={<AlertTriangle />} title="Le passage cité ne contient pas cette information.">
                  Non vérifiée
                </Badge>
              )}
            </div>
            {g.items.map((c, i) => (
              <div key={i} className="small" style={{ marginTop: 6 }}>
                <div className="muted xs">Phrase du message :</div>
                <div>{c.sentence}</div>
                {c.quote && <blockquote className="ox-quote">{c.quote}</blockquote>}
                <div className="faint xs" style={{ marginTop: 4 }}>
                  Recouvrement lexical : {pct(c.overlap, 0, true)}
                </div>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ sélection de comptes */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

const TIERS = [
  { value: "", label: "Tous" },
  { value: "chaud", label: "Chauds" },
  { value: "tiède", label: "Tièdes" },
  { value: "froid", label: "Froids" },
];

/** Choix d'un compte (recherche serveur), puis éventuellement d'un contact. */
export function AccountPicker({
  value,
  onChange,
  kind = "prospect",
}: {
  value: AccountLite | null;
  onChange: (a: AccountLite | null) => void;
  kind?: "prospect" | "client" | "";
}) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const list = useApi<Page<AccountLite>>(value ? null : "/accounts", { q: dq, pageSize: 8, kind: kind || undefined, sort: "-score" });
  if (value) {
    return (
      <div className="ox-picker">
        <div className="ox-pick" style={{ cursor: "default" }}>
          <div className="grow">
            <div className="strong truncate">{value.name}</div>
            <div className="muted xs truncate">{[value.sector, value.city, value.expectedOffer].filter(Boolean).join(" · ")}</div>
          </div>
          <TierBadge tier={value.scoreTier} />
          <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
            Changer
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="stack-sm">
      <SearchInput value={q} onChange={setQ} placeholder="Rechercher un compte, un contact, une ville…" />
      <div className="ox-picker">
        <div className="ox-picker-list" role="listbox" aria-label="Comptes">
          {list.isLoading && (
            <div style={{ padding: 12 }}>
              <Skeleton height={14} />
            </div>
          )}
          {list.data?.items.length === 0 && <div className="muted small" style={{ padding: 12 }}>Aucun compte trouvé.</div>}
          {list.data?.items.map((a) => (
            <button key={a.id} type="button" className="ox-pick" role="option" aria-selected={false} onClick={() => onChange(a)}>
              <div className="grow">
                <div className="strong truncate">{a.name}</div>
                <div className="muted xs truncate">
                  {[a.primaryContact?.fullName, a.sector, a.city].filter(Boolean).join(" · ") || "—"}
                </div>
              </div>
              <TierBadge tier={a.scoreTier} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Sélecteur de contact d'un compte : signale les contacts désinscrits ou sans base légale. */
export function ContactSelect({ account, value, onChange, label = "Contact" }: { account: AccountLite; value: string; onChange: (id: string) => void; label?: string }) {
  if (!account.contacts.length) return <Callout tone="warning">Ce compte n'a aucun contact : ajoutez-en un depuis sa fiche.</Callout>;
  return (
    <Select label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Contact principal (par défaut)</option>
      {account.contacts.map((c) => (
        <option key={c.id} value={c.id} disabled={c.unsubscribed}>
          {c.fullName}
          {c.jobTitle ? ` — ${c.jobTitle}` : ""}
          {c.unsubscribed ? " (désinscrit)" : ""}
          {!c.unsubscribed && !c.consents.length ? " (sans base légale)" : ""}
        </option>
      ))}
    </Select>
  );
}

/** Sélection multiple de comptes, conservée d'une page à l'autre. */
export function AccountMultiPicker({
  selected,
  onChange,
  max = 100,
}: {
  selected: Map<string, string>;
  onChange: (m: Map<string, string>) => void;
  max?: number;
}) {
  const [q, setQ] = useState("");
  const [tier, setTier] = useState("");
  const [page, setPage] = useState(1);
  const dq = useDebounced(q);
  useEffect(() => setPage(1), [dq, tier]);
  const list = useApi<Page<AccountLite>>("/accounts", { q: dq, tier: tier || undefined, kind: "prospect", page, pageSize: 10, sort: "-score" });
  const toggle = (a: AccountLite) => {
    const next = new Map(selected);
    if (next.has(a.id)) next.delete(a.id);
    else if (next.size < max) next.set(a.id, a.name);
    onChange(next);
  };
  const pageItems = list.data?.items ?? [];
  const allOnPage = pageItems.length > 0 && pageItems.every((a) => selected.has(a.id));
  const togglePage = () => {
    const next = new Map(selected);
    for (const a of pageItems) {
      if (allOnPage) next.delete(a.id);
      else if (next.size < max) next.set(a.id, a.name);
    }
    onChange(next);
  };
  return (
    <div className="stack-sm">
      <div className="toolbar">
        <SearchInput value={q} onChange={setQ} placeholder="Rechercher des prospects…" />
        <Chips options={TIERS} value={tier} onChange={setTier} />
      </div>
      <div className="ox-picker">
        <div className="ox-pick" style={{ cursor: "default", background: "var(--surface-2)" }}>
          <input type="checkbox" checked={allOnPage} onChange={togglePage} aria-label="Sélectionner la page" />
          <span className="grow small muted">
            {selected.size} sélectionné{selected.size > 1 ? "s" : ""} sur {max} maximum
          </span>
          {selected.size > 0 && (
            <Button size="sm" variant="ghost" onClick={() => onChange(new Map())}>
              Tout désélectionner
            </Button>
          )}
        </div>
        <div className="ox-picker-list">
          {list.isLoading && (
            <div style={{ padding: 12 }}>
              <Skeleton height={14} />
            </div>
          )}
          {pageItems.length === 0 && !list.isLoading && <div className="muted small" style={{ padding: 12 }}>Aucun prospect trouvé.</div>}
          {pageItems.map((a) => {
            const on = selected.has(a.id);
            const pc = a.primaryContact;
            return (
              <label key={a.id} className="ox-pick" aria-checked={on}>
                <input type="checkbox" checked={on} onChange={() => toggle(a)} disabled={!on && selected.size >= max} />
                <div className="grow">
                  <div className="strong truncate">{a.name}</div>
                  <div className="muted xs truncate">
                    {[pc?.fullName ?? "aucun contact", a.sector, a.city].filter(Boolean).join(" · ")}
                    {pc?.unsubscribed ? " · désinscrit" : ""}
                  </div>
                </div>
                <TierBadge tier={a.scoreTier} />
              </label>
            );
          })}
        </div>
      </div>
      {list.data && <Pagination page={page} pageSize={10} total={list.data.total} onPage={setPage} />}
    </div>
  );
}

/** Petite tuile d'indicateur. */
export function Kpi({ label, value, title }: { label: ReactNode; value: ReactNode; title?: string }) {
  return (
    <div className="ox-kpi" title={title}>
      <div className="ox-kpi-value">{value}</div>
      <div className="ox-kpi-label">{label}</div>
    </div>
  );
}

/** Ligne de contrôle (ok / bloquant / à vérifier). */
export function Check3({ state, children }: { state: "ok" | "ko" | "warn" | "info"; children: ReactNode }) {
  return (
    <li>
      {state === "ok" ? (
        <CheckCircle2 color="var(--success)" />
      ) : state === "ko" ? (
        <AlertOctagon color="var(--danger)" />
      ) : state === "warn" ? (
        <AlertTriangle color="var(--warning)" />
      ) : (
        <Info color="var(--info)" />
      )}
      <span>{children}</span>
    </li>
  );
}
