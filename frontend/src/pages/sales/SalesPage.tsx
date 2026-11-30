import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Ban, Banknote, CheckCircle2, Clock3, Download, Medal, Plus, ShoppingCart, Trophy, TrendingUp, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api, download, type ApiError, type Page, type Query } from "../../api/client";
import { useApi, useApiMutation } from "../../api/hooks";
import { useAuth } from "../../auth/AuthProvider";
import { BarChart } from "../../components/charts";
import {
  Badge,
  Button,
  Callout,
  Card,
  Chips,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  FormError,
  Input,
  KeyValues,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Segmented,
  Select,
  Skeleton,
  Stat,
  StatusBadge,
  Textarea,
  confirm,
  toast,
  type Column,
  type Sort,
} from "../../components/ui";
import { addDays, date, isoDay, money, moneyShort, num } from "../../lib/format";
import {
  AccountPicker,
  PAGE_SIZE,
  useActiveProducts,
  useDebounced,
  useDocSettings,
  useTeam,
  type AccountLite,
  type Kind,
  type Sale,
} from "./shared";

type SalesPage = Page<Sale> & { confirmedRevenue?: number };

/**
 * Chiffre d'affaires confirmé pour les filtres courants. L'API annonce `confirmedRevenue` dans la liste,
 * mais le modèle de réponse le retire actuellement : on additionne alors les ventes confirmées (pages de 200).
 */
function useConfirmedRevenue(filters: Query) {
  return useQuery<{ revenue: number; count: number }, ApiError>({
    queryKey: ["/sales", { ...filters, status: "Confirmée", aggregate: "revenue" }],
    queryFn: async ({ signal }) => {
      let page = 1;
      let revenue = 0;
      for (;;) {
        const res = await api.get<SalesPage>("/sales", { ...filters, status: "Confirmée", page, pageSize: 200 }, signal);
        if (typeof res.confirmedRevenue === "number") return { revenue: res.confirmedRevenue, count: res.total };
        revenue += res.items.reduce((s, x) => s + x.amount, 0);
        if (page * 200 >= res.total || page >= 25) return { revenue, count: res.total };
        page += 1;
      }
    },
    placeholderData: (prev) => prev,
  });
}
type ProductStat = { item: string; transactions: number; amount: number };
type Rep = {
  ownerId: string | null;
  owner: string;
  rank: number;
  transactions: number;
  revenue?: number;
  products?: ProductStat[];
  topProducts?: ProductStat[];
  leastProducts?: ProductStat[];
  insufficientData?: boolean;
};
type Performance = { method: string; commercials: Rep[] };

const STATUSES = ["En attente", "Confirmée", "Annulée"] as const;
type PeriodKey = "mois" | "3m" | "12m" | "annee" | "tout" | "perso";
const PERIODS: { value: PeriodKey; label: string }[] = [
  { value: "mois", label: "Ce mois" },
  { value: "3m", label: "3 derniers mois" },
  { value: "12m", label: "12 derniers mois" },
  { value: "annee", label: "Année en cours" },
  { value: "tout", label: "Tout l'historique" },
  { value: "perso", label: "Période personnalisée" },
];

function periodRange(p: PeriodKey, custom: { start: string; end: string }): { start?: string; end?: string } {
  const now = new Date();
  switch (p) {
    case "mois":
      return { start: isoDay(new Date(now.getFullYear(), now.getMonth(), 1)), end: isoDay(now) };
    case "3m":
      return { start: isoDay(addDays(now, -90)), end: isoDay(now) };
    case "12m":
      return { start: isoDay(addDays(now, -365)), end: isoDay(now) };
    case "annee":
      return { start: `${now.getFullYear()}-01-01`, end: isoDay(now) };
    case "perso":
      return { start: custom.start || undefined, end: custom.end || undefined };
    default:
      return {};
  }
}

const SORT_PARAM: Record<string, [string, string]> = { soldAt: ["date", "-date"], amount: ["amount", "-amount"] };

