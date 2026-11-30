import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Beaker, Brain, Calculator, Gauge as GaugeIcon, Pencil, Plus, RefreshCw, Save, Scale, Target, Trash2, Wand2 } from "lucide-react";
import { useApi, useApiMutation, useInvalidate } from "../../api/hooks";
import { api, type ApiError, type Page } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import { ScatterPlot } from "../../components/charts";
import {
  Badge,
  Button,
  Callout,
  Card,
  Checkbox,
  DataTable,
  EmptyState,
  ErrorState,
  FormError,
  IconButton,
  Input,
  Modal,
  PageHeader,
  Progress,
  ScoreRing,
  Segmented,
  Select,
  Skeleton,
  SkeletonRows,
  Stat,
  Tabs,
  TierBadge,
  confirm,
  useTabParam,
  type Column,
} from "../../components/ui";
import { cx, money, moneyShort, num, pct } from "../../lib/format";
import { ScoreExplanation } from "./AccountDrawer";
import { AccountPicker, OFFER_TYPES, SECTORS, type Account, type Job, type ScoreResult } from "./shared";
import "./crm.css";

type Weights = { icp: number; engagement: number; need: number; urgency: number };
type Config = { method: "rules" | "ml"; weights: Weights; hotThreshold: number; warmThreshold: number };
type Icp = {
  id: string;
  name: string;
  offerType: "Produit" | "Service";
  sectors: string[];
  minEmployees: number;
  maxEmployees: number;
  minBudget: number;
  keywords: string[];
  cities: string[];
  weights: { sector: number; size: number; budget: number; needs: number };
};
/** Note : dans la réponse, `sector` est le sous-score secteur (il écrase le libellé du secteur du compte côté API). */
type Match = { accountId: string; name: string; kind: string; sector: number; size: number; budget: number; needs: number; total: number; keywordHits: string[] };
type Comparison = { accountId: string; name: string; rules: number; rulesTier: string; ml: number | null; mlTier: string | null; gap: number | null; disagreement: boolean };
type SimResult = { rules: ScoreResult; ml: ScoreResult | null };

const WEIGHT_META: { key: keyof Weights; label: string; hint: string }[] = [
  { key: "icp", label: "Adéquation au profil idéal", hint: "secteur, taille, budget, besoins" },
  { key: "engagement", label: "Engagement", hint: "réponses, échanges, ouverture" },
  { key: "need", label: "Intensité du besoin", hint: "appréciation commerciale" },
  { key: "urgency", label: "Urgence", hint: "signaux d'achat récents" },
];
const FEATURE_GROUP = (f: string): keyof Weights | null => (f.startsWith("icp") ? "icp" : f === "engagement" ? "engagement" : f === "need" ? "need" : f === "urgency" ? "urgency" : null);
const tierOf = (v: number, hot: number, warm: number) => (v >= hot ? "chaud" : v >= warm ? "tiède" : "froid");
const TIER_COLORS: Record<string, string> = { chaud: "var(--tier-hot)", "tiède": "var(--tier-warm)", froid: "var(--tier-cold)" };

export default function ScoringPage() {
  const [tab, setTab] = useTabParam("configuration");
  return (
    <div className="stack" style={{ gap: 16 }}>
      <PageHeader
        title="Scoring & profil idéal"
        subtitle="Comment Pilotix classe vos prospects : profils de client idéal, pondérations, seuils et comparaison des deux méthodes."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { key: "configuration", label: "Configuration", icon: <Scale size={15} /> },
          { key: "icp", label: "Profils idéaux", icon: <Target size={15} /> },
          { key: "comparaison", label: "Règles ou ML", icon: <Brain size={15} /> },
          { key: "simulateur", label: "Simulateur", icon: <Calculator size={15} /> },
        ]}
      />
      <div className="animate-fade" key={tab}>
        {tab === "configuration" && <ConfigTab />}
        {tab === "icp" && <IcpTab />}
        {tab === "comparaison" && <ComparisonTab />}
        {tab === "simulateur" && <SimulatorTab />}
      </div>
    </div>
  );
}

/* ====================================================================== Configuration */
type SampleRow = { id: string; name: string; before: number; beforeTier: string; after: number; afterTier: string; rulesBefore: number; rulesAfter: number; exact: boolean };

