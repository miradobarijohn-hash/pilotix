import { useMemo } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BrainCircuit,
  CircleHelp,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { PageTitle, Panel, StatCard, StatusBadge } from "../components/Shared";
import AICommercialCopilot from "../components/AICommercialCopilot";
import type { IdealCustomerProfile } from "../data/relationship-demo";
import type { StockItem } from "../data/operations-demo";
import {
  currentRep,
  monthlyTrend,
  opportunities,
  recommendations,
  sales,
  type Period,
  type Role,
} from "../data/demo";
import { formatMoney } from "../lib/format";

type Props = {
  role: Role;
  period: Period;
  onDetail: (title: string, rows: [string, string][]) => void;
  inventory: StockItem[];
  icpProfiles: IdealCustomerProfile[];
};
export default function InsightsPage({
  role,
  period,
  onDetail,
  inventory,
  icpProfiles,
}: Props) {
  const scoped = useMemo(
    () =>
      opportunities.filter(
        (item) => role === "Responsable" || item.owner === currentRep,
      ),
    [role],
  );
  const scopedSales = sales.filter(
    (sale) => role === "Responsable" || sale.owner === currentRep,
  );
  const productTotal = scopedSales
    .filter((sale) => sale.kind === "Produit" && sale.status === "Confirmée")
    .reduce((sum, sale) => sum + sale.amount, 0);
  const serviceTotal = scopedSales
    .filter((sale) => sale.kind === "Service" && sale.status === "Confirmée")
    .reduce((sum, sale) => sum + sale.amount, 0);
  const weighted = scoped.reduce(
    (sum, item) => sum + (item.amount * item.probability) / 100,
    0,
  );
  const forecastLow = Math.round(weighted * 0.82);
  const forecastHigh = Math.round(weighted * 1.14);
  const allValue = Math.max(
    ...monthlyTrend.map((item) => item.sales + item.services),
  );
  const visibleRecs = recommendations.filter(
    (_, index) => role === "Responsable" || index !== 1,
  );
  const openRec = (rec: (typeof recommendations)[number]) =>
    onDetail(rec.title, [
      ["Catégorie", rec.category],
      ["Période observée", rec.period],
      ["Constat", rec.reason],
      ["Données prises en compte", rec.data],
      ["Action proposée", rec.action],
      ["Confiance indicative", `${rec.confidence}%`],
      ["Note", "Recommandation fictive à vérifier par un humain"],
    ]);
  return (
    <>
      <PageTitle
        eyebrow="AIDE À LA DÉCISION"
        title="Analyses & IA"
        subtitle="Transformer les données commerciales en repères explicables — sans automatiser la décision."
        action={
          <span className="ai-status">
            <span className="demo-dot" /> Assistant de démonstration
          </span>
        }
      />
      <div className="ai-notice">
        <Sparkles size={15} />
        <span>
          <b>Prototype d’IA explicable.</b> Les recommandations sont des
          exemples simulés sur des données fictives ; aucun modèle prédictif
          réel n’est connecté.
        </span>
        <button
          className="icon-button"
          onClick={() =>
            onDetail("Comment lire ces indicateurs ?", [
              [
                "Base de calcul",
                "Règles illustratives appliquées au jeu local",
              ],
              [
                "Confiance",
                "Exemple d’indicateur, non calibré sur des résultats historiques",
              ],
              [
                "Bonne pratique",
                "Vérifier les données, les hypothèses et le contexte avant toute décision",
              ],
            ])
          }
          aria-label="Explication"
        >
          <CircleHelp size={15} />
        </button>
      </div>
      <AICommercialCopilot
        role={role}
        period={period}
        inventory={inventory}
        icpProfiles={icpProfiles}
      />
      <div className="stat-grid">
        <StatCard
          label="CA produits confirmé"
          value={formatMoney(productTotal, true)}
          change="selon la démo"
          trend="neutral"
          icon={<span>P</span>}
          detail="montant fictif"
        />
        <StatCard
          label="CA services confirmé"
          value={formatMoney(serviceTotal, true)}
          change="selon la démo"
          trend="neutral"
          icon={<span>S</span>}
          detail="montant fictif"
        />
        <StatCard
          label="Pipeline pondéré"
          value={formatMoney(weighted, true)}
          change="scénario central"
          trend="neutral"
          icon={<Target size={16} />}
          detail="probabilités saisies"
        />
        <StatCard
          label="Opportunités à risque"
          value={String(
            scoped.filter(
              (item) => item.due < "2026-11-30" && item.probability < 60,
            ).length,
          )}
          change="à examiner"
          trend="down"
          icon={<AlertTriangle size={16} />}
          detail="règle de démo"
        />
      </div>
      <div className="insights-layout">
        <div className="insights-main">
          <Panel
            title="Tendance du chiffre d’affaires"
            hint="Produits + services · Juin à novembre 2026 · montants illustratifs"
          >
            <div className="analysis-bars">
              {monthlyTrend.map((item) => {
                const sum = item.sales + item.services;
                return (
                  <div className="analysis-month" key={item.label}>
                    <div className="analysis-column">
                      <div className="analysis-total-label">{sum} M</div>
                      <div
                        className="bar-segment products"
                        style={{ height: `${(item.sales / allValue) * 145}px` }}
                      />
                      <div
                        className="bar-segment services"
                        style={{
                          height: `${(item.services / allValue) * 145}px`,
                        }}
                      />
                    </div>
                    <small>{item.label}</small>
                  </div>
                );
              })}
            </div>
            <div className="analysis-legend">
              <span>
                <i className="legend-dot" />
                Produits
              </span>
              <span>
                <i className="legend-dot secondary" />
                Services
              </span>
              <span className="analysis-period">
                Vue : {period.toLowerCase()} · données de démonstration
              </span>
            </div>
          </Panel>
          <Panel
            title="Recommandations à examiner"
            hint="Chaque carte expose le constat, les données prises en compte et une action possible."
            action={<BrainCircuit size={15} className="teal-icon" />}
          >
            <div className="insight-list">
              {visibleRecs.map((rec, index) => (
                <article className="insight-card" key={rec.id}>
                  <span className="insight-number">0{index + 1}</span>
                  <div className="insight-content">
                    <div className="insight-title-row">
                      <h3>{rec.title}</h3>
                      <StatusBadge
                        tone={rec.priority === "À traiter" ? "amber" : "blue"}
                      >
                        {rec.priority}
                      </StatusBadge>
                    </div>
                    <p>{rec.reason}</p>
                    <div className="insight-foot">
                      <span>
                        {rec.category} · {rec.period}
                      </span>
                      <span className="confidence-wrap">
                        Confiance de démo{" "}
                        <i className="confidence-bar">
                          <span style={{ width: `${rec.confidence}%` }} />
                        </i>
                        {rec.confidence}%
                      </span>
                    </div>
                    <button
                      className="text-button rec-action"
                      onClick={() => openRec(rec)}
                    >
                      Voir l’explication <ArrowUpRight size={12} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </Panel>
        </div>
        <aside className="insights-side">
          <div className="forecast-box">
            <small>
              <Activity size={11} /> Scénario indicatif · {period.toLowerCase()}
            </small>
            <strong>
              {formatMoney(forecastLow, true)} –{" "}
              {formatMoney(forecastHigh, true)}
            </strong>
            <p>
              Fourchette calculée à titre illustratif à partir du pipeline
              pondéré. Elle dépend de probabilités fictives et d’opportunités
              non validées.
            </p>
            <div className="forecast-basis">
              <span>Base pondérée</span>
              <b>{formatMoney(weighted, true)}</b>
            </div>
          </div>
          <Panel
            title="Facteurs à surveiller"
            hint="Lecture exploratoire du jeu fictif"
          >
            <div className="factor-item">
              <span className="factor-icon positive">
                <ArrowUpRight size={14} />
              </span>
              <span>
                <b>Services récurrents</b>
                <small>Contribution en hausse dans les mois d’exemple</small>
              </span>
            </div>
            <div className="factor-item">
              <span className="factor-icon caution">
                <ArrowDownRight size={14} />
              </span>
              <span>
                <b>Affaires en négociation</b>
                <small>Échéances proches, résultat incertain</small>
              </span>
            </div>
            <div className="factor-item">
              <span className="factor-icon neutral">
                <CircleHelp size={14} />
              </span>
              <span>
                <b>Qualité des historiques</b>
                <small>Exemples synthétiques, non validés</small>
              </span>
            </div>
          </Panel>
          <div className="human-card">
            <Sparkles size={15} />
            <b>Garder la décision humaine</b>
            <p>
              Vérifiez le contexte client et la qualité des données avant d’agir
              sur une recommandation.
            </p>
          </div>
        </aside>
      </div>
      <div className="page-footnote">
        <TrendingUp size={13} /> Estimations sans garantie de résultat : les
        données de démonstration ne décrivent pas les ventes réelles de
        l’entreprise.
      </div>
    </>
  );
}