export default function SalesPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { canWrite, isManager } = useAuth();
  const team = useTeam();

  const [period, setPeriod] = useState<PeriodKey>("12m");
  const [custom, setCustom] = useState({ start: "", end: "" });
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState<"" | Kind>("");
  const [owner, setOwner] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>({ key: "soldAt", dir: "desc" });
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const q = useDebounced(search, 300);

  const range = useMemo(() => periodRange(period, custom), [period, custom]);
  const base = { ...range, kind: kind || undefined, ownerId: owner || undefined, q: q || undefined };
  useEffect(() => setPage(1), [period, custom, status, kind, owner, q, sort]);

  const sortParam = sort ? SORT_PARAM[sort.key]?.[sort.dir === "asc" ? 0 : 1] : undefined;
  const list = useApi<SalesPage>("/sales", { ...base, status: status || undefined, sort: sortParam ?? "-date", page, pageSize: PAGE_SIZE });
  const confirmed = useConfirmedRevenue(base);
  const pending = useApi<SalesPage>("/sales", { ...base, status: "En attente", pageSize: 1 });
  const perf = useApi<Performance>("/sales/performance", range);

  const revenue = confirmed.data?.revenue ?? 0;
  const confirmedCount = confirmed.data?.count ?? 0;

  const doExport = async () => {
    setExporting(true);
    try {
      await download("/sales/export.csv", `ventes-${isoDay()}.csv`, { ...base, status: status || undefined });
      toast.success("Export CSV téléchargé", "Séparateur point-virgule, compatible Excel.");
    } catch (e) {
      toast.error("Export impossible", (e as ApiError).userMessage);
    } finally {
      setExporting(false);
    }
  };

  const cols: Column<Sale>[] = [
    { key: "reference", header: "Référence", render: (r) => <span className="mono small">{r.reference}</span> },
    {
      key: "account",
      header: "Client",
      render: (r) => (
        <div style={{ minWidth: 0 }}>
          <div className="cell-main truncate">{r.accountName ?? "—"}</div>
          <div className="cell-sub truncate">{r.item}</div>
        </div>
      ),
    },
    { key: "kind", header: "Type", hideBelow: 1000, render: (r) => <Badge tone={r.kind === "Produit" ? "info" : "accent"}>{r.kind}</Badge> },
    { key: "owner", header: "Commercial", hideBelow: 1150, render: (r) => <span className="small">{(r.ownerId && team.names.get(r.ownerId)) || "—"}</span> },
    { key: "soldAt", header: "Date", hideBelow: 700, className: "nowrap", render: (r) => date(r.soldAt), sortValue: (r) => r.soldAt },
    { key: "amount", header: "Montant", align: "right", render: (r) => money(r.amount), sortValue: (r) => r.amount },
    { key: "status", header: "Statut", render: (r) => <StatusBadge status={r.status} /> },
  ];

  const filtered = !!(status || kind || owner || q);

  return (
    <div className="stack" style={{ gap: 18 }}>
      <PageHeader
        title="Ventes"
        subtitle="Chiffre d'affaires, ventes par commercial et suivi des ventes en attente."
        actions={
          <>
            <Button icon={<Download />} loading={exporting} onClick={doExport}>
              Exporter CSV
            </Button>
            {canWrite && (
              <Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>
                Nouvelle vente
              </Button>
            )}
          </>
        }
      />

      <div className="filters">
        <Select aria-label="Période" value={period} onChange={(e) => setPeriod(e.target.value as PeriodKey)} options={PERIODS} />
        {period === "perso" && (
          <>
            <input className="input" type="date" aria-label="Du" value={custom.start} max={custom.end || undefined} onChange={(e) => setCustom((c) => ({ ...c, start: e.target.value }))} />
            <input className="input" type="date" aria-label="Au" value={custom.end} min={custom.start || undefined} onChange={(e) => setCustom((c) => ({ ...c, end: e.target.value }))} />
          </>
        )}
        <Segmented
          label="Type d'offre"
          value={kind}
          onChange={setKind}
          options={[
            { value: "", label: "Tout" },
            { value: "Produit", label: "Produits" },
            { value: "Service", label: "Services" },
          ]}
        />
        {isManager && (
          <Select aria-label="Commercial" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Tous les commerciaux" options={team.sellers.map((u) => ({ value: u.id, label: u.fullName }))} />
        )}
        <SearchInput value={search} onChange={setSearch} placeholder="Client, offre ou référence…" />
      </div>

      <div className="grid-4">
        <Stat loading={!confirmed.data} icon={<Banknote />} label="Chiffre d'affaires confirmé" value={moneyShort(revenue)} foot="ventes confirmées, TTC" />
        <Stat loading={!confirmed.data} icon={<CheckCircle2 />} label="Ventes confirmées" value={num(confirmedCount)} onClick={() => setStatus("Confirmée")} />
        <Stat loading={!confirmed.data} icon={<ShoppingCart />} label="Panier moyen" value={confirmedCount ? moneyShort(revenue / confirmedCount) : "—"} foot="par vente confirmée" />
        <Stat loading={!pending.data} icon={<Clock3 />} label="En attente" value={num(pending.data?.total)} foot="à confirmer ou annuler" onClick={() => setStatus("En attente")} />
      </div>

      <PerformanceCard perf={perf.data} error={perf.error} loading={perf.isLoading} isManager={isManager} onPick={isManager ? (ownerId) => setOwner(ownerId) : undefined} />

      <div className="spread" style={{ flexWrap: "wrap", gap: 10 }}>
        <Chips options={[{ value: "", label: "Tous les statuts" }, ...STATUSES.map((s) => ({ value: s, label: s }))]} value={status} onChange={setStatus} />
        {list.data && (
          <span className="muted small">
            {num(list.data.total)} vente{list.data.total > 1 ? "s" : ""}
            {confirmed.data && (!status || status === "Confirmée") ? ` · ${moneyShort(revenue)} confirmés` : ""}
          </span>
        )}
      </div>

      <div className="card card-flush animate-in">
        <DataTable
          columns={cols}
          rows={list.data?.items}
          rowKey={(r) => r.id}
          loading={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          onRowClick={(r) => navigate(`/ventes/${r.id}`)}
          selectedKey={id}
          sort={sort}
          onSortChange={(s) => {
            if (!s) setSort({ key: "soldAt", dir: "desc" });
            else if (SORT_PARAM[s.key]) setSort(s);
          }}
          empty={
            <EmptyState icon={<ShoppingCart />} title="Aucune vente sur cette sélection">
              {filtered ? "Élargissez la période ou retirez des filtres." : "Les ventes apparaissent ici dès qu'une facture est émise ou qu'une vente est saisie."}
            </EmptyState>
          }
          footer={list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />}
        />
      </div>

      {id && <SaleDrawer key={id} id={id} onClose={() => navigate("/ventes")} />}
      {creating && <SaleForm onClose={() => setCreating(false)} />}
    </div>
  );
}