function ConfigTab() {
  const { isManager } = useAuth();
  const invalidate = useInvalidate();
  const cfg = useApi<Config>("/scoring/config");
  const [draft, setDraft] = useState<Config | null>(null);
  const [sample, setSample] = useState<{ rows: SampleRow[]; method: string } | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);

  useEffect(() => {
    if (cfg.data && !draft) setDraft(cfg.data);
  }, [cfg.data, draft]);

  const save = useApiMutation<Config, Config>("put", "/scoring/config", {
    invalidate: ["/scoring", "/accounts", "/dashboard"],
    success: "Configuration enregistrée : les scores sont recalculés en arrière-plan.",
    silentError: true,
    onSuccess: (c) => setDraft(c),
  });
  const recompute = useApiMutation<Job, void>("post", "/scoring/recompute", {
    success: "Recalcul des scores lancé.",
    onSuccess: (j) => j?.id && setJobId(j.id),
  });
  const job = useApi<Job>(jobId ? `/jobs/${jobId}` : null, undefined, {
    refetchInterval: (q) => (q.state.data && ["done", "failed"].includes(q.state.data.status) ? false : 1500),
  });
  useEffect(() => {
    if (job.data?.status === "done") invalidate(["/accounts", "/dashboard", "/scoring"]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.data?.status]);

  if (cfg.error) return <ErrorState error={cfg.error} onRetry={() => cfg.refetch()} />;
  if (!draft || !cfg.data) return <Skeleton height={420} />;

  const saved = cfg.data;
  const sum = Object.values(draft.weights).reduce((a, b) => a + (Number(b) || 0), 0);
  const thresholdsOk = draft.warmThreshold < draft.hotThreshold && draft.hotThreshold <= 100 && draft.warmThreshold >= 0;
  const valid = sum === 100 && thresholdsOk;
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const setW = (k: keyof Weights, v: number) => {
    setDraft({ ...draft, weights: { ...draft.weights, [k]: Math.max(0, Math.min(100, Math.round(v || 0))) } });
    setSample(null);
  };
  const normalize = () => {
    if (!sum) return;
    const keys = Object.keys(draft.weights) as (keyof Weights)[];
    const scaled = keys.map((k) => Math.floor((draft.weights[k] / sum) * 100));
    let rest = 100 - scaled.reduce((a, b) => a + b, 0);
    for (let i = 0; rest > 0; i = (i + 1) % keys.length, rest--) scaled[i]! += 1;
    setDraft({ ...draft, weights: Object.fromEntries(keys.map((k, i) => [k, scaled[i]])) as Weights });
  };

  /**
   * Simulation sur un échantillon : le score par règles est la somme de contributions proportionnelles aux poids,
   * donc chaque contribution est remise à l'échelle des nouveaux poids. Les seuils proposés s'appliquent ensuite.
   */
  const simulate = async () => {
    setSimulating(true);
    setSimError(null);
    try {
      const pool = await api.get<Page<Account>>("/accounts", { kind: "prospect", pageSize: 200, sort: "-score" });
      const items = pool.items;
      const n = Math.min(20, items.length);
      const picked = Array.from({ length: n }, (_, i) => items[Math.floor((i * items.length) / n)]!).filter(Boolean);
      const results = await Promise.all(picked.map((a) => api.post<SimResult>("/scoring/simulate", { accountId: a.id, changes: {} })));
      const oldTotal = Object.values(saved.weights).reduce((a, b) => a + b, 0) || 1;
      const rows = picked.map((a, i) => {
        const r = results[i]!;
        let exact = true;
        const raw = r.rules.contributions.reduce((acc, c) => {
          const g = FEATURE_GROUP(c.feature);
          if (!g) return acc + c.impact;
          const ow = saved.weights[g] / oldTotal;
          const nw = draft.weights[g] / 100;
          if (ow === 0) {
            if (nw > 0) exact = false;
            return acc;
          }
          return acc + (c.impact * nw) / ow;
        }, 0);
        const rulesAfter = Math.round(Math.max(0, Math.min(100, raw)));
        const useMl = draft.method === "ml" && r.ml;
        const before = saved.method === "ml" && r.ml ? r.ml.value : r.rules.value;
        const after = useMl ? r.ml!.value : rulesAfter;
        return {
          id: a.id,
          name: a.name,
          before,
          beforeTier: tierOf(before, saved.hotThreshold, saved.warmThreshold),
          after,
          afterTier: tierOf(after, draft.hotThreshold, draft.warmThreshold),
          rulesBefore: r.rules.value,
          rulesAfter,
          exact,
        };
      });
      setSample({ rows, method: draft.method });
    } catch (e) {
      setSimError((e as ApiError).userMessage ?? "Simulation impossible.");
    } finally {
      setSimulating(false);
    }
  };

  const dist = (rows: SampleRow[], key: "beforeTier" | "afterTier") => ["chaud", "tiède", "froid"].map((t) => ({ t, n: rows.filter((r) => r[key] === t).length }));
  const running = job.data && !["done", "failed"].includes(job.data.status);

  return (
    <div className="stack">
      {!isManager && <Callout tone="info">Seul le Responsable peut modifier la configuration ; vous pouvez simuler l'effet d'autres réglages sans rien enregistrer.</Callout>}
      <div className="grid-3">
        <Card
          className="span-2"
          title="Méthode et pondérations"
          subtitle="Les poids s'appliquent au score par règles ; leur somme doit faire 100."
          actions={
            <Segmented
              label="Méthode de scoring"
              value={draft.method}
              onChange={(m) => {
                setDraft({ ...draft, method: m });
                setSample(null);
              }}
              options={[
                { value: "rules", label: "Règles" },
                { value: "ml", label: "Modèle ML" },
              ]}
            />
          }
        >
          <div className="stack">
            {draft.method === "ml" && (
              <Callout tone="ai" title="Modèle d'apprentissage automatique">
                Le score vient d'une régression logistique entraînée sur l'historique des conversions (voir le <Link to="/labo">laboratoire</Link>) ; il affiche une
                probabilité et un intervalle. Les pondérations ci-dessous restent utilisées par le score par règles, affiché en comparaison.
              </Callout>
            )}
            {WEIGHT_META.map((w) => (
              <div key={w.key} className="crm-weight">
                <div>
                  <div className="small strong">{w.label}</div>
                  <div className="xs muted">{w.hint}</div>
                </div>
                <input className="range" type="range" min={0} max={100} value={draft.weights[w.key]} onChange={(e) => setW(w.key, Number(e.target.value))} aria-label={w.label} />
                <Input type="number" min={0} max={100} value={draft.weights[w.key]} onChange={(e) => setW(w.key, Number(e.target.value))} aria-label={`${w.label} (valeur)`} />
              </div>
            ))}
            <div className="spread">
              <span className={cx("small strong", sum === 100 ? "text-success" : "text-danger")} role="status">
                Total : {sum} / 100 {sum !== 100 && `(${sum > 100 ? "+" : ""}${sum - 100})`}
              </span>
              {sum !== 100 && sum > 0 && (
                <Button size="sm" variant="soft" icon={<Wand2 />} onClick={normalize}>
                  Ramener à 100
                </Button>
              )}
            </div>
            <div className="crm-dist" aria-hidden>
              {WEIGHT_META.map((w, i) => (
                <span key={w.key} style={{ width: `${sum ? (draft.weights[w.key] / Math.max(sum, 100)) * 100 : 0}%`, background: `var(--chart-${i + 1})` }} title={w.label} />
              ))}
            </div>
          </div>
        </Card>

        <Card title="Seuils de classement" subtitle="Score minimum pour être « chaud » ou « tiède ».">
          <div className="stack">
            <Input label="Chaud à partir de" type="number" min={1} max={100} value={draft.hotThreshold} onChange={(e) => { setDraft({ ...draft, hotThreshold: Number(e.target.value) }); setSample(null); }} />
            <Input
              label="Tiède à partir de"
              type="number"
              min={0}
              max={99}
              value={draft.warmThreshold}
              onChange={(e) => { setDraft({ ...draft, warmThreshold: Number(e.target.value) }); setSample(null); }}
              error={!thresholdsOk ? "Le seuil « tiède » doit être inférieur au seuil « chaud »." : null}
            />
            <div>
              <div className="crm-dist" style={{ height: 14 }}>
                <span style={{ width: `${Math.max(0, draft.warmThreshold)}%`, background: TIER_COLORS.froid }} />
                <span style={{ width: `${Math.max(0, draft.hotThreshold - draft.warmThreshold)}%`, background: TIER_COLORS["tiède"] }} />
                <span style={{ width: `${Math.max(0, 100 - draft.hotThreshold)}%`, background: TIER_COLORS.chaud }} />
              </div>
              <div className="spread xs muted" style={{ marginTop: 4 }}>
                <span>Froid</span>
                <span>Tiède</span>
                <span>Chaud</span>
              </div>
            </div>
          </div>
        </Card>
      </div>

      <Card
        title="Simuler avant d'enregistrer"
        subtitle="Calcule, sur 20 prospects répartis sur toute l'échelle, le score et le palier qu'ils auraient avec ces réglages. Rien n'est enregistré."
        actions={
          <Button icon={<Beaker />} onClick={simulate} loading={simulating} disabled={!valid}>
            {sample ? "Relancer la simulation" : "Simuler sur un échantillon"}
          </Button>
        }
      >
        {simError && <Callout tone="danger">{simError}</Callout>}
        {!sample ? (
          <p className="muted small" style={{ margin: 0 }}>{valid ? "Ajustez les réglages puis lancez la simulation pour voir leur effet." : "Corrigez les réglages (total de 100, seuils cohérents) pour simuler."}</p>
        ) : (
          <>
            {sample.method === "ml" && (
              <Callout tone="info">
                Méthode ML : le score actif ne dépend pas des pondérations, seuls les seuils changent le palier. La colonne « Score par règles » montre l'effet des
                nouveaux poids sur le barème de comparaison.
              </Callout>
            )}
            <SampleResult rows={sample.rows} dist={dist} />
          </>
        )}
      </Card>

      <div className="card spread" style={{ padding: 16, flexWrap: "wrap", gap: 12 }}>
        <div className="small">
          {dirty ? <b>Modifications non enregistrées.</b> : <span className="muted">Configuration à jour.</span>}{" "}
          <span className="muted">L'enregistrement relance le calcul de tous les scores.</span>
        </div>
        <div className="row-wrap">
          {running && (
            <span className="row small muted" style={{ gap: 8, minWidth: 180 }}>
              Recalcul… <Progress value={job.data!.total ? (job.data!.progress / job.data!.total) * 100 : 10} />
            </span>
          )}
          {job.data?.status === "done" && <Badge tone="success">{num(Number(job.data.result?.rescored ?? job.data.total))} scores recalculés</Badge>}
          {isManager && (
            <>
              <Button icon={<RefreshCw />} onClick={async () => (await confirm({ title: "Recalculer tous les scores ?", message: "Le calcul se fait en arrière-plan et peut prendre une minute sur une grande base." })) && recompute.mutate()} loading={recompute.isPending} disabled={!!running}>
                Recalculer maintenant
              </Button>
              <Button variant="ghost" disabled={!dirty} onClick={() => { setDraft(saved); setSample(null); }}>
                Annuler
              </Button>
              <Button variant="primary" icon={<Save />} disabled={!dirty || !valid} loading={save.isPending} onClick={() => save.mutate(draft)}>
                Enregistrer
              </Button>
            </>
          )}
        </div>
        {save.error && <div style={{ width: "100%" }}><FormError error={save.error as ApiError} /></div>}
      </div>
    </div>
  );
}

