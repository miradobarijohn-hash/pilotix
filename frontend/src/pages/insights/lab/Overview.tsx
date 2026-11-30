import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Activity, ArrowRight, Award, Cpu, Scale, Tags, Target, Timer, TrendingUp } from "lucide-react";
import { useApi } from "../../../api/hooks";
import { BarChart, usePalette } from "../../../components/charts";
import { Badge, ButtonLink, Callout, Card, EmptyState, ErrorState, KeyValues, Skeleton, Stat } from "../../../components/ui";
import { dateTime, num } from "../../../lib/format";
import { dec, fmtDec3, MethodLine, SyntheticBanner } from "../common";
import { BASELINE_LABELS, type ClassifierQuality, type Drift, type Fairness, type LlmUsage, type ModelDetail, type ModelsRes } from "./types";

export function useModels() {
  return useApi<ModelsRes>("/lab/models");
}

/** Barres « modèle vs références sans IA » (AUC sur le même jeu de test). */
export function BaselineChart({ name, auc, baselines }: { name: string; auc: number; baselines: Record<string, number> }) {
  const pal = usePalette();
  const series = useMemo(
    () => [
      { key: "model", label: "Modèle", color: pal.primary },
      { key: "baseline", label: "Référence sans IA", color: pal.axis },
    ],
    [pal],
  );
  const data = useMemo(
    () => [
      { label: name, values: { model: auc } },
      ...Object.entries(baselines)
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => ({ label: BASELINE_LABELS[k] ?? k, values: { baseline: v } })),
    ],
    [name, auc, baselines],
  );
  return (
    <BarChart
      data={data}
      horizontal
      stacked
      showValues
      height={170}
      valueFormat={fmtDec3}
      series={series}
      ariaLabel="AUC du modèle comparée aux références"
    />
  );
}

