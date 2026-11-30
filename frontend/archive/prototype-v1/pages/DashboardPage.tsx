import { useMemo } from "react";
import {
  Activity,
  ArrowRight,
  BadgeDollarSign,
  BriefcaseBusiness,
  CalendarCheck2,
  CircleAlert,
  Clock3,
  Package,
  Sparkles,
  TrendingUp,
  Users,
} from "lucide-react";
import { Panel, PageTitle, StatCard, StatusBadge } from "../components/Shared";
import {
  currentRep,
  monthlyTrend,
  opportunities,
  recommendations,
  sales,
  weeklyTrend,
  type Period,
  type Role,
} from "../data/demo";
import { formatDate, formatMoney } from "../lib/format";

type Props = {
  role: Role;
  period: Period;
  onDetail: (title: string, rows: [string, string][]) => void;
};

export default function DashboardPage({ role, period, onDetail }: Props) {
  const scopedSales = useMemo(
    () =>
      sales.filter(
        (sale) => role === "Responsable" || sale.owner === currentRep,
      ),
    [role],
  );
  const total = scopedSales
    .filter((sale) => sale.status === "Confirmée")
    .reduce((sum, sale) => sum + sale.amount, 0);
  const scopedOpps = opportunities.filter(
    (opportunity) => role === "Responsable" || opportunity.owner === currentRep,
  );
  const weightedPipeline = scopedOpps.reduce(
    (sum, opportunity) =>
      sum + (opportunity.amount * opportunity.probability) / 100,
    0,
  );
  const chart =
    period === "30 jours"
      ? weeklyTrend
      : period === "90 jours"
        ? monthlyTrend.slice(-3)
        : monthlyTrend;
  const latestSales = scopedSales.slice(0, 5);
  const serviceRevenue = scopedSales
    .filter((sale) => sale.kind === "Service" && sale.status === "Confirmée")
    .reduce((sum, sale) => sum + sale.amount, 0);
  const productRevenue = Math.max(total - serviceRevenue, 0);
  const maxValue = Math.max(...chart.map((item) => item.sales)) * 1.18;
  const coords = (key: "sales" | "services") =>
    chart.map((item, index) => ({
      x: 38 + index * (664 / Math.max(chart.length - 1, 1)),
      y: 166 - (item[key] / maxValue) * 132,
    }));
  const linePath = (points: { x: number; y: number }[]) =>
    points
      .map((point, index) => `${index ? "L" : "M"}${point.x},${point.y}`)
      .join(" ");
  const salesPoints = coords("sales");
  const servicesPoints = coords("services");
  const serviceShare = total ? Math.round((serviceRevenue / total) * 100) : 0;
  const topRecommendation = recommendations[0];
  const openSale = (sale: (typeof sales)[number]) =>
    onDetail(`Vente ${sale.id}`, [
      ["Client", sale.customer],
      ["Offre", sale.item],
      ["Type", sale.kind],
      ["Commercial", sale.owner],
      ["Date", formatDate(sale.date)],
      ["Montant", formatMoney(sale.amount)],
      ["Statut", sale.status],
    ]);
  return (
    <>
      <PageTitle
        eyebrow="PILOTAGE COMMERCIAL"
        title="Vue d’ensemble"
        subtitle={
          role === "Responsable"
            ? "Les principaux repères commerciaux de l’équipe."
            : "Les principaux repères de votre portefeuille commercial."
        }
        action={
          <span className="soft-period">
            <CalendarCheck2 size={14} /> Période : {period.toLowerCase()}
          </span>
        }
      />
      <div className="stat-grid">
        <StatCard
          label="Chiffre d’affaires confirmé"
          value={formatMoney(total, true)}
          change="+12,8 %"
          trend="up"
          icon={<BadgeDollarSign size={16} />}
          detail="vs période précédente · démo"
        />
        <StatCard
          label="Ventes confirmées"
          value={String(
            scopedSales.filter((sale) => sale.status === "Confirmée").length,
          ).padStart(2, "0")}
          change="+8,2 %"
          trend="up"
          icon={<Package size={16} />}
          detail="produits et services"
        />
        <StatCard
          label="Pipeline pondéré"
          value={formatMoney(weightedPipeline, true)}
          change="6 opportunités"
          trend="neutral"
          icon={<BriefcaseBusiness size={16} />}
          detail="valeur indicative"
        />
        <StatCard
          label="Clients suivis"
          value={String(
            new Set(scopedSales.map((sale) => sale.customer)).size,
          ).padStart(2, "0")}
          change="3 à relancer"
          trend="neutral"
          icon={<Users size={16} />}
          detail="dans les données de démo"
        />
      </div>
      <div className="dashboard-grid">
        <Panel
          className="chart-panel"
          title="Évolution du chiffre d’affaires"
          hint="Produits et services · en millions d’Ar · données synthétiques"
          action={
            <div className="chart-legend">
              <span className="legend-item">
                <i className="legend-dot" />
                Produits
              </span>
              <span className="legend-item">
                <i className="legend-dot secondary" />
                Services
              </span>
            </div>
          }
        >
          <div className="chart-wrap">
            <svg
              viewBox="0 0 740 205"
              role="img"
              aria-label="Graphique de tendance des ventes produits et services"
            >
              <defs>
                <linearGradient id="areaFill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor="#10ae8f" stopOpacity=".16" />
                  <stop offset="1" stopColor="#10ae8f" stopOpacity="0" />
                </linearGradient>
              </defs>
              {[34, 75, 116, 157].map((y, index) => (
                <g key={y}>
                  <line
                    x1="32"
                    x2="712"
                    y1={y}
                    y2={y}
                    className="chart-grid-line"
                  />
                  <text x="0" y={y + 3} className="chart-label">
                    {Math.round((maxValue / 4) * (3 - index))}
                  </text>
                </g>
              ))}
              <path
                d={`${linePath(salesPoints)} L${salesPoints[salesPoints.length - 1].x},170 L${salesPoints[0].x},170 Z`}
                className="chart-area"
              />
              <path d={linePath(salesPoints)} className="chart-line-primary" />
              <path
                d={linePath(servicesPoints)}
                className="chart-line-secondary"
              />
              {salesPoints.map((point, index) => (
                <circle
                  key={index}
                  cx={point.x}
                  cy={point.y}
                  r="4"
                  className="chart-point"
                >
                  <title>
                    {chart[index].label} : {chart[index].sales} M Ar
                  </title>
                </circle>
              ))}
              {chart.map((item, index) => (
                <text
                  key={item.label}
                  x={salesPoints[index].x}
                  y="192"
                  textAnchor="middle"
                  className="chart-label"
                >
                  {item.label}
                </text>
              ))}
            </svg>
          </div>
          <div className="target-card">
            <div className="target-top">
              <span>Objectif commercial simulé</span>
              <b>78 % atteint</b>
            </div>
            <div className="progress-track">
              <span style={{ width: "78%" }} />
            </div>
            <div className="target-foot">
              <span>Objectif : 180 M Ar</span>
              <strong>
                Reste {formatMoney(Math.max(180_000_000 - total, 0), true)}
              </strong>
            </div>
          </div>
        </Panel>
        <Panel
          title="Répartition des ventes"
          hint="Chiffre d’affaires par type d’offre"
        >
          <div className="mix-row">
            <span className="mix-icon">
              <BriefcaseBusiness size={15} />
            </span>
            <span className="mix-main">
              <b>Services informatiques</b>
              <small>Conseil, cloud, support</small>
            </span>
            <span className="mix-value">
              {formatMoney(serviceRevenue, true)}
              <small>{serviceShare}% du CA</small>
            </span>
          </div>
          <div className="mix-row">
            <span className="mix-icon blue">
              <Package size={15} />
            </span>
            <span className="mix-main">
              <b>Produits informatiques</b>
              <small>Matériel, licences</small>
            </span>
            <span className="mix-value">
              {formatMoney(productRevenue, true)}
              <small>{100 - serviceShare}% du CA</small>
            </span>
          </div>
          <div className="mix-callout">
            <TrendingUp size={14} />
            <span>
              Les services pèsent davantage dans le mix simulé ce trimestre.
            </span>
          </div>
          <div className="target-card">
            <div className="target-top">
              <span>Activités suivies</span>
              <b>12 actions</b>
            </div>
            <div className="activity-progress">
              <span style={{ width: "66%" }} />
            </div>
            <div className="target-foot">
              <span>8 terminées</span>
              <span>4 à réaliser</span>
            </div>
          </div>
        </Panel>
      </div>
      <div className="lower-grid">
        <Panel
          title="Ventes récentes"
          hint="Dernières opérations du jeu de démonstration"
          action={
            <button
              className="text-button"
              onClick={() => {
                window.history.pushState({}, "", "/ventes");
                window.dispatchEvent(new PopStateEvent("popstate"));
              }}
            >
              Voir toutes les ventes <ArrowRight size={13} />
            </button>
          }
        >
          <div className="table-scroll">
            <table className="mini-table">
              <thead>
                <tr>
                  <th>CLIENT</th>
                  <th>OFFRE</th>
                  <th>DATE</th>
                  <th>MONTANT</th>
                  <th>STATUT</th>
                </tr>
              </thead>
              <tbody>
                {latestSales.map((sale) => (
                  <tr key={sale.id} onClick={() => openSale(sale)}>
                    <td>
                      <span className="table-entity">
                        <i className="entity-mark">
                          {sale.customer.slice(0, 1)}
                        </i>
                        <span>
                          <b>{sale.customer}</b>
                          <small>{sale.id}</small>
                        </span>
                      </span>
                    </td>
                    <td>{sale.item}</td>
                    <td>{formatDate(sale.date)}</td>
                    <td className="money-cell">
                      {formatMoney(sale.amount, true)}
                    </td>
                    <td>
                      <StatusBadge
                        tone={
                          sale.status === "Confirmée"
                            ? "green"
                            : sale.status === "En attente"
                              ? "amber"
                              : "red"
                        }
                      >
                        {sale.status}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel
          title="À suivre en priorité"
          hint="Suggestion indicative · à valider par le responsable"
          action={<Sparkles size={15} className="teal-icon" />}
        >
          <div className="recommendation-list">
            <div className="recommendation-card">
              <span className="recommendation-icon">
                <CircleAlert size={15} />
              </span>
              <div className="recommendation-copy">
                <b>{topRecommendation.title}</b>
                <p>{topRecommendation.reason}</p>
                <span className="recommendation-meta">
                  <Clock3 size={11} /> Confiance indicative :{" "}
                  {topRecommendation.confidence}%
                </span>
              </div>
            </div>
            <div className="recommendation-card">
              <span className="recommendation-icon">
                <Activity size={15} />
              </span>
              <div className="recommendation-copy">
                <b>
                  {
                    scopedOpps.filter(
                      (opportunity) => opportunity.due <= "2026-11-30",
                    ).length
                  }{" "}
                  opportunités à échéance proche
                </b>
                <p>
                  Vérifier les prochaines étapes avant les dates annoncées,
                  notamment les offres en négociation.
                </p>
                <span className="recommendation-meta">
                  Période : novembre 2026
                </span>
              </div>
            </div>
          </div>
        </Panel>
      </div>
      <div className="dashboard-disclaimer">
        <Sparkles size={13} />
        <span>
          Les chiffres, objectifs et recommandations ci-dessus sont fictifs et
          servent uniquement à illustrer le prototype.
        </span>
      </div>
    </>
  );
}
