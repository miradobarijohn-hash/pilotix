import { useMemo, useState } from "react";
import { ArrowRight, BriefcaseBusiness, Plus, Search } from "lucide-react";
import { PageTitle, Panel, StatCard } from "../components/Shared";
import {
  currentRep,
  opportunities,
  type Period,
  type Role,
} from "../data/demo";
import { formatDate, formatMoney } from "../lib/format";

const stages = [
  "Découverte",
  "Qualification",
  "Proposition",
  "Négociation",
  "Gagnée",
];
type Props = {
  role: Role;
  period: Period;
  onDetail: (title: string, rows: [string, string][]) => void;
};
export default function PipelinePage({ role, period, onDetail }: Props) {
  const [query, setQuery] = useState("");
  const data = useMemo(
    () =>
      opportunities.filter(
        (item) =>
          (role === "Responsable" || item.owner === currentRep) &&
          `${item.name} ${item.customer} ${item.owner}`
            .toLowerCase()
            .includes(query.toLowerCase()),
      ),
    [role, query],
  );
  const total = data.reduce((sum, item) => sum + item.amount, 0);
  const weighted = data.reduce(
    (sum, item) => sum + (item.amount * item.probability) / 100,
    0,
  );
  const detail = (item: (typeof opportunities)[number]) =>
    onDetail(item.name, [
      ["Client", item.customer],
      ["Étape", item.stage],
      ["Montant potentiel", formatMoney(item.amount)],
      ["Probabilité de démo", `${item.probability}%`],
      ["Valeur pondérée", formatMoney((item.amount * item.probability) / 100)],
      ["Responsable", item.owner],
      ["Échéance indicative", formatDate(item.due)],
      ["Type", item.kind],
    ]);
  return (
    <>
      <PageTitle
        eyebrow="OPPORTUNITÉS"
        title="Pipeline commercial"
        subtitle="Visualisez les affaires en cours et les prochaines échéances."
        action={
          <button
            className="button primary"
            onClick={() =>
              onDetail("Nouvelle opportunité — démonstration", [
                ["Mode", "Prototype uniquement"],
                ["Traitement", "Aucune donnée ne sera enregistrée"],
                [
                  "Conseil",
                  "Valider les étapes commerciales avec l’entreprise",
                ],
              ])
            }
          >
            <Plus size={14} /> Nouvelle opportunité
          </button>
        }
      />
      <div className="stat-grid three-stats">
        <StatCard
          label="Valeur totale ouverte"
          value={formatMoney(total, true)}
          change={`${data.length} opportunités`}
          trend="neutral"
          icon={<BriefcaseBusiness size={16} />}
          detail="somme non pondérée"
        />
        <StatCard
          label="Valeur pondérée"
          value={formatMoney(weighted, true)}
          change="selon probabilités démo"
          trend="neutral"
          icon={<span>◈</span>}
          detail="indicative, pas une prévision garantie"
        />
        <StatCard
          label="En négociation"
          value={String(
            data.filter((item) => item.stage === "Négociation").length,
          )}
          change={formatMoney(
            data
              .filter((item) => item.stage === "Négociation")
              .reduce((sum, item) => sum + item.amount, 0),
            true,
          )}
          trend="neutral"
          icon={<span>↗</span>}
          detail="affaires du jeu fictif"
        />
      </div>
      <div className="toolbar">
        <label className="input-wrap">
          <Search size={14} />
          <input
            placeholder="Rechercher une opportunité…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <span className="toolbar-spacer" />
        <span className="table-count">
          Vue {role.toLowerCase()} · {period.toLowerCase()}
        </span>
      </div>
      <Panel
        title="Étapes du cycle de vente"
        hint="Valeurs et probabilités illustratives — à adapter au processus réel de l’entreprise."
      >
        <div className="pipeline-board">
          {stages.map((stage, index) => {
            const items = data.filter((item) => item.stage === stage);
            const stageTotal = items.reduce(
              (sum, item) => sum + item.amount,
              0,
            );
            return (
              <section className="pipeline-column" key={stage}>
                <div className="pipeline-column-head">
                  <span className="pipeline-stage">
                    <i className={`stage-dot stage-${index}`} />
                    {stage}
                  </span>
                  <span className="stage-count">{items.length}</span>
                </div>
                <div className="stage-total">
                  {formatMoney(stageTotal, true)}
                </div>
                {items.length ? (
                  items.map((item) => (
                    <button
                      className="opportunity-card"
                      key={item.id}
                      onClick={() => detail(item)}
                    >
                      <b>{item.name}</b>
                      <small>{item.customer}</small>
                      <span className="opportunity-value">
                        <span>{formatMoney(item.amount, true)}</span>
                        <ArrowRight size={12} />
                      </span>
                      <div className="probability">
                        <span style={{ width: `${item.probability}%` }} />
                      </div>
                      <span className="probability-label">
                        <span>
                          {item.probability}% · probabilité de démonstration
                        </span>
                        <span>{formatDate(item.due)}</span>
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="empty-column">Aucune affaire</div>
                )}
              </section>
            );
          })}
        </div>
      </Panel>
      <div className="pipeline-footnote">
        Les montants pondérés sont calculés comme montant × probabilité saisie
        dans le jeu fictif. Ils ne représentent pas une prévision statistique
        validée.
      </div>
    </>
  );
}