export function LabOverview() {
  const models = useModels();
  const active = models.data?.models.find((m) => m.isActive) ?? null;
  const detail = useApi<ModelDetail>(active ? `/lab/models/${active.id}` : null);
  const drift = useApi<{ active: string | null; drift: Drift | null }>("/lab/drift");
  const fairness = useApi<{ active: string | null; fairness: Fairness | null; threshold: number }>("/lab/fairness");
  const classifier = useApi<ClassifierQuality>("/lab/classifier-quality");
  const llm = useApi<LlmUsage>("/lab/llm-usage", { days: 30 });

  if (models.error && !models.data) return <ErrorState error={models.error} onRetry={() => models.refetch()} />;
  if (models.data && !active)
    return (
      <EmptyState icon={<Cpu />} title="Aucun modèle actif" action={<ButtonLink to="/labo/modeles" variant="primary">Voir les modèles</ButtonLink>}>
        Le scoring utilise les règles pondérées. Entraînez puis activez un modèle depuis l'onglet Modèles pour comparer.
      </EmptyState>
    );

  const m = active?.metrics;
  const rulesAuc = m?.baselines?.["scoring par règles"];
  const ds = detail.data?.curves.dataset;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <SyntheticBanner label={active?.datasetLabel} />

      <div className="grid-4">
        <Stat
          loading={!m}
          label="AUC ROC du modèle actif"
          icon={<Award />}
          value={dec(m?.auc)}
          foot={rulesAuc != null && m ? `règles : ${dec(rulesAuc)} (${m.auc >= rulesAuc ? "+" : ""}${dec(m.auc - rulesAuc)})` : undefined}
        />
        <Stat loading={!m} label="AUC précision-rappel" icon={<Target />} value={dec(m?.prAuc)} foot={m?.positiveRate ? `taux de positifs : ${num(m.positiveRate.test * 100, 1)} %` : undefined} />
        <Stat loading={!m} label="Score de Brier" icon={<Timer />} value={dec(m?.brierScore)} foot="plus bas = probabilités mieux calibrées" />
        <Stat
          loading={!active}
          label="Validation croisée (AUC)"
          icon={<TrendingUp />}
          value={active ? `${dec(active.cv.mean)} ± ${dec(active.cv.std)}` : "—"}
          foot={active ? `${active.cv.folds.length} plis` : undefined}
        />
      </div>

      <div className="grid-3">
        <Card
          className="span-2"
          title="Le modèle actif face aux références sans IA"
          subtitle="AUC mesurée sur le même jeu de test : 0,5 correspond au hasard, 1 à un classement parfait."
          actions={
            active && (
              <ButtonLink to={`/labo/modeles/${active.id}`} size="sm" variant="ghost">
                Détail du modèle <ArrowRight size={14} />
              </ButtonLink>
            )
          }
        >
          {active && m?.baselines ? (
            <>
              <BaselineChart name={active.name} auc={m.auc} baselines={m.baselines} />
              <MethodLine>
                {active.type} entraîné le {dateTime(active.trainedAt)} sur {num(active.trainRows)} lignes, testé sur {num(active.testRows)} lignes.
                {rulesAuc != null &&
                  (m.auc > rulesAuc
                    ? ` Le modèle classe mieux que le barème de règles (+${dec(m.auc - rulesAuc)} d'AUC).`
                    : " Le modèle ne fait pas mieux que le barème de règles sur ce test : la méthode par règles reste un bon choix.")}
              </MethodLine>
            </>
          ) : (
            <Skeleton height={170} />
          )}
        </Card>
        <Card title="État de santé">
          <div className="stack-sm">
            <HealthRow
              to="/labo/derive"
              icon={<Activity size={16} />}
              label="Dérive des données"
              loading={drift.isLoading}
              status={
                !drift.data?.drift
                  ? { tone: "outline", text: "Non mesurée" }
                  : drift.data.drift.alert
                    ? { tone: "danger", text: "Alerte" }
                    : { tone: "success", text: "Stable" }
              }
            />
            <HealthRow
              to="/labo/equite"
              icon={<Scale size={16} />}
              label="Équité entre groupes"
              loading={fairness.isLoading}
              status={
                !fairness.data?.fairness
                  ? { tone: "outline", text: "Non mesurée" }
                  : fairness.data.fairness.alert
                    ? { tone: "warning", text: "Écart à examiner" }
                    : { tone: "success", text: "Dans le seuil" }
              }
            />
            <HealthRow
              to="/labo/reponses"
              icon={<Tags size={16} />}
              label="Classifieur de réponses"
              loading={classifier.isLoading}
              status={
                classifier.data && classifier.data.corrections > 0
                  ? { tone: "info", text: `${classifier.data.corrections} corrections` }
                  : { tone: "outline", text: "Aucune correction" }
              }
            />
            <HealthRow
              to="/labo/llm"
              icon={<Cpu size={16} />}
              label="Modèle de langage"
              loading={llm.isLoading}
              status={
                llm.data?.providerConfigured
                  ? { tone: "success", text: `${num(llm.data.totals.calls)} appels / 30 j` }
                  : { tone: "warning", text: "Replis locaux" }
              }
            />
          </div>
        </Card>
      </div>

      <div className="grid-2">
        <Card title="Protocole d'évaluation" subtitle="Comment les chiffres ci-dessus sont obtenus.">
          {ds ? (
            <KeyValues
              items={[
                ["Jeu de données", ds.label],
                ["Taille", `${num(ds.rows)} lignes, ${ds.features} variables, ${ds.missing} valeur(s) manquante(s)`],
                ["Classes", Object.entries(ds.classBalance).map(([k, v]) => `${num(v)} ${k}`).join(" · ")],
                ["Découpage", ds.split],
                ["Seuil de décision", `${dec(m?.threshold)} — ${m?.thresholdRule ?? ""}`],
                ["Précision top 20 / top 50", `${dec(m?.precisionAtK?.["20"], 2)} / ${dec(m?.precisionAtK?.["50"], 2)}`],
              ]}
            />
          ) : (
            <Skeleton height={150} />
          )}
        </Card>
        <Card title="Ce que l'IA fait et ne fait pas">
          <ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
            <li>Le score classe les prospects pour aider à choisir qui contacter en premier ; il n'exclut personne.</li>
            <li>Les variables décrivent l'entreprise et la relation commerciale, jamais la personne.</li>
            <li>Chaque score est explicable variable par variable (onglet Explications).</li>
            <li>Les messages rédigés par l'IA sont relus et validés par un commercial avant tout envoi.</li>
            <li>Sans clé d'API, les fonctions génératives utilisent des replis locaux documentés (gabarits, mots-clés).</li>
          </ul>
          {models.data?.rulesReference && (
            <Callout tone="info" className="method-line">
              {models.data.rulesReference.note}
            </Callout>
          )}
          <div className="row-wrap" style={{ marginTop: 12 }}>
            <Link to="/labo/explications" className="small row" style={{ gap: 4 }}>
              Expliquer le score d'un prospect <ArrowRight size={13} />
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}

function HealthRow({
  to,
  icon,
  label,
  status,
  loading,
}: {
  to: string;
  icon: React.ReactNode;
  label: string;
  status: { tone: "success" | "warning" | "danger" | "info" | "outline"; text: string };
  loading?: boolean;
}) {
  return (
    <Link to={to} className="card card-interactive spread" style={{ padding: "10px 12px", textDecoration: "none", color: "inherit" }}>
      <span className="row small strong">
        <span style={{ color: "var(--primary)", display: "inline-flex" }}>{icon}</span>
        {label}
      </span>
      {loading ? <Skeleton width={70} /> : <Badge tone={status.tone} dot={status.tone !== "outline"}>{status.text}</Badge>}
    </Link>
  );
}
