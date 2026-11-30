import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { BarChart3, Bell, Boxes, Eye, Plus, Radar, Rss, ScanSearch, Sparkles, Trash2 } from "lucide-react";
import { useApi, useApiMutation } from "../../api/hooks";
import type { ApiError, Page } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import { BarChart, usePalette } from "../../components/charts";
import {
  Badge,
  Button,
  Callout,
  Card,
  Checkbox,
  Chips,
  DataTable,
  EmptyState,
  ErrorState,
  FormError,
  IconButton,
  Input,
  Modal,
  PageHeader,
  Pagination,
  Select,
  Skeleton,
  SkeletonRows,
  Tabs,
  Textarea,
  TierBadge,
  confirm,
  useTabParam,
  type Column,
} from "../../components/ui";
import { cx, dateTime, num, pct, relative } from "../../lib/format";
import { SignalActions, SignalStatus } from "./AccountDrawer";
import { SegmentsTab } from "./SegmentsTab";
import { AccountPicker, AiMeta, Meter, SIGNAL_TYPES, capitalize, type Job, type Signal } from "./shared";
import "./crm.css";

export default function SignalsPage() {
  const [tab, setTab] = useTabParam("signaux");
  const { canWrite } = useAuth();
  return (
    <div className="stack" style={{ gap: 16 }}>
      <PageHeader
        title="Signaux & segments"
        subtitle="Événements qui révèlent un besoin d'achat (recrutement, levée de fonds, appel d'offres…) et regroupement des prospects en segments."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { key: "signaux", label: "Signaux", icon: <Radar size={15} /> },
          { key: "detection", label: "Détection", icon: <ScanSearch size={15} />, hidden: !canWrite },
          { key: "alertes", label: "Alertes", icon: <Bell size={15} />, hidden: !canWrite },
          { key: "veille", label: "Veille", icon: <Rss size={15} />, hidden: !canWrite },
          { key: "statistiques", label: "Statistiques", icon: <BarChart3 size={15} /> },
          { key: "segments", label: "Segments", icon: <Boxes size={15} /> },
        ]}
      />
      <div className="animate-fade" key={tab}>
        {tab === "signaux" && <SignalsTab />}
        {tab === "detection" && canWrite && <DetectTab />}
        {tab === "alertes" && canWrite && <RulesTab />}
        {tab === "veille" && canWrite && <WatchTab />}
        {tab === "statistiques" && <StatsTab />}
        {tab === "segments" && <SegmentsTab />}
      </div>
    </div>
  );
}

/* ====================================================================== Liste des signaux */
const PAGE_SIZE = 25;

