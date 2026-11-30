import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlarmClock,
  Banknote,
  CheckCircle2,
  Eye,
  FileDown,
  FileMinus2,
  FilePlus2,
  FileText,
  Lock,
  Pencil,
  Plus,
  Receipt,
  Send,
  Sparkles,
  Stamp,
  Trash2,
  Wallet,
} from "lucide-react";
import type { ApiError, Page } from "../../api/client";
import { useApi, useApiMutation } from "../../api/hooks";
import { useAuth } from "../../auth/AuthProvider";
import {
  Badge,
  Button,
  Callout,
  Chips,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  FormError,
  Input,
  Modal,
  PageHeader,
  Pagination,
  Progress,
  SearchInput,
  Segmented,
  Select,
  Skeleton,
  Stat,
  StatusBadge,
  Textarea,
  confirm,
  type Column,
} from "../../components/ui";
import { addDays, date, dateTime, isoDay, money, moneyShort, num, pct, plural } from "../../lib/format";
import {
  AccountPicker,
  LinesEditor,
  LinesTable,
  PAGE_SIZE,
  SendDocModal,
  TotalsBox,
  computeTotals,
  daysFromToday,
  emptyLine,
  lineFromDoc,
  linesPayload,
  newKey,
  openDocumentPdf,
  useActiveProducts,
  useDebounced,
  useDocSettings,
  useIdempotentPost,
  useTeam,
  validateLines,
  type AccountDetail,
  type AccountLite,
  type DraftLine,
  type Invoice,
} from "./shared";

type Summary = { byStatus: Record<string, { count: number; balance: number }>; unpaid: number };

const STATUSES = ["Brouillon", "Impayée", "Partiellement payée", "En retard", "Payée", "Annulée par avoir"] as const;
const METHODS = ["Virement", "Espèces", "Chèque", "Mobile Money", "Carte"] as const;
const OPEN_STATUSES = new Set(["Impayée", "Partiellement payée", "En retard"]);

const invoiceLabel = (i: Pick<Invoice, "number" | "kind">) => i.number ?? (i.kind === "avoir" ? "Avoir" : "Brouillon");

/** Jours de retard (> 0) d'une facture ouverte, sinon null. */
function lateDays(i: Invoice): number | null {
  if (i.kind !== "facture" || i.balance <= 0 || !OPEN_STATUSES.has(i.status)) return null;
  const d = daysFromToday(i.dueAt);
  return d !== null && d < 0 ? -d : null;
}

