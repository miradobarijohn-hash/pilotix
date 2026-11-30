import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Download, Power } from "lucide-react";
import { download } from "../../../api/client";
import { useApi, useApiMutation } from "../../../api/hooks";
import { useAuth } from "../../../auth/AuthProvider";
import { BarChart, LineChart, ScatterPlot, type LineSeries, type ScatterPoint } from "../../../components/charts";
import {
  Badge,
  Button,
  Callout,
  Card,
  ErrorState,
  KeyValues,
  Select,
  Skeleton,
  Tabs,
  confirm,
  toast,
  useTabParam,
} from "../../../components/ui";
import { dateTime, num } from "../../../lib/format";
import { ConfusionMatrix, dec, fmtDec2, fmtPctAxis, fmtRatioAxis, featureLabel, Markdown, MethodLine, SyntheticBanner, useDebounced } from "../common";
import { FairnessView } from "./Fairness";
import { BaselineChart } from "./Overview";
import type { ModelDetail, ThresholdView } from "./types";

const fmtX = (v: number | Date | string) => `${Math.round(Number(v) * 100)} %`;
const fmtXPct = (v: number | Date | string) => `${Math.round(Number(v))} %`;

export function ModelDetailView() {
  const { id = "" } = useParams();
  const { isManager } = useAuth();
  const q = useApi<ModelDetail>(`/lab/models/${id}`);
  const [tab, setTab] = useTabParam("performance", "vue");
  const m = q.data;
  const activate = useApiMutation<unknown, { body: { confirm: boolean } }>("post", `/lab/models/${id}/activate`, {
    invalidate: ["/lab", "/accounts", "/scoring", "/dashboard", "/insights", "/actions"],
    success: "Modèle activé : les scores des prospects sont en cours de recalcul.",
  });

  if (q.error && !m) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;

  const onActivate = async () => {
    if (!m) return;
    const ok = await confirm({
      title: `Activer ${m.name} ?`,
      danger: true,
      confirmLabel: "Activer ce modèle",
      message: (
        <>
          Ce modèle remplacera le modèle actif pour le scoring. Tous les prospects seront notés à nouveau : les paliers chaud / tiède / froid et
          l'ordre des prochaines actions peuvent changer. L'opération est tracée dans le journal d'audit et réversible en réactivant l'ancien modèle.
        </>
      ),
    });
    if (ok) activate.mutate({ body: { confirm: true } });
  };

  const tabs = [
    { key: "performance", label: "Performance" },
    { key: "seuil", label: "Seuil de décision" },
    { key: "variables", label: "Variables" },
    { key: "equite", label: "Équité" },
    { key: "fiche", label: "Fiche modèle" },
  ];

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="spread" style={{ flexWrap: "wrap", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <Link to="/labo/modeles" className="small row" style={{ gap: 4, marginBottom: 6 }}>
            <ArrowLeft size={14} /> Tous les modèles
          </Link>
          {m ? (
            <div className="row-wrap" style={{ gap: 8 }}>
              <h2 className="mono" style={{ fontSize: "var(--text-xl)" }}>{m.name}</h2>
              <Badge tone="primary">{m.type}</Badge>
              {m.isActive ? <Badge tone="success" icon={<CheckCircle2 size={12} />}>Modèle actif</Badge> : <Badge tone="outline">Inactif</Badge>}
              {m.synthetic && <Badge tone="warning">Données synthétiques</Badge>}
            </div>
          ) : (
            <Skeleton width={280} height={26} />
          )}
          {m && <div className="muted small" style={{ marginTop: 4 }}>Entraîné le {dateTime(m.trainedAt)} · {num(m.trainRows)} lignes d'entraînement, {num(m.testRows)} de test</div>}
        </div>
        {m && (
          <div className="row-wrap">
            <Button
              size="sm"
              icon={<Download size={15} />}
              onClick={() => download(`/lab/models/${id}/card.md`, `fiche-modele-${m.name}.md`).catch((e) => toast.error("Téléchargement impossible", String(e?.message ?? e)))}
            >
              Fiche modèle
            </Button>
            {isManager && !m.isActive && (
              <Button size="sm" variant="primary" icon={<Power size={15} />} loading={activate.isPending} onClick={onActivate}>
                Activer
              </Button>
            )}
          </div>
        )}
      </div>

      {m?.synthetic && <SyntheticBanner label={m.datasetLabel} compact />}
      <Tabs items={tabs} value={tab} onChange={setTab} />
      {!m && <Skeleton height={320} />}
      {m && tab === "performance" && <PerformanceTab m={m} />}
      {m && tab === "seuil" && <ThresholdTab m={m} />}
      {m && tab === "variables" && <VariablesTab m={m} />}
      {m && tab === "equite" &&
        (m.fairness ? (
          <FairnessView fairness={m.fairness} threshold={0.1} />
        ) : (
          <Callout tone="info">L'équité n'a pas été mesurée pour ce modèle.</Callout>
        ))}
      {m && tab === "fiche" && <CardTab id={id} />}
    </div>
  );
}

/* ---------- Performance ---------- */
function PerformanceTab({ m }: { m: ModelDetail }) {
  const c = m.curves;
  const mt = m.metrics;
  const roc = useMemo<LineSeries[]>(() => [{ key: "roc", label: "ROC", values: [...(c.roc ?? [])].sort((a, b) => a.x - b.x || a.y - b.y), area: true }], [c.roc]);
  const pr = useMemo<LineSeries[]>(() => {
    const pts = [...(c.pr ?? [])].sort((a, b) => a.x - b.x || b.y - a.y);
    const base = mt.positiveRate?.test;
    return [
      { key: "pr", label: "Modèle", values: pts },
      ...(base != null ? [{ key: "base", label: "Hasard (taux de positifs)", dashed: true, values: [{ x: 0, y: base }, { x: 1, y: base }] }] : []),
    ];
  }, [c.pr, mt.positiveRate]);
  const calib = useMemo<LineSeries[]>(
    () => [{ key: "cal", label: "Taux observé", values: (c.calibration ?? []).map((b) => ({ x: b.predicted, y: b.observed })) }],
    [c.calibration],
  );
  const gain = useMemo<LineSeries[]>(
    () => [{ key: "gain", label: "Réponses captées", values: (c.gain ?? []).map((g) => ({ x: g.contacted, y: g.responses })), area: true }],
    [c.gain],
  );
  const at30 = c.gain?.find((g) => g.contacted === 30);
  const cf = c.confusion;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="metric-grid">
        {[
          ["AUC ROC", dec(mt.auc)],
          ["AUC précision-rappel", dec(mt.prAuc)],
          ["Score de Brier", dec(mt.brierScore)],
          ["Validation croisée", `${dec(m.cv.mean)} ± ${dec(m.cv.std)}`],
          ["Précision", dec(mt.precision)],
          ["Rappel", dec(mt.recall)],
          ["F1", dec(mt.f1)],
          ["Exactitude", dec(mt.accuracy)],
        ].map(([k, v]) => (
          <div className="metric" key={k}>
            <span className="xs">{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <MethodLine>
        Précision, rappel et F1 au seuil {dec(mt.threshold)} ({mt.thresholdRule ?? "seuil par défaut"}). Plis de validation croisée :{" "}
        {m.cv.folds.map((f) => dec(f)).join(" · ")}.
      </MethodLine>

      <div className="grid-2">
        <Card title="Courbe ROC" subtitle="Au-dessus de la diagonale = mieux que le hasard.">
          <LineChart series={roc} reference curve="linear" xDomain={[0, 1]} yDomain={[0, 1]} yFormat={fmtRatioAxis} xFormat={fmtX} xLabel="Taux de faux positifs" yLabel="Taux de vrais positifs" height={260} ariaLabel="Courbe ROC" />
        </Card>
        <Card title="Courbe précision-rappel" subtitle="La ligne pointillée correspond à un tri au hasard.">
          <LineChart series={pr} curve="linear" xDomain={[0, 1]} yDomain={[0, 1]} yFormat={fmtRatioAxis} xFormat={fmtX} xLabel="Rappel" yLabel="Précision" height={260} ariaLabel="Courbe précision-rappel" />
        </Card>
        <Card title="Calibration" subtitle="Probabilité prédite contre taux observé, par tranche. Sur la diagonale = probabilités fiables.">
          <LineChart series={calib} reference curve="linear" xDomain={[0, 1]} yDomain={[0, 1]} yFormat={fmtRatioAxis} xFormat={fmtX} xLabel="Probabilité prédite" yLabel="Taux observé" height={260} ariaLabel="Courbe de calibration" />
          <MethodLine>
            Effectifs par tranche : {(c.calibration ?? []).map((b) => b.count).join(" · ")}. Les tranches de moins de 10 prospects sont peu fiables.
          </MethodLine>
        </Card>
        <Card title="Courbe de gain" subtitle="Part des réponses positives captées en contactant d'abord les mieux notés.">
          <LineChart series={gain} reference curve="linear" xDomain={[0, 100]} yDomain={[0, 100]} yFormat={fmtPctAxis} xFormat={fmtXPct} xLabel="Prospects contactés" yLabel="Réponses captées" height={260} ariaLabel="Courbe de gain" />
          {at30 && (
            <MethodLine>
              En contactant les 30 % les mieux notés, on capte {num(at30.responses, 1)} % des réponses positives (30 % au hasard).
            </MethodLine>
          )}
        </Card>
      </div>

      <div className="grid-2">
        <Card title="Matrice de confusion" subtitle={`Jeu de test, seuil ${dec(mt.threshold)}.`}>
          {cf ? (
            <ConfusionMatrix labels={["Répond", "Ne répond pas"]} value={(r, col) => (r === 0 ? (col === 0 ? cf.tp : cf.fn) : col === 0 ? cf.fp : cf.tn)} />
          ) : (
            <p className="muted small">Non disponible.</p>
          )}
        </Card>
        <Card title="Face aux références sans IA" subtitle="AUC du modèle et des méthodes simples sur le même test.">
          {mt.baselines ? <BaselineChart name={m.name} auc={mt.auc} baselines={mt.baselines} /> : <p className="muted small">Non disponible.</p>}
          {c.dataset && (
            <div style={{ marginTop: 12 }}>
              <KeyValues
                items={[
                  ["Découpage", c.dataset.split],
                  ["Classes", Object.entries(c.dataset.classBalance).map(([k, v]) => `${num(v)} ${k}`).join(" · ")],
                ]}
              />
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

/* ---------- Seuil ---------- */
function ThresholdTab({ m }: { m: ModelDetail }) {
  const [t, setT] = useState(Math.round(m.metrics.threshold * 100) / 100);
  const dt = useDebounced(t, 200);
  const q = useApi<ThresholdView>(`/lab/models/${m.id}/threshold`, { value: dt });
  const v = q.data;
  const flagged = v ? v.confusion.tp + v.confusion.fp : 0;
  const total = v ? v.confusion.tp + v.confusion.fp + v.confusion.tn + v.confusion.fn : 0;
  return (
    <div className="grid-3">
      <Card
        className="span-2"
        title="Explorer le seuil de décision"
        subtitle="Au-dessus du seuil, un prospect est considéré « à contacter en priorité ». Déplacez le curseur pour voir l'effet sur le jeu de test."
      >
        <div className="slider-row">
          <span className="xs muted">0</span>
          <input
            className="range"
            type="range"
            min={0.01}
            max={0.99}
            step={0.01}
            value={t}
            onChange={(e) => setT(Number(e.target.value))}
            aria-label="Seuil de décision"
          />
          <span className="xs muted">1</span>
          <b className="num" style={{ minWidth: 48, textAlign: "right" }}>{dec(t, 2)}</b>
        </div>
        <div className="row-wrap" style={{ marginTop: 6 }}>
          <Button size="sm" variant="ghost" onClick={() => setT(Math.round(m.metrics.threshold * 100) / 100)}>
            Revenir au seuil du modèle ({dec(m.metrics.threshold, 2)})
          </Button>
        </div>
        <div className="metric-grid" style={{ marginTop: 14, opacity: q.isFetching ? 0.6 : 1, transition: "opacity 150ms" }}>
          {[
            ["Précision", v?.precision],
            ["Rappel", v?.recall],
            ["F1", v?.f1],
            ["Exactitude", v?.accuracy],
          ].map(([k, val]) => (
            <div className="metric" key={k as string}>
              <span className="xs">{k}</span>
              <b>{dec(val as number | undefined)}</b>
            </div>
          ))}
        </div>
        {v && (
          <p className="small" style={{ marginTop: 14 }}>
            Avec ce seuil, <b>{num(flagged)}</b> prospects sur {num(total)} seraient prioritaires ({num((flagged / Math.max(1, total)) * 100, 0)} %) ;{" "}
            <b>{num(v.confusion.tp)}</b> d'entre eux répondent réellement, et <b>{num(v.confusion.fn)}</b> répondants seraient laissés de côté.
          </p>
        )}
        <MethodLine>
          Un seuil bas augmente le rappel (moins de répondants oubliés) au prix de plus d'appels inutiles ; un seuil haut fait l'inverse. Le choix dépend
          du temps commercial disponible.
        </MethodLine>
      </Card>
      <Card title="Matrice au seuil choisi">
        {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
        {v ? (
          <ConfusionMatrix
            labels={["Répond", "Ne répond pas"]}
            value={(r, c) => (r === 0 ? (c === 0 ? v.confusion.tp : v.confusion.fn) : c === 0 ? v.confusion.fp : v.confusion.tn)}
          />
        ) : (
          !q.error && <Skeleton height={140} />
        )}
      </Card>
    </div>
  );
}

/* ---------- Variables : importance et dépendance ---------- */
type DependenceRes = { feature: string; points: { value: number | string; impact: number }[]; howToRead: string };

function VariablesTab({ m }: { m: ModelDetail }) {
  const importance = useMemo(
    () =>
      [...(m.curves.importance ?? [])]
        .sort((a, b) => b.importance - a.importance)
        .map((i) => ({ label: i.label, values: { importance: i.importance }, onClickId: i.feature })),
    [m.curves.importance],
  );
  const [feature, setFeature] = useState<string>(m.curves.importance?.[0]?.feature ?? m.features[0] ?? "");
  useEffect(() => {
    if (!feature && m.features[0]) setFeature(m.features[0]);
  }, [feature, m.features]);
  const dep = useApi<DependenceRes>(feature ? `/lab/models/${m.id}/dependence` : null, { feature });
  const pts = dep.data?.points ?? [];
  const numeric = pts.length > 0 && typeof pts[0]!.value === "number";
  const scatter = useMemo<ScatterPoint[]>(
    () => (numeric ? pts.map((p) => ({ x: p.value as number, y: p.impact, group: 0, label: `${featureLabel(feature)} : ${p.value}`, size: 3.5 })) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dep.data, numeric],
  );
  const categories = useMemo(() => {
    if (numeric) return [];
    const acc = new Map<string, { sum: number; n: number }>();
    pts.forEach((p) => {
      const k = String(p.value);
      const e = acc.get(k) ?? { sum: 0, n: 0 };
      e.sum += p.impact;
      e.n += 1;
      acc.set(k, e);
    });
    return [...acc.entries()]
      .map(([k, e]) => ({ label: `${k} (${e.n})`, values: { impact: e.sum / e.n } }))
      .sort((a, b) => b.values.impact - a.values.impact);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dep.data, numeric]);
  const onBar = useMemo(() => (d: { onClickId?: string }) => d.onClickId && setFeature(d.onClickId), []);
  const label = (m.curves.importance ?? []).find((i) => i.feature === feature)?.label ?? featureLabel(feature);

  return (
    <div className="grid-2">
      <Card title="Importance des variables" subtitle="Poids moyen de chaque variable dans le score. Cliquez sur une barre pour voir son effet détaillé.">
        {importance.length ? (
          <BarChart data={importance} series={[{ key: "importance", label: "Importance" }]} horizontal showValues valueFormat={fmtDec2} onBarClick={onBar} ariaLabel="Importance des variables" />
        ) : (
          <p className="muted small">Non disponible pour ce modèle.</p>
        )}
        <MethodLine>Importance calculée sur le jeu de test ; une variable importante n'est pas forcément causale.</MethodLine>
      </Card>
      <Card
        title="Effet d'une variable (dépendance)"
        subtitle={dep.data?.howToRead ?? "Effet de la variable sur le score, prospect par prospect."}
        actions={
          <Select
            aria-label="Variable"
            value={feature}
            onChange={(e) => setFeature(e.target.value)}
            options={m.features.map((f) => ({ value: f, label: (m.curves.importance ?? []).find((i) => i.feature === f)?.label ?? featureLabel(f) }))}
            style={{ width: 230, maxWidth: "100%" }}
          />
        }
      >
        {dep.error && <ErrorState error={dep.error} onRetry={() => dep.refetch()} />}
        {dep.isLoading && <Skeleton height={280} />}
        {dep.data && numeric && <ScatterPlot key={feature} points={scatter} height={300} xLabel={label} yLabel="Effet (log-odds)" groupLabel={() => label} />}
        {dep.data && !numeric && categories.length > 0 && (
          <>
            <p className="xs muted">Effet moyen par modalité (log-odds), entre parenthèses le nombre de prospects.</p>
            <CategoryEffects rows={categories} />
          </>
        )}
        {dep.data && pts.length === 0 && <p className="muted small">Pas de points pour cette variable.</p>}
        <MethodLine>{num(pts.length)} prospects du jeu de test. Au-dessus de 0 : la variable augmente le score ; en dessous : elle le diminue.</MethodLine>
      </Card>
    </div>
  );
}

/** Effets moyens par modalité, positifs ou négatifs (barres divergentes). */
function CategoryEffects({ rows }: { rows: { label: string; values: { impact: number } }[] }) {
  const max = Math.max(0.0001, ...rows.map((r) => Math.abs(r.values.impact)));
  return (
    <div className="stack-sm" style={{ gap: 4 }}>
      {rows.map((r) => {
        const v = r.values.impact;
        const w = (Math.abs(v) / max) * 50;
        return (
          <div key={r.label} className="hbar" title={`${r.label} : ${dec(v, 3)}`}>
            <span className="truncate">{r.label}</span>
            <div className="hbar-track" style={{ position: "relative", background: "var(--surface-3)" }}>
              <span style={{ position: "absolute", top: 0, left: v >= 0 ? "50%" : `${50 - w}%`, width: `${w}%`, background: v >= 0 ? "var(--success)" : "var(--danger)" }} />
              <span style={{ position: "absolute", top: 0, left: "50%", width: 1, background: "var(--border-strong)" }} />
            </div>
            <span className="num right" style={{ color: v >= 0 ? "var(--success)" : "var(--danger)" }}>
              {v > 0 ? "+" : ""}
              {dec(v, 3)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- Fiche modèle ---------- */
function CardTab({ id }: { id: string }) {
  const q = useApi<string>(`/lab/models/${id}/card.md`);
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton height={400} />;
  return (
    <Card>
      <Markdown text={q.data} />
    </Card>
  );
}