/* ================================================================== performance */
function productList(list: ProductStat[] | undefined) {
  if (!list?.length) return <span className="faint">—</span>;
  const shown = list.slice(0, 2);
  return (
    <span className="small" title={list.map((p) => `${p.item} (${p.transactions})`).join("\n")}>
      {shown.map((p) => p.item).join(", ")}
      {list.length > 2 && <span className="faint"> +{list.length - 2}</span>}
      <span className="faint"> · {plural(shown[0]!.transactions)}</span>
    </span>
  );
}
const plural = (n: number) => `${n} vente${n > 1 ? "s" : ""}`;

function PerformanceCard({
  perf,
  error,
  loading,
  isManager,
  onPick,
}: {
  perf: Performance | undefined;
  error: ApiError | null;
  loading: boolean;
  isManager: boolean;
  onPick?: (ownerId: string) => void;
}) {
  const reps = perf?.commercials ?? [];
  const chart = reps
    .filter((r) => r.revenue !== undefined)
    .map((r) => ({ label: r.owner, values: { revenue: r.revenue ?? 0 }, onClickId: r.ownerId ?? undefined }));

  const cols: Column<Rep>[] = [
    {
      key: "rank",
      header: "Rang",
      width: 60,
      render: (r) => (
        <span className="row" style={{ gap: 4 }}>
          {r.rank === 1 ? <Trophy size={14} color="var(--warning)" /> : r.rank <= 3 ? <Medal size={14} color="var(--muted)" /> : null}
          <span className="num strong">{r.rank}</span>
        </span>
      ),
    },
    { key: "owner", header: "Commercial", render: (r) => <span className={r.ownerId ? "cell-main" : "muted"}>{r.owner}</span> },
    { key: "transactions", header: "Ventes", align: "right", render: (r) => num(r.transactions) },
    { key: "revenue", header: "CA confirmé", align: "right", render: (r) => (r.revenue !== undefined ? money(r.revenue) : <span className="faint">masqué</span>) },
    {
      key: "top",
      header: "Produit le plus vendu",
      hideBelow: 900,
      render: (r) => (r.ownerId ? r.insufficientData && !r.topProducts?.length ? <span className="faint small">Pas de vente de produit</span> : productList(r.topProducts) : <span className="faint">—</span>),
    },
    {
      key: "least",
      header: "Produit le moins vendu",
      hideBelow: 900,
      render: (r) =>
        r.ownerId ? r.insufficientData ? <span className="faint small" title="Moins de deux produits différents vendus">Données insuffisantes</span> : productList(r.leastProducts) : <span className="faint">—</span>,
    },
  ];

  return (
    <Card
      title={
        <span className="row">
          <TrendingUp size={16} color="var(--primary)" /> Performance par commercial
        </span>
      }
      subtitle={perf?.method ?? "Classement sur la période sélectionnée."}
    >
      {error ? (
        <ErrorState error={error} />
      ) : loading && !perf ? (
        <Skeleton height={200} />
      ) : reps.length === 0 ? (
        <EmptyState title="Aucune vente sur la période">Choisissez une période plus large pour comparer les commerciaux.</EmptyState>
      ) : (
        <div className="stack">
          {chart.length > 0 && (
            <div>
              <BarChart
                data={chart}
                series={[{ key: "revenue", label: "CA confirmé" }]}
                horizontal
                showValues
                showLegend={false}
                height={Math.max(120, chart.length * 40)}
                valueFormat={(v) => moneyShort(v, "")}
                onBarClick={onPick ? (d) => d.onClickId && onPick(d.onClickId) : undefined}
                ariaLabel="Chiffre d'affaires confirmé par commercial"
              />
              {onPick && <p className="faint xs" style={{ margin: "4px 0 0" }}>Cliquez sur une barre pour filtrer les ventes de ce commercial.</p>}
            </div>
          )}
          <div>
            <DataTable columns={cols} rows={reps} rowKey={(r) => `${r.ownerId ?? "anon"}-${r.rank}-${r.owner}`} compact />
            {!isManager && <p className="faint xs" style={{ margin: "8px 0 0" }}>Les résultats des autres commerciaux sont anonymisés : seuls leur rang et leur nombre de ventes sont visibles.</p>}
          </div>
        </div>
      )}
    </Card>
  );
}

