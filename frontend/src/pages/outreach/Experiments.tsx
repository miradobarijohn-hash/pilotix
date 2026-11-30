import { useMemo, useState } from "react";
import { Calculator, FlaskConical, Play, Plus, RefreshCw, Trash2, Trophy } from "lucide-react";
import { useApi, useApiMutation } from "../../api/hooks";
import type { ApiError } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import { LineChart } from "../../components/charts";
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  FormError,
  Input,
  Modal,
  Select,
  Skeleton,
  SkeletonRows,
  StatusBadge,
  Textarea,
  confirm,
  type Column,
} from "../../components/ui";
import { date, num, pct } from "../../lib/format";
import { IntervalChart } from "./IntervalChart";
import { Kpi, Meter, useDebounced } from "./shared";

export type Variant = {
  label: string;
  subject: string | null;
  body: string;
  sent: number;
  replies: number;
  meetings: number;
  allocation: number;
  rate: number;
  ciLow: number;
  ciHigh: number;
  probabilityToBeBest: number;
};
export type Experiment = {
  id: string;
  name: string;
  hypothesis: string;
  metric: "taux de réponse" | "taux de rdv";
  algorithm: "A/B classique" | "bandit Thompson";
  status: string;
  targetSample: number;
  startedAt: string | null;
  endedAt: string | null;
  winner: string | null;
  allocationHistory: ({ at: string } & Record<string, number | string>)[] | null;
  variants: Variant[];
  leader: string;
  pValue: number | null;
  lift: number | null;
  conclusive: boolean;
  warning: string | null;
};
const fmtRate = (v: number) => pct(v, 1, true);
const isBandit = (e: Experiment) => e.algorithm === "bandit Thompson";
const algoLabel = (a: string) => (a === "bandit Thompson" ? "Bandit de Thompson" : "A/B classique");
const metricKey = (e: Experiment) => (e.metric === "taux de rdv" ? "meetings" : "replies");

/* ================================================================== liste */
export function ExperimentList({ onOpen, selected }: { onOpen: (id: string) => void; selected?: string }) {
  const q = useApi<Experiment[]>("/experiments");
  const cols: Column<Experiment>[] = [
    {
      key: "name",
      header: "Expérience",
      render: (e) => (
        <div style={{ minWidth: 0, maxWidth: 420 }}>
          <div className="cell-main truncate">{e.name}</div>
          <div className="cell-sub truncate">{e.hypothesis}</div>
        </div>
      ),
    },
    { key: "status", header: "Statut", render: (e) => <StatusBadge status={e.status} /> },
    { key: "algo", header: "Méthode", hideBelow: 1000, render: (e) => <span className="small">{algoLabel(e.algorithm)}</span> },
    { key: "metric", header: "Critère", hideBelow: 1100, render: (e) => <span className="small">{e.metric}</span> },
    {
      key: "volume",
      header: "Envois",
      align: "right",
      sortValue: (e) => e.variants.reduce((a, v) => a + v.sent, 0),
      render: (e) => num(e.variants.reduce((a, v) => a + v.sent, 0)),
    },
    {
      key: "result",
      header: "Résultat",
      render: (e) =>
        e.winner ? (
          <Badge tone="success" icon={<Trophy />}>
            Gagnant {e.winner}
          </Badge>
        ) : e.conclusive ? (
          <Badge tone="success">{e.leader} meilleure</Badge>
        ) : (
          <Badge tone="warning" title={e.warning ?? undefined}>
            Non concluant · tête {e.leader}
          </Badge>
        ),
    },
  ];
  return (
    <Card flush>
      <DataTable
        columns={cols}
        rows={q.data}
        rowKey={(e) => e.id}
        loading={q.isFetching}
        error={q.error}
        onRetry={() => q.refetch()}
        onRowClick={(e) => onOpen(e.id)}
        selectedKey={selected}
        empty={
          <EmptyState icon={<FlaskConical />} title="Aucune expérience">
            Comparez deux ou trois variantes de message sur le taux de réponse ou de rendez-vous.
          </EmptyState>
        }
      />
    </Card>
  );
}

