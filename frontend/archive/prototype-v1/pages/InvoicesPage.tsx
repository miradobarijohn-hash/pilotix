import { useMemo, useState, type FormEvent } from "react";
import {
  ArrowRight,
  FileCheck2,
  Plus,
  ReceiptText,
  Search,
} from "lucide-react";
import { PageTitle, Panel, StatCard, StatusBadge } from "../components/Shared";
import SalesSectionTabs from "../components/SalesSectionTabs";
import { currentRep, type Period, type Role } from "../data/demo";
import {
  calculateDocumentAmounts,
  type InvoiceRecord,
  type InvoiceStatus,
  type QuoteRecord,
} from "../data/operations-demo";
import { formatDate, formatMoney } from "../lib/format";

type Props = {
  role: Role;
  period: Period;
  onDetail: (title: string, rows: [string, string][]) => void;
  onNavigate: (path: string) => void;
  quotes: QuoteRecord[];
  invoices: InvoiceRecord[];
  setInvoices: (invoices: InvoiceRecord[]) => void;
};

function tone(
  status: InvoiceStatus,
): "neutral" | "green" | "amber" | "red" | "blue" {
  if (status === "Payée") return "green";
  if (status === "En retard") return "red";
  if (status === "Impayée") return "amber";
  if (status === "Brouillon") return "neutral";
  return "blue";
}