export default function InvoicesPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { canWrite } = useAuth();
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState<"facture" | "avoir" | "tous">("facture");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<{ invoice: Invoice | null } | null>(null);
  const q = useDebounced(search, 300);
  useEffect(() => setPage(1), [status, kind, q]);

  const summary = useApi<Summary>("/invoices/summary");
  const list = useApi<Page<Invoice>>("/invoices", {
    page,
    pageSize: PAGE_SIZE,
    status: status || undefined,
    kind: kind === "tous" ? undefined : kind,
    q: q || undefined,
  });

  const s = summary.data;
  const by = (k: string) => s?.byStatus[k] ?? { count: 0, balance: 0 };
  const openCount = by("Impayée").count + by("Partiellement payée").count + by("En retard").count;

  const cols: Column<Invoice>[] = [
    {
      key: "number",
      header: "Numéro",
      render: (r) => (
        <div>
          <span className="mono small strong">{invoiceLabel(r)}</span>
          {r.kind === "avoir" && <div className="cell-sub">Avoir</div>}
        </div>
      ),
      sortValue: (r) => r.number ?? "",
    },
    { key: "account", header: "Client", render: (r) => <span className="cell-main">{r.accountName ?? "—"}</span>, sortValue: (r) => r.accountName ?? "" },
    { key: "issuedAt", header: "Émise le", hideBelow: 900, className: "nowrap", render: (r) => date(r.issuedAt), sortValue: (r) => r.issuedAt ?? "" },
    {
      key: "dueAt",
      header: "Échéance",
      hideBelow: 760,
      className: "nowrap",
      render: (r) => {
        const late = lateDays(r);
        return late ? (
          <span className="overdue" title={`${late} jours de retard`}>
            {date(r.dueAt)} · {late} j
          </span>
        ) : (
          date(r.dueAt)
        );
      },
      sortValue: (r) => r.dueAt ?? "",
    },
    { key: "total", header: "Total TTC", align: "right", hideBelow: 600, render: (r) => money(r.total), sortValue: (r) => r.total },
    {
      key: "balance",
      header: "Reste dû",
      align: "right",
      render: (r) => (r.kind === "avoir" || r.status === "Annulée par avoir" ? <span className="faint">—</span> : <span className={lateDays(r) ? "overdue" : r.balance > 0 ? "strong" : "faint"}>{money(r.balance)}</span>),
      sortValue: (r) => r.balance,
    },
    { key: "status", header: "Statut", render: (r) => <StatusBadge status={r.status} /> },
  ];

  return (
    <div className="stack" style={{ gap: 18 }}>
      <PageHeader
        title="Facturation"
        subtitle="Factures, encaissements, relances et avoirs. Une facture émise est définitive : elle se corrige par un avoir."
        actions={
          canWrite && (
            <Button variant="primary" icon={<Plus />} onClick={() => setForm({ invoice: null })}>
              Nouvelle facture
            </Button>
          )
        }
      />

      {summary.error ? (
        <Callout tone="danger">Synthèse indisponible : {summary.error.userMessage}</Callout>
      ) : (
        <div className="grid-4">
          <Stat loading={!s} icon={<Wallet />} label="Encours à encaisser" value={moneyShort(s?.unpaid)} foot={s ? plural(openCount, "facture ouverte", "factures ouvertes") : undefined} onClick={() => setStatus("")} />
          <Stat
            loading={!s}
            icon={<AlarmClock />}
            label="En retard"
            value={<span className={by("En retard").count ? "text-danger" : undefined}>{moneyShort(by("En retard").balance)}</span>}
            foot={s ? plural(by("En retard").count, "facture") : undefined}
            onClick={() => setStatus("En retard")}
          />
          <Stat
            loading={!s}
            icon={<Receipt />}
            label="Non échues"
            value={moneyShort(by("Impayée").balance + by("Partiellement payée").balance)}
            foot={s ? `${plural(by("Impayée").count, "impayée")} · ${num(by("Partiellement payée").count)} partielle(s)` : undefined}
            onClick={() => setStatus("Impayée")}
          />
          <Stat
            loading={!s}
            icon={<CheckCircle2 />}
            label="Payées"
            value={num(by("Payée").count)}
            foot={s ? `${num(by("Brouillon").count)} brouillon(s) à émettre` : undefined}
            onClick={() => setStatus("Payée")}
          />
        </div>
      )}

      <div className="filters">
        <SearchInput value={search} onChange={setSearch} placeholder="Numéro ou client…" />
        <Segmented
          label="Type de document"
          value={kind}
          onChange={setKind}
          options={[
            { value: "facture", label: "Factures" },
            { value: "avoir", label: "Avoirs" },
            { value: "tous", label: "Tous" },
          ]}
        />
      </div>
      <Chips options={[{ value: "", label: "Tous les statuts" }, ...STATUSES.map((x) => ({ value: x, label: x, count: s?.byStatus[x]?.count }))]} value={status} onChange={setStatus} />

      <div className="card card-flush animate-in">
        <DataTable
          columns={cols}
          rows={list.data?.items}
          rowKey={(r) => r.id}
          loading={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          onRowClick={(r) => navigate(`/facturation/${r.id}`)}
          selectedKey={id}
          empty={
            <EmptyState icon={<FileText />} title="Aucune facture ne correspond">
              {status === "En retard" ? "Aucune facture en retard : les encaissements sont à jour." : "Modifiez les filtres, ou créez une facture depuis un devis accepté."}
            </EmptyState>
          }
          footer={list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />}
        />
      </div>

      {id && <InvoiceDrawer key={id} id={id} onClose={() => navigate("/facturation")} onEdit={(invoice) => setForm({ invoice })} />}
      {form && <InvoiceForm invoice={form.invoice} onClose={() => setForm(null)} />}
    </div>
  );
}