/* ================================================================== fiche */
function SaleDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { canWrite } = useAuth();
  const team = useTeam();
  const q = useApi<Sale>(`/sales/${id}`);
  const sale = q.data?.id === id ? q.data : undefined;
  const [cancelling, setCancelling] = useState(false);
  const inv = ["/sales", "/dashboard", "/stock", "/accounts"];
  const confirmSale = useApiMutation<Sale, void>("post", `/sales/${id}/confirm`, {
    invalidate: inv,
    success: (r) => (r.kind === "Produit" && r.productId ? "Vente confirmée. La sortie de stock est enregistrée." : "Vente confirmée."),
  });

  const doConfirm = async () => {
    if (!sale) return;
    const ok = await confirm({
      title: "Confirmer cette vente ?",
      message:
        sale.kind === "Produit" && sale.productId
          ? `La vente sera comptée dans le chiffre d'affaires et ${num(sale.quantity)} unité(s) sortiront du stock. Si le stock est insuffisant, la confirmation sera refusée.`
          : "La vente sera comptée dans le chiffre d'affaires et le compte passera client s'il ne l'est pas déjà.",
      confirmLabel: "Confirmer la vente",
    });
    if (ok) confirmSale.mutate();
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={sale ? `Vente ${sale.reference}` : "Vente"}
      subtitle={sale && <StatusBadge status={sale.status} />}
      footer={
        sale &&
        canWrite &&
        sale.status !== "Annulée" && (
          <div className="row-wrap" style={{ justifyContent: "flex-end", width: "100%" }}>
            <Button variant="ghost" icon={<Ban />} disabled={!!sale.invoiceId} title={sale.invoiceId ? "Vente issue d'une facture : annulez-la par un avoir" : undefined} onClick={() => setCancelling(true)}>
              Annuler la vente
            </Button>
            {sale.status === "En attente" && (
              <Button variant="primary" icon={<CheckCircle2 />} loading={confirmSale.isPending} onClick={doConfirm}>
                Confirmer
              </Button>
            )}
          </div>
        )
      }
    >
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !sale ? (
        <Skeleton height={220} />
      ) : (
        <div className="stack" style={{ gap: 18 }}>
          <div className="doc-meta">
            <div>
              <div className="label">Montant TTC</div>
              <div className="value num">{money(sale.amount)}</div>
            </div>
            <div>
              <div className="label">Date</div>
              <div className="value">{date(sale.soldAt)}</div>
            </div>
          </div>
          <KeyValues
            items={[
              ["Client", <Link to={`/clients/${sale.accountId}`}>{sale.accountName ?? "—"}</Link>],
              ["Offre", sale.item],
              ["Type", sale.kind],
              ["Quantité", num(sale.quantity)],
              ["Commercial", (sale.ownerId && team.names.get(sale.ownerId)) || "—"],
              ...(sale.quoteId ? ([["Devis", <Link to={`/devis/${sale.quoteId}`}>Voir le devis</Link>]] as [string, React.ReactNode][]) : []),
              ...(sale.invoiceId ? ([["Facture", <Link to={`/facturation/${sale.invoiceId}`}>Voir la facture</Link>]] as [string, React.ReactNode][]) : []),
              ...(sale.cancelReason ? ([["Motif d'annulation", sale.cancelReason]] as [string, React.ReactNode][]) : []),
            ]}
          />
          {sale.invoiceId && sale.status !== "Annulée" && (
            <Callout tone="info">Cette vente provient d'une facture émise : pour l'annuler, créez un avoir depuis la facture.</Callout>
          )}
          {sale.status === "En attente" && <Callout tone="warning">Vente en attente : elle n'est pas encore comptée dans le chiffre d'affaires confirmé.</Callout>}
        </div>
      )}
      {sale && cancelling && <CancelModal sale={sale} onClose={() => setCancelling(false)} />}
    </Drawer>
  );
}