export default function InvoicesPage({
  role,
  onDetail,
  onNavigate,
  quotes,
  invoices,
  setInvoices,
}: Props) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("Tous les statuts");
  const [formOpen, setFormOpen] = useState(false);
  const [quoteId, setQuoteId] = useState("");
  const [dueAt, setDueAt] = useState("2026-12-15");
  const [statusById, setStatusById] = useState<Record<string, InvoiceStatus>>(
    {},
  );
  const acceptedQuotes = quotes.filter(
    (quote) =>
      quote.status === "Accepté" &&
      !invoices.some((invoice) => invoice.quoteId === quote.id),
  );
  const selectedQuote =
    acceptedQuotes.find((quote) => quote.id === quoteId) ?? acceptedQuotes[0];
  const visible = useMemo(
    () =>
      invoices
        .filter(
          (invoice) => role === "Responsable" || invoice.owner === currentRep,
        )
        .filter((invoice) => {
          const status = statusById[invoice.id] ?? invoice.status;
          return (
            `${invoice.id} ${invoice.customer} ${invoice.owner} ${invoice.quoteId ?? ""}`
              .toLowerCase()
              .includes(query.toLowerCase()) &&
            (statusFilter === "Tous les statuts" || status === statusFilter)
          );
        })
        .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)),
    [invoices, role, query, statusFilter, statusById],
  );
  const outstanding = visible
    .filter((invoice) => (statusById[invoice.id] ?? invoice.status) !== "Payée")
    .reduce(
      (sum, invoice) =>
        sum + calculateDocumentAmounts(invoice.lines, invoice.taxRate).total,
      0,
    );
  const paidCount = visible.filter(
    (invoice) => (statusById[invoice.id] ?? invoice.status) === "Payée",
  ).length;

  const createInvoice = (event: FormEvent) => {
    event.preventDefault();
    if (!selectedQuote) return;
    const today = new Date().toISOString().slice(0, 10);
    const invoice: InvoiceRecord = {
      id: `FC-DEMO-${String(Date.now()).slice(-4)}`,
      quoteId: selectedQuote.id,
      customer: selectedQuote.customer,
      owner: selectedQuote.owner,
      issuedAt: today,
      dueAt,
      status: "Brouillon",
      taxRate: selectedQuote.taxRate,
      lines: selectedQuote.lines.map((line) => ({
        ...line,
        id: `L-${Date.now()}-${line.id}`,
      })),
    };
    setInvoices([invoice, ...invoices]);
    setStatusById((current) => ({ ...current, [invoice.id]: "Brouillon" }));
    setFormOpen(false);
    setQuery(invoice.id);
  };
  const showInvoice = (invoice: InvoiceRecord) => {
    const amounts = calculateDocumentAmounts(invoice.lines, invoice.taxRate);
    onDetail(`Facture ${invoice.id}`, [
      ["Client", invoice.customer],
      ["Commercial", invoice.owner],
      ["Devis source", invoice.quoteId ?? "Non rattaché"],
      ["Date d’émission · démo", formatDate(invoice.issuedAt)],
      ["Échéance", formatDate(invoice.dueAt)],
      ["Statut local", statusById[invoice.id] ?? invoice.status],
      [
        "Lignes",
        invoice.lines
          .map((line) => `${line.description} × ${line.quantity}`)
          .join(" ; "),
      ],
      ["Montant total indicatif", formatMoney(amounts.total)],
      ["Taxe indicative", `${invoice.taxRate}% · à vérifier`],
    ]);
  };

  return (
    <>
      <PageTitle
        eyebrow="VENTES · DOCUMENTS COMPTABLES"
        title="Facturation"
        subtitle="Suivez les brouillons et états de paiement dans le scénario de démonstration."
        action={
          <button
            className="button primary"
            onClick={() => {
              setQuoteId(acceptedQuotes[0]?.id ?? "");
              setFormOpen(true);
            }}
            disabled={acceptedQuotes.length === 0}
          >
            <Plus size={14} /> Facturer un devis accepté
          </button>
        }
      />
      <SalesSectionTabs active="facturation" onNavigate={onNavigate} />
      <div className="document-notice warning">
        <ReceiptText size={14} />
        <span>
          Les documents sont fictifs : aucune facture légale, écriture
          comptable, transmission fiscale ni relance de paiement n’est réalisée.
        </span>
      </div>
      <div className="stat-grid three-stats">
        <StatCard
          label="Factures visibles"
          value={String(visible.length)}
          change="jeu de démo"
          trend="neutral"
          icon={<ReceiptText size={16} />}
          detail="tous statuts"
        />
        <StatCard
          label="Montant non réglé"
          value={formatMoney(outstanding, true)}
          change="indicatif"
          trend="neutral"
          icon={<span>Ar</span>}
          detail="inclut les brouillons"
        />
        <StatCard
          label="Payées"
          value={String(paidCount)}
          change="statut local"
          trend="neutral"
          icon={<FileCheck2 size={16} />}
          detail="aucun paiement réel vérifié"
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
          <option>Impayée</option>
          <option>Payée</option>
          <option>En retard</option>
        </select>
        <span className="toolbar-spacer" />
        <span className="table-count">{visible.length} factures</span>
      </div>
      <Panel
        title="Registre de facturation"
        hint="Les statuts de paiement ne sont que des états de présentation modifiables localement."
      >
        <div className="table-scroll">
          <table className="data-table operations-table">
            <thead>
              <tr>
                <th>RÉFÉRENCE</th>
                <th>CLIENT</th>
                <th>DEVIS SOURCE</th>
                <th>ÉMISSION</th>
                <th>ÉCHÉANCE</th>
                <th>MONTANT</th>
                <th>STATUT</th>
                <th>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((invoice) => {
                const currentStatus = statusById[invoice.id] ?? invoice.status;
                const total = calculateDocumentAmounts(
                  invoice.lines,
                  invoice.taxRate,
                ).total;
                return (
                  <tr key={invoice.id} onClick={() => showInvoice(invoice)}>
                    <td>
                      <strong className="ref-text">{invoice.id}</strong>
                    </td>
                    <td>
                      <b>{invoice.customer}</b>
                      <small className="cell-subtitle">{invoice.owner}</small>
                    </td>
                    <td>{invoice.quoteId ?? "—"}</td>
                    <td>{formatDate(invoice.issuedAt)}</td>
                    <td>{formatDate(invoice.dueAt)}</td>
                    <td className="money-cell">{formatMoney(total, true)}</td>
                    <td>
                      <select
                        className="inline-stage"
                        aria-label={`Statut de la facture ${invoice.id}`}
                        value={currentStatus}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => {
                          const nextStatus = event.target
                            .value as InvoiceStatus;
                          setStatusById((current) => ({
                            ...current,
                            [invoice.id]: nextStatus,
                          }));
                          setInvoices(
                            invoices.map((item) =>
                              item.id === invoice.id
                                ? { ...item, status: nextStatus }
                                : item,
                            ),
                          );
                        }}
                      >
                        <option>Brouillon</option>
                        <option>Impayée</option>
                        <option>Payée</option>
                        <option>En retard</option>
                      </select>
                      <span className="visually-hidden">
                        <StatusBadge tone={tone(currentStatus)}>
                          {currentStatus}
                        </StatusBadge>
                      </span>
                    </td>
                    <td>
                      <button
                        className="text-button"
                        onClick={(event) => {
                          event.stopPropagation();
                          showInvoice(invoice);
                        }}
                      >
                        Aperçu <ArrowRight size={12} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {visible.length === 0 && (
            <div className="empty-state">
              Aucune facture ne correspond à ces filtres.
            </div>
          )}
        </div>
      </Panel>
      <div className="page-footnote">
        Les règles de numérotation, de taxes, les mentions requises et les
        échéances doivent être confirmées avec l’entreprise et son comptable.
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
            aria-labelledby="invoice-form-title"
          >
            <div className="dialog-head">
              <div>
                <p className="eyebrow">FACTURE · DÉMONSTRATION</p>
                <h2 id="invoice-form-title">Créer un brouillon</h2>
              </div>
              <button
                className="icon-button"
                onClick={() => setFormOpen(false)}
                aria-label="Fermer"
              >
                ×
              </button>
            </div>
            {selectedQuote ? (
              <form className="operation-form" onSubmit={createInvoice}>
                <label>
                  Devis accepté
                  <select
                    value={selectedQuote.id}
                    onChange={(event) => setQuoteId(event.target.value)}
                  >
                    {acceptedQuotes.map((quote) => (
                      <option key={quote.id} value={quote.id}>
                        {quote.id} · {quote.customer} ·{" "}
                        {formatMoney(
                          calculateDocumentAmounts(quote.lines, quote.taxRate)
                            .total,
                        )}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Date d’échéance
                  <input
                    type="date"
                    required
                    value={dueAt}
                    onChange={(event) => setDueAt(event.target.value)}
                  />
                </label>
                <div className="document-total-preview">
                  <span>Total repris du devis</span>
                  <b>
                    {formatMoney(
                      calculateDocumentAmounts(
                        selectedQuote.lines,
                        selectedQuote.taxRate,
                      ).total,
                    )}
                  </b>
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
            ) : (
              <div className="empty-state">
                Aucun devis accepté disponible.{" "}
                <button
                  className="text-button"
                  onClick={() => {
                    setFormOpen(false);
                    onNavigate("/devis");
                  }}
                >
                  Ouvrir les devis <ArrowRight size={12} />
                </button>
              </div>
            )}
            <div className="operation-modal-note">
              Le brouillon est conservé dans l’état du frontend uniquement.
              Aucun numéro officiel ni paiement n’est généré.
            </div>
          </section>
        </div>
      )}
    </>
  );
}