function SampleResult({ rows, dist }: { rows: SampleRow[]; dist: (rows: SampleRow[], key: "beforeTier" | "afterTier") => { t: string; n: number }[] }) {
  const navigate = useNavigate();
  const changed = rows.filter((r) => r.beforeTier !== r.afterTier).length;
  const avgB = rows.reduce((s, r) => s + r.before, 0) / (rows.length || 1);
  const avgA = rows.reduce((s, r) => s + r.after, 0) / (rows.length || 1);
  const cols: Column<SampleRow>[] = [
    { key: "name", header: "Prospect", sortValue: (r) => r.name, render: (r) => <span className="cell-main">{r.name}</span> },
    { key: "before", header: "Score actif actuel", sortValue: (r) => r.before, render: (r) => <span className="row" style={{ gap: 6 }}><span className="num">{r.before}</span><TierBadge tier={r.beforeTier} /></span> },
    { key: "after", header: "Score actif simulé", sortValue: (r) => r.after, render: (r) => <span className="row" style={{ gap: 6 }}><span className="num strong">{r.after}</span><TierBadge tier={r.afterTier} />{!r.exact && <Badge tone="warning" title="Un critère dont le poids était nul ne peut pas être reconstitué">≈</Badge>}</span> },
    {
      key: "rules",
      header: "Score par règles",
      hideBelow: 800,
      sortValue: (r) => r.rulesAfter - r.rulesBefore,
      render: (r) => <span className="num small muted">{r.rulesBefore} → <b style={{ color: "var(--text)" }}>{r.rulesAfter}</b></span>,
    },
    {
      key: "delta",
      header: "Écart",
      align: "right",
      sortValue: (r) => r.after - r.before,
      render: (r) => <span className={cx("num", r.after > r.before ? "text-success" : r.after < r.before ? "text-danger" : "muted")}>{r.after - r.before > 0 ? "+" : ""}{r.after - r.before}</span>,
    },
  ];
  return (
    <div className="stack">
      <div className="grid-3">
        {(["beforeTier", "afterTier"] as const).map((k) => (
          <div key={k} className="crm-box stack-sm">
            <span className="small strong">{k === "beforeTier" ? "Réglages actuels" : "Réglages proposés"}</span>
            <div className="crm-dist" style={{ height: 14 }}>
              {dist(rows, k).map((d) => (
                <span key={d.t} style={{ width: `${(d.n / rows.length) * 100}%`, background: TIER_COLORS[d.t] }} title={`${d.t} : ${d.n}`} />
              ))}
            </div>
            <span className="xs muted">{dist(rows, k).map((d) => `${d.n} ${d.t}`).join(" · ")} — moyenne {num(k === "beforeTier" ? avgB : avgA, 1)}</span>
          </div>
        ))}
        <div className="crm-box">
          <div className="muted xs">Prospects qui changent de palier</div>
          <div className="stat-value" style={{ marginTop: 4 }}>{changed} / {rows.length}</div>
        </div>
      </div>
      <DataTable columns={cols} rows={rows} rowKey={(r) => r.id} compact initialSort={{ key: "delta", dir: "desc" }} onRowClick={(r) => navigate(`/prospects/${r.id}`)} />
    </div>
  );
}

