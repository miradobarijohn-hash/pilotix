import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Boxes, ClipboardCheck, Coins, Download, PackageX, Settings2, ShoppingBasket, Truck } from "lucide-react";
import type { ApiError } from "../../api/client";
import { download } from "../../api/client";
import { useApi, useApiMutation } from "../../api/hooks";
import { useAuth } from "../../auth/AuthProvider";
import {
  Badge,
  Button,
  Callout,
  Chips,
  DataTable,
  EmptyState,
  ErrorState,
  FormError,
  IconButton,
  Input,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  Skeleton,
  Stat,
  Tabs,
  confirm,
  toast,
  useTabParam,
  type Column,
} from "../../components/ui";
import { dateTime, isoDay, money, moneyShort, num } from "../../lib/format";
import { IMAGES } from "../../lib/images";
import { PAGE_SIZE, useDebounced, useTeam } from "./shared";

type Level = "normal" | "faible" | "rupture";
type StockItem = {
  id: string;
  productId: string;
  reference: string;
  name: string;
  category: string;
  onHand: number;
  reserved: number;
  available: number;
  incoming: number;
  minimum: number;
  level: Level;
  location: string | null;
  supplier: string | null;
  leadTimeDays: number;
  avgCost: number;
  value: number;
};
type StockList = { items: StockItem[]; summary: { references: number; lowStock: number; outOfStock: number; value: number } };
type Movement = {
  id: string;
  itemId: string;
  itemName: string;
  kind: string;
  quantity: number;
  unitCost: number | null;
  reason: string;
  documentType: string | null;
  documentId: string | null;
  date: string;
  authorId: string | null;
};
type Suggestion = {
  stockItemId: string;
  productId: string;
  name: string;
  available: number;
  minimum: number;
  incoming: number;
  level: Level;
  dailyUsage: number;
  suggestedQuantity: number;
  supplier: string | null;
  leadTimeDays: number;
  method: string;
};

const LEVEL_LABEL: Record<Level, string> = { normal: "Normal", faible: "Stock faible", rupture: "Rupture" };
const LEVEL_TONE = { normal: "success", faible: "warning", rupture: "danger" } as const;
const LevelBadge = ({ level }: { level: Level }) => (
  <Badge tone={LEVEL_TONE[level]} dot>
    {LEVEL_LABEL[level]}
  </Badge>
);

const DOC_LINK: Record<string, (id: string) => string> = {
  invoice: (id) => `/facturation/${id}`,
  credit: (id) => `/facturation/${id}`,
  quote: (id) => `/devis/${id}`,
  sale: (id) => `/ventes/${id}`,
};

