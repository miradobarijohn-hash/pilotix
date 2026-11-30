import { useMemo, useState, type FormEvent } from "react";
import { ArrowRight, FileText, Plus, Search } from "lucide-react";
import { PageTitle, Panel, StatCard, StatusBadge } from "../components/Shared";
import SalesSectionTabs from "../components/SalesSectionTabs";
import {
  catalog,
  clients,
  currentRep,
  type Period,
  type Role,
} from "../data/demo";
import {
  calculateDocumentAmounts,
  type QuoteRecord,
  type QuoteStatus,
} from "../data/operations-demo";
import { formatDate, formatMoney } from "../lib/format";

type Props = {
  role: Role;
  period: Period;
  onDetail: (title: string, rows: [string, string][]) => void;
  onNavigate: (path: string) => void;
  quotes: QuoteRecord[];
  setQuotes: (quotes: QuoteRecord[]) => void;
};

const customerOptions = clients.filter((client) => client.kind === "Client");

function tone(status: QuoteStatus): "neutral" | "blue" | "green" | "red" {
  if (status === "Accepté") return "green";
  if (status === "Envoyé") return "blue";
  if (status === "Refusé") return "red";
  return "neutral";
}

export default function QuotesPage({
  role,
  onDetail,
  onNavigate,
  quotes,
  setQuotes,
}: Props) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("Tous les statuts");
  const [formOpen, setFormOpen] = useState(false);
  const [customer, setCustomer] = useState(customerOptions[0]?.company ?? "");
  const [offerId, setOfferId] = useState(catalog[0]?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [taxRate, setTaxRate] = useState(0);
  const [validUntil, setValidUntil] = useState("2026-12-12");
  const [statusById, setStatusById] = useState<Record<string, QuoteStatus>>({});
  const offer = catalog.find((item) => item.id === offerId) ?? catalog[0];
  const lines = offer
    ? [
        {
          id: "L-DRAFT",
          description: offer.name,
          quantity,
          unitPrice: offer.price,
        },
      ]
    : [];
  const amounts = calculateDocumentAmounts(lines, taxRate);
  const visible = useMemo(
    () =>
      quotes
        .filter((quote) => role === "Responsable" || quote.owner === currentRep)
        .filter((quote) => {
          const status = statusById[quote.id] ?? quote.status;
          return (
            `${quote.id} ${quote.customer} ${quote.owner}`
              .toLowerCase()
              .includes(query.toLowerCase()) &&
            (statusFilter === "Tous les statuts" || status === statusFilter)
          );
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [quotes, role, query, statusFilter, statusById],
  );
  const accepted = visible.filter(
    (quote) => (statusById[quote.id] ?? quote.status) === "Accepté",
  ).length;
  const totalValue = visible.reduce(
    (sum, quote) =>
      sum + calculateDocumentAmounts(quote.lines, quote.taxRate).total,
    0,
  );

  const createQuote = (event: FormEvent) => {
    event.preventDefault();
    if (!offer || !customer || quantity < 1) return;
    const createdAt = new Date().toISOString().slice(0, 10);
    const quote: QuoteRecord = {
      id: `DV-DEMO-${String(Date.now()).slice(-4)}`,
      customer,
      owner: role === "Commercial" ? currentRep : "Tiana Rakoto",
      createdAt,
      validUntil,
      status: "Brouillon",
      taxRate,
      lines: [
        {
          id: `L-${Date.now()}`,
          description: offer.name,
          quantity,
          unitPrice: offer.price,
        },
      ],
    };
    setQuotes([quote, ...quotes]);
    setStatusById((current) => ({ ...current, [quote.id]: "Brouillon" }));
    setFormOpen(false);
    setQuery(quote.id);
  };
  const showQuote = (quote: QuoteRecord) => {
    const total = calculateDocumentAmounts(quote.lines, quote.taxRate);
    onDetail(`Devis ${quote.id}`, [
      ["Client", quote.customer],
      ["Commercial", quote.owner],
      ["Créé le", formatDate(quote.createdAt)],
      ["Valable jusqu’au", formatDate(quote.validUntil)],
      ["Statut", statusById[quote.id] ?? quote.status],
      [
        "Détail",
        quote.lines
          .map((line) => `${line.description} × ${line.quantity}`)
          .join(" ; "),
      ],
      ["Sous-total", formatMoney(total.subtotal)],
      ["Taxe indicative", `${quote.taxRate}% · à confirmer`],
      ["Total de démonstration", formatMoney(total.total)],
    ]);
  };

  return (
    <>
      <PageTitle
        eyebrow="VENTES · DOCUMENTS COMMERCIAUX"
        title="Devis"
        subtitle="Préparez et suivez des propositions commerciales de démonstration."
        action={
          <button className="button primary" onClick={() => setFormOpen(true)}>
            <Plus size={14} /> Nouveau devis
          </button>
        }
      />
      <SalesSectionTabs active="devis" onNavigate={onNavigate} />
      <div className="document-notice">
        <FileText size={14} />
        <span>
          Documents de démonstration seulement : ils ne sont pas numérotés selon
          une règle légale et ne sont ni envoyés ni conservés sur un serveur.
        </span>
      </div>
      <div className="stat-grid three-stats">
        <StatCard
          label="Devis visibles"
          value={String(visible.length)}
          change="jeu de démo"
          trend="neutral"
          icon={<FileText size={16} />}
          detail="tous statuts"
        />
        <StatCard
          label="Acceptés"
          value={String(accepted)}
          change="statut local"
          trend="neutral"
          icon={<span>✓</span>}
          detail="à convertir en facture si validé"
        />
        <StatCard
          label="Valeur proposée"
          value={formatMoney(totalValue, true)}
          change="taxes indicatives"
          trend="neutral"
          icon={<span>Ar</span>}
          detail="valeur totale des devis visibles"
        />
      </div>
      <div className="toolbar">
        <label className="input-wrap">
          <Search size={14} />
          <input
            placeholder="Référence, client ou commercial…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <select
          className="select-control"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
        >
          <option>Tous les statuts</option>
          <option>Brouillon</option>
          <option>Envoyé</option>
          <option>Accepté</option>
          <option>Refusé</option>
        </select>
        <span className="toolbar-spacer" />
        <span className="table-count">{visible.length} devis</span>
      </div>
      <Panel
        title="Registre des devis"
        hint="Cliquer sur une ligne pour consulter le détail ; changer le statut affecte seulement cette session."
      >
        <div className="table-scroll">
          <table className="data-table operations-table">
            <thead>
              <tr>
                <th>RÉFÉRENCE</th>
                <th>CLIENT</th>
                <th>OFFRE</th>
                <th>CRÉATION</th>
                <th>VALIDITÉ</th>
                <th>TOTAL DÉMO</th>
                <th>STATUT</th>
                <th>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((quote) => {
                const total = calculateDocumentAmounts(
                  quote.lines,
                  quote.taxRate,
                ).total;
                const currentStatus = statusById[quote.id] ?? quote.status;
                return (
                  <tr key={quote.id} onClick={() => showQuote(quote)}>
                    <td>
                      <strong className="ref-text">{quote.id}</strong>
                    </td>
                    <td>
                      <b>{quote.customer}</b>
                      <small className="cell-subtitle">{quote.owner}</small>
                    </td>
                    <td>
                      {quote.lines.map((line) => line.description).join(", ")}
                    </td>
                    <td>{formatDate(quote.createdAt)}</td>
                    <td>{formatDate(quote.validUntil)}</td>
                    <td className="money-cell">{formatMoney(total, true)}</td>
                    <td>
                      <select
                        className="inline-stage"
                        aria-label={`Statut du devis ${quote.id}`}
                        value={currentStatus}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => {
                          const nextStatus = event.target.value as QuoteStatus;
                          setStatusById((current) => ({
                            ...current,
                            [quote.id]: nextStatus,
                          }));
                          setQuotes(
                            quotes.map((item) =>
                              item.id === quote.id
                                ? { ...item, status: nextStatus }
                                : item,
                            ),
                          );
                        }}
                      >
                        <option>Brouillon</option>
                        <option>Envoyé</option>
                        <option>Accepté</option>
                        <option>Refusé</option>
                      </select>
                      <span className="visually-hidden">
                        <StatusBadge tone={tone(currentStatus)}>
                          {currentStatus}
                        </StatusBadge>
                      </span>
                    </td>
                    <td>
                      {currentStatus === "Accepté" ? (
                        <button
                          className="text-button"
                          onClick={(event) => {
                            event.stopPropagation();
                            onNavigate("/facturation");
                          }}
                        >
                          Facturer <ArrowRight size={12} />
                        </button>
                      ) : (
                        <button
                          className="text-button"
                          onClick={(event) => {
                            event.stopPropagation();
                            showQuote(quote);
                          }}
                        >
                          Détail
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {visible.length === 0 && (
            <div className="empty-state">
              Aucun devis ne correspond à ces filtres.
            </div>
          )}
        </div>
      </Panel>
      <div className="page-footnote">
        Le taux de taxe commence à 0 % et est configurable : vérifier le régime
        fiscal, les mentions et le modèle de numérotation avec l’entreprise.
      </div>

      {formOpen && (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setFormOpen(false);
          }}
        >
          <section
            className="detail-dialog operation-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="quote-form-title"
          >
            <div className="dialog-head">
              <div>
                <p className="eyebrow">DOCUMENT DE DÉMONSTRATION</p>
                <h2 id="quote-form-title">Nouveau devis</h2>
              </div>
              <button
                className="icon-button"
                onClick={() => setFormOpen(false)}
                aria-label="Fermer"
              >
                ×
              </button>
            </div>
            <form className="operation-form" onSubmit={createQuote}>
              <label>
                Client
                <select
                  required
                  value={customer}
                  onChange={(event) => setCustomer(event.target.value)}
                >
                  {customerOptions.map((client) => (
                    <option key={client.id} value={client.company}>
                      {client.company}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Produit ou service
                <select
                  value={offerId}
                  onChange={(event) => setOfferId(event.target.value)}
                >
                  {catalog.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · {item.kind}
                    </option>
                  ))}
                </select>
              </label>
              <div className="operation-form-row">
                <label>
                  Quantité
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={quantity}
                    onChange={(event) =>
                      setQuantity(Math.max(1, Number(event.target.value)))
                    }
                  />
                </label>
                <label>
                  Taxe indicative (%)
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    value={taxRate}
                    onChange={(event) =>
                      setTaxRate(Math.max(0, Number(event.target.value)))
                    }
                  />
                </label>
              </div>
              <label>
                Valable jusqu’au
                <input
                  type="date"
                  required
                  value={validUntil}
                  onChange={(event) => setValidUntil(event.target.value)}
                />
              </label>
              <div className="document-total-preview">
                <span>Total calculé · démo</span>
                <b>{formatMoney(amounts.total)}</b>
              </div>
              <div className="operation-form-actions">
                <button
                  type="button"
                  className="button"
                  onClick={() => setFormOpen(false)}
                >
                  Annuler
                </button>
                <button type="submit" className="button primary">
                  Créer le brouillon
                </button>
              </div>
            </form>
            <div className="operation-modal-note">
              Les données sont conservées dans l’état du prototype uniquement ;
              aucune offre n’est envoyée au client.
            </div>
          </section>
        </div>
      )}
    </>
  );
}