function SignalsTab() {
  const { canWrite } = useAuth();
  const [type, setType] = useState("");
  const [verified, setVerified] = useState<"" | "à vérifier" | "oui" | "non">("");
  const [minStrength, setMinStrength] = useState("");
  const [days, setDays] = useState("");
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const q = useApi<Page<Signal>>("/signals", { type: type || undefined, verified: verified || undefined, minStrength: minStrength || undefined, days: days || undefined, page, pageSize: PAGE_SIZE });
  const reset = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setPage(1);
  };

  const cols: Column<Signal>[] = [
    { key: "date", header: "Détecté", className: "nowrap", render: (s) => <span className="small muted" title={dateTime(s.detectedAt)}>{relative(s.detectedAt)}</span> },
    {
      key: "account",
      header: "Compte",
      render: (s) => (
        <Link to={`/prospects/${s.accountId}`} className="cell-main" onClick={(e) => e.stopPropagation()}>
          {s.accountName ?? "Compte"}
        </Link>
      ),
    },
    {
      key: "signal",
      header: "Signal",
      render: (s) => (
        <div style={{ minWidth: 220, maxWidth: 420 }}>
          <Badge tone="info">{capitalize(s.type)}</Badge>
          <div className="small" style={{ marginTop: 4 }}>{s.title}</div>
          {s.excerpt && s.excerpt !== s.title && <div className="xs muted truncate">« {s.excerpt} »</div>}
        </div>
      ),
    },
    {
      key: "source",
      header: "Source",
      hideBelow: 1100,
      render: (s) => (
        <div className="xs">
          {s.sourceUrl ? <a href={s.sourceUrl} target="_blank" rel="noreferrer">{s.sourceLabel ?? "Lien"}</a> : <span className="muted">{s.sourceLabel ?? "—"}</span>}
          <div className="muted">méthode : {s.method}</div>
        </div>
      ),
    },
    {
      key: "strength",
      header: "Force",
      hideBelow: 800,
      className: "nowrap",
      render: (s) => (
        <span className="row" style={{ gap: 6 }} title={`Confiance de la détection : ${pct(s.confidence, 0, true)}`}>
          <Meter value={s.strength * 100} />
          <span className="num xs">{num(s.strength * 100)}</span>
        </span>
      ),
    },
    { key: "status", header: "Statut", render: (s) => <SignalStatus verified={s.verified} /> },
    ...(canWrite ? [{ key: "actions", header: "", align: "right" as const, render: (s: Signal) => <SignalActions s={s} compact /> }] : []),
  ];

  return (
    <div className="stack">
      <div className="toolbar">
        <Chips
          value={verified}
          onChange={reset(setVerified)}
          options={[
            { value: "", label: "Tous" },
            { value: "à vérifier", label: "À vérifier" },
            { value: "oui", label: "Confirmés" },
            { value: "non", label: "Écartés" },
          ]}
        />
        <div className="grow" />
        <Select aria-label="Type de signal" value={type} onChange={(e) => reset(setType)(e.target.value)} placeholder="Tous les types" options={SIGNAL_TYPES.map((t) => ({ value: t, label: capitalize(t) }))} style={{ width: "auto" }} />
        <Select
          aria-label="Force minimale"
          value={minStrength}
          onChange={(e) => reset(setMinStrength)(e.target.value)}
          placeholder="Toute force"
          options={[{ value: "0.5", label: "Force ≥ 50" }, { value: "0.7", label: "Force ≥ 70" }, { value: "0.85", label: "Force ≥ 85" }]}
          style={{ width: "auto" }}
        />
        <Select
          aria-label="Période"
          value={days}
          onChange={(e) => reset(setDays)(e.target.value)}
          placeholder="Toute période"
          options={[{ value: "7", label: "7 derniers jours" }, { value: "30", label: "30 derniers jours" }, { value: "90", label: "90 derniers jours" }]}
          style={{ width: "auto" }}
        />
        {canWrite && (
          <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>
            Ajouter un signal
          </Button>
        )}
      </div>
      <Callout tone="info">
        Un signal détecté automatiquement compte pour moitié dans l'urgence tant qu'il n'est pas confirmé ; un signal écarté n'est plus pris en compte. Chaque
        décision recalcule le score du compte.
      </Callout>
      <div className="card card-flush">
        <DataTable
          columns={cols}
          rows={q.data?.items}
          rowKey={(s) => s.id}
          loading={q.isFetching}
          error={q.error}
          onRetry={() => q.refetch()}
          empty={<EmptyState icon={<Radar />} title="Aucun signal">Aucun signal ne correspond à ces filtres.</EmptyState>}
          footer={q.data && <Pagination page={page} pageSize={PAGE_SIZE} total={q.data.total} onPage={setPage} />}
        />
      </div>
      {adding && <AddSignalModal onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddSignalModal({ onClose }: { onClose: () => void }) {
  const [acc, setAcc] = useState<{ id: string; name: string } | null>(null);
  const [strength, setStrength] = useState(60);
  const [accErr, setAccErr] = useState<string | null>(null);
  const m = useApiMutation<Signal, Record<string, unknown>>("post", "/signals", {
    invalidate: ["/signals", "/accounts", "/dashboard"],
    success: (s) => `Signal ajouté sur ${s.accountName} : le score est recalculé.`,
    silentError: true,
    onSuccess: onClose,
  });
  const err = m.error as ApiError | null;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!acc) return setAccErr("Choisissez le compte concerné.");
    const f = new FormData(e.currentTarget);
    m.mutate({
      accountId: acc.id,
      type: f.get("type"),
      title: String(f.get("title") ?? "").trim(),
      excerpt: String(f.get("excerpt") ?? "").trim() || null,
      sourceUrl: String(f.get("sourceUrl") ?? "").trim() || null,
      strength: strength / 100,
    });
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Ajouter un signal d'achat"
      subtitle="Saisi à la main, le signal est considéré comme confirmé."
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" type="submit" form="crm-signal-form" loading={m.isPending}>Ajouter</Button>
        </>
      }
    >
      <form id="crm-signal-form" className="stack" onSubmit={submit} noValidate>
        <FormError error={err} />
        <AccountPicker value={acc} onChange={(v) => { setAcc(v); setAccErr(null); }} required error={accErr} />
        <Select name="type" label="Type" options={SIGNAL_TYPES.map((t) => ({ value: t, label: capitalize(t) }))} defaultValue="recrutement" />
        <Input name="title" label="Ce qui s'est passé" required minLength={3} placeholder="Ex. recrute trois développeurs" error={err?.fieldError("title")} />
        <Textarea name="excerpt" label="Extrait (facultatif)" rows={2} />
        <Input name="sourceUrl" label="Lien vers la source" placeholder="https://…" />
        <label className="crm-weight" style={{ gridTemplateColumns: "minmax(110px,1fr) 2fr 40px" }}>
          <span className="small">Force du signal</span>
          <input className="range" type="range" min={0} max={100} step={5} value={strength} onChange={(e) => setStrength(Number(e.target.value))} aria-label="Force du signal" />
          <span className="num strong" style={{ textAlign: "right" }}>{strength}</span>
        </label>
      </form>
    </Modal>
  );
}