export default function StockPage() {
  const { canWrite, isManager } = useAuth();
  const [tab, setTab] = useTabParam("articles");
  const [level, setLevel] = useState<"" | Level>("");
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300);
  const [moving, setMoving] = useState<StockItem | null | "new">(null);
  const [editing, setEditing] = useState<StockItem | null>(null);

  const stock = useApi<StockList>("/stock", { q: q || undefined });
  const replenishment = useApi<Suggestion[]>("/stock/replenishment");
  const all = stock.data?.items;
  const rows = useMemo(() => (level ? all?.filter((i) => i.level === level) : all), [all, level]);
  const s = stock.data?.summary;
  const toOrder = replenishment.data?.filter((r) => r.suggestedQuantity > 0).length ?? 0;

  const cols: Column<StockItem>[] = [
    {
      key: "name",
      header: "Article",
      render: (r) => (
        <div style={{ minWidth: 0 }}>
          <Link to={`/catalogue/${r.productId}`} className="cell-main truncate" onClick={(e) => e.stopPropagation()}>
            {r.name}
          </Link>
          <div className="cell-sub">
            <span className="mono">{r.reference}</span> · {r.category}
          </div>
        </div>
      ),
      sortValue: (r) => r.name,
    },
    { key: "onHand", header: "Physique", align: "right", render: (r) => num(r.onHand), sortValue: (r) => r.onHand },
    { key: "reserved", header: "Réservé", align: "right", hideBelow: 900, render: (r) => (r.reserved ? num(r.reserved) : <span className="faint">0</span>), sortValue: (r) => r.reserved },
    {
      key: "available",
      header: "Disponible",
      align: "right",
      render: (r) => <span className={r.level === "rupture" ? "overdue" : r.level === "faible" ? "soon" : "strong"}>{num(r.available)}</span>,
      sortValue: (r) => r.available,
    },
    { key: "incoming", header: "En commande", align: "right", hideBelow: 1100, render: (r) => (r.incoming ? num(r.incoming) : <span className="faint">0</span>), sortValue: (r) => r.incoming },
    { key: "minimum", header: "Seuil", align: "right", hideBelow: 760, render: (r) => num(r.minimum), sortValue: (r) => r.minimum },
    { key: "level", header: "Niveau", render: (r) => <LevelBadge level={r.level} />, sortValue: (r) => ({ rupture: 0, faible: 1, normal: 2 })[r.level] },
    { key: "value", header: "Valeur", align: "right", hideBelow: 1200, render: (r) => moneyShort(r.value), sortValue: (r) => r.value },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (r) => (
        <span className="row" style={{ gap: 2, justifyContent: "flex-end" }} onClick={(e) => e.stopPropagation()}>
          {canWrite && <IconButton size="sm" label={`Mouvement sur ${r.name}`} icon={<ArrowLeftRight />} onClick={() => setMoving(r)} />}
          {isManager && <IconButton size="sm" label={`Paramètres de ${r.name}`} icon={<Settings2 />} onClick={() => setEditing(r)} />}
        </span>
      ),
    },
  ];

  return (
    <div className="stack" style={{ gap: 18 }}>
      <PageHeader
        title="Stock"
        subtitle="Produits physiques uniquement (les services ne sont pas stockés). Disponible = physique − réservé par les devis acceptés."
        actions={
          canWrite && (
            <Button variant="primary" icon={<ArrowLeftRight />} onClick={() => setMoving("new")}>
              Nouveau mouvement
            </Button>
          )
        }
      />

      {stock.error && !stock.data ? (
        <ErrorState error={stock.error} onRetry={() => stock.refetch()} />
      ) : (
        <div className="grid-4">
          <Stat loading={!s} icon={<Boxes />} label="Références suivies" value={num(s?.references)} onClick={() => setLevel("")} />
          <Stat
            loading={!s}
            icon={<AlertTriangle />}
            label="Stock faible"
            value={<span className={s?.lowStock ? "text-warning" : undefined}>{num(s?.lowStock)}</span>}
            foot="disponible ≤ seuil"
            onClick={() => {
              setLevel("faible");
              setTab("articles");
            }}
          />
          <Stat
            loading={!s}
            icon={<PackageX />}
            label="Ruptures"
            value={<span className={s?.outOfStock ? "text-danger" : undefined}>{num(s?.outOfStock)}</span>}
            foot="plus rien de disponible"
            onClick={() => {
              setLevel("rupture");
              setTab("articles");
            }}
          />
          <Stat loading={!s} icon={<Coins />} label="Valeur du stock" value={moneyShort(s?.value)} foot="au coût moyen pondéré" />
        </div>
      )}

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { key: "articles", label: "Articles", count: s?.references },
          { key: "mouvements", label: "Journal des mouvements" },
          { key: "reappro", label: "Réapprovisionnement", count: toOrder || undefined },
          { key: "inventaire", label: "Inventaire", hidden: !isManager },
        ]}
      />

      {tab === "articles" && (
        <div className="stack animate-in">
          <div className="filters">
            <SearchInput value={search} onChange={setSearch} placeholder="Article, référence ou fournisseur…" />
            <Chips
              value={level}
              onChange={setLevel}
              options={[
                { value: "", label: "Tous" },
                { value: "normal", label: "Normal" },
                { value: "faible", label: "Stock faible", count: s?.lowStock },
                { value: "rupture", label: "Rupture", count: s?.outOfStock },
              ]}
            />
          </div>
          <div className="card card-flush">
            <DataTable
              columns={cols}
              rows={rows}
              rowKey={(r) => r.id}
              loading={stock.isFetching}
              error={stock.data ? null : stock.error}
              onRetry={() => stock.refetch()}
              initialSort={{ key: "level", dir: "asc" }}
              empty={
                <EmptyState image={level ? undefined : IMAGES.stock} icon={<Boxes />} title={level ? `Aucun article en ${LEVEL_LABEL[level].toLowerCase()}` : "Aucun article suivi"}>
                  {level ? "Bonne nouvelle : rien à signaler sur ce niveau." : "Créez un produit physique dans le catalogue pour suivre son stock."}
                </EmptyState>
              }
            />
          </div>
        </div>
      )}
      {tab === "mouvements" && <MovementsTab items={all ?? []} />}
      {tab === "reappro" && <ReplenishmentTab q={replenishment} items={all ?? []} />}
      {tab === "inventaire" && isManager && <InventoryTab items={all ?? []} loading={stock.isLoading} />}

      {moving && <MovementModal items={all ?? []} item={moving === "new" ? null : moving} onClose={() => setMoving(null)} />}
      {editing && <ItemSettingsModal item={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

/* ================================================================== journal */
function MovementsTab({ items }: { items: StockItem[] }) {
  const team = useTeam();
  const [kind, setKind] = useState("");
  const [itemId, setItemId] = useState("");
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  useEffect(() => setPage(1), [kind, itemId]);
  const list = useApi<{ items: Movement[]; total: number }>("/stock/movements", { page, pageSize: PAGE_SIZE, kind: kind || undefined, itemId: itemId || undefined });

  const exportCsv = async () => {
    setExporting(true);
    try {
      await download("/stock/movements", `mouvements-stock-${isoDay()}.csv`, { export: true, kind: kind || undefined, itemId: itemId || undefined });
    } catch (e) {
      toast.error("Export impossible", (e as ApiError).userMessage);
    } finally {
      setExporting(false);
    }
  };

  const cols: Column<Movement>[] = [
    { key: "date", header: "Date", className: "nowrap", render: (r) => <span className="small">{dateTime(r.date)}</span> },
    { key: "item", header: "Article", render: (r) => <span className="cell-main">{r.itemName}</span> },
    {
      key: "kind",
      header: "Type",
      render: (r) => (
        <Badge tone={r.kind === "Entrée" ? "success" : r.kind === "Sortie" ? "danger" : r.kind === "Ajustement" ? "warning" : "outline"}>{r.kind}</Badge>
      ),
    },
    {
      key: "quantity",
      header: "Quantité",
      align: "right",
      render: (r) => <span className={r.quantity > 0 ? "text-success strong" : "text-danger strong"}>{r.quantity > 0 ? `+${num(r.quantity)}` : num(r.quantity)}</span>,
    },
    {
      key: "reason",
      header: "Motif",
      hideBelow: 760,
      render: (r) =>
        r.documentType && r.documentId && DOC_LINK[r.documentType] ? (
          <Link to={DOC_LINK[r.documentType]!(r.documentId)} className="small">
            {r.reason}
          </Link>
        ) : (
          <span className="small">{r.reason}</span>
        ),
    },
    { key: "author", header: "Par", hideBelow: 1100, render: (r) => <span className="small muted">{(r.authorId && team.names.get(r.authorId)) || "Système"}</span> },
  ];

  return (
    <div className="stack animate-in">
      <div className="filters">
        <Select aria-label="Article" value={itemId} onChange={(e) => setItemId(e.target.value)} placeholder="Tous les articles" options={items.map((i) => ({ value: i.id, label: i.name }))} />
        <Select aria-label="Type de mouvement" value={kind} onChange={(e) => setKind(e.target.value)} placeholder="Tous les types" options={["Entrée", "Sortie", "Ajustement", "Réservation", "Libération"]} />
        <span className="grow" />
        <Button icon={<Download />} loading={exporting} onClick={exportCsv}>
          Exporter CSV
        </Button>
      </div>
      <p className="muted xs" style={{ margin: 0 }}>
        Les mouvements ne se suppriment pas : une erreur se corrige par un ajustement inverse. Réservations et libérations suivent les devis acceptés et les factures.
      </p>
      <div className="card card-flush">
        <DataTable
          columns={cols}
          rows={list.data?.items}
          rowKey={(r) => r.id}
          loading={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          compact
          empty={<EmptyState icon={<ArrowLeftRight />} title="Aucun mouvement">Aucun mouvement ne correspond à ces filtres.</EmptyState>}
          footer={list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />}
        />
      </div>
    </div>
  );
}

/* ================================================================== réapprovisionnement */
function ReplenishmentTab({ q, items }: { q: { data?: Suggestion[]; error: ApiError | null; isLoading: boolean; refetch: () => unknown }; items: StockItem[] }) {
  const { isManager } = useAuth();
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const order = useApiMutation<unknown, { id: string; body: { incoming: number } }>("patch", (v) => `/stock/${v.id}`, {
    invalidate: ["/stock"],
    success: "Commande fournisseur enregistrée : la quantité est comptée « en commande ».",
  });

  const markOrdered = async (r: Suggestion) => {
    const ok = await confirm({
      title: `Commander ${num(r.suggestedQuantity)} × ${r.name} ?`,
      message: `La quantité sera ajoutée au stock « en commande » (${num(r.incoming)} → ${num(r.incoming + r.suggestedQuantity)}). Elle sera déduite automatiquement à la réception, lors de l'entrée en stock.`,
      confirmLabel: "Marquer comme commandé",
    });
    if (ok) order.mutate({ id: r.stockItemId, body: { incoming: r.incoming + r.suggestedQuantity } });
  };

  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (q.isLoading) return <Skeleton height={200} />;
  const rows = q.data ?? [];
  const method = rows[0]?.method ?? "Consommation des 90 derniers jours × délai fournisseur + seuil − disponible − en commande";

  const cols: Column<Suggestion>[] = [
    {
      key: "name",
      header: "Article",
      render: (r) => (
        <div>
          <div className="cell-main">{r.name}</div>
          <div className="cell-sub">{r.supplier ?? "Fournisseur non renseigné"} · délai {num(r.leadTimeDays)} j</div>
        </div>
      ),
    },
    { key: "level", header: "Niveau", render: (r) => <LevelBadge level={r.level} /> },
    { key: "available", header: "Disponible", align: "right", render: (r) => `${num(r.available)} / seuil ${num(r.minimum)}` },
    { key: "dailyUsage", header: "Conso. / jour", align: "right", hideBelow: 900, render: (r) => num(r.dailyUsage, 2) },
    { key: "incoming", header: "En commande", align: "right", hideBelow: 900, render: (r) => num(r.incoming) },
    {
      key: "suggested",
      header: "À commander",
      align: "right",
      render: (r) => (
        <span title={`${num(r.dailyUsage, 2)} × ${num(r.leadTimeDays)} j + ${num(r.minimum)} − ${num(r.available)} − ${num(r.incoming)}`}>
          <b className="num">{num(r.suggestedQuantity)}</b>
          {byId.get(r.stockItemId)?.avgCost ? <div className="cell-sub">≈ {moneyShort(r.suggestedQuantity * byId.get(r.stockItemId)!.avgCost)}</div> : null}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (r) =>
        isManager && r.suggestedQuantity > 0 ? (
          <Button size="sm" icon={<Truck />} loading={order.isPending && order.variables?.id === r.stockItemId} onClick={() => markOrdered(r)}>
            Commandé
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="stack animate-in">
      <Callout tone="info" title="Comment la quantité est calculée">
        {method}. La consommation journalière est la moyenne des sorties des 90 derniers jours ; la quantité couvre le délai du fournisseur et reconstitue le seuil d'alerte.
      </Callout>
      <div className="card card-flush">
        <DataTable
          columns={cols}
          rows={rows}
          rowKey={(r) => r.stockItemId}
          empty={
            <EmptyState icon={<ShoppingBasket />} title="Aucun réapprovisionnement nécessaire">
              Tous les articles couvrent le délai fournisseur et restent au-dessus de leur seuil d'alerte.
            </EmptyState>
          }
        />
      </div>
    </div>
  );
}

/* ================================================================== inventaire */
function InventoryTab({ items, loading }: { items: StockItem[]; loading: boolean }) {
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [reason, setReason] = useState(`Inventaire du ${new Date().toLocaleDateString("fr-FR")}`);
  const [result, setResult] = useState<{ itemId: string; name: string; delta: number }[] | null>(null);
  const save = useApiMutation<{ adjustments: { itemId: string; name: string; delta: number }[] }, { body: unknown }>("post", "/stock/inventory", {
    invalidate: ["/stock"],
    success: (r) => (r.adjustments.length ? `${r.adjustments.length} ajustement(s) enregistré(s).` : "Inventaire conforme : aucun écart."),
    onSuccess: (r) => {
      setResult(r.adjustments);
      setCounts({});
    },
  });

  const entries = items
    .map((i) => ({ item: i, raw: counts[i.id] }))
    .filter((e) => e.raw !== undefined && e.raw.trim() !== "")
    .map((e) => ({ ...e, counted: Number(e.raw) }));
  const invalid = entries.some((e) => !Number.isInteger(e.counted) || e.counted < 0);
  const diffs = entries.filter((e) => Number.isInteger(e.counted) && e.counted !== e.item.onHand);

  const submit = async () => {
    if (invalid) return toast.error("Quantités invalides", "Les quantités comptées doivent être des entiers positifs ou nuls.");
    if (!entries.length) return toast.info("Saisissez au moins une quantité comptée.");
    const ok = await confirm({
      title: diffs.length ? `Enregistrer ${diffs.length} écart(s) d'inventaire ?` : "Valider l'inventaire ?",
      message: diffs.length
        ? `Un ajustement sera créé pour chaque écart afin d'aligner le stock physique sur le comptage (${diffs.map((d) => `${d.item.name} : ${d.counted - d.item.onHand > 0 ? "+" : ""}${d.counted - d.item.onHand}`).join(", ")}). Les ajustements ne se suppriment pas.`
        : "Les quantités comptées correspondent au stock : aucun ajustement ne sera créé.",
      confirmLabel: "Enregistrer",
      danger: diffs.length > 0,
    });
    if (ok) save.mutate({ body: { counts: Object.fromEntries(entries.map((e) => [e.item.id, e.counted])), reason: reason.trim() || "Inventaire" } });
  };

  if (loading) return <Skeleton height={240} />;

  const cols: Column<StockItem>[] = [
    {
      key: "name",
      header: "Article",
      render: (r) => (
        <div>
          <div className="cell-main">{r.name}</div>
          <div className="cell-sub">{r.location ?? "Emplacement non renseigné"}</div>
        </div>
      ),
      sortValue: (r) => r.name,
    },
    { key: "onHand", header: "Stock théorique", align: "right", render: (r) => num(r.onHand) },
    {
      key: "count",
      header: "Quantité comptée",
      align: "right",
      render: (r) => (
        <input
          className="input inventory-input num"
          type="number"
          min={0}
          step={1}
          inputMode="numeric"
          aria-label={`Quantité comptée pour ${r.name}`}
          placeholder={String(r.onHand)}
          value={counts[r.id] ?? ""}
          onChange={(e) => setCounts((c) => ({ ...c, [r.id]: e.target.value }))}
        />
      ),
    },
    {
      key: "delta",
      header: "Écart",
      align: "right",
      render: (r) => {
        const raw = counts[r.id];
        if (raw === undefined || raw.trim() === "") return <span className="faint">—</span>;
        const d = Number(raw) - r.onHand;
        if (!Number.isInteger(Number(raw)) || Number(raw) < 0) return <span className="text-danger small">invalide</span>;
        return <span className={d === 0 ? "text-success" : d > 0 ? "strong" : "text-danger strong"}>{d === 0 ? "conforme" : d > 0 ? `+${d}` : d}</span>;
      },
    },
  ];

  return (
    <div className="stack animate-in">
      <Callout tone="info" title="Saisie d'inventaire">
        Saisissez les quantités réellement comptées ; laissez vide les articles non comptés. Chaque écart génère un mouvement d'ajustement tracé dans le journal.
      </Callout>
      {result && result.length > 0 && (
        <Callout tone="success" title="Ajustements enregistrés">
          {result.map((r) => `${r.name} : ${r.delta > 0 ? "+" : ""}${r.delta}`).join(" · ")}
        </Callout>
      )}
      <div className="card card-flush">
        <DataTable columns={cols} rows={items} rowKey={(r) => r.id} compact empty={<EmptyState title="Aucun article à inventorier" />} />
      </div>
      <div className="filters" style={{ justifyContent: "flex-end" }}>
        <Input aria-label="Motif" value={reason} onChange={(e) => setReason(e.target.value)} style={{ minWidth: 260 }} />
        <span className="muted small">
          {entries.length} compté(s) · {diffs.length} écart(s)
        </span>
        <Button variant="primary" icon={<ClipboardCheck />} loading={save.isPending} disabled={!entries.length} onClick={submit}>
          Valider l'inventaire
        </Button>
      </div>
      <FormError error={save.error} />
    </div>
  );
}

/* ================================================================== mouvement */
function MovementModal({ items, item, onClose }: { items: StockItem[]; item: StockItem | null; onClose: () => void }) {
  const { isManager } = useAuth();
  const kinds = isManager ? (["Entrée", "Sortie", "Ajustement"] as const) : (["Sortie"] as const);
  const [itemId, setItemId] = useState(item?.id ?? "");
  const [kind, setKind] = useState<string>(isManager ? "Entrée" : "Sortie");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const current = items.find((i) => i.id === itemId);

  const save = useApiMutation<{ item: StockItem }, { body: unknown }>("post", "/stock/movements", {
    invalidate: ["/stock"],
    success: (r) => `Mouvement enregistré. ${r.item.name} : ${num(r.item.onHand)} en stock, ${num(r.item.available)} disponible(s).`,
    onSuccess: onClose,
  });

  const qty = Number(quantity);
  const preview = current && Number.isInteger(qty) && qty !== 0 ? current.onHand + (kind === "Entrée" ? Math.abs(qty) : kind === "Sortie" ? -Math.abs(qty) : qty) : null;

  const submit = () => {
    const e: Record<string, string> = {};
    if (!current) e.item = "Choisissez un article.";
    if (!Number.isInteger(qty) || qty === 0) e.quantity = "Quantité entière non nulle.";
    else if (kind !== "Ajustement" && qty < 0) e.quantity = "Saisissez une quantité positive.";
    else if (preview !== null && preview < 0) e.quantity = `Stock insuffisant : ${num(current!.onHand)} en stock.`;
    if (reason.trim().length < 2) e.reason = "Motif obligatoire (2 caractères minimum).";
    const cost = unitCost.trim() ? Math.round(Number(unitCost)) : null;
    if (cost !== null && (!Number.isFinite(cost) || cost < 0)) e.unitCost = "Coût positif ou nul.";
    setErrors(e);
    if (Object.keys(e).length) return;
    save.mutate({ body: { stockItemId: itemId, kind, quantity: qty, reason: reason.trim(), unitCost: kind === "Entrée" ? cost : null } });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Mouvement de stock"
      subtitle={!isManager ? "Les commerciaux enregistrent uniquement des sorties liées à leurs ventes." : undefined}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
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
        <Select label="Article" required value={itemId} onChange={(e) => setItemId(e.target.value)} placeholder="Choisir un article" options={items.map((i) => ({ value: i.id, label: `${i.reference} · ${i.name}` }))} error={errors.item} />
        {current && (
          <p className="muted small" style={{ margin: 0 }}>
            Physique {num(current.onHand)} · réservé {num(current.reserved)} · disponible {num(current.available)} · coût moyen {money(current.avgCost)}
          </p>
        )}
        <div className="row-wrap">
          {kinds.map((k) => (
            <button key={k} type="button" className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>
              {k === "Entrée" ? <ArrowDownToLine size={14} /> : k === "Sortie" ? <ArrowUpFromLine size={14} /> : <ArrowLeftRight size={14} />}
              {k}
            </button>
          ))}
        </div>
        <div className="form-grid">
          <Input
            label={kind === "Ajustement" ? "Correction (+ ou −)" : "Quantité"}
            type="number"
            step={1}
            min={kind === "Ajustement" ? undefined : 1}
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            error={errors.quantity ?? save.error?.fieldError("quantity")}
            hint={preview !== null ? `Stock physique après mouvement : ${num(preview)}` : kind === "Ajustement" ? "Ex. : −2 pour deux unités cassées." : undefined}
          />
          {kind === "Entrée" && (
            <Input
              label="Coût unitaire (Ar)"
              type="number"
              min={0}
              value={unitCost}
              onChange={(e) => setUnitCost(e.target.value)}
              placeholder={current ? String(current.avgCost) : undefined}
              hint="Recalcule le coût moyen pondéré. Vide : coût moyen actuel."
              error={errors.unitCost}
            />
          )}
          <Input fieldClassName="full" label="Motif" required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder={kind === "Entrée" ? "Ex. : Réception commande fournisseur n° 1234" : kind === "Sortie" ? "Ex. : Livraison client, prêt de matériel" : "Ex. : Casse constatée"} error={errors.reason ?? save.error?.fieldError("reason")} />
        </div>
        {kind === "Entrée" && current && current.incoming > 0 && <p className="faint xs" style={{ margin: 0 }}>{num(current.incoming)} unité(s) en commande : la réception les déduira automatiquement.</p>}
        <FormError error={save.error} />
      </form>
    </Modal>
  );
}

/* ================================================================== paramètres d'un article */
function ItemSettingsModal({ item, onClose }: { item: StockItem; onClose: () => void }) {
  const [f, setF] = useState({
    minimum: String(item.minimum),
    incoming: String(item.incoming),
    leadTimeDays: String(item.leadTimeDays),
    supplier: item.supplier ?? "",
    location: item.location ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = useApiMutation<StockItem, { body: unknown }>("patch", `/stock/${item.id}`, { invalidate: ["/stock"], success: "Paramètres de stock enregistrés.", onSuccess: onClose });

  const submit = () => {
    const e: Record<string, string> = {};
    const nums = { minimum: Number(f.minimum), incoming: Number(f.incoming), leadTimeDays: Number(f.leadTimeDays) };
    for (const [k, v] of Object.entries(nums)) if (!Number.isInteger(v) || v < 0) e[k] = "Entier positif ou nul.";
    setErrors(e);
    if (Object.keys(e).length) return;
    save.mutate({ body: { ...nums, supplier: f.supplier.trim() || null, location: f.location.trim() || null } });
  };
  const min = Number(f.minimum);
  const futureLevel: Level | null = Number.isInteger(min) ? (item.available <= 0 ? "rupture" : item.available <= min ? "faible" : "normal") : null;

  return (
    <Modal
      open
      onClose={onClose}
      title={`Paramètres — ${item.name}`}
      subtitle={`Disponible : ${num(item.available)}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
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
            label="Seuil d'alerte"
            type="number"
            min={0}
            value={f.minimum}
            onChange={set("minimum")}
            error={errors.minimum ?? save.error?.fieldError("minimum")}
            hint={futureLevel ? <>Niveau avec ce seuil : <LevelBadge level={futureLevel} /></> : undefined}
          />
          <Input label="Quantité en commande" type="number" min={0} value={f.incoming} onChange={set("incoming")} error={errors.incoming} hint="Commandée au fournisseur, pas encore reçue." />
          <Input label="Délai fournisseur (jours)" type="number" min={0} value={f.leadTimeDays} onChange={set("leadTimeDays")} error={errors.leadTimeDays} />
          <Input label="Fournisseur" value={f.supplier} onChange={set("supplier")} />
          <Input fieldClassName="full" label="Emplacement" value={f.location} onChange={set("location")} />
        </div>
        <FormError error={save.error} />
      </form>
    </Modal>
  );
}