/* ====================================================================== Profils idéaux */
function IcpTab() {
  const { isManager } = useAuth();
  const list = useApi<Icp[]>("/icp-profiles");
  const [form, setForm] = useState<{ icp: Icp | null } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const del = useApiMutation<{ message: string }, { id: string }>("del", (v) => `/icp-profiles/${v.id}`, { invalidate: ["/icp-profiles"], success: (r) => r.message });
  const current = list.data?.find((i) => i.id === selected) ?? null;

  useEffect(() => {
    if (!selected && list.data?.length) setSelected(list.data[0]!.id);
  }, [list.data, selected]);

  if (list.error) return <ErrorState error={list.error} onRetry={() => list.refetch()} />;
  return (
    <div className="stack">
      <div className="spread">
        <p className="muted small" style={{ margin: 0, maxWidth: 720 }}>
          Un profil par type d'offre : un prospect « Produit » est comparé au profil Produit, un prospect « Service » au profil Service. L'adéquation compte pour
          la part « profil idéal » du score.
        </p>
        {isManager && (
          <Button variant="primary" icon={<Plus />} onClick={() => setForm({ icp: null })}>
            Nouveau profil
          </Button>
        )}
      </div>
      {(["Produit", "Service"] as const)
        .filter((t) => (list.data ?? []).filter((i) => i.offerType === t).length > 1)
        .map((t) => (
          <Callout key={t} tone="warning" title={`Plusieurs profils « ${t} »`}>
            Le score n'utilise qu'un seul profil par type d'offre. Supprimez les profils en double pour que le classement soit prévisible.
          </Callout>
        ))}
      {!list.data ? (
        <div className="grid-2"><Skeleton height={200} /><Skeleton height={200} /></div>
      ) : !list.data.length ? (
        <EmptyState icon={<Target />} title="Aucun profil idéal">Décrivez votre client type (secteurs, taille, budget, mots-clés) pour améliorer le score.</EmptyState>
      ) : (
        <div className="grid-2">
          {list.data.map((icp, i) => (
            <Card
              key={icp.id}
              interactive
              className="animate-in"
              style={{ animationDelay: `${i * 40}ms`, outline: selected === icp.id ? "2px solid var(--primary)" : undefined }}
              onClick={() => setSelected(icp.id)}
              title={<span className="row" style={{ gap: 8 }}>{icp.name} <Badge tone={icp.offerType === "Produit" ? "info" : "accent"}>{icp.offerType}</Badge></span>}
              actions={
                isManager && (
                  <span onClick={(e) => e.stopPropagation()} className="row" style={{ gap: 2 }}>
                    <IconButton size="sm" label="Modifier" icon={<Pencil />} onClick={() => setForm({ icp })} />
                    <IconButton
                      size="sm"
                      label="Supprimer"
                      icon={<Trash2 />}
                      onClick={async () => (await confirm({ title: `Supprimer le profil « ${icp.name} » ?`, message: "Les scores seront recalculés sans ce profil.", confirmLabel: "Supprimer", danger: true })) && del.mutate({ id: icp.id })}
                    />
                  </span>
                )
              }
            >
              <div className="stack-sm small">
                <div className="crm-tags">{icp.sectors.length ? icp.sectors.map((s) => <Badge key={s}>{s}</Badge>) : <span className="muted">Tous secteurs</span>}</div>
                <div>Effectif : <b>{num(icp.minEmployees)} à {num(icp.maxEmployees)}</b> salariés · Budget minimum : <b>{moneyShort(icp.minBudget)}</b></div>
                {icp.keywords.length > 0 && <div className="muted">Mots-clés : {icp.keywords.join(", ")}</div>}
                {icp.cities.length > 0 && <div className="muted">Villes : {icp.cities.join(", ")}</div>}
                <div className="crm-dist" title="Pondérations de l'adéquation">
                  {(["sector", "size", "budget", "needs"] as const).map((k, j) => (
                    <span key={k} style={{ width: `${icp.weights[k]}%`, background: `var(--chart-${j + 1})` }} />
                  ))}
                </div>
                <span className="xs muted">Secteur {icp.weights.sector} % · Taille {icp.weights.size} % · Budget {icp.weights.budget} % · Besoins {icp.weights.needs} %</span>
              </div>
            </Card>
          ))}
        </div>
      )}
      {current && <IcpMatches icp={current} />}
      {form && <IcpForm icp={form.icp} onClose={() => setForm(null)} />}
    </div>
  );
}

