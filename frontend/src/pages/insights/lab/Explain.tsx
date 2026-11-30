import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, GitCompareArrows, Lightbulb, Microscope } from "lucide-react";
import { useApi } from "../../../api/hooks";
import type { Page } from "../../../api/client";
import { ContributionChart, type Contribution as ChartContribution } from "../../../components/charts";
import { Badge, Card, EmptyState, ErrorState, Skeleton, TierBadge } from "../../../components/ui";
import { num } from "../../../lib/format";
import { AccountPicker, dec, MethodLine, ratioPct, type AccountLite } from "../common";
import type { ExplainCompareRes, ExplainRes, ScoreDetail } from "./types";

export function ExplainTab() {
  const [a, setA] = useState<AccountLite | null>(null);
  const [b, setB] = useState<AccountLite | null>(null);
  // Point de départ : un prospect tiède (A) et le mieux noté (B), pour que la page ne soit jamais vide.
  const warm = useApi<Page<AccountLite>>(a ? null : "/accounts", { kind: "prospect", tier: "tiède", pageSize: 1, sort: "-score" });
  const top = useApi<Page<AccountLite>>(b ? null : "/accounts", { kind: "prospect", pageSize: 1, sort: "-score" });
  useEffect(() => {
    if (!a && warm.data) setA(warm.data.items[0] ?? top.data?.items[0] ?? null);
    if (!b && top.data?.items[0]) setB(top.data.items[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warm.data, top.data]);
  const q = useApi<ExplainRes>(a ? `/lab/explain/${a.id}` : null);
  const d = q.data;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <Card
        title={<span className="row"><Microscope size={16} color="var(--primary)" /> Expliquer le score d'un compte</span>}
        subtitle="Les deux méthodes sont recalculées à la volée, sans rien enregistrer : barème de règles et modèle d'apprentissage."
      >
        <div style={{ maxWidth: 520 }}>
          <AccountPicker value={a} onChange={setA} />
        </div>
      </Card>

      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {a && !d && !q.error && <Skeleton height={380} />}
      {!a && !warm.isLoading && (
        <EmptyState icon={<Microscope />} title="Choisissez un compte">
          Recherchez un prospect pour voir comment chaque variable fait monter ou descendre son score.
        </EmptyState>
      )}

      {d && (
        <>
          <div className="spread" style={{ flexWrap: "wrap", gap: 8 }}>
            <h3 style={{ fontSize: "var(--text-lg)" }}>{d.name}</h3>
            <Link to={`/${a?.kind === "client" ? "clients" : "prospects"}/${d.accountId}`} className="small row" style={{ gap: 4 }}>
              Ouvrir la fiche <ArrowRight size={13} />
            </Link>
          </div>
          <div className="grid-2">
            {d.ml ? (
              <ScoreCard title="Modèle d'apprentissage" detail={d.ml} unit="pts" />
            ) : (
              <Card title="Modèle d'apprentissage">
                <p className="muted small">Aucun modèle actif : seul le barème de règles est disponible.</p>
              </Card>
            )}
            <ScoreCard title="Barème de règles" detail={d.rules} unit="pts" />
          </div>
          <MethodLine>{d.howToRead}</MethodLine>
          <CounterfactualsCard cf={d.counterfactuals} />
        </>
      )}

      {a && (
        <Card
          title={<span className="row"><GitCompareArrows size={16} color="var(--primary)" /> Pourquoi A est-il classé devant B ?</span>}
          subtitle="Comparer variable par variable deux comptes notés par la même méthode."
        >
          <div className="grid-2" style={{ alignItems: "end" }}>
            <div>
              <div className="field-label">Compte A</div>
              <div className="picker-value" style={{ cursor: "default" }}>
                <span className="strong truncate">{a.name}</span>
              </div>
            </div>
            <div>
              <div className="field-label">Compte B</div>
              <AccountPicker value={b} onChange={setB} placeholder="Choisir le compte B…" />
            </div>
          </div>
          {b && b.id !== a.id && <CompareResult a={a} b={b} />}
          {b && b.id === a.id && <p className="muted small" style={{ marginTop: 12 }}>Choisissez deux comptes différents.</p>}
        </Card>
      )}
    </div>
  );
}

function ScoreCard({ title, detail, unit }: { title: string; detail: ScoreDetail; unit: string }) {
  const contributions = useMemo<ChartContribution[]>(
    () =>
      [...detail.contributions]
        .sort((x, y) => Math.abs(y.impact) - Math.abs(x.impact))
        .map((c) => ({ label: c.label, impact: c.impact, detail: c.explanation })),
    [detail],
  );
  return (
    <Card
      title={title}
      subtitle={detail.modelVersion ? <span className="mono">{detail.modelVersion}</span> : undefined}
      actions={
        <div className="row" style={{ gap: 8 }}>
          <span className="num strong" style={{ fontSize: "var(--text-xl)" }}>{detail.value}</span>
          <TierBadge tier={detail.tier} />
        </div>
      }
    >
      {detail.probability != null && (
        <p className="small" style={{ marginTop: 0 }}>
          Probabilité calibrée de réponse positive : <b>{ratioPct(detail.probability, 0)}</b>
          {detail.ciLow != null && detail.ciHigh != null && (
            <span className="muted">
              {" "}
              (intervalle {ratioPct(detail.ciLow, 0)} – {ratioPct(detail.ciHigh, 0)})
            </span>
          )}
          . Le score est le rang centile de cette probabilité.
        </p>
      )}
      <ContributionChart base={detail.baseValue} contributions={contributions} total={detail.value} unit={unit} />
      <details style={{ marginTop: 8 }}>
        <summary className="small" style={{ cursor: "pointer", color: "var(--primary)" }}>
          Détail des {contributions.length} contributions
        </summary>
        <ul className="small" style={{ margin: "8px 0 0", paddingLeft: 18, lineHeight: 1.6 }}>
          {detail.contributions.map((c) => (
            <li key={c.feature}>{c.explanation ?? `${c.label} : ${c.impact > 0 ? "+" : ""}${num(c.impact, 1)}`}</li>
          ))}
        </ul>
      </details>
    </Card>
  );
}

function CounterfactualsCard({ cf }: { cf: ExplainRes["counterfactuals"] }) {
  return (
    <Card
      title={<span className="row"><Lightbulb size={16} color="var(--warning)" /> Que faudrait-il pour que ce compte devienne « chaud » ?</span>}
      subtitle={`Score actuel ${cf.currentScore} (méthode ${cf.method === "ml" ? "modèle" : "règles"}), seuil chaud ${cf.hotThreshold}.`}
    >
      {cf.currentScore >= cf.hotThreshold && (
        <p className="small muted" style={{ marginTop: 0 }}>Ce compte est déjà au-dessus du seuil chaud : les pistes ci-dessous ne changent pas son palier.</p>
      )}
      {cf.suggestions.length === 0 ? (
        <p className="muted small">Aucune action simple ne change le classement de ce compte.</p>
      ) : (
        <div className="stack-sm">
          {cf.suggestions.map((s, i) => (
            <div key={i} className="spread card" style={{ padding: "10px 12px", flexWrap: "wrap", gap: 8 }}>
              <span className="small">{s.changes.join(" + ")}</span>
              <span className="row" style={{ gap: 6 }}>
                <span className="num small">
                  {cf.currentScore} → <b>{s.newScore}</b> ({s.gain >= 0 ? "+" : ""}
                  {s.gain})
                </span>
                {s.becomesHot ? <Badge tone="hot">Chaud</Badge> : <Badge tone="outline">Inchangé</Badge>}
              </span>
            </div>
          ))}
        </div>
      )}
      <MethodLine>{cf.note}</MethodLine>
    </Card>
  );
}

function CompareResult({ a, b }: { a: AccountLite; b: AccountLite }) {
  const q = useApi<ExplainCompareRes>("/lab/explain-compare", { a: a.id, b: b.id });
  const d = q.data;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!d) return <Skeleton height={200} style={{ marginTop: 12 }} />;
  const rows = d.differences.filter((x) => Math.abs(x.difference) >= 0.05).slice(0, 10);
  const max = Math.max(0.01, ...rows.map((r) => Math.abs(r.difference)));
  return (
    <div className="stack" style={{ marginTop: 14 }}>
      <div className="row-wrap" style={{ gap: 8 }}>
        <Badge tone="primary">A : {d.a.score}</Badge>
        <Badge tone="accent">B : {d.b.score}</Badge>
        <Badge tone="outline">Méthode : {d.method === "ml" ? "modèle" : "règles"}</Badge>
        <span className="small">{d.summary}</span>
      </div>
      {d.a.score === d.b.score && d.method === "ml" && (
        <p className="xs muted" style={{ margin: 0 }}>
          Scores identiques : au sommet du classement, le rang centile plafonne ; les contributions montrent quand même ce qui distingue les deux comptes.
        </p>
      )}
      <div className="stack-sm" style={{ gap: 2 }}>
        {rows.map((r) => {
          const w = (Math.abs(r.difference) / max) * 50;
          const favorsA = r.difference > 0;
          return (
            <div key={r.feature} className="hbar" title={`A : ${dec(r.a, 2)} · B : ${dec(r.b, 2)}`}>
              <span className="truncate">{r.label}</span>
              <div className="hbar-track" style={{ position: "relative" }}>
                <span style={{ position: "absolute", top: 0, left: favorsA ? "50%" : `${50 - w}%`, width: `${w}%`, background: favorsA ? "var(--primary)" : "var(--accent)" }} />
                <span style={{ position: "absolute", top: 0, left: "50%", width: 1, background: "var(--border-strong)" }} />
              </div>
              <span className="num right small" style={{ color: favorsA ? "var(--primary)" : "var(--accent)" }}>
                {favorsA ? "A " : "B "}+{num(Math.abs(r.difference), 1)}
              </span>
            </div>
          );
        })}
      </div>
      <MethodLine>Différence de contribution (points de score) par variable : à droite en faveur de A, à gauche en faveur de B. 10 plus grands écarts.</MethodLine>
    </div>
  );
}