/* ================================================================== fiche */
function InvoiceDrawer({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (i: Invoice) => void }) {
  const navigate = useNavigate();
  const { canWrite } = useAuth();
  const team = useTeam();
  const q = useApi<Invoice>(`/invoices/${id}`);
  const inv = q.data?.id === id ? q.data : undefined;
  const account = useApi<AccountDetail>(inv ? `/accounts/${inv.accountId}` : null);
  const [modal, setModal] = useState<null | "payment" | "credit" | "send" | "reminder">(null);
  const [draft, setDraft] = useState<{ message: string; method: string; model?: string } | null>(null);

  const invalidate = ["/invoices", "/sales", "/dashboard", "/stock", "/accounts"];
  const issue = useApiMutation<Invoice, void>("post", `/invoices/${id}/issue`, {
    invalidate,
    success: (r) => `Facture ${r.number} émise. Les ventes correspondantes sont confirmées.`,
  });
  const remove = useApiMutation<unknown, void>("del", `/invoices/${id}`, { invalidate: ["/invoices"], success: "Brouillon supprimé.", onSuccess: onClose });
  const send = useApiMutation<{ sentTo: string }, { body: unknown }>("post", `/invoices/${id}/send`, {
    invalidate: ["/invoices"],
    success: (r) => `Facture envoyée à ${r.sentTo}.`,
    silentError: true,
    onSuccess: () => setModal(null),
  });
  const reminderDraft = useApiMutation<{ message: string; method: string; model?: string }, void>("post", `/invoices/${id}/reminder-draft`, {
    onSuccess: (r) => {
      setDraft(r);
      setModal("reminder");
    },
  });
  const sendReminder = useApiMutation<{ sentTo: string }, { body: unknown }>("post", `/invoices/${id}/send-reminder`, {
    invalidate: ["/invoices"],
    success: (r) => `Relance envoyée à ${r.sentTo}.`,
    silentError: true,
    onSuccess: () => setModal(null),
  });

  if (q.error) {
    return (
      <Drawer open onClose={onClose} title="Facture">
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      </Drawer>
    );
  }

  const contact = account.data?.contacts.find((c) => c.isPrimary) ?? account.data?.contacts[0];
  const late = inv ? lateDays(inv) : null;
  const isDraft = inv?.status === "Brouillon";
  const isInvoice = inv?.kind === "facture";
  const canPay = !!inv && isInvoice && OPEN_STATUSES.has(inv.status) && inv.balance > 0;
  const filename = `${inv?.number ?? "facture"}.pdf`;
  const paidPct = inv && inv.total > 0 ? (inv.paidAmount / inv.total) * 100 : 0;

  const doIssue = async () => {
    if (!inv) return;
    const ok = await confirm({
      title: "Émettre cette facture ?",
      message: (
        <div className="stack-sm">
          <span>Un numéro définitif (FAC-…) lui sera attribué et l'échéance sera calculée selon vos conditions de paiement.</span>
          <span>Les ventes correspondantes seront confirmées et les produits sortiront du stock.</span>
          <strong>Une facture émise ne peut plus être modifiée ni supprimée : toute correction passera par un avoir.</strong>
        </div>
      ),
      confirmLabel: "Émettre la facture",
    });
    if (ok) issue.mutate();
  };
  const doDelete = async () => {
    if (await confirm({ title: "Supprimer ce brouillon ?", message: "Le brouillon sera définitivement supprimé. Aucun numéro de facture n'a encore été attribué.", danger: true, confirmLabel: "Supprimer" })) remove.mutate();
  };

  return (
    <Drawer
      open
      wide
      onClose={onClose}
      title={inv ? `${inv.kind === "avoir" ? "Avoir" : "Facture"} ${invoiceLabel(inv)}` : "Facture"}
      subtitle={
        inv && (
          <span className="row-wrap" style={{ gap: 8 }}>
            <StatusBadge status={inv.status} />
            {late && <Badge tone="danger">{late} jours de retard</Badge>}
            <Link to={`/${account.data?.kind === "prospect" ? "prospects" : "clients"}/${inv.accountId}`}>{inv.accountName}</Link>
          </span>
        )
      }
      footer={
        inv && (
          <div className="row-wrap" style={{ justifyContent: "flex-end", width: "100%" }}>
            <Button variant="ghost" icon={<Eye />} onClick={() => openDocumentPdf("invoices", inv.id, filename, "preview")}>
              Aperçu PDF
            </Button>
            <Button variant="ghost" icon={<FileDown />} onClick={() => openDocumentPdf("invoices", inv.id, filename, "download")}>
              Télécharger
            </Button>
          </div>
        )
      }
    >
      {!inv ? (
        <div className="stack">
          <Skeleton height={60} />
          <Skeleton height={160} />
          <Skeleton height={120} />
        </div>
      ) : (
        <div className="stack" style={{ gap: 18 }}>
          {isDraft ? (
            <Callout tone="info" title="Brouillon">
              Vérifiez les lignes et les montants, puis émettez la facture. Après émission, elle devient définitive (numérotation continue, aucune modification possible).
            </Callout>
          ) : isInvoice && inv.status !== "Annulée par avoir" ? (
            <p className="muted small row" style={{ margin: 0, gap: 6 }}>
              <Lock size={14} /> Facture émise : elle n'est plus modifiable. Pour corriger une erreur ou annuler une vente, créez un avoir.
            </p>
          ) : null}
          {inv.status === "Annulée par avoir" && <Callout tone="warning">Cette facture a été entièrement annulée par un avoir.</Callout>}
          {inv.kind === "avoir" && inv.creditedInvoiceId && (
            <Callout tone="info">
              Avoir émis sur la <Link to={`/facturation/${inv.creditedInvoiceId}`}>facture d'origine</Link>.{inv.terms ? ` Motif : ${inv.terms}` : ""}
            </Callout>
          )}

          {canWrite && (
            <div className="doc-actions">
              {isDraft && (
                <>
                  <Button variant="primary" icon={<Stamp />} loading={issue.isPending} onClick={doIssue}>
                    Émettre
                  </Button>
                  <Button icon={<Pencil />} onClick={() => onEdit(inv)}>
                    Modifier
                  </Button>
                  <Button variant="ghost" icon={<Trash2 />} loading={remove.isPending} onClick={doDelete}>
                    Supprimer
                  </Button>
                </>
              )}
              {canPay && (
                <Button variant="primary" icon={<Banknote />} onClick={() => setModal("payment")}>
                  Enregistrer un paiement
                </Button>
              )}
              {canPay && (
                <Button icon={<Sparkles />} loading={reminderDraft.isPending} onClick={() => reminderDraft.mutate()}>
                  Préparer une relance
                </Button>
              )}
              {!isDraft && isInvoice && (
                <Button icon={<Send />} onClick={() => setModal("send")}>
                  Envoyer
                </Button>
              )}
              {!isDraft && isInvoice && inv.status !== "Annulée par avoir" && (
                <Button variant="ghost" icon={<FileMinus2 />} onClick={() => setModal("credit")}>
                  Créer un avoir
                </Button>
              )}
            </div>
          )}

          <div className="doc-meta">
            <div>
              <div className="label">Total TTC</div>
              <div className="value num">{money(inv.total)}</div>
            </div>
            {isInvoice && inv.status !== "Annulée par avoir" && (
              <div>
                <div className="label">Reste dû</div>
                <div className={`value num ${late ? "overdue" : ""}`}>{money(inv.balance)}</div>
              </div>
            )}
            <div>
              <div className="label">Émise le</div>
              <div className="value">{inv.issuedAt ? date(inv.issuedAt) : "Non émise"}</div>
            </div>
            {isInvoice && (
              <div>
                <div className="label">Échéance</div>
                <div className={`value ${late ? "overdue" : ""}`}>{inv.dueAt ? date(inv.dueAt) : "À l'émission"}</div>
              </div>
            )}
            <div>
              <div className="label">Commercial</div>
              <div className="value truncate">{(inv.ownerId && team.names.get(inv.ownerId)) || "—"}</div>
            </div>
          </div>

          {isInvoice && !isDraft && inv.status !== "Annulée par avoir" && (
            <div>
              <div className="spread small" style={{ marginBottom: 6 }}>
                <span className="muted">
                  Encaissé {money(inv.paidAmount)} sur {money(inv.total)}
                </span>
                <span className="num strong">{pct(paidPct, 0)}</span>
              </div>
              <Progress value={paidPct} label="Part encaissée" />
            </div>
          )}

          <div>
            <div className="section-title">Lignes</div>
            <LinesTable lines={inv.lines} />
          </div>
          <div style={{ maxWidth: 380, marginLeft: "auto", width: "100%" }}>
            <TotalsBox gross={inv.subtotal} discount={inv.discountTotal} net={inv.subtotal - inv.discountTotal} tax={inv.taxAmount} total={inv.total} taxRate={inv.taxRate} />
          </div>

          {isInvoice && !isDraft && (
            <div>
              <div className="section-title">Paiements</div>
              {inv.payments.length === 0 ? (
                <p className="muted small" style={{ margin: 0 }}>Aucun paiement enregistré.</p>
              ) : (
                <div className="timeline small">
                  {[...inv.payments]
                    .sort((a, b) => a.paidAt.localeCompare(b.paidAt))
                    .map((p) => (
                      <div key={p.id} className="timeline-item spread">
                        <span>
                          {date(p.paidAt)} · {p.method}
                          {p.reference && <span className="faint"> · réf. {p.reference}</span>}
                        </span>
                        <span className="num strong">{money(p.amount)}</span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          <div className="stack-sm small">
            {inv.quoteId && (
              <span>
                Issue du <Link to={`/devis/${inv.quoteId}`}>devis d'origine</Link>.
              </span>
            )}
            {inv.terms && inv.kind === "facture" && <span className="muted">Conditions : {inv.terms}</span>}
            <span className="faint xs">Créée le {dateTime(inv.createdAt)}</span>
          </div>
        </div>
      )}

      {inv && modal === "payment" && <PaymentModal invoice={inv} onClose={() => setModal(null)} />}
      {inv && modal === "credit" && (
        <CreditNoteModal
          invoice={inv}
          onClose={() => setModal(null)}
          onCreated={(c) => {
            setModal(null);
            navigate(`/facturation/${c.id}`);
          }}
        />
      )}
      {inv && (
        <SendDocModal
          open={modal === "send"}
          onClose={() => {
            setModal(null);
            send.reset();
          }}
          title={`Envoyer la facture ${invoiceLabel(inv)}`}
          subtitle={`${inv.accountName ?? ""} · ${money(inv.total)} TTC`}
          defaultTo={contact?.email ?? ""}
          pending={send.isPending}
          error={send.error}
          onSend={(body) => send.mutate({ body })}
        />
      )}
      {inv && draft && (
        <SendDocModal
          open={modal === "reminder"}
          onClose={() => {
            setModal(null);
            sendReminder.reset();
          }}
          title={`Relance de paiement — ${invoiceLabel(inv)}`}
          subtitle={`Reste dû : ${money(inv.balance)}${late ? ` · ${late} jours de retard` : ""}`}
          defaultTo={contact?.email ?? ""}
          defaultMessage={draft.message}
          messageHint="Relisez et ajustez le texte : rien n'est envoyé sans votre validation. La facture est jointe en PDF."
          submitLabel="Envoyer la relance"
          pending={sendReminder.isPending}
          error={sendReminder.error}
          onSend={(body) => sendReminder.mutate({ body })}
        >
          <Callout tone="ai" title="Brouillon proposé">
            {draft.method === "llm"
              ? `Rédigé par l'IA${draft.model ? ` (${draft.model})` : ""} à partir des montants et dates de la facture.`
              : "Modèle de relance standard (l'IA n'était pas disponible) : montants et dates repris de la facture."}
          </Callout>
        </SendDocModal>
      )}
    </Drawer>
  );
}

function PaymentModal({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const [amount, setAmount] = useState(String(invoice.balance));
  const [method, setMethod] = useState<string>("Virement");
  const [paidAt, setPaidAt] = useState(isoDay());
  const [reference, setReference] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [key] = useState(newKey);
  const save = useIdempotentPost<Invoice, { path: string; body: unknown; key: string }>({
    invalidate: ["/invoices", "/dashboard"],
    success: (r) => (r.status === "Payée" ? "Paiement enregistré : la facture est soldée." : `Paiement enregistré. Reste dû : ${money(r.balance)}.`),
    onSuccess: onClose,
  });
  const value = Math.round(Number(amount.replace(/\s/g, "").replace(",", ".")));
  const submit = () => {
    if (!Number.isFinite(value) || value <= 0) return setErr("Saisissez un montant positif.");
    if (value > invoice.balance) return setErr(`Le montant dépasse le reste dû (${money(invoice.balance)}).`);
    if (paidAt > isoDay()) return setErr("La date de paiement ne peut pas être dans le futur.");
    setErr(null);
    save.mutate({ path: `/invoices/${invoice.id}/payments`, key, body: { amount: value, method, paidAt, reference: reference.trim() || null } });
  };
  const remaining = Number.isFinite(value) ? invoice.balance - value : invoice.balance;
  return (
    <Modal
      open
      onClose={onClose}
      title="Enregistrer un paiement"
      subtitle={`${invoiceLabel(invoice)} · reste dû ${money(invoice.balance)}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" icon={<Banknote />} loading={save.isPending} onClick={submit}>
            Enregistrer
          </Button>
        </>
      }
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="form-grid">
          <Input
            label="Montant encaissé (Ar)"
            type="number"
            min={1}
            max={invoice.balance}
            step={1}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
            error={err ?? save.error?.fieldError("amount")}
            hint={remaining > 0 ? `Il restera ${money(remaining)} à encaisser.` : remaining === 0 ? "La facture sera soldée." : undefined}
          />
          <Select label="Moyen de paiement" value={method} onChange={(e) => setMethod(e.target.value)} options={[...METHODS]} required />
          <Input label="Date du paiement" type="date" value={paidAt} max={isoDay()} onChange={(e) => setPaidAt(e.target.value)} required />
          <Input label="Référence" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="N° de virement, de chèque, transaction…" />
        </div>
        <FormError error={save.error} />
      </form>
    </Modal>
  );
}

function CreditNoteModal({ invoice, onClose, onCreated }: { invoice: Invoice; onClose: () => void; onCreated: (c: Invoice) => void }) {
  const [reason, setReason] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set(invoice.lines.map((l) => l.id)));
  const [restock, setRestock] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const create = useApiMutation<Invoice, { body: unknown }>("post", `/invoices/${invoice.id}/credit-note`, {
    invalidate: ["/invoices", "/sales", "/stock", "/dashboard", "/accounts"],
    success: (r) => `Avoir ${r.number} émis.`,
    onSuccess: onCreated,
  });
  const chosen = invoice.lines.filter((l) => selected.has(l.id));
  const full = chosen.length === invoice.lines.length;
  const net = chosen.reduce((s, l) => s + l.lineTotal, 0);
  const total = net + Math.round((net * invoice.taxRate) / 100);
  const hasProducts = chosen.some((l) => l.kind === "Produit" && l.productId);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = async () => {
    if (reason.trim().length < 3) return setErr("Indiquez le motif de l'avoir (3 caractères minimum).");
    if (!chosen.length) return setErr("Sélectionnez au moins une ligne à créditer.");
    setErr(null);
    const ok = await confirm({
      title: `Émettre un avoir de ${money(total)} ?`,
      message: full
        ? "L'avoir annule toute la facture : elle passera au statut « Annulée par avoir » et les ventes liées seront annulées. Un avoir émis est définitif."
        : "Les ventes liées aux lignes sélectionnées seront annulées. Un avoir émis est définitif.",
      danger: true,
      confirmLabel: "Émettre l'avoir",
    });
    if (ok) create.mutate({ body: { reason: reason.trim(), lineIds: full ? null : chosen.map((l) => l.id), restock: hasProducts && restock } });
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Créer un avoir"
      subtitle={`Sur la facture ${invoiceLabel(invoice)} · ${invoice.accountName ?? ""}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="danger" icon={<FileMinus2 />} loading={create.isPending} onClick={submit}>
            Émettre l'avoir
          </Button>
        </>
      }
    >
      <div className="stack">
        <Textarea label="Motif" required rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex. : retour de marchandise, erreur de prix, geste commercial…" error={create.error?.fieldError("reason")} />
        <div>
          <div className="section-title">Lignes à créditer</div>
          <div className="stack-sm">
            {invoice.lines.map((l) => (
              <label key={l.id} className="list-check">
                <input type="checkbox" checked={selected.has(l.id)} onChange={() => toggle(l.id)} />
                <span className="grow">
                  <span className="strong">{l.description}</span>
                  <span className="faint small"> · {num(l.quantity)} × {money(l.unitPrice)}</span>
                </span>
                <span className="num">{money(l.lineTotal)}</span>
              </label>
            ))}
          </div>
        </div>
        {hasProducts && (
          <label className="check">
            <input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
            <span>Remettre en stock les produits retournés</span>
          </label>
        )}
        <div className="totals">
          <div className="spread">
            <span className="muted">Montant HT crédité</span>
            <span className="num">{money(net)}</span>
          </div>
          <div className="spread totals-grand">
            <span>Avoir TTC</span>
            <span className="num">{money(total)}</span>
          </div>
        </div>
        {err && <div className="field-error">{err}</div>}
        <FormError error={create.error} />
      </div>
    </Modal>
  );
}

/* ================================================================== formulaire (facture directe) */
function InvoiceForm({ invoice, onClose }: { invoice: Invoice | null; onClose: () => void }) {
  const navigate = useNavigate();
  const settings = useDocSettings();
  const products = useActiveProducts();
  const editing = !!invoice;
  const [account, setAccount] = useState<AccountLite | null>(invoice ? { id: invoice.accountId, name: invoice.accountName ?? "Client" } : null);
  const [dueAt, setDueAt] = useState(invoice?.dueAt ?? "");
  const [taxRate, setTaxRate] = useState<number | null>(invoice?.taxRate ?? null);
  const [terms, setTerms] = useState(invoice?.terms ?? "");
  const [lines, setLines] = useState<DraftLine[]>(invoice?.lines.length ? invoice.lines.map(lineFromDoc) : [emptyLine()]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!settings || editing) return;
    setTaxRate((t) => t ?? settings.taxRate);
    setTerms((t) => t || settings.paymentTerms || "");
  }, [settings, editing]);

  const rate = taxRate ?? settings?.taxRate ?? 0;
  const totals = computeTotals(lines, rate);
  const defaultDue = useMemo(() => (settings ? isoDay(addDays(new Date(), settings.paymentTermsDays)) : null), [settings]);

  const onDone = (r: Invoice) => {
    onClose();
    navigate(`/facturation/${r.id}`);
  };
  const create = useApiMutation<Invoice, { body: unknown }>("post", "/invoices", { invalidate: ["/invoices"], success: "Facture brouillon créée.", onSuccess: onDone });
  const update = useApiMutation<Invoice, { body: unknown }>("patch", `/invoices/${invoice?.id}`, { invalidate: ["/invoices"], success: "Brouillon mis à jour.", onSuccess: onClose });
  const m = editing ? update : create;
  const err: ApiError | null = m.error;

  const submit = () => {
    const errs = validateLines(lines, null);
    if (!account) errs.account = "Choisissez le client facturé.";
    if (dueAt && dueAt < isoDay()) errs.dueAt = "L'échéance ne peut pas être dans le passé.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const body = { taxRate: rate, terms: terms.trim() || null, dueAt: dueAt || null, lines: linesPayload(lines) };
    if (editing) update.mutate({ body: { ...body, version: invoice!.version } });
    else create.mutate({ body: { ...body, accountId: account!.id } });
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={editing ? `Modifier le brouillon` : "Nouvelle facture"}
      subtitle="Créée en brouillon, sans numéro. Pour un devis accepté, utilisez plutôt « Créer la facture » depuis le devis."
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" icon={<FilePlus2 />} loading={m.isPending} onClick={submit}>
            {editing ? "Enregistrer" : "Créer le brouillon"}
          </Button>
        </>
      }
    >
      <form
        className="stack"
        style={{ gap: 18 }}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="form-grid">
          <AccountPicker value={account} onChange={setAccount} required disabled={editing} error={errors.account ?? err?.fieldError("accountId")} />
          <Input
            label="Échéance"
            type="date"
            value={dueAt}
            min={isoDay()}
            onChange={(e) => setDueAt(e.target.value)}
            error={errors.dueAt ?? err?.fieldError("dueAt")}
            hint={defaultDue ? `Vide : calculée à l'émission (${settings?.paymentTermsDays} jours, soit le ${date(defaultDue)} si émise aujourd'hui).` : undefined}
          />
        </div>
        <div>
          <div className="section-title">Lignes</div>
          <LinesEditor lines={lines} onChange={setLines} products={products} errors={errors} maxDiscountPct={settings?.maxDiscountPct ?? 100} discountCap={null} />
        </div>
        <div className="grid-2" style={{ alignItems: "start" }}>
          <div className="stack">
            <Input label="Taux de TVA (%)" type="number" min={0} max={100} step={0.5} value={rate} onChange={(e) => setTaxRate(Number(e.target.value))} error={err?.fieldError("taxRate")} />
            <Textarea label="Conditions de paiement" rows={2} value={terms} onChange={(e) => setTerms(e.target.value)} />
          </div>
          <TotalsBox gross={totals.gross} discount={totals.discount} net={totals.net} tax={totals.tax} total={totals.total} taxRate={rate} />
        </div>
        <FormError error={err} />
      </form>
    </Modal>
  );
}
