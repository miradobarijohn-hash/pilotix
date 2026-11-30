import { useMemo, useState } from "react";
import {
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  Download,
  Plus,
  Search,
} from "lucide-react";
import { PageTitle, Panel, StatCard, StatusBadge } from "../components/Shared";
import SalesSectionTabs from "../components/SalesSectionTabs";
import { currentRep, sales, type Period, type Role } from "../data/demo";
import { formatDate, formatMoney } from "../lib/format";

type Props = {
  role: Role;
  period: Period;
  onDetail: (title: string, rows: [string, string][]) => void;
  onNavigate: (path: string) => void;
};
export default function SalesPage({
  role,
  period,
  onDetail,
  onNavigate,
}: Props) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("Tous les statuts");
  const [kind, setKind] = useState("Tous les types");
  const [sortHigh, setSortHigh] = useState(true);
  const from =
    period === "30 jours"
      ? "2026-10-11"
      : period === "90 jours"
        ? "2026-08-12"
        : "2026-01-01";
  const rows = useMemo(
    () =>
      sales
        .filter((sale) => {
          const roleMatch = role === "Responsable" || sale.owner === currentRep;
          const textMatch =
            `${sale.id} ${sale.customer} ${sale.item} ${sale.owner}`
              .toLowerCase()
              .includes(query.toLowerCase());
          return (
            roleMatch &&
            sale.date >= from &&
            textMatch &&
            (status === "Tous les statuts" || sale.status === status) &&
            (kind === "Tous les types" || sale.kind === kind.slice(0, -1))
          );
        })
        .sort((a, b) => (sortHigh ? b.amount - a.amount : a.amount - b.amount)),
    [role, from, query, status, kind, sortHigh],
  );
  const total = rows
    .filter((row) => row.status === "Confirmée")
    .reduce((sum, row) => sum + row.amount, 0);
  const confirmedCount = rows.filter(
    (row) => row.status === "Confirmée",
  ).length;
  const pendingCount = rows.filter((row) => row.status === "En attente").length;
  const showDetail = (sale: (typeof sales)[number]) =>
    onDetail(`Vente ${sale.id}`, [
      ["Client", sale.customer],
      ["Produit / service", sale.item],
      ["Catégorie", sale.kind],
      ["Commercial", sale.owner],
      ["Date", formatDate(sale.date)],
      ["Montant fictif", formatMoney(sale.amount)],
      ["Statut", sale.status],
    ]);
  const exportCsv = () => {
    const content = [
      "Référence;Client;Offre;Type;Commercial;Date;Montant MGA;Statut",
      ...rows.map((row) =>
        [
          row.id,
          row.customer,
          row.item,
          row.kind,
          row.owner,
          row.date,
          row.amount,
          row.status,
        ].join(";"),
      ),
    ].join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob(["\ufeff", content], { type: "text/csv;charset=utf-8" }),
    );
    link.download = "ventes-demo-pilotix.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  };
  return (
    <>
      <PageTitle
        eyebrow="ACTIVITÉ COMMERCIALE"
        title="Ventes"
        subtitle="Consultez les opérations, leurs statuts et leur contribution aux résultats."
        action={
          <>
            <button className="button" onClick={exportCsv}>
              <Download size={14} /> Exporter CSV
            </button>
            <button
              className="button primary"
              onClick={() =>
                onDetail("Nouvelle vente — démonstration", [
                  ["Mode", "Prototype frontend"],
                  [
                    "Action",
                    "La création réelle sera branchée à une API ultérieurement",
                  ],
                  ["Jeu de données", "Local et fictif"],
                ])
              }
            >
              <Plus size={14} /> Nouvelle vente
            </button>
          </>
        }
      />
      <SalesSectionTabs active="ventes" onNavigate={onNavigate} />
      <div className="stat-grid three-stats">
        <StatCard
          label="CA confirmé filtré"
          value={formatMoney(total, true)}
          change={`${period}`}
          trend="neutral"
          icon={<span>Ar</span>}
          detail="montant fictif"
        />
        <StatCard
          label="Ventes confirmées"
          value={String(confirmedCount)}
          change="dans la sélection"
          trend="neutral"
          icon={<span>✓</span>}
          detail="hors annulations"
        />
        <StatCard
          label="En attente"
          value={String(pendingCount)}
          change="à vérifier"
          trend="neutral"
          icon={<span>◷</span>}
          detail="selon le filtre actif"
        />
      </div>
      <div className="toolbar">
        <label className="input-wrap">
          <Search size={14} />
          <input
            placeholder="Rechercher une vente ou un client…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <select
          className="select-control"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        >
          <option>Tous les statuts</option>
          <option>Confirmée</option>
          <option>En attente</option>
          <option>Annulée</option>
        </select>
        <select
          className="select-control"
          value={kind}
          onChange={(event) => setKind(event.target.value)}
        >
          <option>Tous les types</option>
          <option>Produits</option>
          <option>Services</option>
        </select>
        <span className="toolbar-spacer" />
        <span className="table-count">
          {rows.length} résultat{rows.length > 1 ? "s" : ""}
        </span>
      </div>
      <Panel
        className="table-panel"
        title="Registre des ventes"
        hint="Cliquez sur une ligne pour ouvrir la fiche détaillée."
        action={
          <button
            className="icon-button"
            title="Inverser le tri du montant"
            onClick={() => setSortHigh(!sortHigh)}
          >
            {sortHigh ? (
              <ArrowDownWideNarrow size={16} />
            ) : (
              <ArrowUpWideNarrow size={16} />
            )}
          </button>
        }
      >
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>RÉFÉRENCE</th>
                <th>CLIENT</th>
                <th>PRODUIT / SERVICE</th>
                <th>COMMERCIAL</th>
                <th>DATE</th>
                <th>MONTANT</th>
                <th>STATUT</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((sale) => (
                <tr key={sale.id} onClick={() => showDetail(sale)}>
                  <td>
                    <strong className="ref-text">{sale.id}</strong>
                  </td>
                  <td>
                    <span className="table-entity">
                      <i className="entity-mark">{sale.customer.slice(0, 1)}</i>
                      <span>
                        <b>{sale.customer}</b>
                      </span>
                    </span>
                  </td>
                  <td>
                    <span className="table-entity">
                      <span
                        className={`type-marker ${sale.kind === "Service" ? "service" : "product"}`}
                      >
                        {sale.kind === "Service" ? "S" : "P"}
                      </span>
                      <span>{sale.item}</span>
                    </span>
                  </td>
                  <td>{sale.owner}</td>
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
          {rows.length === 0 && (
            <div className="empty-state">
              Aucune vente ne correspond à ces filtres.
            </div>
          )}
        </div>
        <div className="table-pagination">
          <span>Affichage de {rows.length} ventes fictives</span>
          <span>
            Source : jeu local de démonstration · période {period.toLowerCase()}
          </span>
        </div>
      </Panel>
    </>
  );
}
