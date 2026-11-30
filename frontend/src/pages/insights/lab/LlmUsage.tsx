import { useMemo, useState } from "react";
import { Coins, Cpu, Gauge, ServerCrash, Zap } from "lucide-react";
import { useApi } from "../../../api/hooks";
import { LineChart, type LineSeries } from "../../../components/charts";
import { Callout, Card, DataTable, EmptyState, ErrorState, Segmented, Skeleton, Stat, type Column } from "../../../components/ui";
import { num } from "../../../lib/format";
import { fmtInt, MethodLine } from "../common";
import type { LlmUsage } from "./types";

const PERIODS = [
  { value: "7", label: "7 jours" },
  { value: "30", label: "30 jours" },
  { value: "90", label: "90 jours" },
] as const;

const TASK_LABELS: Record<string, string> = {
  copilot_route: "Copilote : choix de l'outil",
  copilot_answer: "Copilote : rédaction de la réponse",
  message_generation: "Rédaction de messages",
  integration_test: "Test d'intégration",
};

const usd = (v: number) => `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(v)} $`;

export function LlmUsageTab() {
  const [days, setDays] = useState<(typeof PERIODS)[number]["value"]>("30");
  const q = useApi<LlmUsage>("/lab/llm-usage", { days: Number(days) });
  const d = q.data;
  type Task = LlmUsage["tasks"][number];
  const daily = useMemo<LineSeries[]>(() => [{ key: "calls", label: "Appels", values: (d?.daily ?? []).map((x) => ({ x: x.day, y: x.calls })), area: true }], [d]);
  const tokens = d?.tasks.reduce((s, t) => s + t.tokensIn + t.tokensOut, 0) ?? 0;
  const fallbacks = d?.tasks.reduce((s, t) => s + t.fallback, 0) ?? 0;
  const lat = d?.tasks.filter((t) => t.avgLatencyMs != null) ?? [];
  const avgLat = lat.length ? lat.reduce((s, t) => s + (t.avgLatencyMs ?? 0) * t.calls, 0) / Math.max(1, lat.reduce((s, t) => s + t.calls, 0)) : null;

  const cols: Column<Task>[] = [
    { key: "task", header: "Tâche", render: (t) => <span className="cell-main">{TASK_LABELS[t.task] ?? t.task}</span>, sortValue: (t) => t.task },
    { key: "calls", header: "Appels", align: "right", sortValue: (t) => t.calls, render: (t) => num(t.calls) },
    { key: "errors", header: "Erreurs", align: "right", sortValue: (t) => t.errors, render: (t) => num(t.errors) },
    { key: "fallback", header: "Replis", align: "right", hideBelow: 700, sortValue: (t) => t.fallback, render: (t) => num(t.fallback) },
    { key: "cached", header: "Cache", align: "right", hideBelow: 900, sortValue: (t) => t.cached, render: (t) => num(t.cached) },
    { key: "tokens", header: "Jetons (entrée / sortie)", align: "right", hideBelow: 800, sortValue: (t) => t.tokensIn + t.tokensOut, render: (t) => `${num(t.tokensIn)} / ${num(t.tokensOut)}` },
    { key: "lat", header: "Latence moy.", align: "right", hideBelow: 1000, sortValue: (t) => t.avgLatencyMs ?? 0, render: (t) => (t.avgLatencyMs == null ? "—" : `${num(t.avgLatencyMs)} ms`) },
    { key: "cost", header: "Coût indicatif", align: "right", sortValue: (t) => t.cost, render: (t) => usd(t.cost) },
  ];

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="spread" style={{ flexWrap: "wrap", gap: 10 }}>
        <p className="muted small" style={{ margin: 0 }}>Appels au modèle de langage (Gemini ou fournisseur de secours), regroupés par tâche.</p>
        <Segmented label="Période" options={[...PERIODS]} value={days} onChange={setDays} />
      </div>
      {q.error && !d && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {!d && !q.error && <Skeleton height={300} />}
      {d && (
        <>
          {!d.providerConfigured && (
            <Callout tone="warning" title="Aucun fournisseur d'IA générative configuré">
              Les fonctions d'IA utilisent leurs replis locaux documentés : gabarits pour la rédaction, mots-clés pour le copilote et le classement des
              réponses, règles pour la notation. Aucun appel externe n'est donc comptabilisé.
            </Callout>
          )}
          <div className="grid-4">
            <Stat label="Appels" icon={<Cpu />} value={num(d.totals.calls)} foot={`${num(d.totals.errors)} en erreur`} />
            <Stat label="Jetons consommés" icon={<Zap />} value={num(tokens)} foot="entrée + sortie" />
            <Stat label="Replis utilisés" icon={<ServerCrash />} value={num(fallbacks)} foot="fournisseur de secours" />
            <Stat label="Coût indicatif" icon={<Coins />} value={usd(d.totals.costEstimate)} foot={avgLat != null ? `latence moyenne ${num(avgLat)} ms` : "sur la période"} />
          </div>
          <Card title="Appels par jour">
            {d.daily.length > 1 ? (
              <LineChart series={daily} yFormat={fmtInt} height={220} ariaLabel="Appels par jour" />
            ) : (
              <EmptyState icon={<Gauge />} title="Pas d'appel sur la période">
                Le graphique apparaîtra dès que des fonctions d'IA générative seront utilisées.
              </EmptyState>
            )}
          </Card>
          <Card flush title="Détail par tâche">
            <div style={{ marginTop: 12 }}>
              <DataTable
                columns={cols}
                rows={d.tasks}
                rowKey={(t) => t.task}
                empty={<EmptyState title="Aucun appel enregistré">Aucune tâche n'a sollicité le modèle de langage sur cette période.</EmptyState>}
              />
            </div>
          </Card>
          <MethodLine>{d.note}</MethodLine>
        </>
      )}
    </div>
  );
}
