import { useMemo } from "react";
import { Scale } from "lucide-react";
import { useApi } from "../../../api/hooks";
import { BarChart } from "../../../components/charts";
import { Badge, Callout, Card, EmptyState, ErrorState, Skeleton } from "../../../components/ui";
import { num } from "../../../lib/format";
import { dec, fmtRatioAxis, MethodLine, ratioPct, SyntheticBanner } from "../common";
import type { Fairness, FairnessGroup } from "./types";

const ATTR_LABELS: Record<string, string> = { secteur: "Secteur", taille: "Taille d'entreprise", ville: "Ville" };
const SMALL_GROUP = 30;
const SERIES = [
  { key: "selectionRate", label: "Taux de sélection" },
  { key: "truePositiveRate", label: "Taux de vrais positifs" },
];

type Gaps = { equalOpportunityGap: number; demographicParityGap: number };

export function FairnessTab() {
  const q = useApi<{ active: string | null; fairness: Fairness | null; threshold: number; recommendations: string[] }>("/lab/fairness");
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton height={360} />;
  if (!q.data.fairness)
    return (
      <EmptyState icon={<Scale />} title="Équité non mesurée">
        Aucun modèle actif : le scoring par règles n'a pas de mesure d'équité automatique.
      </EmptyState>
    );
  return (
    <div className="stack" style={{ gap: 18 }}>
      <SyntheticBanner compact />
      <p className="muted small" style={{ margin: 0 }}>
        Modèle actif : <b className="mono">{q.data.active}</b>. Seuil d'alerte : écart de {ratioPct(q.data.threshold, 0)} entre le groupe le mieux et le
        moins bien traité.
      </p>
      <FairnessView fairness={q.data.fairness} threshold={q.data.threshold} />
      <Card title="Que faire en cas d'écart ?">
        <ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
          {q.data.recommendations.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

export function FairnessView({ fairness, threshold }: { fairness: Fairness; threshold: number }) {
  const attrs = useMemo(() => {
    const keys = Array.from(new Set(fairness.groups.map((g) => g.attribute)));
    return keys.map((k) => ({
      key: k,
      gaps: (fairness[k] as Gaps | undefined) ?? null,
      groups: fairness.groups.filter((g) => g.attribute === k).sort((a, b) => b.count - a.count),
    }));
  }, [fairness]);
  const over = attrs.filter((a) => a.gaps && (a.gaps.equalOpportunityGap > threshold || a.gaps.demographicParityGap > threshold));

  return (
    <div className="stack" style={{ gap: 18 }}>
      {fairness.alert || over.length ? (
        <Callout tone="warning" title="Écart d'équité au-dessus du seuil">
          {over.length
            ? `Écart supérieur à ${ratioPct(threshold, 0)} pour : ${over.map((a) => (ATTR_LABELS[a.key] ?? a.key).toLowerCase()).join(", ")}.`
            : "Un écart dépasse le seuil d'alerte."}{" "}
          Avant de conclure à un biais, vérifiez la taille des groupes (les petits groupes donnent des taux instables) et s'il existe une raison
          commerciale à l'écart.
        </Callout>
      ) : (
        <Callout tone="success" title="Pas d'écart au-dessus du seuil">
          Les taux de sélection et de vrais positifs restent proches entre les groupes mesurés.
        </Callout>
      )}
      {attrs.map((a) => (
        <AttributeCard key={a.key} label={ATTR_LABELS[a.key] ?? a.key} gaps={a.gaps} groups={a.groups} threshold={threshold} />
      ))}
      <MethodLine>
        Taux de sélection : part des prospects du groupe placés au-dessus du seuil de décision ({dec(fairness.threshold as number | undefined, 3)}). Taux
        de vrais positifs : part des répondants du groupe effectivement retenus. Parité démographique = écart maximal de taux de sélection ; égalité des
        chances = écart maximal de taux de vrais positifs.
      </MethodLine>
    </div>
  );
}

function GapBadge({ label, value, threshold }: { label: string; value: number; threshold: number }) {
  const over = value > threshold;
  return (
    <Badge tone={over ? "warning" : "success"} dot title={`Seuil : ${ratioPct(threshold, 0)}`}>
      {label} : {ratioPct(value, 1)}
    </Badge>
  );
}

function AttributeCard({ label, gaps, groups, threshold }: { label: string; gaps: Gaps | null; groups: FairnessGroup[]; threshold: number }) {
  const data = useMemo(
    () => groups.map((g) => ({ label: g.value, values: { selectionRate: g.selectionRate, truePositiveRate: g.truePositiveRate ?? 0 } })),
    [groups],
  );
  const small = groups.filter((g) => g.count < SMALL_GROUP);
  return (
    <Card
      title={label}
      subtitle={`${groups.length} groupes · ${num(groups.reduce((s, g) => s + g.count, 0))} prospects du jeu de test`}
      actions={
        gaps && (
          <div className="row-wrap" style={{ gap: 6 }}>
            <GapBadge label="Parité" value={gaps.demographicParityGap} threshold={threshold} />
            <GapBadge label="Égalité des chances" value={gaps.equalOpportunityGap} threshold={threshold} />
          </div>
        )
      }
    >
      <div className="grid-2">
        <div>
          <BarChart data={data} series={SERIES} valueFormat={fmtRatioAxis} height={260} ariaLabel={`Équité par ${label.toLowerCase()}`} />
        </div>
        <div className="table-wrap">
          <table className="table table-compact">
            <thead>
              <tr>
                <th>Groupe</th>
                <th className="right">Effectif</th>
                <th className="right">Sélection</th>
                <th className="right">Vrais pos.</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.value}>
                  <td>
                    {g.value}
                    {g.count < SMALL_GROUP && <span className="xs muted"> · petit</span>}
                  </td>
                  <td className="right num">{g.count}</td>
                  <td className="right num">{ratioPct(g.selectionRate, 0)}</td>
                  <td className="right num">{g.truePositiveRate == null ? "—" : ratioPct(g.truePositiveRate, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {small.length > 0 && (
        <MethodLine>
          {small.length} groupe{small.length > 1 ? "s" : ""} de moins de {SMALL_GROUP} prospects : leurs taux varient beaucoup d'un échantillon à
          l'autre.
        </MethodLine>
      )}
    </Card>
  );
}
