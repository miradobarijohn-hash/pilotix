import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Ban,
  CheckCircle2,
  Copy,
  Eye,
  FileDown,
  FilePlus2,
  FileSignature,
  GitBranch,
  Pencil,
  Plus,
  Receipt,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import type { Page } from "../../api/client";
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
  SearchInput,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  confirm,
  toast,
  type Column,
} from "../../components/ui";
import { addDays, date, dateTime, isoDay, money, num, pct } from "../../lib/format";
import {
  AccountPicker,
  LinesEditor,
  LinesTable,
  PAGE_SIZE,
  SendDocModal,
  StockWarnings,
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
  type Quote,
} from "./shared";

const STATUSES = ["Brouillon", "Envoyé", "Accepté", "Refusé", "Expiré"] as const;
const OPEN = new Set(["Brouillon", "Envoyé"]);
const LOST_REASONS = ["prix", "concurrent", "pas de budget", "pas de réponse", "autre"] as const;

const quoteLabel = (q: Pick<Quote, "number" | "revision">) => q.number ?? "Brouillon sans numéro";
const awaitingApproval = (q: Quote) => q.needsApproval && !q.approvedAt;

export default function QuotesPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { canWrite, isManager } = useAuth();
  const team = useTeam();

  const [status, setStatus] = useState<string>("");
  const [search, setSearch] = useState("");
  const [owner, setOwner] = useState("");
  const [page, setPage] = useState(1);
  const q = useDebounced(search, 300);
  const accountId = params.get("accountId") ?? undefined;

  useEffect(() => setPage(1), [status, q, owner, accountId]);

  const list = useApi<Page<Quote>>("/quotes", { page, pageSize: PAGE_SIZE, status: status || undefined, q: q || undefined, ownerId: owner || undefined, accountId });

  const creating = params.get("nouveau") === "1" && canWrite;
  const [editing, setEditing] = useState<Quote | null>(null);
  const closeForm = () => {
    setEditing(null);
    if (creating) {
      const next = new URLSearchParams(params);
      next.delete("nouveau");
      setParams(next, { replace: true });
    }
  };
  const openCreate = () => {
    const next = new URLSearchParams(params);
    next.set("nouveau", "1");
    setParams(next);
  };

  const cols: Column<Quote>[] = [
    {
      key: "number",
      header: "Numéro",
      render: (r) => (
        <div>
          <span className="mono small strong">{quoteLabel(r)}</span>
          {r.revision > 1 && <div className="cell-sub">Version {r.revision}</div>}
        </div>
      ),
      sortValue: (r) => r.number ?? "",
    },
    { key: "account", header: "Client", render: (r) => <span className="cell-main">{r.accountName ?? "—"}</span>, sortValue: (r) => r.accountName ?? "" },
    { key: "owner", header: "Commercial", hideBelow: 1100, render: (r) => <span className="small">{(r.ownerId && team.names.get(r.ownerId)) || "—"}</span> },
    { key: "issuedAt", header: "Date", hideBelow: 800, className: "nowrap", render: (r) => date(r.issuedAt), sortValue: (r) => r.issuedAt },
    {
      key: "validUntil",
      header: "Validité",
      hideBelow: 900,
      className: "nowrap",
      render: (r) => {
        const d = daysFromToday(r.validUntil);
        const watch = OPEN.has(r.status) && d !== null;
        return (
          <span className={watch && d! < 0 ? "overdue" : watch && d! <= 7 ? "soon" : undefined} title={watch && d! >= 0 ? `Expire dans ${d} jour(s)` : undefined}>
            {date(r.validUntil)}
          </span>
        );
      },
      sortValue: (r) => r.validUntil,
    },
    { key: "total", header: "Total TTC", align: "right", render: (r) => money(r.total), sortValue: (r) => r.total },
    {
      key: "status",
      header: "Statut",
      render: (r) => (
        <span className="row-wrap" style={{ gap: 4 }}>
          <StatusBadge status={r.status} />
          {awaitingApproval(r) && OPEN.has(r.status) && <Badge tone="warning">À approuver</Badge>}
        </span>
      ),
    },
  ];

  return (
    <div className="stack" style={{ gap: 18 }}>
      <PageHeader
        title="Devis"
        subtitle="Propositions commerciales : rédaction, approbation, envoi, décision du client et passage en facture."
        actions={
          canWrite && (
            <Button variant="primary" icon={<Plus />} onClick={openCreate}>
              Nouveau devis
            </Button>
          )
        }
      />

      <div className="filters">
        <SearchInput value={search} onChange={setSearch} placeholder="Numéro ou client…" />
        {isManager && (
          <Select aria-label="Commercial" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Tous les commerciaux" options={team.sellers.map((u) => ({ value: u.id, label: u.fullName }))} />
        )}
        {accountId && (
          <button
            type="button"
            className="chip"
            aria-pressed
            onClick={() => {
              const next = new URLSearchParams(params);
              next.delete("accountId");
              setParams(next, { replace: true });
            }}
          >
            {list.data?.items[0]?.accountName ?? "Client filtré"} <X size={13} />
          </button>
        )}
      </div>
      <Chips options={[{ value: "", label: "Tous" }, ...STATUSES.map((s) => ({ value: s, label: s }))]} value={status} onChange={setStatus} />

      <div className="card card-flush animate-in">
        <DataTable
          columns={cols}
          rows={list.data?.items}
          rowKey={(r) => r.id}
          loading={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          onRowClick={(r) => navigate(`/devis/${r.id}${window.location.search}`)}
          selectedKey={id}
          empty={
            <EmptyState
              icon={<FileSignature />}
              title={status || q ? "Aucun devis ne correspond" : "Aucun devis pour l'instant"}
              action={canWrite && !status && !q ? <Button variant="primary" icon={<Plus />} onClick={openCreate}>Créer un devis</Button> : undefined}
            >
              {status || q ? "Modifiez la recherche ou le filtre de statut." : "Créez une première proposition à partir du catalogue."}
            </EmptyState>
          }
          footer={list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />}
        />
      </div>

      {id && (
        <QuoteDrawer key={id}
          id={id}
          onClose={() => navigate(`/devis${window.location.search}`)}
          onEdit={(quote) => setEditing(quote)}
        />
      )}
      {(creating || editing) && <QuoteForm quote={editing} onClose={closeForm} />}
    </div>
  );
}

