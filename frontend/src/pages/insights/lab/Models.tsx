import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, GitCompareArrows, Play, X } from "lucide-react";
import { useApi, useApiMutation, useInvalidate } from "../../../api/hooks";
import { useAuth } from "../../../auth/AuthProvider";
import { LineChart, type LineSeries } from "../../../components/charts";
import {
  Badge,
  Button,
  Callout,
  Card,
  Checkbox,
  DataTable,
  EmptyState,
  ErrorState,
  Modal,
  Progress,
  Skeleton,
  StatusBadge,
  type Column,
} from "../../../components/ui";
import { dateTime, num } from "../../../lib/format";
import { dec, fmtRatioAxis, MethodLine, SyntheticBanner, useJob, type Job } from "../common";
import { useModels } from "./Overview";
import { BASELINE_LABELS, type CompareRes, type ModelSummary, type XY } from "./types";

const MAX_COMPARE = 4;

export function ModelsList() {
  const navigate = useNavigate();
  const { isManager } = useAuth();
  const q = useModels();
  const [selected, setSelected] = useState<string[]>([]);
  const [comparing, setComparing] = useState<string[] | null>(null);
  const [trainOpen, setTrainOpen] = useState(false);

  // Préselection : le modèle actif et le plus récent des autres, pour une comparaison en un clic.
  useEffect(() => {
    if (!q.data || selected.length) return;
    const act = q.data.models.find((m) => m.isActive);
    const other = q.data.models.find((m) => !m.isActive);
    setSelected([act?.id, other?.id].filter(Boolean) as string[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data]);

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= MAX_COMPARE ? s : [...s, id]));

  const cols: Column<ModelSummary>[] = [
    {
      key: "sel",
      header: "",
      width: 36,
      render: (m) => (
        <span onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            aria-label={`Comparer ${m.name}`}
            checked={selected.includes(m.id)}
            disabled={!selected.includes(m.id) && selected.length >= MAX_COMPARE}
            onChange={() => toggle(m.id)}
            style={{ accentColor: "var(--primary)", width: 16, height: 16 }}
          />
        </span>
      ),
    },
    {
      key: "name",
      header: "Modèle",
      sortValue: (m) => m.name,
      render: (m) => (
        <div>
          <div className="cell-main row" style={{ gap: 6 }}>
            <span className="mono small">{m.name}</span>
            {m.isActive && <Badge tone="success" icon={<CheckCircle2 size={12} />}>Actif</Badge>}
          </div>
          <div className="cell-sub">{m.type}</div>
        </div>
      ),
    },
    { key: "trainedAt", header: "Entraîné le", hideBelow: 1000, className: "nowrap", sortValue: (m) => m.trainedAt, render: (m) => dateTime(m.trainedAt) },
    { key: "auc", header: "AUC", align: "right", sortValue: (m) => m.metrics.auc, render: (m) => dec(m.metrics.auc) },
    { key: "prAuc", header: "AUC P-R", align: "right", hideBelow: 700, sortValue: (m) => m.metrics.prAuc, render: (m) => dec(m.metrics.prAuc) },
    { key: "brier", header: "Brier", align: "right", hideBelow: 800, sortValue: (m) => -m.metrics.brierScore, render: (m) => dec(m.metrics.brierScore) },
    { key: "cv", header: "Valid. croisée", align: "right", hideBelow: 900, sortValue: (m) => m.cv.mean, render: (m) => `${dec(m.cv.mean)} ± ${dec(m.cv.std)}` },
    { key: "f1", header: "F1", align: "right", hideBelow: 1100, sortValue: (m) => m.metrics.f1, render: (m) => dec(m.metrics.f1) },
    {
      key: "drift",
      header: "Dérive",
      hideBelow: 1200,
      render: (m) => (m.drift ? <StatusBadge status={m.drift.alert ? "alerte" : "stable"} tone={m.drift.alert ? "danger" : "success"} /> : <span className="faint">—</span>),
    },
  ];

  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const rules = q.data?.rulesReference;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <SyntheticBanner compact />
      <TrainingStatus />
      <Card
        flush
        title="Versions de modèles"
        subtitle={`${q.data?.models.length ?? "…"} modèles entraînés. Cochez de 2 à ${MAX_COMPARE} modèles pour les comparer ; cliquez sur une ligne pour le détail.`}
        actions={
          <>
            <Button
              size="sm"
              variant="soft"
              icon={<GitCompareArrows size={15} />}
              disabled={selected.length < 2}
              onClick={() => setComparing([...selected])}
            >
              Comparer ({selected.length})
            </Button>
            {isManager && (
              <Button size="sm" variant="primary" icon={<Play size={15} />} onClick={() => setTrainOpen(true)}>
                Entraîner
              </Button>
            )}
          </>
        }
      >
        <div style={{ marginTop: 12 }}>
          <DataTable
            columns={cols}
            rows={q.data?.models}
            rowKey={(m) => m.id}
            loading={q.isLoading}
            onRowClick={(m) => navigate(`/labo/modeles/${m.id}`)}
            empty={<EmptyState title="Aucun modèle entraîné">Le scoring utilise pour l'instant le barème de règles.</EmptyState>}
          />
        </div>
        {rules && (
          <div style={{ padding: "12px 18px" }}>
            <MethodLine>
              Référence : <b>{rules.name}</b> ({rules.type}). {rules.note}
            </MethodLine>
          </div>
        )}
      </Card>
      {comparing && comparing.length >= 2 && <CompareView ids={comparing} onClose={() => setComparing(null)} />}
      {isManager && <TrainModal open={trainOpen} onClose={() => setTrainOpen(false)} />}
    </div>
  );
}

