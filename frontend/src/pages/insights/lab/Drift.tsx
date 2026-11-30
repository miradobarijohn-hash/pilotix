import { useMemo, useState } from "react";
import { Activity, RefreshCw } from "lucide-react";
import { useApi, useInvalidate } from "../../../api/hooks";
import { api } from "../../../api/client";
import { useAuth } from "../../../auth/AuthProvider";
import { LineChart, type LineSeries } from "../../../components/charts";
import { Badge, Button, Callout, Card, EmptyState, ErrorState, Skeleton, Stat, toast } from "../../../components/ui";
import { dateTime, num, relative } from "../../../lib/format";
import { dec, featureLabel, fmtDec2, MethodLine, SyntheticBanner } from "../common";
import type { Drift } from "./types";

const WARN = 0.1;
const ALERT = 0.2;
/** Échelle visuelle des barres : au-delà, la barre est pleine (la valeur exacte reste affichée). */
const SCALE_MAX = 1;

function psiLevel(v: number): { tone: "success" | "warning" | "danger"; label: string; color: string } {
  if (v >= ALERT) return { tone: "danger", label: "Dérive forte", color: "var(--danger)" };
  if (v >= WARN) return { tone: "warning", label: "À surveiller", color: "var(--warning)" };
  return { tone: "success", label: "Stable", color: "var(--success)" };
}

export function DriftTab() {
  const { canWrite } = useAuth();
  const invalidate = useInvalidate();
  const q = useApi<{ active: string | null; drift: Drift | null }>("/lab/drift");
  const [refreshing, setRefreshing] = useState(false);
  const d = q.data?.drift ?? null;

  const refresh = async () => {
    setRefreshing(true);
    try {
      await api.get("/lab/drift", { refresh: true });
      invalidate(["/lab/drift", "/lab/models"]);
      toast.success("Dérive recalculée sur les scores des 30 derniers jours.");
    } catch (e) {
      toast.error("Calcul impossible", (e as Error).message);
    } finally {
      setRefreshing(false);
    }
  };

  const rows = useMemo(() => Object.entries(d?.psi ?? {}).sort((a, b) => b[1] - a[1]), [d]);
  const history = useMemo<LineSeries[]>(() => {
    const h = d?.history ?? [];
    return [
      { key: "psi", label: "PSI maximal", values: h.map((e) => ({ x: e.checkedAt.slice(0, 10), y: e.maxPsi })) },
      { key: "auc", label: "AUC récente", values: h.map((e) => ({ x: e.checkedAt.slice(0, 10), y: e.aucRecent })) },
    ];
  }, [d]);

  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton height={360} />;
  if (!q.data.active)
    return (
      <EmptyState icon={<Activity />} title="Aucun modèle actif">
        La dérive se mesure sur le modèle de scoring actif.
      </EmptyState>
    );

  const refreshBtn = canWrite && (
    <Button size="sm" icon={<RefreshCw size={15} />} loading={refreshing} onClick={refresh}>
      Recalculer
    </Button>
  );

  if (!d)
    return (
      <EmptyState icon={<Activity />} title="Dérive pas encore mesurée" action={refreshBtn || undefined}>
        La mesure compare la distribution de chaque variable entre l'entraînement et les prospects notés ces 30 derniers jours.
        {!canWrite && " Elle est lancée par un utilisateur de l'équipe commerciale."}
      </EmptyState>
    );

  const drifted = rows.filter(([, v]) => v >= ALERT).length;
  const aucDrop = d.aucRecent != null && d.aucTraining != null ? d.aucRecent - d.aucTraining : null;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <SyntheticBanner compact />
      {d.alert ? (
        <Callout tone="danger" title="Alerte de dérive">
          {d.rule} {drifted} variable{drifted > 1 ? "s dépassent" : " dépasse"} 0,2. Sur des données de démonstration, l'écart vient surtout du fait que
          les prospects de la base ne suivent pas la même loi que le jeu synthétique d'entraînement : réentraîner sur des issues réelles est la réponse
          normale.
        </Callout>
      ) : (
        <Callout tone="success" title="Pas de dérive significative">
          {d.rule}
        </Callout>
      )}
      <div className="grid-4">
        <Stat label="Variables en dérive forte" icon={<Activity />} value={`${drifted} / ${rows.length}`} foot="PSI ≥ 0,2" />
        <Stat label="AUC à l'entraînement" value={dec(d.aucTraining)} foot={`modèle ${q.data.active}`} />
        <Stat
          label="AUC sur les issues récentes"
          value={dec(d.aucRecent)}
          foot={aucDrop != null ? `${aucDrop >= 0 ? "+" : ""}${dec(aucDrop)} (alerte si < −0,05)` : "pas assez d'issues récentes"}
        />
        <Stat label="Scores comparés" value={num(d.samples)} foot={`mesuré ${relative(d.checkedAt)}`} />
      </div>
      <Card
        title="Indice de stabilité (PSI) par variable"
        subtitle="Repères : moins de 0,1 stable · 0,1 à 0,2 à surveiller · plus de 0,2 dérive forte."
        actions={refreshBtn || undefined}
      >
        {d.note && <Callout tone="info">{d.note}</Callout>}
        <div className="stack-sm" style={{ gap: 2 }}>
          {rows.map(([f, v]) => {
            const lvl = psiLevel(v);
            return (
              <div key={f} className="psi-row" title={`${featureLabel(f)} : PSI ${dec(v, 3)}`}>
                <span className="truncate">{featureLabel(f)}</span>
                <div className="psi-track">
                  <span style={{ width: `${Math.min(100, (v / SCALE_MAX) * 100)}%`, background: lvl.color }} />
                  <i className="psi-mark" style={{ left: `${(WARN / SCALE_MAX) * 100}%` }} />
                  <i className="psi-mark" style={{ left: `${(ALERT / SCALE_MAX) * 100}%` }} />
                </div>
                <b className="num right">{dec(v, 2)}</b>
                <Badge tone={lvl.tone} dot>
                  {lvl.label}
                </Badge>
              </div>
            );
          })}
        </div>
        <MethodLine>
          PSI = Σ (part actuelle − part d'entraînement) × ln(part actuelle / part d'entraînement), sur les tranches de la distribution d'entraînement.
          Barres plafonnées à 1 ; la valeur exacte est affichée. Dernière mesure : {dateTime(d.checkedAt)}.
        </MethodLine>
      </Card>
      {d.history.length > 1 && (
        <Card title="Historique des contrôles" subtitle="PSI maximal et AUC récente à chaque contrôle (52 derniers).">
          <LineChart series={history} yFormat={fmtDec2} height={240} ariaLabel="Historique de la dérive" />
        </Card>
      )}
    </div>
  );
}