/* ================================================================== fiche */
function QuoteDrawer({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (q: Quote) => void }) {
  const navigate = useNavigate();
  const { canWrite, isManager } = useAuth();
  const team = useTeam();
  const settings = useDocSettings();
  const q = useApi<Quote>(`/quotes/${id}`);
  const quote = q.data?.id === id ? q.data : undefined;
  const account = useApi<AccountDetail>(quote ? `/accounts/${quote.accountId}` : null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [invoiceKey] = useState(newKey);

  const inv = ["/quotes", "/dashboard"];
  const approve = useApiMutation<Quote, void>("post", `/quotes/${id}/approve`, { invalidate: inv, success: "Devis approuvé : il peut maintenant être envoyé." });
  const accept = useApiMutation<Quote, void>("post", `/quotes/${id}/accept`, {
    invalidate: [...inv, "/stock"],
    success: "Devis accepté. Les produits sont réservés en stock.",
    onSuccess: (r) => setWarnings(r.warnings ?? []),
  });
  const duplicate = useApiMutation<Quote, void>("post", `/quotes/${id}/duplicate`, {
    invalidate: inv,
    success: (r) => `Copie créée : ${r.number ?? "brouillon"}.`,
    onSuccess: (r) => navigate(`/devis/${r.id}`),
  });
  const newVersion = useApiMutation<Quote, void>("post", `/quotes/${id}/new-version`, {
    invalidate: inv,
    success: (r) => `Nouvelle version créée : ${r.number ?? "brouillon"}.`,
    onSuccess: (r) => navigate(`/devis/${r.id}`),
  });
  const send = useApiMutation<Quote, { body: { to: string | null; message: string | null } }>("post", `/quotes/${id}/send`, {
    invalidate: inv,
    success: "Devis envoyé par e-mail avec le PDF en pièce jointe.",
    silentError: true,
    onSuccess: () => setSending(false),
  });
  const toInvoice = useIdempotentPost<Invoice, { path: string; key: string }>({
    invalidate: ["/invoices", "/quotes"],
    success: "Facture brouillon créée à partir du devis.",
    onSuccess: (r) => navigate(`/facturation/${r.id}`),
  });

  if (q.error) {
    return (
      <Drawer open onClose={onClose} title="Devis">
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      </Drawer>
    );
  }

  const primary = account.data?.contacts.find((c) => c.isPrimary) ?? account.data?.contacts[0];
  const contact = quote?.contactId ? account.data?.contacts.find((c) => c.id === quote.contactId) : primary;
  const needsOk = quote ? awaitingApproval(quote) : false;
  const validDays = quote ? daysFromToday(quote.validUntil) : null;
  const filename = `${quote?.number ?? "devis"}.pdf`;

  const doAccept = async () => {
    if (!quote) return;
    const ok = await confirm({
      title: "Marquer ce devis comme accepté ?",
      message: (
        <>
          Les produits physiques du devis seront réservés en stock. Vous pourrez ensuite créer la facture. Le devis ne sera plus modifiable.
        </>
      ),
      confirmLabel: "Accepter le devis",
    });
    if (ok) accept.mutate();
  };

  const actions = quote && canWrite && (
    <div className="doc-actions">
      {quote.status === "Brouillon" && (
        <Button icon={<Pencil />} onClick={() => onEdit(quote)}>
          Modifier
        </Button>
      )}
      {isManager && needsOk && OPEN.has(quote.status) && (
        <Button variant="primary" icon={<ShieldCheck />} loading={approve.isPending} onClick={() => approve.mutate()}>
          Approuver
        </Button>
      )}
      {OPEN.has(quote.status) && (
        <Button
          variant={needsOk ? "default" : "primary"}
          icon={<Send />}
          disabled={needsOk}
          title={needsOk ? "Approbation du Responsable requise avant l'envoi" : undefined}
          onClick={() => setSending(true)}
        >
          {quote.status === "Envoyé" ? "Renvoyer" : "Envoyer"}
        </Button>
      )}
      {OPEN.has(quote.status) && (
        <>
          <Button icon={<CheckCircle2 />} disabled={needsOk} loading={accept.isPending} onClick={doAccept}>
            Accepté
          </Button>
          <Button icon={<Ban />} disabled={needsOk} onClick={() => setRejecting(true)}>
            Refusé
          </Button>
        </>
      )}
      {quote.status === "Accepté" && (
        <Button variant="primary" icon={<Receipt />} loading={toInvoice.isPending} onClick={() => toInvoice.mutate({ path: `/invoices/from-quote/${quote.id}`, key: invoiceKey })}>
          Créer la facture
        </Button>
      )}
      {quote.status !== "Brouillon" && quote.status !== "Accepté" && (
        <Button icon={<GitBranch />} loading={newVersion.isPending} onClick={() => newVersion.mutate()}>
          Nouvelle version
        </Button>
      )}
      <Button variant="ghost" icon={<Copy />} loading={duplicate.isPending} onClick={() => duplicate.mutate()}>
        Dupliquer
      </Button>
    </div>
  );

  return (
    <Drawer
      open
      wide
      onClose={onClose}
      title={quote ? `Devis ${quoteLabel(quote)}` : "Devis"}
      subtitle={
        quote && (
          <span className="row-wrap" style={{ gap: 8 }}>
            <StatusBadge status={quote.status} />
            {quote.revision > 1 && <Badge tone="outline">Version {quote.revision}</Badge>}
            <Link to={`/${account.data?.kind === "prospect" ? "prospects" : "clients"}/${quote.accountId}`}>{quote.accountName}</Link>
          </span>
        )
      }
      footer={
        quote && (
          <div className="row-wrap" style={{ justifyContent: "flex-end", width: "100%" }}>
            <Button variant="ghost" icon={<Eye />} onClick={() => openDocumentPdf("quotes", quote.id, filename, "preview")}>
              Aperçu PDF
            </Button>
            <Button variant="ghost" icon={<FileDown />} onClick={() => openDocumentPdf("quotes", quote.id, filename, "download")}>
              Télécharger
            </Button>
          </div>
        )
      }
    >
      {!quote ? (
        <div className="stack">
          <Skeleton height={60} />
          <Skeleton height={160} />
          <Skeleton height={120} />
        </div>
      ) : (
        <div className="stack" style={{ gap: 18 }}>
          {needsOk && OPEN.has(quote.status) && (
            <Callout tone="warning" title="Approbation requise">
              Ce devis atteint le seuil de {money(settings?.quoteApprovalAmount)} ou comporte une remise supérieure à {num(settings?.maxDiscountPct)} %.{" "}
              {isManager ? "Vérifiez-le puis approuvez-le pour permettre son envoi." : "Le Responsable doit l'approuver avant l'envoi ou l'acceptation."}
            </Callout>
          )}
          {quote.needsApproval && quote.approvedAt && <Callout tone="success">Approuvé le {dateTime(quote.approvedAt)}.</Callout>}
          {quote.status === "Envoyé" && validDays !== null && validDays >= 0 && validDays <= 7 && (
            <Callout tone="warning">Ce devis expire dans {validDays} jour{validDays > 1 ? "s" : ""} : une relance du client s'impose.</Callout>
          )}
          {quote.status === "Accepté" && (
            <Callout tone="info">Devis accepté : créez la facture brouillon, vérifiez-la puis émettez-la depuis la Facturation.</Callout>
          )}
          {quote.status === "Envoyé" && (
            <p className="muted small" style={{ margin: 0 }}>
              Un devis envoyé n'est plus modifiable : pour changer son contenu, créez une nouvelle version.
            </p>
          )}
          <StockWarnings warnings={warnings} />
          {actions}

          <div className="doc-meta">
            <div>
              <div className="label">Total TTC</div>
              <div className="value num">{money(quote.total)}</div>
            </div>
            <div>
              <div className="label">Date du devis</div>
              <div className="value">{date(quote.issuedAt)}</div>
            </div>
            <div>
              <div className="label">Valable jusqu'au</div>
              <div className={`value ${OPEN.has(quote.status) && validDays !== null && validDays < 0 ? "overdue" : ""}`}>{date(quote.validUntil)}</div>
            </div>
            <div>
              <div className="label">Commercial</div>
              <div className="value truncate">{(quote.ownerId && team.names.get(quote.ownerId)) || "—"}</div>
            </div>
            <div>
              <div className="label">Contact</div>
              <div className="value truncate">{contact?.fullName ?? "—"}</div>
            </div>
          </div>

          <div>
            <div className="section-title">Lignes</div>
            <LinesTable lines={quote.lines} />
          </div>
          <div style={{ maxWidth: 380, marginLeft: "auto", width: "100%" }}>
            <TotalsBox gross={quote.subtotal} discount={quote.discountTotal} net={quote.subtotal - quote.discountTotal} tax={quote.taxAmount} total={quote.total} taxRate={quote.taxRate} />
          </div>

          {(quote.terms || quote.notes) && (
            <div className="stack-sm">
              {quote.terms && (
                <div>
                  <div className="section-title">Conditions</div>
                  <p className="small" style={{ margin: 0 }}>{quote.terms}</p>
                </div>
              )}
              {quote.notes && (
                <div>
                  <div className="section-title">Notes</div>
                  <p className="small" style={{ margin: 0, whiteSpace: "pre-wrap" }}>{quote.notes}</p>
                </div>
              )}
            </div>
          )}

          <div>
            <div className="section-title">Historique</div>
            <div className="timeline small">
              <div className="timeline-item">Créé le {dateTime(quote.createdAt)}</div>
              {quote.approvedAt && <div className="timeline-item">Approuvé le {dateTime(quote.approvedAt)}</div>}
              {quote.sentAt && <div className="timeline-item">Envoyé le {dateTime(quote.sentAt)}</div>}
              {quote.decidedAt && (
                <div className="timeline-item">
                  {quote.status === "Accepté" ? "Accepté" : "Refusé"} le {dateTime(quote.decidedAt)}
                </div>
              )}
              {quote.status === "Expiré" && <div className="timeline-item">Expiré après le {date(quote.validUntil)}</div>}
            </div>
            {quote.parentId && (
              <Button size="sm" variant="ghost" icon={<GitBranch />} style={{ marginTop: 8 }} onClick={() => navigate(`/devis/${quote.parentId}`)}>
                Voir la version précédente
              </Button>
            )}
          </div>
        </div>
      )}

      {quote && (
        <SendDocModal
          open={sending}
          onClose={() => {
            setSending(false);
            send.reset();
          }}
          title={`Envoyer le devis ${quoteLabel(quote)}`}
          subtitle={`${quote.accountName ?? ""} · ${money(quote.total)} TTC`}
          defaultTo={contact?.email ?? ""}
          defaultMessage={`Bonjour${contact ? " " + contact.fullName.split(" ")[0] : ""},\n\nComme convenu, voici notre proposition ${quote.number ?? ""}.\nElle est valable jusqu'au ${date(quote.validUntil)}.\n\nNous restons à votre disposition pour toute question.`}
          pending={send.isPending}
          error={send.error}
          onSend={(body) => send.mutate({ body })}
        >
          {contact?.unsubscribed && (
            <Callout tone="warning">Ce contact s'est désinscrit des communications commerciales : indiquez explicitement un destinataire si l'envoi est attendu.</Callout>
          )}
          {quote.status === "Brouillon" && <p className="muted small" style={{ margin: 0 }}>Après l'envoi, le devis passe au statut « Envoyé » et n'est plus modifiable.</p>}
        </SendDocModal>
      )}
      {quote && rejecting && <RejectModal quote={quote} onClose={() => setRejecting(false)} />}
    </Drawer>
  );
}

function RejectModal({ quote, onClose }: { quote: Quote; onClose: () => void }) {
  const [markLost, setMarkLost] = useState(!!quote.opportunityId);
  const [reason, setReason] = useState<string>("prix");
  const reject = useApiMutation<Quote, void>("post", `/quotes/${quote.id}/reject`, { invalidate: ["/quotes", "/dashboard"] });
  const lose = useApiMutation<unknown, { body: { stage: string; lostReason: string } }>("post", `/opportunities/${quote.opportunityId}/move`, {
    invalidate: ["/opportunities", "/pipeline"],
    silentError: true,
  });
  const submit = async () => {
    await reject.mutateAsync();
    if (markLost && quote.opportunityId) {
      try {
        await lose.mutateAsync({ body: { stage: "Perdue", lostReason: reason } });
        toast.success("Devis refusé", "L'opportunité liée est classée perdue avec son motif.");
      } catch (e) {
        toast.info("Devis refusé", `L'opportunité n'a pas pu être mise à jour : ${(e as { userMessage?: string }).userMessage ?? ""}`);
      }
    } else toast.success("Devis marqué comme refusé.");
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Marquer le devis comme refusé ?"
      subtitle={`${quoteLabel(quote)} · ${quote.accountName ?? ""}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="danger" loading={reject.isPending || lose.isPending} onClick={() => submit().catch(() => undefined)}>
            Confirmer le refus
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="muted" style={{ margin: 0 }}>
          Le refus est définitif pour cette version. Vous pourrez toujours créer une nouvelle version ou dupliquer le devis pour une autre proposition.
        </p>
        {quote.opportunityId ? (
          <>
            <label className="check">
              <input type="checkbox" checked={markLost} onChange={(e) => setMarkLost(e.target.checked)} />
              <span>Classer l'opportunité liée comme perdue</span>
            </label>
            {markLost && (
              <Select label="Motif de la perte" value={reason} onChange={(e) => setReason(e.target.value)} options={LOST_REASONS.map((r) => ({ value: r, label: r.charAt(0).toUpperCase() + r.slice(1) }))} />
            )}
          </>
        ) : (
          <p className="faint small" style={{ margin: 0 }}>Ce devis n'est rattaché à aucune opportunité du pipeline : aucun motif de perte n'est enregistré.</p>
        )}
        <FormError error={reject.error ?? lose.error} />
      </div>
    </Modal>
  );
}

/* ================================================================== formulaire */
function QuoteForm({ quote, onClose }: { quote: Quote | null; onClose: () => void }) {
  const navigate = useNavigate();
  const { isManager } = useAuth();
  const settings = useDocSettings();
  const products = useActiveProducts();
  const editing = !!quote;

  const [account, setAccount] = useState<AccountLite | null>(quote ? { id: quote.accountId, name: quote.accountName ?? "Client" } : null);
  const [contactId, setContactId] = useState(quote?.contactId ?? "");
  const [issuedAt, setIssuedAt] = useState(quote?.issuedAt ?? isoDay());
  const [validUntil, setValidUntil] = useState(quote?.validUntil ?? isoDay(addDays(new Date(), 30)));
  const [taxRate, setTaxRate] = useState<number | null>(quote?.taxRate ?? null);
  const [terms, setTerms] = useState(quote?.terms ?? "");
  const [notes, setNotes] = useState(quote?.notes ?? "");
  const [lines, setLines] = useState<DraftLine[]>(quote?.lines.length ? quote.lines.map(lineFromDoc) : [emptyLine()]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [key] = useState(newKey);

  // Valeurs par défaut de l'organisation dès qu'elles sont chargées.
  useEffect(() => {
    if (!settings || editing) return;
    setTaxRate((t) => t ?? settings.taxRate);
    setTerms((t) => t || settings.paymentTerms || "");
  }, [settings, editing]);

  const accountDetail = useApi<AccountDetail>(account ? `/accounts/${account.id}` : null);
  const contacts = accountDetail.data?.id === account?.id ? accountDetail.data?.contacts ?? [] : [];
  useEffect(() => {
    if (!editing) setContactId("");
  }, [account?.id, editing]);

  // DEV-09 : description de l'offre proposée par le LLM à partir du catalogue et du besoin du compte (texte modifiable).
  const describe = useApiMutation<{ description: string; method: string }, { body: unknown }>("post", "/quotes/describe-offer", {
    silentError: true,
    onSuccess: (r) => {
      setNotes((n) => (n.trim() ? `${n.trim()}\n\n${r.description}` : r.description));
      toast.info(r.method === "llm" ? "Description proposée par l'IA" : "Description composée à partir du catalogue", "Relisez-la et modifiez-la avant d'enregistrer.");
    },
    onError: (e) => toast.error("Description impossible", (e as { userMessage?: string }).userMessage ?? "Choisissez un client et au moins un article."),
  });
  const canDescribe = !!account; // le serveur exige au moins un article du catalogue ou un besoin noté sur le compte

  const rate = taxRate ?? settings?.taxRate ?? 0;
  const totals = computeTotals(lines, rate);
  const maxDisc = settings?.maxDiscountPct ?? 15;
  const cap = isManager ? null : maxDisc;
  const overDiscount = lines.some((l) => l.discountPct > maxDisc);
  const overAmount = settings ? totals.total >= settings.quoteApprovalAmount : false;

  const create = useIdempotentPost<Quote, { path: string; body: unknown; key: string }>({
    invalidate: ["/quotes", "/dashboard"],
    success: (r) => `Devis ${r.number ?? ""} créé en brouillon.`,
    onSuccess: (r) => {
      onClose();
      navigate(`/devis/${r.id}`);
    },
  });
  const update = useApiMutation<Quote, { body: unknown }>("patch", `/quotes/${quote?.id}`, {
    invalidate: ["/quotes"],
    success: "Devis mis à jour.",
    onSuccess: onClose,
  });
  const mutation = editing ? update : create;

  const submit = () => {
    const errs: Record<string, string> = validateLines(lines, cap);
    if (!account) errs.account = "Choisissez le client destinataire.";
    if (!validUntil) errs.validUntil = "Indiquez la date de fin de validité.";
    else if (validUntil < issuedAt) errs.validUntil = "La validité doit être postérieure à la date du devis.";
    if (rate < 0 || rate > 100) errs.taxRate = "Le taux de TVA doit être compris entre 0 et 100.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const body = {
      contactId: contactId || null,
      issuedAt,
      validUntil,
      taxRate: rate,
      terms: terms.trim() || null,
      notes: notes.trim() || null,
      lines: linesPayload(lines),
    };
    if (editing) update.mutate({ body: { ...body, version: quote!.version } });
    else create.mutate({ path: "/quotes", key, body: { ...body, accountId: account!.id } });
  };

  const err = mutation.error;
  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={editing ? `Modifier le devis ${quoteLabel(quote!)}` : "Nouveau devis"}
      subtitle={editing ? "Seul un devis brouillon est modifiable. Les totaux sont recalculés par le serveur." : "Le devis est créé en brouillon : vous pourrez le relire avant de l'envoyer."}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" icon={editing ? <Pencil /> : <FilePlus2 />} loading={mutation.isPending} onClick={submit}>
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
          <Select
            label="Contact destinataire"
            value={contactId}
            onChange={(e) => setContactId(e.target.value)}
            disabled={!account}
            placeholder={contacts.length ? "Contact principal (par défaut)" : account ? "Aucun contact enregistré" : "Choisissez d'abord un client"}
            options={contacts.map((c) => ({ value: c.id, label: `${c.fullName}${c.jobTitle ? " — " + c.jobTitle : ""}${c.unsubscribed ? " (désinscrit)" : ""}` }))}
          />
          <Input label="Date du devis" type="date" value={issuedAt} onChange={(e) => setIssuedAt(e.target.value)} required error={err?.fieldError("issuedAt")} />
          <Input
            label="Valable jusqu'au"
            type="date"
            value={validUntil}
            min={issuedAt}
            onChange={(e) => setValidUntil(e.target.value)}
            required
            error={errors.validUntil ?? err?.fieldError("validUntil")}
            hint={issuedAt && validUntil ? `${Math.max(0, Math.round((new Date(validUntil).getTime() - new Date(issuedAt).getTime()) / 86_400_000))} jours de validité` : undefined}
          />
        </div>

        <div>
          <div className="section-title">Lignes du devis</div>
          <LinesEditor lines={lines} onChange={setLines} products={products} errors={errors} maxDiscountPct={maxDisc} discountCap={cap} />
          {err?.fieldError("lines") && <div className="field-error">{err.fieldError("lines")}</div>}
        </div>

        <div className="grid-2" style={{ alignItems: "start" }}>
          <div className="stack">
            <Input
              label="Taux de TVA (%)"
              type="number"
              min={0}
              max={100}
              step={0.5}
              value={rate}
              onChange={(e) => setTaxRate(Number(e.target.value))}
              hint={settings ? `Taux de l'organisation : ${pct(settings.taxRate, 2)}` : undefined}
              error={errors.taxRate ?? err?.fieldError("taxRate")}
            />
            <Textarea label="Conditions de paiement" rows={2} value={terms} onChange={(e) => setTerms(e.target.value)} />
            <Textarea label="Notes (visibles sur le devis)" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
            <Button
              size="sm"
              variant="ghost"
              icon={<Sparkles />}
              loading={describe.isPending}
              disabled={!canDescribe}
              title={canDescribe ? "Propose une description à partir des articles choisis et du besoin du client" : "Choisissez d'abord un client"}
              onClick={() => account && describe.mutate({ body: { accountId: account.id, productIds: lines.map((l) => l.productId).filter(Boolean) } })}
            >
              Suggérer une description (IA)
            </Button>
          </div>
          <div className="stack">
            <TotalsBox gross={totals.gross} discount={totals.discount} net={totals.net} tax={totals.tax} total={totals.total} taxRate={rate} />
            {(overAmount || overDiscount) && settings && (
              <Callout tone="warning" title="Approbation du Responsable requise">
                {overAmount && <>Montant TTC supérieur ou égal à {money(settings.quoteApprovalAmount)}. </>}
                {overDiscount && <>Remise supérieure à {num(settings.maxDiscountPct)} %. </>}
                {isManager ? "Vous pourrez l'approuver depuis la fiche du devis." : "Le devis ne pourra pas être envoyé avant son approbation."}
              </Callout>
            )}
            {!isManager && settings && <p className="faint xs" style={{ margin: 0 }}>Remise maximale autorisée par ligne : {num(settings.maxDiscountPct)} %.</p>}
          </div>
        </div>
        <FormError error={err} />
      </form>
    </Modal>
  );
}