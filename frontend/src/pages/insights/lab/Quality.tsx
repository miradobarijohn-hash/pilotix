import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, MailCheck, Tags, UserCheck } from "lucide-react";
import { useApi, useApiMutation } from "../../../api/hooks";
import type { Page } from "../../../api/client";
import { BarChart, DonutChart, ScatterPlot, type ScatterPoint } from "../../../components/charts";
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  Pagination,
  Progress,
  Skeleton,
  Stat,
  StatusBadge,
  type Column,
} from "../../../components/ui";
import { num } from "../../../lib/format";
import { ConfusionMatrix, dec, fmtInt, MethodLine, ratioPct } from "../common";
import type { ClassifierQuality, MessageQuality } from "./types";

/* ================================================================== Classifieur de réponses */
export function ClassifierTab() {
  const q = useApi<ClassifierQuality>("/lab/classifier-quality");
  const d = q.data;
  const labels = useMemo(() => (d ? Object.keys(d.confusion) : []), [d]);
  if (q.error && !d) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!d) return <Skeleton height={360} />;
  const reliable = d.corrections >= 50;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="grid-4">
        <Stat label="Corrections humaines" icon={<UserCheck />} value={num(d.corrections)} foot={reliable ? "échantillon suffisant" : "fiable à partir de 50"} />
        <Stat label="Taux d'accord" value={d.agreementRate == null ? "—" : ratioPct(d.agreementRate, 1)} foot="étiquette IA = étiquette humaine" />
        <Stat label="Kappa de Cohen" value={dec(d.kappa)} foot="accord corrigé du hasard" />
        <Stat label="F1 macro" value={dec(d.macroF1)} foot="moyenne des classes" />
      </div>
      {d.corrections === 0 ? (
        <Card>
          <EmptyState
            icon={<Tags />}
            title="Aucune correction humaine pour l'instant"
            action={
              <Link to="/inbox" className="btn btn-soft">
                Ouvrir les réponses <ArrowRight size={14} />
              </Link>
            }
          >
            Le classifieur range chaque réponse reçue dans l'une des {labels.length} catégories ({labels.join(", ")}). Sa qualité se mesure quand un
            commercial confirme ou corrige l'étiquette depuis la boîte de réception : la matrice et les scores apparaîtront ici.
          </EmptyState>
        </Card>
      ) : (
        <div className="grid-2">
          <Card title="Matrice de confusion" subtitle="Lignes : étiquette corrigée par un humain · colonnes : étiquette proposée par le classifieur.">
            <ConfusionMatrix labels={labels} rowTitle="Humain" colTitle="Classifieur" value={(r, c) => d.confusion[labels[r]!]?.[labels[c]!] ?? 0} />
          </Card>
          <Card title="Qualité par catégorie" flush>
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table className="table table-compact">
                <thead>
                  <tr>
                    <th>Catégorie</th>
                    <th className="right">Précision</th>
                    <th className="right">Rappel</th>
                    <th className="right">F1</th>
                    <th className="right">Effectif</th>
                  </tr>
                </thead>
                <tbody>
                  {labels.map((l) => {
                    const p = d.perClass[l];
                    return (
                      <tr key={l}>
                        <td>{l}</td>
                        <td className="right num">{dec(p?.precision, 2)}</td>
                        <td className="right num">{dec(p?.recall, 2)}</td>
                        <td className="right num strong">{dec(p?.f1, 2)}</td>
                        <td className="right num">{p?.support ?? 0}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
      <MethodLine>{d.note}</MethodLine>
    </div>
  );
}

/* ================================================================== Qualité des messages */
const CRITERIA: Record<string, { label: string; lowerIsBetter?: boolean }> = {
  personalization: { label: "Personnalisation" },
  accuracy: { label: "Exactitude (sources vérifiées)" },
  tone: { label: "Ton" },
  readability: { label: "Lisibilité" },
  length: { label: "Longueur adaptée" },
  spamRisk: { label: "Risque de spam", lowerIsBetter: true },
};
const FLAG_LABELS: Record<string, string> = {
  hallucination: "Affirmation sans source vérifiée",
  "mot spam": "Mot à risque de spam",
};
const HIST_SERIES = [{ key: "count", label: "Messages" }];

type Msg = {
  id: string;
  accountName: string;
  subject: string | null;
  status: string;
  generationMethod: string;
  quality: { globalScore?: number; humanScore?: number; judge?: { score: number } | null };
};

/** Corrélation de rang de Spearman (rangs moyens en cas d'égalité). */
function spearman(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 3) return null;
  const rank = (v: number[]) => {
    const idx = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
    const r = new Array<number>(n);
    for (let i = 0; i < n; ) {
      let j = i;
      while (j + 1 < n && idx[j + 1]![0] === idx[i]![0]) j++;
      for (let k = i; k <= j; k++) r[idx[k]![1]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return r;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const mean = (n + 1) / 2;
  let num_ = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    num_ += (rx[i]! - mean) * (ry[i]! - mean);
    dx += (rx[i]! - mean) ** 2;
    dy += (ry[i]! - mean) ** 2;
  }
  return dx && dy ? num_ / Math.sqrt(dx * dy) : null;
}

const PAGE = 8;

export function MessageQualityTab() {
  const q = useApi<MessageQuality>("/lab/message-quality");
  const msgs = useApi<Page<Msg>>("/messages", { pageSize: 200 });
  const [page, setPage] = useState(1);
  const d = q.data;

  const hist = useMemo(() => (d?.histogram ?? []).map((h) => ({ label: `${h.from}–${h.to}`, values: { count: h.count } })), [d]);
  const outcomes = useMemo(
    () =>
      d
        ? [
            { label: "Envoyés tels quels", value: d.outcomes.sentAsIs },
            { label: "Envoyés après retouche", value: d.outcomes.sentEdited },
            { label: "Rejetés", value: d.outcomes.rejected },
            { label: "En attente de validation", value: d.outcomes.pending },
          ]
        : [],
    [d],
  );
  const judgePts = useMemo<ScatterPoint[]>(() => (d?.judgeVsHuman.pairs ?? []).map((p) => ({ x: p.judge, y: p.human, group: 0 })), [d]);
  const scored = useMemo(() => (msgs.data?.items ?? []).filter((m) => m.quality.humanScore != null && m.quality.globalScore != null), [msgs.data]);
  const autoPts = useMemo<ScatterPoint[]>(
    () => scored.map((m) => ({ x: m.quality.globalScore!, y: m.quality.humanScore!, group: 0, label: m.accountName })),
    [scored],
  );
  const rhoLocal = useMemo(() => spearman(scored.map((m) => m.quality.globalScore!), scored.map((m) => m.quality.humanScore!)), [scored]);

  if (q.error && !d) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!d) return <Skeleton height={360} />;
  const sent = d.outcomes.sentAsIs + d.outcomes.sentEdited;
  const corr = d.judgeVsHuman.correlation;
  const rows = msgs.data?.items.slice((page - 1) * PAGE, page * PAGE);

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="grid-4">
        <Stat label="Messages évalués" icon={<MailCheck />} value={num(d.count)} foot={Object.entries(d.byMethod).map(([k, v]) => `${v} ${k === "llm" ? "IA" : "gabarit"}`).join(" · ")} />
        <Stat label="Envoyés sans retouche" value={sent ? ratioPct(d.outcomes.sentAsIs / sent, 0) : "—"} foot={`${d.outcomes.sentAsIs} sur ${sent} envoyés`} />
        <Stat label="Taux de rejet" value={d.count ? ratioPct(d.outcomes.rejected / d.count, 0) : "—"} foot={`${d.outcomes.rejected} rejetés par un humain`} />
        <Stat label="Spearman juge / humain" value={corr ? dec(corr.spearman, 2) : "—"} foot={corr ? `n = ${corr.n}, p = ${dec(corr.pValue, 3)}` : "au moins 5 paires nécessaires"} />
      </div>
      {(d.byMethod.llm ?? 0) === 0 && (
        <Callout tone="info" title="Messages produits par gabarit">
          Aucun fournisseur d'IA générative n'est configuré : les messages viennent du repli par gabarits, et la note automatique ci-dessous est calculée
          par des règles (personnalisation, sources, longueur, mots à risque). Elle reste comparable à une note humaine.
        </Callout>
      )}
      <div className="grid-3">
        <Card className="span-2" title="Distribution de la note automatique" subtitle="Note globale de 0 à 100 attribuée à chaque message avant validation.">
          <BarChart data={hist} series={HIST_SERIES} valueFormat={fmtInt} height={240} showValues ariaLabel="Distribution des notes" />
        </Card>
        <Card title="Décision humaine">
          <DonutChart data={outcomes} size={140} centerValue={num(d.count)} centerLabel="messages" />
        </Card>
      </div>
      <div className="grid-2">
        <Card title="Moyenne par critère">
          <div className="stack-sm">
            {Object.entries(d.averages).map(([k, v]) => {
              const c = CRITERIA[k] ?? { label: k };
              return (
                <div key={k}>
                  <div className="spread small">
                    <span>
                      {c.label}
                      {c.lowerIsBetter && <span className="xs muted"> (plus bas = mieux)</span>}
                    </span>
                    <b className="num">{v == null ? "—" : num(v, 1)}</b>
                  </div>
                  <Progress value={v ?? 0} label={c.label} />
                </div>
              );
            })}
          </div>
        </Card>
        <Card title="Signalements" subtitle="Problèmes détectés automatiquement avant validation.">
          {Object.keys(d.flags).length === 0 ? (
            <p className="muted small">Aucun signalement.</p>
          ) : (
            <div className="stack-sm">
              {Object.entries(d.flags)
                .sort((a, b) => b[1] - a[1])
                .map(([k, v]) => (
                  <div key={k} className="spread small">
                    <span>{FLAG_LABELS[k] ?? k}</span>
                    <Badge tone="warning">{v}</Badge>
                  </div>
                ))}
            </div>
          )}
          <MethodLine>Un message signalé n'est jamais envoyé sans relecture ; les signalements bloquants empêchent l'envoi.</MethodLine>
        </Card>
      </div>

      <Card
        title="IA juge et note humaine"
        subtitle="Notez quelques messages : la corrélation de rang (Spearman) indique si la note automatique classe les messages comme un humain."
      >
        <div className="grid-2">
          <div>
            <h4 className="small strong" style={{ marginBottom: 6 }}>Juge LLM contre humain</h4>
            {judgePts.length ? (
              <ScatterPlot points={judgePts} height={240} xLabel="Note du juge" yLabel="Note humaine" groupLabel={() => "Message"} />
            ) : (
              <p className="muted small">
                Aucune paire : le juge LLM n'a noté aucun message (il nécessite un fournisseur d'IA configuré). La corrélation officielle apparaîtra dès 5
                messages notés par le juge et par un humain.
              </p>
            )}
          </div>
          <div>
            <h4 className="small strong" style={{ marginBottom: 6 }}>Note automatique contre humain</h4>
            {autoPts.length ? (
              <>
                <ScatterPlot points={autoPts} height={240} xLabel="Note automatique" yLabel="Note humaine" groupLabel={() => "Message"} />
                <MethodLine>
                  {autoPts.length} message{autoPts.length > 1 ? "s" : ""} noté{autoPts.length > 1 ? "s" : ""} · Spearman (calcul local) :{" "}
                  <b>{rhoLocal == null ? "au moins 3 notes" : dec(rhoLocal, 2)}</b>
                </MethodLine>
              </>
            ) : (
              <p className="muted small">Aucune note humaine pour l'instant : utilisez le tableau ci-dessous.</p>
            )}
          </div>
        </div>
      </Card>

      <Card flush title="Noter des messages" subtitle="Votre note (0 à 100) est enregistrée dans le journal d'audit ; elle ne modifie pas le message.">
        <div style={{ marginTop: 12 }}>
          <HumanScoreTable rows={rows} loading={msgs.isLoading} error={msgs.error} onRetry={() => msgs.refetch()} />
          {msgs.data && <Pagination page={page} pageSize={PAGE} total={msgs.data.items.length} onPage={setPage} />}
        </div>
      </Card>
    </div>
  );
}

function HumanScoreTable({ rows, loading, error, onRetry }: { rows?: Msg[]; loading: boolean; error: Parameters<typeof DataTable>[0]["error"]; onRetry: () => void }) {
  const cols: Column<Msg>[] = [
    {
      key: "subject",
      header: "Message",
      render: (m) => (
        <div style={{ minWidth: 0 }}>
          <div className="cell-main truncate" style={{ maxWidth: 360 }}>{m.subject ?? "(sans objet)"}</div>
          <div className="cell-sub">{m.accountName}</div>
        </div>
      ),
    },
    { key: "status", header: "Statut", hideBelow: 900, render: (m) => <StatusBadge status={m.status} /> },
    { key: "auto", header: "Note auto.", align: "right", render: (m) => m.quality.globalScore ?? "—" },
    { key: "judge", header: "Juge", align: "right", hideBelow: 800, render: (m) => m.quality.judge?.score ?? "—" },
    { key: "human", header: "Note humaine", render: (m) => <ScoreInput key={m.id} m={m} /> },
  ];
  return (
    <DataTable
      columns={cols}
      rows={rows}
      rowKey={(m) => m.id}
      loading={loading}
      error={error}
      onRetry={onRetry}
      compact
      empty={<EmptyState title="Aucun message">Générez des messages depuis la page Messages.</EmptyState>}
    />
  );
}

function ScoreInput({ m }: { m: Msg }) {
  const [v, setV] = useState(m.quality.humanScore != null ? String(m.quality.humanScore) : "");
  const save = useApiMutation<{ humanScore: number }, { body: { score: number } }>("post", `/lab/message-quality/${m.id}/human-score`, {
    invalidate: ["/lab/message-quality", "/messages"],
    success: "Note enregistrée.",
  });
  const n = Number(v);
  const valid = v !== "" && Number.isInteger(n) && n >= 0 && n <= 100;
  const unchanged = m.quality.humanScore != null && n === m.quality.humanScore;
  return (
    <form
      className="row"
      style={{ gap: 6 }}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !unchanged) save.mutate({ body: { score: n } });
      }}
    >
      <Input
        type="number"
        min={0}
        max={100}
        step={1}
        inputMode="numeric"
        value={v}
        onChange={(e) => setV(e.target.value)}
        aria-label={`Note humaine pour ${m.subject ?? "le message"}`}
        style={{ width: 76 }}
      />
      <Button type="submit" size="sm" variant={unchanged ? "ghost" : "soft"} icon={<Check size={14} />} disabled={!valid || unchanged} loading={save.isPending}>
        {unchanged ? "Noté" : "Noter"}
      </Button>
    </form>
  );
}