function CancelModal({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const cancel = useApiMutation<Sale, { body: { reason: string } }>("post", `/sales/${sale.id}/cancel`, {
    invalidate: ["/sales", "/dashboard", "/stock", "/accounts"],
    success: "Vente annulée.",
    onSuccess: onClose,
  });
  const submit = () => {
    if (reason.trim().length < 3) return setErr("Indiquez le motif de l'annulation (3 caractères minimum).");
    setErr(null);
    cancel.mutate({ body: { reason: reason.trim() } });
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Annuler la vente ${sale.reference} ?`}
      subtitle={`${sale.accountName ?? ""} · ${money(sale.amount)}`}
      footer={
        <>
          <Button onClick={onClose}>Retour</Button>
          <Button variant="danger" icon={<X />} loading={cancel.isPending} onClick={submit}>
            Annuler la vente
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="muted" style={{ margin: 0 }}>
          L'annulation est définitive.
          {sale.status === "Confirmée" && " Le montant sera retiré du chiffre d'affaires du client."}
          {sale.kind === "Produit" && sale.productId && sale.status === "Confirmée" && " Les produits sortis seront remis en stock."}
        </p>
        <Textarea label="Motif" required rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} error={err ?? cancel.error?.fieldError("reason")} />
        <FormError error={cancel.error} />
      </div>
    </Modal>
  );
}

/* ================================================================== saisie */
function SaleForm({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const { isManager, user } = useAuth();
  const team = useTeam();
  const settings = useDocSettings();
  const products = useActiveProducts();
  const [account, setAccount] = useState<AccountLite | null>(null);
  const [productId, setProductId] = useState("");
  const [item, setItem] = useState("");
  const [kind, setKind] = useState<Kind>("Service");
  const [quantity, setQuantity] = useState(1);
  const [amount, setAmount] = useState("");
  const [amountTouched, setAmountTouched] = useState(false);
  const [soldAt, setSoldAt] = useState(isoDay());
  const [status, setStatus] = useState<"En attente" | "Confirmée">("En attente");
  const [ownerId, setOwnerId] = useState(user?.id ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const product = products.find((p) => p.id === productId);
  const rate = settings?.taxRate ?? 0;
  const suggested = product ? Math.round(product.price * quantity * (1 + rate / 100)) : null;
  useEffect(() => {
    if (suggested !== null && !amountTouched) setAmount(String(suggested));
  }, [suggested, amountTouched]);

  const create = useApiMutation<Sale, { body: unknown }>("post", "/sales", {
    invalidate: ["/sales", "/dashboard", "/stock", "/accounts"],
    success: (r) => `Vente ${r.reference} enregistrée${r.status === "Confirmée" ? " et confirmée" : ""}.`,
    onSuccess: (r) => {
      onClose();
      navigate(`/ventes/${r.id}`);
    },
  });

  const submit = () => {
    const errs: Record<string, string> = {};
    const value = Math.round(Number(amount.replace(/\s/g, "").replace(",", ".")));
    if (!account) errs.account = "Choisissez le client.";
    if (!product && item.trim().length < 2) errs.item = "Choisissez un produit ou décrivez l'offre vendue.";
    if (!Number.isInteger(quantity) || quantity < 1) errs.quantity = "Quantité entière, au moins 1.";
    if (!Number.isFinite(value) || value < 0 || amount.trim() === "") errs.amount = "Saisissez un montant positif.";
    if (soldAt > isoDay()) errs.soldAt = "La date de vente ne peut pas être dans le futur.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    create.mutate({
      body: {
        accountId: account!.id,
        productId: product?.id ?? null,
        item: product ? null : item.trim(),
        kind: product ? product.kind : kind,
        quantity,
        amount: value,
        soldAt,
        status,
        ownerId: isManager ? ownerId || null : null,
      },
    });
  };

  const err = create.error;
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Nouvelle vente"
      subtitle="Saisie directe d'une vente (hors devis et facture). Pour un document comptable, passez plutôt par un devis puis une facture."
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" icon={<Plus />} loading={create.isPending} onClick={submit}>
            Enregistrer la vente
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
          <div className="full">
            <AccountPicker value={account} onChange={setAccount} required error={errors.account ?? err?.fieldError("accountId")} />
          </div>
          <Select
            label="Produit ou service du catalogue"
            value={productId}
            onChange={(e) => {
              setProductId(e.target.value);
              setAmountTouched(false);
            }}
            placeholder="Offre hors catalogue"
            options={products.map((p) => ({ value: p.id, label: `${p.reference} · ${p.name} — ${money(p.price)} HT` }))}
          />
          {product ? (
            <Input label="Type" value={product.kind} disabled />
          ) : (
            <Select label="Type" value={kind} onChange={(e) => setKind(e.target.value as Kind)} options={["Service", "Produit"]} />
          )}
          {!product && (
            <Input fieldClassName="full" label="Offre vendue" required value={item} onChange={(e) => setItem(e.target.value)} placeholder="Ex. : Audit réseau sur site" error={errors.item ?? err?.fieldError("item")} />
          )}
          <Input label="Quantité" type="number" min={1} step={1} value={quantity} onChange={(e) => setQuantity(Math.max(0, Math.round(Number(e.target.value))))} required error={errors.quantity ?? err?.fieldError("quantity")} />
          <Input
            label="Montant TTC (Ar)"
            type="number"
            min={0}
            step={1000}
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              setAmountTouched(true);
            }}
            required
            error={errors.amount ?? err?.fieldError("amount")}
            hint={suggested !== null ? `Prix catalogue : ${money(suggested)} TTC (TVA ${num(rate, 2)} %)` : undefined}
          />
          <Input label="Date de la vente" type="date" value={soldAt} max={isoDay()} onChange={(e) => setSoldAt(e.target.value)} required error={errors.soldAt ?? err?.fieldError("soldAt")} />
          <Select label="Statut" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} options={[{ value: "En attente", label: "En attente de confirmation" }, { value: "Confirmée", label: "Confirmée" }]} />
          {isManager && (
            <Select label="Commercial" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} options={team.sellers.map((u) => ({ value: u.id, label: u.fullName }))} />
          )}
        </div>
        {status === "Confirmée" && product?.kind === "Produit" && (
          <Callout tone="info">La confirmation sortira {num(quantity)} unité(s) de « {product.name} » du stock ; elle sera refusée si le stock physique est insuffisant.</Callout>
        )}
        <FormError error={err} />
      </form>
    </Modal>
  );
}