/* ====================================================================== Détection sur un texte */
type Detected = { type: string; title: string; excerpt: string; strength: number; confidence: number; method: string };
type DetectResult = {
  signals: Detected[];
  entities: { text?: string; label?: string; kind?: string; start?: number; end?: number }[];
  highlights: { start: number; end: number; kind: string; label: string }[];
  method: string;
  saved?: Signal[];
};

function Highlighted({ text, highlights }: { text: string; highlights: DetectResult["highlights"] }) {
  const parts: ReactNode[] = [];
  let pos = 0;
  [...highlights]
    .sort((a, b) => a.start - b.start)
    .forEach((h, i) => {
      if (h.start < pos) return;
      if (h.start > pos) parts.push(text.slice(pos, h.start));
      parts.push(
        <mark key={i} className={cx(h.kind !== "signal" && "entity")} title={h.label}>
          {text.slice(h.start, h.end)}
        </mark>,
      );
      pos = h.end;
    });
  parts.push(text.slice(pos));
  return <div className="crm-highlight crm-box">{parts}</div>;
}

function DetectTab() {
  const [text, setText] = useState("");
  const [analyzed, setAnalyzed] = useState("");
  const [acc, setAcc] = useState<{ id: string; name: string } | null>(null);
  const [save, setSave] = useState(false);
  const [url, setUrl] = useState("");
  const m = useApiMutation<DetectResult, Record<string, unknown>>("post", "/signals/detect", {
    invalidate: ["/signals", "/accounts"],
    success: (r) => (r.saved?.length ? `${r.saved.length} signal(aux) enregistré(s) sur ${acc?.name}.` : r.signals.length ? `${r.signals.length} signal(aux) détecté(s).` : "Aucun signal détecté dans ce texte."),
    silentError: true,
  });
  const run = (e: FormEvent) => {
    e.preventDefault();
    setAnalyzed(text);
    m.mutate({ text, accountId: acc?.id ?? null, save: save && !!acc, sourceUrl: url.trim() || null });
  };
  const r = m.data;
  return (
    <div className="grid-2">
      <Card title="Analyser un texte" subtitle="Collez un article, un communiqué ou une offre d'emploi. Les signaux sont repérés par règles, et par l'IA si elle est disponible.">
        <form className="stack" onSubmit={run}>
          <Textarea label="Texte" rows={9} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ex. La société X annonce une levée de fonds de 2 milliards d'ariary et recrute un responsable informatique…" />
          <AccountPicker value={acc} onChange={setAcc} label="Compte concerné (facultatif)" />
          {acc && (
            <>
              <Checkbox label={`Enregistrer les signaux trouvés sur ${acc.name}`} checked={save} onChange={(e) => setSave(e.target.checked)} />
              {save && <Input label="Lien vers la source" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />}
            </>
          )}
          <FormError error={m.error as ApiError | null} />
          <div>
            <Button type="submit" variant="primary" icon={<ScanSearch />} loading={m.isPending} disabled={text.trim().length < 10}>
              Détecter les signaux
            </Button>
          </div>
        </form>
      </Card>
      <Card title="Résultat" actions={r && <AiMeta method={r.method} />}>
        {!r ? (
          <EmptyState icon={<Sparkles />} title="Rien d'analysé pour l'instant">Les passages qui révèlent un signal seront surlignés.</EmptyState>
        ) : (
          <div className="stack">
            <Highlighted text={analyzed} highlights={r.highlights} />
            {r.signals.length === 0 ? (
              <p className="muted small">Aucun signal d'achat reconnu dans ce texte.</p>
            ) : (
              <div className="crm-list">
                {r.signals.map((s, i) => (
                  <div key={i} className="crm-list-item" style={{ alignItems: "flex-start" }}>
                    <Radar size={16} color="var(--primary)" style={{ flex: "none", marginTop: 2 }} />
                    <div className="grow">
                      <div className="row-wrap" style={{ gap: 6 }}>
                        <Badge tone="info">{capitalize(s.type)}</Badge>
                        <span className="xs muted">force {num(s.strength * 100)} · confiance {pct(s.confidence, 0, true)}</span>
                      </div>
                      <div className="small" style={{ marginTop: 4 }}>{s.title}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {r.entities.length > 0 && (
              <div className="crm-tags">
                {r.entities.map((e, i) => (
                  <Badge key={i} tone="accent">{e.text ?? e.label}</Badge>
                ))}
              </div>
            )}
            {r.saved && r.saved.length > 0 && <Callout tone="success">{r.saved.length} signal(aux) enregistré(s) ; ils restent « à vérifier » tant qu'un humain ne les a pas confirmés.</Callout>}
          </div>
        )}
      </Card>
    </div>
  );
}

/* ====================================================================== Règles d'alerte */
type Rule = { id: string; signalType: string | null; minTier: string | null; minStrength: number; active: boolean };

function RulesTab() {
  const q = useApi<Rule[]>("/signals/rules");
  const [type, setType] = useState("");
  const [tier, setTier] = useState("");
  const [strength, setStrength] = useState(50);
  const add = useApiMutation<{ id: string }, Record<string, unknown>>("post", "/signals/rules", { invalidate: ["/signals/rules"], success: "Alerte créée." });
  const del = useApiMutation<{ message: string }, { id: string }>("del", (v) => `/signals/rules/${v.id}`, { invalidate: ["/signals/rules"], success: (r) => r.message });
  return (
    <div className="grid-3">
      <Card title="Nouvelle alerte" subtitle="Vous êtes notifié dès qu'un signal correspondant est détecté sur l'un de vos comptes.">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate({ signalType: type || null, minTier: tier || null, minStrength: strength / 100, active: true });
          }}
        >
          <Select label="Type de signal" value={type} onChange={(e) => setType(e.target.value)} placeholder="Tous les types" options={SIGNAL_TYPES.map((t) => ({ value: t, label: capitalize(t) }))} />
          <Select
            label="Palier minimum du compte"
            value={tier}
            onChange={(e) => setTier(e.target.value)}
            placeholder="Tous les comptes"
            options={[{ value: "tiède", label: "Tiède ou chaud" }, { value: "chaud", label: "Chaud uniquement" }, { value: "froid", label: "Froid et plus" }]}
          />
          <label className="crm-weight" style={{ gridTemplateColumns: "minmax(110px,1fr) 2fr 40px" }}>
            <span className="small">Force minimale</span>
            <input className="range" type="range" min={0} max={100} step={5} value={strength} onChange={(e) => setStrength(Number(e.target.value))} aria-label="Force minimale" />
            <span className="num strong" style={{ textAlign: "right" }}>{strength}</span>
          </label>
          <div>
            <Button type="submit" variant="primary" icon={<Bell />} loading={add.isPending}>Créer l'alerte</Button>
          </div>
        </form>
      </Card>
      <Card className="span-2" title="Mes alertes">
        {q.isLoading ? (
          <SkeletonRows rows={3} cols={3} />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : !q.data?.length ? (
          <EmptyState icon={<Bell />} title="Aucune alerte">Créez une règle pour être prévenu des signaux qui comptent pour vous.</EmptyState>
        ) : (
          <div className="crm-list">
            {q.data.map((r) => (
              <div key={r.id} className="crm-list-item">
                <Bell size={16} className="faint" />
                <div className="grow small">
                  <b>{r.signalType ? capitalize(r.signalType) : "Tous les signaux"}</b>
                  <span className="muted"> · force ≥ {num(r.minStrength * 100)}</span>
                  {r.minTier && <span className="muted"> · comptes </span>}
                  {r.minTier && <TierBadge tier={r.minTier} />}
                  {r.minTier && <span className="muted"> et plus</span>}
                </div>
                {!r.active && <Badge tone="outline">inactive</Badge>}
                <IconButton
                  size="sm"
                  label="Supprimer l'alerte"
                  icon={<Trash2 />}
                  onClick={async () => (await confirm({ title: "Supprimer cette alerte ?", confirmLabel: "Supprimer", danger: true })) && del.mutate({ id: r.id })}
                />
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

/* ====================================================================== Sources de veille */
type WatchSource = { id: string; kind: string; url: string; lastCheckedAt: string | null };

function WatchTab() {
  const { isManager } = useAuth();
  const [acc, setAcc] = useState<{ id: string; name: string } | null>(null);
  const [kind, setKind] = useState("rss");
  const [url, setUrl] = useState("");
  const [jobId, setJobId] = useState<string | null>(null);
  const list = useApi<WatchSource[]>(acc ? "/watch-sources" : null, { accountId: acc?.id });
  const add = useApiMutation<{ id: string }, Record<string, unknown>>("post", "/watch-sources", {
    invalidate: ["/watch-sources"],
    success: "Source ajoutée à la veille.",
    silentError: true,
    onSuccess: () => setUrl(""),
  });
  const runWatch = useApiMutation<Job, void>("post", "/signals/watch", { success: "Veille lancée sur toutes les sources.", onSuccess: (j) => setJobId(j.id) });
  const job = useApi<Job>(jobId ? `/jobs/${jobId}` : null, undefined, {
    refetchInterval: (q) => (q.state.data && ["done", "failed"].includes(q.state.data.status) ? false : 2000),
  });

  return (
    <div className="stack">
      {isManager && (
        <div className="card spread" style={{ padding: 16, flexWrap: "wrap", gap: 12 }}>
          <div className="small">
            <b>Veille automatique</b>
            <div className="muted">Lit les flux RSS et pages suivis, puis propose les signaux trouvés (à vérifier).</div>
          </div>
          <div className="row-wrap">
            {job.data && (
              <Badge tone={job.data.status === "done" ? "success" : job.data.status === "failed" ? "danger" : "info"}>
                {job.data.status === "done" ? "Veille terminée" : job.data.status === "failed" ? "Échec de la veille" : "Veille en cours…"}
              </Badge>
            )}
            <Button icon={<Eye />} loading={runWatch.isPending} onClick={() => runWatch.mutate()}>
              Lancer la veille maintenant
            </Button>
          </div>
        </div>
      )}
      <div className="grid-2">
        <Card title="Sources suivies pour un compte" subtitle="Ajoutez le flux d'actualités ou la page « recrutement » d'une entreprise.">
          <div className="stack">
            <AccountPicker value={acc} onChange={setAcc} />
            {acc && (
              <form
                className="stack-sm"
                onSubmit={(e) => {
                  e.preventDefault();
                  add.mutate({ accountId: acc.id, kind, url: url.trim() });
                }}
              >
                <div className="form-grid">
                  <Select label="Type" value={kind} onChange={(e) => setKind(e.target.value)} options={[{ value: "rss", label: "Flux RSS" }, { value: "page", label: "Page web" }]} />
                  <Input label="Adresse" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" error={(add.error as ApiError | null)?.fieldError("url")} />
                </div>
                <FormError error={add.error as ApiError | null} />
                <div>
                  <Button type="submit" variant="primary" icon={<Plus />} loading={add.isPending} disabled={url.trim().length < 8}>Suivre cette source</Button>
                </div>
              </form>
            )}
          </div>
        </Card>
        <Card title={acc ? `Sources de ${acc.name}` : "Sources"}>
          {!acc ? (
            <p className="muted small">Choisissez un compte pour voir ses sources suivies.</p>
          ) : list.isLoading ? (
            <Skeleton height={80} />
          ) : list.error ? (
            <ErrorState error={list.error} onRetry={() => list.refetch()} />
          ) : !list.data?.length ? (
            <EmptyState icon={<Rss />} title="Aucune source suivie" />
          ) : (
            <div className="crm-list">
              {list.data.map((w) => (
                <div key={w.id} className="crm-list-item">
                  <Badge tone={w.kind === "rss" ? "accent" : "info"}>{w.kind === "rss" ? "RSS" : "Page"}</Badge>
                  <a href={w.url} target="_blank" rel="noreferrer" className="small truncate grow">{w.url}</a>
                  <span className="xs muted nowrap">{w.lastCheckedAt ? `lue ${relative(w.lastCheckedAt)}` : "jamais lue"}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

/* ====================================================================== Statistiques */
type Stats = { byType: { type: string; total: number; verified: number; rejected: number; pending: number; precision: number | null }[]; note: string };

function StatsTab() {
  const pal = usePalette();
  const q = useApi<Stats>("/signals/stats");
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton height={360} />;
  const rows = [...q.data.byType].sort((a, b) => b.total - a.total);
  const tot = rows.reduce((a, r) => ({ total: a.total + r.total, verified: a.verified + r.verified, rejected: a.rejected + r.rejected, pending: a.pending + r.pending }), { total: 0, verified: 0, rejected: 0, pending: 0 });
  const precision = tot.verified + tot.rejected ? tot.verified / (tot.verified + tot.rejected) : null;
  if (!rows.length) return <EmptyState icon={<BarChart3 />} title="Pas encore de signaux" />;
  const cols: Column<Stats["byType"][number]>[] = [
    { key: "type", header: "Type", sortValue: (r) => r.type, render: (r) => <span className="cell-main">{capitalize(r.type)}</span> },
    { key: "total", header: "Total", align: "right", sortValue: (r) => r.total, render: (r) => num(r.total) },
    { key: "verified", header: "Confirmés", align: "right", sortValue: (r) => r.verified, render: (r) => num(r.verified) },
    { key: "rejected", header: "Écartés", align: "right", sortValue: (r) => r.rejected, render: (r) => num(r.rejected) },
    { key: "pending", header: "À vérifier", align: "right", sortValue: (r) => r.pending, render: (r) => num(r.pending) },
    {
      key: "precision",
      header: "Précision",
      align: "right",
      sortValue: (r) => r.precision,
      render: (r) => <span className={cx(r.precision != null && r.precision < 0.5 && "text-danger")}>{r.precision != null ? pct(r.precision, 0, true) : "—"}</span>,
    },
  ];
  return (
    <div className="stack">
      <div className="grid-4">
        <div className="card stat"><div className="stat-label">Signaux</div><div className="stat-value">{num(tot.total)}</div></div>
        <div className="card stat"><div className="stat-label">Confirmés</div><div className="stat-value text-success">{num(tot.verified)}</div></div>
        <div className="card stat"><div className="stat-label">À vérifier</div><div className="stat-value text-warning">{num(tot.pending)}</div></div>
        <div className="card stat"><div className="stat-label">Précision globale</div><div className="stat-value">{precision != null ? pct(precision, 0, true) : "—"}</div><div className="stat-foot">validés / relus</div></div>
      </div>
      <Card title="Signaux par type" subtitle={q.data.note}>
        <BarChart
          stacked
          data={rows.map((r) => ({ label: capitalize(r.type), values: { verified: r.verified, pending: r.pending, rejected: r.rejected } }))}
          series={[
            { key: "verified", label: "Confirmés", color: pal.success },
            { key: "pending", label: "À vérifier", color: pal.warning },
            { key: "rejected", label: "Écartés", color: pal.danger },
          ]}
          valueFormat={(v) => num(v)}
          height={300}
        />
      </Card>
      <Card flush title="Détail">
        <div style={{ marginTop: 12 }}>
          <DataTable columns={cols} rows={rows} rowKey={(r) => r.type} compact initialSort={{ key: "total", dir: "desc" }} />
        </div>
      </Card>
    </div>
  );
}