/* ================================================================== fiche */
export function ExperimentDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { isManager } = useAuth();
  const q = useApi<Experiment>(`/experiments/${id}`);
  const e = q.data;
  const [winner, setWinner] = useState("");
  const [refused, setRefused] = useState<ApiError | null>(null);
  const inv = ["/experiments", "/message-templates"];
  const start = useApiMutation<Experiment, void>("post", `/experiments/${id}/start`, { invalidate: inv, success: "Expérience démarrée" });
  const refresh = useApiMutation<Experiment, void>("post", `/experiments/${id}/refresh-allocation`, { invalidate: inv, success: "Répartition recalculée" });
  const declare = useApiMutation<Experiment, { body: undefined; query: { label: string; force?: boolean } }>("post", `/experiments/${id}/declare-winner`, {
    invalidate: inv,
    silentError: true,
    success: (r) => `Variante ${r.winner} déclarée gagnante : elle est enregistrée comme modèle de message`,
    onError: (err) => {
      setRefused(err);
      setTimeout(() => document.getElementById("exp-refusal")?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
    },
  });

  const rows = useMemo(() => (e?.variants ?? []).map((v) => ({ label: v.label, value: v.rate, low: v.ciLow, high: v.ciHigh })), [e?.variants]);
  const history = useMemo(() => e?.allocationHistory ?? [], [e?.allocationHistory]);
  const historySeries = useMemo(
    () =>
      (e?.variants ?? []).map((v) => ({
        key: v.label,
        label: `Variante ${v.label}`,
        values: history.map((h) => ({ x: new Date(h.at), y: Number(h[v.label] ?? 0) * 100 })),
      })),
    [e?.variants, history],
  );

  if (q.error && !e)
    return (
      <Drawer open wide onClose={onClose} title="Expérience">
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      </Drawer>
    );

  const total = e?.variants.reduce((a, v) => a + v.sent, 0) ?? 0;
  const needed = e ? (isBandit(e) ? e.targetSample * e.variants.length : e.targetSample) : 0;
  const minSent = e ? Math.min(...e.variants.map((v) => v.sent)) : 0;
  const pBest = e?.variants.find((v) => v.label === e.leader)?.probabilityToBeBest ?? 0;

  const doDeclare = async (force = false) => {
    if (!winner) return;
    setRefused(null);
    const ok = await confirm({
      title: force ? `Déclarer ${winner} gagnante malgré un résultat non concluant ?` : `Déclarer la variante ${winner} gagnante ?`,
      danger: true,
      confirmLabel: force ? "Forcer la décision" : "Déclarer gagnante",
      message: force
        ? "L'écart n'est pas démontré : cette décision sera tracée comme forcée dans le journal d'audit. L'expérience sera close."
        : "L'expérience sera close et la variante enregistrée comme modèle de message réutilisable.",
    });
    if (ok) declare.mutate({ body: undefined, query: { label: winner, ...(force ? { force: true } : {}) } });
  };

  return (
    <Drawer
      open
      wide
      onClose={onClose}
      title={e?.name ?? "Expérience"}
      subtitle={
        e && (
          <span className="row-wrap">
            <StatusBadge status={e.status} />
            <Badge tone="outline">{algoLabel(e.algorithm)}</Badge>
            <Badge tone="outline">{e.metric}</Badge>
            {e.startedAt && <span>démarrée le {date(e.startedAt)}</span>}
          </span>
        )
      }
      footer={
        isManager && e && e.status !== "terminée" ? (
          <>
            {e.status === "brouillon" && (
              <Button variant="primary" icon={<Play />} onClick={() => start.mutate()} loading={start.isPending}>
                Démarrer
              </Button>
            )}
            {e.status === "en cours" && (
              <Button icon={<RefreshCw />} onClick={() => refresh.mutate()} loading={refresh.isPending} title="Recalcule la part d'envois de chaque variante (bandit) et l'ajoute à l'historique.">
                Recalculer la répartition
              </Button>
            )}
          </>
        ) : undefined
      }
    >
      {!e ? (
        <div className="stack">
          <Skeleton height={80} />
          <Skeleton height={220} />
        </div>
      ) : (
        <div className="stack" style={{ gap: 18 }}>
          <Callout tone="info" title="Hypothèse">
            {e.hypothesis}
          </Callout>

          {e.winner ? (
            <Callout tone="success" title={`Variante ${e.winner} déclarée gagnante${e.endedAt ? ` le ${date(e.endedAt)}` : ""}`}>
              Elle est disponible dans les modèles de message.
            </Callout>
          ) : e.conclusive ? (
            <Callout tone="success" title={`Résultat concluant : la variante ${e.leader} est meilleure`}>
              {e.lift !== null && `Gain relatif de ${num(e.lift, 1)} % sur le ${e.metric}. `}Vous pouvez la déclarer gagnante.
            </Callout>
          ) : (
            <Callout tone="warning" title="Pas encore de conclusion">
              {e.warning} Laissez l'expérience se poursuivre jusqu'à remplir la règle ci-dessous.
            </Callout>
          )}

          <div className="ox-kpis">
            <Kpi label="En tête" value={`Variante ${e.leader}`} />
            <Kpi label="Probabilité d'être la meilleure" value={pct(pBest, 0, true)} />
            <Kpi label="Gain relatif" value={e.lift !== null ? `${e.lift > 0 ? "+" : ""}${num(e.lift, 1)} %` : "—"} />
            <Kpi label="Valeur p" value={e.pValue !== null ? num(e.pValue, 2) : "—"} title="Test de deux proportions entre les deux meilleures variantes." />
            <Kpi label="Envois" value={num(total)} />
          </div>

          <Card title="Règle de conclusion" subtitle={algoLabel(e.algorithm)}>
            {isBandit(e) ? (
              <div className="stack-sm small">
                <p>
                  Le bandit envoie volontairement peu à la variante la plus faible (au moins 10 % chacune pour continuer à explorer). Il conclut quand la
                  probabilité d'être la meilleure atteint <b>98 %</b> et que le volume total atteint <b>{num(needed)}</b> envois ({num(e.targetSample)} ×{" "}
                  {e.variants.length} variantes). Le seuil de 98 % a été choisi par simulation pour limiter les faux gagnants à environ 3 %.
                </p>
                <Meter label="Volume total" value={total} max={needed} display={`${num(total)} / ${num(needed)}`} tone={total >= needed ? "success" : "warning"} />
                <Meter label="P(meilleure)" value={pBest * 100} display={pct(pBest, 0, true)} tone={pBest >= 0.98 ? "success" : "warning"} />
              </div>
            ) : (
              <div className="stack-sm small">
                <p>
                  L'A/B classique répartit les envois à parts égales. Il conclut quand chaque variante a reçu <b>{num(e.targetSample)}</b> envois, que
                  l'écart est significatif (<b>p &lt; 0,05</b>) et que la probabilité d'être la meilleure atteint <b>95 %</b>.
                </p>
                <Meter label="Envois de la plus petite variante" value={minSent} max={e.targetSample} display={`${num(minSent)} / ${num(e.targetSample)}`} tone={minSent >= e.targetSample ? "success" : "warning"} />
                <Meter label="Valeur p" value={e.pValue !== null ? Math.max(0, 100 - e.pValue * 100) : 0} display={e.pValue !== null ? num(e.pValue, 3) : "—"} tone={e.pValue !== null && e.pValue < 0.05 ? "success" : "warning"} />
                <Meter label="P(meilleure)" value={pBest * 100} display={pct(pBest, 0, true)} tone={pBest >= 0.95 ? "success" : "warning"} />
              </div>
            )}
          </Card>

          <div className="grid-2" style={{ alignItems: "start" }}>
            <Card title={`Taux de ${metricKey(e) === "meetings" ? "rendez-vous" : "réponse"} et intervalle de Wilson à 95 %`} subtitle="Des intervalles qui se chevauchent signalent un écart pas encore démontré.">
              <IntervalChart rows={rows} format={fmtRate} />
            </Card>
            <Card title="Probabilité d'être la meilleure" subtitle="Tirages bayésiens (loi bêta, 10 000 simulations).">
              <div className="ox-meters">
                {e.variants.map((v) => (
                  <Meter
                    key={v.label}
                    label={`Variante ${v.label}`}
                    value={v.probabilityToBeBest * 100}
                    display={pct(v.probabilityToBeBest, 0, true)}
                    top={v.label === e.leader}
                    tone={v.label === e.leader ? "primary" : "muted"}
                  />
                ))}
              </div>
              <div className="ox-section-title" style={{ marginTop: 16 }}>
                Répartition actuelle des envois
              </div>
              <div className="ox-meters">
                {e.variants.map((v) => (
                  <Meter key={v.label} label={`Variante ${v.label}`} value={v.allocation * 100} display={pct(v.allocation, 0, true)} tone="muted" />
                ))}
              </div>
            </Card>
          </div>

          {history.length >= 2 && (
            <Card title="Évolution de la répartition" subtitle="Part des envois attribuée à chaque variante à chaque recalcul.">
              <LineChart series={historySeries} yFormat={(v) => `${Math.round(v)} %`} height={220} yDomain={[0, 100]} />
            </Card>
          )}

          <Card title="Variantes" flush>
            <div className="stack-sm" style={{ padding: "4px 16px 16px" }}>
              {e.variants.map((v) => (
                <div key={v.label} className="ox-source">
                  <div className="spread" style={{ flexWrap: "wrap" }}>
                    <span className="row">
                      <span className="ox-step-num">{v.label}</span>
                      {v.label === e.winner && <Badge tone="success" icon={<Trophy />}>Gagnante</Badge>}
                    </span>
                    <span className="small num muted">
                      {num(v.sent)} envois · {num(v.replies)} réponses · {num(v.meetings)} RDV · {fmtRate(v.rate)} [{fmtRate(v.ciLow)} – {fmtRate(v.ciHigh)}]
                    </span>
                  </div>
                  {v.subject && <div className="strong small" style={{ marginTop: 6 }}>{v.subject}</div>}
                  <div className="small ox-body" style={{ marginTop: 4 }}>
                    {v.body}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {isManager && e.status !== "terminée" && (
            <Card title="Déclarer une variante gagnante" subtitle="Refusé si le résultat n'est pas concluant ; vous pouvez alors forcer la décision (tracée).">
              <div className="row-wrap" style={{ alignItems: "flex-end" }}>
                <Select label="Variante" value={winner} onChange={(ev) => setWinner(ev.target.value)} placeholder="Choisir…">
                  {e.variants.map((v) => (
                    <option key={v.label} value={v.label}>
                      Variante {v.label}
                      {v.label === e.leader ? " (en tête)" : ""}
                    </option>
                  ))}
                </Select>
                <Button variant="primary" icon={<Trophy />} disabled={!winner} loading={declare.isPending} onClick={() => doDeclare(false)}>
                  Déclarer gagnante
                </Button>
              </div>
              {refused && (
                <div className="stack-sm" style={{ marginTop: 12 }} id="exp-refusal">
                  <FormError error={refused} />
                  {refused.code === "not_conclusive" && (
                    <div>
                      <Button variant="danger" size="sm" onClick={() => doDeclare(true)}>
                        Déclarer quand même (décision tracée)
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </Card>
          )}
        </div>
      )}
    </Drawer>
  );
}

/* ================================================================== création */
type VariantIn = { label: "A" | "B" | "C"; subject: string; body: string };

export function ExperimentCreate({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [f, setF] = useState({
    name: "",
    hypothesis: "",
    metric: "taux de réponse",
    algorithm: "bandit Thompson",
    targetSample: 200,
  });
  const [variants, setVariants] = useState<VariantIn[]>([
    { label: "A", subject: "", body: "" },
    { label: "B", subject: "", body: "" },
  ]);
  const [calc, setCalc] = useState({ baseline: 8, mde: 4, power: 80, alpha: 5 });
  const dc = useDebounced(calc, 350);
  const valid = dc.baseline > 0 && dc.baseline < 100 && dc.mde > 0 && dc.baseline + dc.mde < 100 && dc.power >= 50 && dc.power <= 99 && dc.alpha > 0 && dc.alpha < 50;
  const size = useApi<{ perVariant: number; total2Variants: number; daysAt200PerDay: number; explanation: string }>(
    valid ? "/experiments/sample-size" : null,
    { baseline: dc.baseline / 100, mde: dc.mde / 100, power: dc.power / 100, alpha: dc.alpha / 100 },
  );
  const create = useApiMutation<Experiment, { body: unknown }>("post", "/experiments", {
    invalidate: ["/experiments"],
    success: "Expérience créée (brouillon)",
    onSuccess: (e) => onCreated(e.id),
  });
  const setV = (i: number, patch: Partial<VariantIn>) => setVariants(variants.map((v, j) => (j === i ? { ...v, ...patch } : v)));
  const ok = f.name.trim().length >= 2 && f.hypothesis.trim().length >= 5 && variants.every((v) => v.body.trim().length >= 10);

  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      title="Nouvelle expérience A/B"
      subtitle="Comparez des variantes de message. L'expérience est créée en brouillon : liez-la à une séquence puis démarrez-la."
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button
            variant="primary"
            disabled={!ok}
            loading={create.isPending}
            onClick={() =>
              create.mutate({
                body: {
                  ...f,
                  name: f.name.trim(),
                  hypothesis: f.hypothesis.trim(),
                  variants: variants.map((v) => ({ label: v.label, subject: v.subject.trim() || null, body: v.body.trim() })),
                },
              })
            }
          >
            Créer l'expérience
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="form-grid">
          <Input label="Nom" required value={f.name} maxLength={200} onChange={(e) => setF({ ...f, name: e.target.value })} error={create.error?.fieldError("name")} />
          <Select
            label="Critère de succès"
            value={f.metric}
            onChange={(e) => setF({ ...f, metric: e.target.value })}
            options={[
              { value: "taux de réponse", label: "Taux de réponse" },
              { value: "taux de rdv", label: "Taux de rendez-vous" },
            ]}
          />
          <Textarea
            fieldClassName="full"
            label="Hypothèse"
            required
            rows={2}
            value={f.hypothesis}
            onChange={(e) => setF({ ...f, hypothesis: e.target.value })}
            placeholder="Ex. un objet court augmente le taux de réponse."
            error={create.error?.fieldError("hypothesis")}
          />
          <Select
            label="Méthode"
            value={f.algorithm}
            onChange={(e) => setF({ ...f, algorithm: e.target.value })}
            options={[
              { value: "bandit Thompson", label: "Bandit de Thompson (oriente les envois vers la meilleure)" },
              { value: "A/B classique", label: "A/B classique (répartition égale)" },
            ]}
            hint={
              f.algorithm === "bandit Thompson"
                ? "Conclut à P(meilleure) ≥ 98 % une fois le volume total atteint (échantillon × variantes)."
                : "Conclut quand chaque variante atteint l'échantillon, avec p < 0,05 et P(meilleure) ≥ 95 %."
            }
          />
          <Input
            label="Échantillon cible (par variante)"
            type="number"
            min={10}
            max={100000}
            value={f.targetSample}
            onChange={(e) => setF({ ...f, targetSample: Number(e.target.value) })}
            error={create.error?.fieldError("targetSample")}
          />
        </div>

        <Card
          title={
            <span className="row">
              <Calculator size={16} /> Calculateur de taille d'échantillon
            </span>
          }
          subtitle="Nombre d'envois par variante pour détecter un écart donné."
        >
          <div className="ox-step-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))" }}>
            <Input label="Taux actuel (%)" type="number" step="0.5" value={calc.baseline} onChange={(e) => setCalc({ ...calc, baseline: Number(e.target.value) })} />
            <Input label="Écart à détecter (points)" type="number" step="0.5" value={calc.mde} onChange={(e) => setCalc({ ...calc, mde: Number(e.target.value) })} />
            <Input label="Puissance (%)" type="number" value={calc.power} onChange={(e) => setCalc({ ...calc, power: Number(e.target.value) })} />
            <Input label="Risque α (%)" type="number" value={calc.alpha} onChange={(e) => setCalc({ ...calc, alpha: Number(e.target.value) })} />
          </div>
          <div style={{ marginTop: 12 }}>
            {!valid ? (
              <p className="text-danger small">Paramètres invalides : taux entre 0 et 100 %, puissance entre 50 et 99 %, α entre 0 et 50 %.</p>
            ) : size.data ? (
              <div className="spread" style={{ flexWrap: "wrap" }}>
                <div className="small">
                  <div className="strong">{num(size.data.perVariant)} envois par variante</div>
                  <div className="muted">
                    {size.data.explanation} Soit environ {num(size.data.daysAt200PerDay, 1)} jours à 200 envois par jour pour deux variantes.
                  </div>
                </div>
                <Button size="sm" onClick={() => setF({ ...f, targetSample: Math.max(10, size.data!.perVariant) })}>
                  Utiliser {num(size.data.perVariant)}
                </Button>
              </div>
            ) : (
              <Skeleton height={36} />
            )}
          </div>
        </Card>

        <div className="stack-sm">
          <div className="ox-section-title">Variantes</div>
          {variants.map((v, i) => (
            <div key={v.label} className="ox-step">
              <div className="spread" style={{ marginBottom: 8 }}>
                <span className="row">
                  <span className="ox-step-num">{v.label}</span>
                  <span className="strong small">Variante {v.label}</span>
                </span>
                {i === 2 && (
                  <Button size="sm" variant="ghost" icon={<Trash2 />} onClick={() => setVariants(variants.slice(0, 2))}>
                    Retirer
                  </Button>
                )}
              </div>
              <div className="stack-sm">
                <Input label="Objet" value={v.subject} maxLength={300} onChange={(e) => setV(i, { subject: e.target.value })} placeholder="Facultatif" />
                <Textarea
                  label="Texte"
                  required
                  rows={4}
                  maxLength={10000}
                  value={v.body}
                  onChange={(e) => setV(i, { body: e.target.value })}
                  placeholder="Bonjour {{prenom}},…"
                  hint="10 caractères minimum. Variables : {{prenom}}, {{entreprise}}, {{secteur}}…"
                />
              </div>
            </div>
          ))}
          {variants.length < 3 && (
            <Button icon={<Plus />} onClick={() => setVariants([...variants, { label: "C", subject: "", body: "" }])}>
              Ajouter une variante C
            </Button>
          )}
        </div>
        <FormError error={create.error} />
      </div>
    </Modal>
  );
}

/* ================================================================== modèles */
type Template = { id: string; name: string; subject: string | null; body: string; source: string | null; stats: Record<string, unknown> | null };

export function Templates() {
  const q = useApi<Template[]>("/message-templates");
  if (q.isLoading) return <SkeletonRows rows={4} cols={3} />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data?.length)
    return (
      <Card>
        <EmptyState icon={<Trophy />} title="Aucun modèle de message">
          Quand une variante est déclarée gagnante d'une expérience, elle est enregistrée ici comme modèle réutilisable dans vos séquences.
        </EmptyState>
      </Card>
    );
  return (
    <div className="grid-2" style={{ alignItems: "start" }}>
      {q.data.map((t) => {
        const st = (t.stats ?? {}) as { sent?: number; replies?: number; meetings?: number; conclusive?: boolean };
        return (
          <Card key={t.id} title={t.name} subtitle={t.source ? `Source : ${t.source}` : undefined} actions={st.conclusive === false ? <Badge tone="warning">Décision forcée</Badge> : undefined}>
            <div className="stack-sm">
              {t.subject && <div className="strong small">{t.subject}</div>}
              <div className="ox-paper small ox-body">{t.body}</div>
              {st.sent !== undefined && (
                <div className="muted xs num">
                  {num(st.sent)} envois · {num(st.replies ?? 0)} réponses · {num(st.meetings ?? 0)} RDV
                  {st.sent ? ` · ${pct((st.replies ?? 0) / st.sent, 1, true)} de réponse` : ""}
                </div>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