/* ---------- Entraînement (Responsable) ---------- */
const JOB_KEY = "pilotix.lab.trainingJob";

function readJobId(): string | null {
  try {
    return sessionStorage.getItem(JOB_KEY);
  } catch {
    return null;
  }
}

function TrainModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [activateBest, setActivateBest] = useState(false);
  const train = useApiMutation<Job, { body: undefined; query: { activateBest: boolean } }>("post", "/lab/train", {
    success: "Entraînement lancé : vous serez notifié à la fin.",
    invalidate: ["/jobs"],
    onSuccess: (job) => {
      try {
        sessionStorage.setItem(JOB_KEY, job.id);
      } catch {
        /* stockage indisponible : le suivi reste visible via /jobs */
      }
      window.dispatchEvent(new Event("pilotix:training"));
      onClose();
    },
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Entraîner de nouveaux modèles"
      subtitle="Régression logistique, forêt aléatoire et gradient boosting sont entraînés puis évalués sur le même protocole."
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" icon={<Play size={15} />} loading={train.isPending} onClick={() => train.mutate({ body: undefined, query: { activateBest } })}>
            Lancer l'entraînement
          </Button>
        </>
      }
    >
      <div className="stack">
        <Callout tone="warning" title="Données synthétiques">
          Tant qu'il n'y a pas assez d'issues réelles (réponses positives), l'entraînement utilise le jeu d'exemple généré. Comptez une à deux minutes ;
          l'application reste utilisable pendant ce temps.
        </Callout>
        <Checkbox
          label="Activer automatiquement le modèle ayant la meilleure AUC"
          checked={activateBest}
          onChange={(e) => setActivateBest(e.target.checked)}
        />
        <p className="muted small" style={{ margin: 0 }}>
          Sans cette option, les nouveaux modèles restent inactifs : vous les comparez puis activez celui qui convient. L'activation recalcule les
          scores de tous les prospects.
        </p>
      </div>
    </Modal>
  );
}