function IcpMatches({ icp }: { icp: Icp }) {
  const navigate = useNavigate();
  const q = useApi<Match[]>(`/icp-profiles/${icp.id}/matches`, { limit: 50 });
  const cols: Column<Match>[] = [
    {
      key: "name",
      header: "Compte",
      sortValue: (m) => m.name,
      render: (m) => (
        <div>
          <div className="cell-main">{m.name}</div>
          <div className="cell-sub">{m.keywordHits.length ? `Mots-clés : ${m.keywordHits.join(", ")}` : "Aucun mot-clé trouvé"}</div>
        </div>
      ),
    },
    { key: "kind", header: "Type", hideBelow: 700, render: (m) => <Badge tone={m.kind === "client" ? "success" : "outline"}>{m.kind === "client" ? "Client" : "Prospect"}</Badge> },
    { key: "total", header: "Adéquation", sortValue: (m) => m.total, render: (m) => <ScoreRing value={m.total} /> },
    ...(["sector", "size", "budget", "needs"] as const).map(
      (k): Column<Match> => ({
        key: k,
        header: { sector: "Secteur", size: "Taille", budget: "Budget", needs: "Besoins" }[k],
        hideBelow: 900,
        align: "right",
        sortValue: (m) => m[k],
        render: (m) => <span className={cx("num small", m[k] >= 100 ? "text-success" : m[k] < 50 && "muted")}>{m[k]}</span>,
      }),
    ),
  ];
  return (
    <Card flush title={`Meilleures correspondances : ${icp.name}`} subtitle="Les 50 comptes les plus proches du profil (sur 100), avec le détail par critère.">
      <div style={{ marginTop: 12 }}>
        <DataTable
          columns={cols}
          rows={q.data}
          rowKey={(m) => m.accountId}
          loading={q.isLoading}
          error={q.error}
          compact
          initialSort={{ key: "total", dir: "desc" }}
          onRowClick={(m) => navigate(`/${m.kind === "client" ? "clients" : "prospects"}/${m.accountId}`)}
        />
      </div>
    </Card>
  );
}

function IcpForm({ icp, onClose }: { icp: Icp | null; onClose: () => void }) {
  const [sectors, setSectors] = useState<string[]>(icp?.sectors ?? []);
  const [weights, setWeights] = useState(icp?.weights ?? { sector: 35, size: 20, budget: 25, needs: 20 });
  const wsum = Object.values(weights).reduce((a, b) => a + b, 0);
  const inv = ["/icp-profiles", "/accounts"];
  const opts = { invalidate: inv, success: icp ? "Profil mis à jour : les scores sont recalculés." : "Profil créé : les scores sont recalculés.", silentError: true, onSuccess: onClose };
  const create = useApiMutation<Icp, Record<string, unknown>>("post", "/icp-profiles", opts);
  const update = useApiMutation<Icp, Record<string, unknown>>("put", `/icp-profiles/${icp?.id}`, opts);
  const m = icp ? update : create;
  const err = m.error as ApiError | null;
  const list = (v: FormDataEntryValue | null) => String(v ?? "").split(",").map((s) => s.trim()).filter(Boolean);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (wsum !== 100) return;
    const f = new FormData(e.currentTarget);
    m.mutate({
      name: String(f.get("name") ?? "").trim(),
      offerType: f.get("offerType"),
      sectors,
      minEmployees: Number(f.get("minEmployees") || 0),
      maxEmployees: Number(f.get("maxEmployees") || 1),
      minBudget: Number(f.get("minBudget") || 0),
      keywords: list(f.get("keywords")),
      cities: list(f.get("cities")),
      weights,
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={icp ? "Modifier le profil idéal" : "Nouveau profil idéal"}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" type="submit" form="crm-icp-form" loading={m.isPending} disabled={wsum !== 100}>
            Enregistrer
          </Button>
        </>
      }
    >
      <form id="crm-icp-form" className="stack" onSubmit={submit} noValidate>
        <FormError error={err} />
        <div className="form-grid">
          <Input name="name" label="Nom du profil" required defaultValue={icp?.name ?? ""} error={err?.fieldError("name")} />
          <Select name="offerType" label="Type d'offre" options={[...OFFER_TYPES]} defaultValue={icp?.offerType ?? "Produit"} />
          <Input name="minEmployees" label="Effectif minimum" type="number" min={0} defaultValue={icp?.minEmployees ?? 10} />
          <Input name="maxEmployees" label="Effectif maximum" type="number" min={1} defaultValue={icp?.maxEmployees ?? 500} error={err?.fieldError("maxEmployees")} />
          <Input name="minBudget" label="Budget minimum (Ar)" type="number" min={0} step={100000} defaultValue={icp?.minBudget ?? 0} />
          <Input name="cities" label="Villes (facultatif)" hint="Séparées par des virgules" defaultValue={icp?.cities.join(", ") ?? ""} />
          <Input name="keywords" label="Mots-clés de besoin" hint="Ex. licence, réseau, sécurité — séparés par des virgules" defaultValue={icp?.keywords.join(", ") ?? ""} fieldClassName="full" />
        </div>
        <div className="field">
          <span className="field-label">Secteurs visés ({sectors.length || "tous"})</span>
          <div className="row-wrap" style={{ gap: 6 }}>
            {SECTORS.map((s) => (
              <button key={s} type="button" className="chip" aria-pressed={sectors.includes(s)} onClick={() => setSectors((x) => (x.includes(s) ? x.filter((y) => y !== s) : [...x, s]))}>
                {s}
              </button>
            ))}
          </div>
        </div>
        <fieldset className="crm-box stack-sm" style={{ margin: 0 }}>
          <legend className="crm-section-title" style={{ padding: "0 4px" }}>Pondération de l'adéquation</legend>
          {(
            [
              ["sector", "Secteur"],
              ["size", "Taille"],
              ["budget", "Budget"],
              ["needs", "Besoins (mots-clés)"],
            ] as const
          ).map(([k, l]) => (
            <label key={k} className="crm-weight">
              <span className="small">{l}</span>
              <input className="range" type="range" min={0} max={100} value={weights[k]} onChange={(e) => setWeights({ ...weights, [k]: Number(e.target.value) })} aria-label={l} />
              <Input type="number" min={0} max={100} value={weights[k]} onChange={(e) => setWeights({ ...weights, [k]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} aria-label={`${l} (valeur)`} />
            </label>
          ))}
          <span className={cx("small strong", wsum === 100 ? "text-success" : "text-danger")}>Total : {wsum} / 100</span>
        </fieldset>
      </form>
    </Modal>
  );
}

/* ====================================================================== Règles ou ML */
function ComparisonTab() {
  const navigate = useNavigate();
  const [only, setOnly] = useState(false);
  const q = useApi<Comparison[]>("/scoring/comparison", { limit: 200 });
  const data = q.data ?? [];
  const withMl = data.filter((d) => d.ml !== null);
  const rows = only ? withMl.filter((d) => d.disagreement) : withMl;

  const stats = useMemo(() => {
    const n = withMl.length;
    if (!n) return null;
    const agree = withMl.filter((d) => d.rulesTier === d.mlTier).length;
    const mae = withMl.reduce((s, d) => s + Math.abs(d.gap ?? 0), 0) / n;
    const mx = withMl.reduce((s, d) => s + d.rules, 0) / n;
    const my = withMl.reduce((s, d) => s + (d.ml ?? 0), 0) / n;
    let cov = 0, vx = 0, vy = 0;
    for (const d of withMl) {
      cov += (d.rules - mx) * ((d.ml ?? 0) - my);
      vx += (d.rules - mx) ** 2;
      vy += ((d.ml ?? 0) - my) ** 2;
    }
    const r = vx && vy ? cov / Math.sqrt(vx * vy) : 0;
    const tiers = ["chaud", "tiède", "froid"];
    const matrix = tiers.map((rt) => tiers.map((mt) => withMl.filter((d) => d.rulesTier === rt && d.mlTier === mt).length));
    return { n, agree: agree / n, mae, r, matrix, tiers, disagreements: withMl.filter((d) => d.disagreement).length };
  }, [withMl]);

  const points = useMemo(
    () => withMl.map((d) => ({ x: d.rules, y: d.ml ?? 0, group: d.disagreement ? "Désaccord" : "Accord", label: `${d.name} — règles ${d.rules}, ML ${d.ml}`, id: d.accountId })),
    [withMl],
  );

  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonRows rows={8} cols={4} />;
  if (!stats)
    return (
      <EmptyState icon={<Brain />} title="Aucun modèle ML actif" action={<Link to="/labo" className="btn btn-primary btn-sm">Ouvrir le laboratoire</Link>}>
        Entraînez un modèle sur l'historique des conversions pour comparer ses scores au barème par règles.
      </EmptyState>
    );

  const cols: Column<Comparison>[] = [
    { key: "name", header: "Prospect", sortValue: (d) => d.name, render: (d) => <span className="cell-main">{d.name}</span> },
    { key: "rules", header: "Règles", sortValue: (d) => d.rules, render: (d) => <span className="row" style={{ gap: 6 }}><span className="num">{d.rules}</span><TierBadge tier={d.rulesTier} /></span> },
    { key: "ml", header: "ML", sortValue: (d) => d.ml, render: (d) => <span className="row" style={{ gap: 6 }}><span className="num">{d.ml}</span><TierBadge tier={d.mlTier} /></span> },
    {
      key: "gap",
      header: "Écart",
      align: "right",
      sortValue: (d) => Math.abs(d.gap ?? 0),
      render: (d) => <span className={cx("num", Math.abs(d.gap ?? 0) >= 20 && "text-danger strong")}>{(d.gap ?? 0) > 0 ? "+" : ""}{d.gap}</span>,
    },
  ];

  return (
    <div className="stack">
      <div className="grid-4">
        <Stat label="Prospects comparés" icon={<GaugeIcon />} value={num(stats.n)} />
        <Stat label="Même palier" value={pct(stats.agree, 0, true)} foot="chaud / tiède / froid identiques" />
        <Stat label="Écart moyen" value={`${num(stats.mae, 1)} pts`} />
        <Stat label="Corrélation" value={num(stats.r, 2)} foot={stats.r >= 0.7 ? "méthodes cohérentes" : stats.r >= 0.4 ? "cohérence moyenne" : "méthodes divergentes"} />
      </div>
      <div className="grid-3">
        <Card className="span-2" title="Score par règles et score ML" subtitle="Chaque point est un prospect ; cliquez pour ouvrir la fiche. Sur la diagonale, les deux méthodes s'accordent.">
          <ScatterPlot points={points} height={320} xLabel="Score par règles" yLabel="Score ML" groupLabel={(g) => String(g)} onPointClick={(p) => p.id && navigate(`/prospects/${p.id}`)} />
        </Card>
        <Card title="Paliers croisés" subtitle="Lignes : règles · colonnes : ML">
          <table className="table table-compact">
            <thead>
              <tr>
                <th />
                {stats.tiers.map((t) => <th key={t} className="center">{t}</th>)}
              </tr>
            </thead>
            <tbody>
              {stats.tiers.map((rt, i) => (
                <tr key={rt}>
                  <th style={{ textAlign: "left" }}>{rt}</th>
                  {stats.matrix[i]!.map((n, j) => (
                    <td key={j} className="center num" style={{ background: i === j ? "var(--success-soft)" : n ? "var(--warning-soft)" : undefined, fontWeight: i === j ? 600 : 400 }}>
                      {n}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted xs" style={{ marginTop: 10 }}>
            Un désaccord est signalé quand les paliers diffèrent ou que l'écart atteint 20 points ({stats.disagreements} cas). Ce sont les fiches à relire en priorité.
          </p>
        </Card>
      </div>
      <Card flush title="Détail par prospect" actions={<Checkbox label="Désaccords seulement" checked={only} onChange={(e) => setOnly(e.target.checked)} />}>
        <div style={{ marginTop: 12 }}>
          <DataTable columns={cols} rows={rows} rowKey={(d) => d.accountId} compact initialSort={{ key: "gap", dir: "desc" }} onRowClick={(d) => navigate(`/prospects/${d.accountId}`)} />
        </div>
      </Card>
    </div>
  );
}

/* ====================================================================== Simulateur « et si » */
type SimFields = { sector: string; offerType: string; employees: string; estimatedBudget: string; engagement: number; needIntensity: number; urgency: number };

function SimulatorTab() {
  const [acc, setAcc] = useState<{ id: string; name: string } | null>(null);
  const base = useApi<Account>(acc ? `/accounts/${acc.id}` : null);
  const [f, setF] = useState<SimFields>({ sector: "", offerType: "Produit", employees: "", estimatedBudget: "", engagement: 50, needIntensity: 50, urgency: 30 });
  const [before, setBefore] = useState<SimResult | null>(null);
  const [view, setView] = useState<"rules" | "ml">("rules");

  useEffect(() => {
    const a = base.data;
    if (!a || a.id !== acc?.id) return;
    setF({
      sector: a.sector ?? "",
      offerType: a.offerType ?? "Produit",
      employees: a.employees != null ? String(a.employees) : "",
      estimatedBudget: a.estimatedBudget != null ? String(a.estimatedBudget) : "",
      engagement: a.engagement,
      needIntensity: a.needIntensity,
      urgency: a.urgency,
    });
    api.post<SimResult>("/scoring/simulate", { accountId: a.id, changes: {} }).then(setBefore).catch(() => setBefore(null));
  }, [base.data, acc?.id]);

  const sim = useApiMutation<SimResult, { accountId: string | null; changes: Record<string, unknown> }>("post", "/scoring/simulate", { silentError: true });
  const run = () => {
    const changes: Record<string, unknown> = {
      sector: f.sector || null,
      offerType: f.offerType || null,
      employees: f.employees ? Number(f.employees) : null,
      estimatedBudget: f.estimatedBudget ? Number(f.estimatedBudget) : null,
      engagement: f.engagement,
      needIntensity: f.needIntensity,
      urgency: f.urgency,
    };
    sim.mutate({ accountId: acc?.id ?? null, changes });
  };
  const res = sim.data;
  const shown = view === "ml" && res?.ml ? res.ml : res?.rules;
  const ref = view === "ml" ? before?.ml : before?.rules;

  return (
    <div className="grid-3">
      <Card title="Hypothèses" subtitle="Partez d'un prospect existant ou d'un profil fictif, modifiez les critères et observez le score. Rien n'est enregistré.">
        <div className="stack">
          <AccountPicker value={acc} onChange={(v) => { setAcc(v); setBefore(null); sim.reset(); }} label="Prospect de départ (facultatif)" kind="prospect" />
          <Select label="Secteur" value={f.sector} onChange={(e) => setF({ ...f, sector: e.target.value })} options={SECTORS} placeholder="Non renseigné" />
          <Select label="Type d'offre" value={f.offerType} onChange={(e) => setF({ ...f, offerType: e.target.value })} options={[...OFFER_TYPES]} />
          <div className="form-grid">
            <Input label="Effectif" type="number" min={0} value={f.employees} onChange={(e) => setF({ ...f, employees: e.target.value })} />
            <Input label="Budget (Ar)" type="number" min={0} step={1000000} value={f.estimatedBudget} onChange={(e) => setF({ ...f, estimatedBudget: e.target.value })} hint={f.estimatedBudget ? money(Number(f.estimatedBudget)) : undefined} />
          </div>
          {(
            [
              ["engagement", "Engagement"],
              ["needIntensity", "Intensité du besoin"],
              ["urgency", "Urgence"],
            ] as const
          ).map(([k, l]) => (
            <label key={k} className="crm-weight" style={{ gridTemplateColumns: "minmax(110px,1fr) 2fr 40px" }}>
              <span className="small">{l}</span>
              <input className="range" type="range" min={0} max={100} step={5} value={f[k]} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} aria-label={l} />
              <span className="num strong" style={{ textAlign: "right" }}>{f[k]}</span>
            </label>
          ))}
          <Button variant="primary" icon={<Calculator />} onClick={run} loading={sim.isPending}>
            Calculer le score
          </Button>
          <FormError error={sim.error as ApiError | null} />
        </div>
      </Card>
      <Card
        className="span-2"
        title="Résultat"
        subtitle={acc ? `Comparé au score actuel de ${acc.name}.` : "Profil fictif : seul le score par règles est disponible."}
        actions={
          res?.ml ? (
            <Segmented label="Méthode" value={view} onChange={setView} options={[{ value: "rules", label: "Règles" }, { value: "ml", label: "Modèle ML" }]} />
          ) : undefined
        }
      >
        {!shown ? (
          <EmptyState icon={<Calculator />} title="Aucun calcul pour l'instant">Réglez les hypothèses puis cliquez sur « Calculer le score ».</EmptyState>
        ) : (
          <div className="stack">
            {ref && (
              <div className="row-wrap small">
                Score actuel : <b className="num">{ref.value}</b> <TierBadge tier={ref.tier} /> → simulé : <b className="num">{shown.value}</b> <TierBadge tier={shown.tier} />
                <Badge tone={shown.value > ref.value ? "success" : shown.value < ref.value ? "danger" : "outline"}>
                  {shown.value - ref.value > 0 ? "+" : ""}{shown.value - ref.value} pts
                </Badge>
              </div>
            )}
            <ScoreExplanation s={shown} />
          </div>
        )}
      </Card>
    </div>
  );
}