/** Suivi de l'entraînement en cours (récupéré aussi après un rechargement via /jobs). */
function TrainingStatus() {
  const invalidate = useInvalidate();
  const [jobId, setJobId] = useState<string | null>(readJobId);
  const jobs = useApi<Job[]>(jobId ? null : "/jobs");
  useEffect(() => {
    const on = () => setJobId(readJobId());
    window.addEventListener("pilotix:training", on);
    return () => window.removeEventListener("pilotix:training", on);
  }, []);
  useEffect(() => {
    const running = jobs.data?.find((j) => j.kind === "training" && (j.status === "queued" || j.status === "running"));
    if (running) setJobId(running.id);
  }, [jobs.data]);
  const job = useJob(jobId);
  const status = job.data?.status;
  useEffect(() => {
    if (status === "done") invalidate(["/lab"]);
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!jobId || !job.data) return null;
  const dismiss = () => {
    try {
      sessionStorage.removeItem(JOB_KEY);
    } catch {
      /* rien */
    }
    setJobId(null);
  };
  const result = job.data.result as { models?: { name: string; auc: number; active: boolean }[] } | null | undefined;
  if (status === "done")
    return (
      <Callout tone="success" title="Entraînement terminé">
        <div className="row-wrap" style={{ gap: 6, marginTop: 4 }}>
          {result?.models?.map((m) => (
            <Badge key={m.name} tone={m.active ? "success" : "outline"}>
              {m.name} · AUC {dec(m.auc)}
              {m.active ? " · activé" : ""}
            </Badge>
          ))}
          <Button size="sm" variant="ghost" icon={<X size={14} />} onClick={dismiss}>
            Masquer
          </Button>
        </div>
      </Callout>
    );
  if (status === "failed" || status === "error")
    return (
      <Callout tone="danger" title="L'entraînement a échoué">
        {job.data.error ?? "Erreur inconnue."}{" "}
        <Button size="sm" variant="ghost" onClick={dismiss}>
          Masquer
        </Button>
      </Callout>
    );
  return (
    <Callout tone="ai" title="Entraînement en cours…">
      <div style={{ maxWidth: 360, marginTop: 6 }}>
        {job.data.total > 0 ? <Progress value={job.data.progress} max={job.data.total} gradient label="Progression" /> : <div className="skeleton" style={{ height: 8 }} />}
      </div>
      <span className="xs muted">Les modèles apparaîtront dans la liste dès la fin du calcul.</span>
    </Callout>
  );
}

/* ---------- Comparaison ---------- */
type MetricKey = keyof Pick<
  CompareRes["models"][number],
  "auc" | "prAuc" | "brierScore" | "cvMean" | "cvStd" | "precision" | "recall" | "f1" | "accuracy" | "precisionAt20" | "precisionAt50"
>;
const METRICS: { key: MetricKey; label: string; lowerIsBetter?: boolean; hint: string }[] = [
  { key: "auc", label: "AUC ROC", hint: "capacité à classer un positif devant un négatif" },
  { key: "prAuc", label: "AUC précision-rappel", hint: "plus parlante quand les positifs sont rares" },
  { key: "brierScore", label: "Score de Brier", lowerIsBetter: true, hint: "erreur des probabilités (plus bas = mieux)" },
  { key: "cvMean", label: "Validation croisée (moyenne)", hint: "AUC moyenne sur 5 plis" },
  { key: "cvStd", label: "Validation croisée (écart-type)", lowerIsBetter: true, hint: "stabilité entre plis" },
  { key: "precision", label: "Précision (top 30 %)", hint: "part des prospects retenus qui répondent" },
  { key: "recall", label: "Rappel (top 30 %)", hint: "part des répondants retrouvés" },
  { key: "f1", label: "F1", hint: "équilibre précision / rappel" },
  { key: "accuracy", label: "Exactitude", hint: "peu informative si les classes sont déséquilibrées" },
  { key: "precisionAt20", label: "Précision top 20", hint: "sur les 20 mieux notés" },
  { key: "precisionAt50", label: "Précision top 50", hint: "sur les 50 mieux notés" },
];

const sortXY = (pts: XY[] | null) => [...(pts ?? [])].sort((a, b) => a.x - b.x || a.y - b.y);

function CompareView({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const q = useApi<CompareRes>("/lab/models/compare", { ids });
  const d = q.data;
  const roc = useMemo<LineSeries[]>(() => (d ? d.models.map((m) => ({ key: m.id, label: m.name, values: sortXY(m.roc) })) : []), [d]);
  const pr = useMemo<LineSeries[]>(() => (d ? d.models.map((m) => ({ key: m.id, label: m.name, values: sortXY(m.pr) })) : []), [d]);

  const best = (key: MetricKey, lower?: boolean) => {
    const vals = (d?.models ?? []).map((m) => m[key]).filter((v): v is number => v != null);
    if (!vals.length) return null;
    return lower ? Math.min(...vals) : Math.max(...vals);
  };

  return (
    <Card
      className="animate-in"
      title="Comparaison des modèles"
      subtitle="Même jeu de test pour tous les modèles ; la meilleure valeur de chaque ligne est mise en évidence."
      actions={<Button size="sm" variant="ghost" icon={<X size={14} />} onClick={onClose}>Fermer</Button>}
    >
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {!d && !q.error && <Skeleton height={300} />}
      {d && (
        <div className="stack" style={{ gap: 18 }}>
          <div className="table-wrap">
            <table className="table table-compact compare-table">
              <thead>
                <tr>
                  <th>Métrique</th>
                  {d.models.map((m) => (
                    <th key={m.id} className="right">
                      <span className="mono">{m.name}</span>
                      <div className="xs muted" style={{ fontWeight: 400 }}>{m.type}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {METRICS.map((mt) => {
                  const b = best(mt.key, mt.lowerIsBetter);
                  return (
                    <tr key={mt.key}>
                      <td>
                        <div className="strong small">{mt.label}</div>
                        <div className="xs muted">{mt.hint}</div>
                      </td>
                      {d.models.map((m) => {
                        const v = m[mt.key];
                        return (
                          <td key={m.id} className={`right num ${v != null && v === b && d.models.length > 1 ? "best" : ""}`}>
                            {dec(v)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {d.baselines && (
            <div className="row-wrap" style={{ gap: 6 }}>
              <span className="small muted">Références sans IA (AUC) :</span>
              {Object.entries(d.baselines).map(([k, v]) => (
                <Badge key={k} tone="outline">
                  {BASELINE_LABELS[k] ?? k} {dec(v)}
                </Badge>
              ))}
            </div>
          )}
          <div className="grid-2">
            <div>
              <h4 className="small strong" style={{ marginBottom: 6 }}>Courbes ROC</h4>
              <LineChart series={roc} reference curve="linear" xDomain={[0, 1]} yDomain={[0, 1]} yFormat={fmtRatioAxis} xFormat={fmtX} xLabel="Taux de faux positifs" yLabel="Taux de vrais positifs" height={280} ariaLabel="Courbes ROC" />
            </div>
            <div>
              <h4 className="small strong" style={{ marginBottom: 6 }}>Courbes précision-rappel</h4>
              <LineChart series={pr} curve="linear" xDomain={[0, 1]} yDomain={[0, 1]} yFormat={fmtRatioAxis} xFormat={fmtX} xLabel="Rappel" yLabel="Précision" height={280} ariaLabel="Courbes précision-rappel" />
            </div>
          </div>
          <MethodLine>
            {num(d.models.length)} modèles comparés. Une AUC proche entre modèles (écart inférieur à l'écart-type de validation croisée) n'est pas une
            différence significative.
          </MethodLine>
        </div>
      )}
    </Card>
  );
}

const fmtX = (v: number | Date | string) => `${Math.round(Number(v) * 100)} %`;
