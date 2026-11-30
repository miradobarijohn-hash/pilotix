import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Boxes, History, Package, Pencil, Plus, Power, Wrench } from "lucide-react";
import type { Page } from "../../api/client";
import { useApi, useApiMutation } from "../../api/hooks";
import { useAuth } from "../../auth/AuthProvider";
import { LineChart } from "../../components/charts";
import {
  Badge,
  Button,
  Callout,
  Checkbox,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  Field,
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
  Textarea,
  confirm,
  type Column,
} from "../../components/ui";
import { date, money, moneyShort, num, pct } from "../../lib/format";
import { PAGE_SIZE, useDebounced, type Kind, type Product } from "./shared";

type PricePoint = { oldPrice: number; newPrice: number; changedAt: string };

const marginPct = (price: number, cost: number) => (price > 0 ? ((price - cost) / price) * 100 : 0);

export default function CatalogPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isManager } = useAuth();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [kind, setKind] = useState<"" | Kind>("");
  const [active, setActive] = useState<"true" | "false">("true");
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<{ product: Product | null } | null>(null);
  const q = useDebounced(search, 300);
  useEffect(() => setPage(1), [q, category, kind, active]);

  const categories = useApi<string[]>("/products/categories");
  const list = useApi<Page<Product>>("/products", { page, pageSize: PAGE_SIZE, q: q || undefined, category: category || undefined, kind: kind || undefined, active });

  const cols: Column<Product>[] = [
    { key: "reference", header: "Référence", render: (r) => <span className="mono small">{r.reference}</span>, sortValue: (r) => r.reference },
    {
      key: "name",
      header: "Désignation",
      render: (r) => (
        <div style={{ minWidth: 0 }}>
          <div className="cell-main truncate">{r.name}</div>
          <div className="cell-sub">{r.category}</div>
        </div>
      ),
      sortValue: (r) => r.name,
    },
    { key: "kind", header: "Type", hideBelow: 900, render: (r) => <Badge tone={r.kind === "Produit" ? "info" : "accent"}>{r.kind}</Badge> },
    { key: "price", header: "Prix HT", align: "right", render: (r) => money(r.price), sortValue: (r) => r.price },
    {
      key: "margin",
      header: "Marge",
      align: "right",
      hideBelow: 760,
      render: (r) => <span className={r.margin < 15 ? "text-warning" : undefined}>{pct(r.margin)}</span>,
      sortValue: (r) => r.margin,
    },
    { key: "sales", header: "Ventes", align: "right", hideBelow: 1000, render: (r) => num(r.sales?.transactions ?? 0), sortValue: (r) => r.sales?.transactions ?? 0 },
    { key: "revenue", header: "CA confirmé", align: "right", hideBelow: 1100, render: (r) => moneyShort(r.sales?.revenue ?? 0), sortValue: (r) => r.sales?.revenue ?? 0 },
  ];

  return (
    <div className="stack" style={{ gap: 18 }}>
      <PageHeader
        title="Catalogue"
        subtitle="Produits et services proposés : prix de vente, coût, marge et historique des prix."
        actions={
          isManager && (
            <Button variant="primary" icon={<Plus />} onClick={() => setForm({ product: null })}>
              Nouvel article
            </Button>
          )
        }
      />
      <div className="filters">
        <SearchInput value={search} onChange={setSearch} placeholder="Nom, référence ou catégorie…" />
        <Select aria-label="Catégorie" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Toutes les catégories" options={categories.data ?? []} />
        <Segmented
          label="Type"
          value={kind}
          onChange={setKind}
          options={[
            { value: "", label: "Tout" },
            { value: "Produit", label: "Produits" },
            { value: "Service", label: "Services" },
          ]}
        />
        <Segmented
          label="État"
          value={active}
          onChange={setActive}
          options={[
            { value: "true", label: "Actifs" },
            { value: "false", label: "Archivés" },
          ]}
        />
      </div>
      <div className="card card-flush animate-in">
        <DataTable
          columns={cols}
          rows={list.data?.items}
          rowKey={(r) => r.id}
          loading={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          onRowClick={(r) => navigate(`/catalogue/${r.id}`)}
          selectedKey={id}
          empty={
            <EmptyState icon={<Package />} title={active === "false" ? "Aucun article archivé" : "Aucun article ne correspond"}>
              {active === "false" ? "Les articles désactivés apparaissent ici ; ils ne sont plus proposés dans les devis." : "Modifiez la recherche ou les filtres."}
            </EmptyState>
          }
          footer={list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />}
        />
      </div>
      {id && <ProductDrawer key={id} id={id} onClose={() => navigate("/catalogue")} onEdit={(p) => setForm({ product: p })} />}
      {form && <ProductForm product={form.product} categories={categories.data ?? []} onClose={() => setForm(null)} />}
    </div>
  );
}

/* ================================================================== fiche */
function ProductDrawer({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (p: Product) => void }) {
  const { isManager } = useAuth();
  // Pas de GET /products/{id} : on retrouve l'article dans le catalogue (actifs puis archivés).
  const activeList = useApi<Page<Product>>("/products", { pageSize: 200, active: true });
  const archived = useApi<Page<Product>>("/products", { pageSize: 200, active: false });
  const product = activeList.data?.items.find((p) => p.id === id) ?? archived.data?.items.find((p) => p.id === id);
  const loading = activeList.isLoading || archived.isLoading;
  const history = useApi<PricePoint[]>(`/products/${id}/price-history`);
  const stock = useApi<{ items: { productId: string; onHand: number; available: number; reserved: number; level: string; minimum: number }[] }>(
    product?.kind === "Produit" ? "/stock" : null,
  );
  const stockItem = stock.data?.items.find((s) => s.productId === id);

  const toggle = useApiMutation<Product, { body: { active: boolean } }>("patch", `/products/${id}`, {
    invalidate: ["/products", "/stock"],
    success: (r) => (r.active ? "Article réactivé." : "Article archivé : il n'est plus proposé dans les nouveaux devis."),
  });

  const series = useMemo(() => {
    const h = [...(history.data ?? [])].sort((a, b) => a.changedAt.localeCompare(b.changedAt));
    if (!h.length || !product) return [];
    const pts = [{ x: "Prix initial", y: h[0]!.oldPrice }, ...h.map((c) => ({ x: date(c.changedAt), y: c.newPrice }))];
    // Point final : prix en vigueur aujourd'hui (rend visible la dernière marche de la courbe en escalier).
    pts.push({ x: "Aujourd'hui", y: product.price });
    return [{ key: "price", label: "Prix HT", values: pts }];
  }, [history.data, product]);

  const err = activeList.error ?? archived.error;
  const archive = async () => {
    if (!product) return;
    if (product.active) {
      const ok = await confirm({
        title: `Archiver « ${product.name} » ?`,
        message: "L'article ne sera plus proposé dans les nouveaux devis et disparaîtra du suivi de stock. Les devis et factures existants ne changent pas. Vous pourrez le réactiver.",
        confirmLabel: "Archiver",
      });
      if (!ok) return;
    }
    toggle.mutate({ body: { active: !product.active } });
  };

  return (
    <Drawer
      open
      wide
      onClose={onClose}
      title={product ? product.name : "Article"}
      subtitle={
        product && (
          <span className="row-wrap" style={{ gap: 8 }}>
            <span className="mono">{product.reference}</span>
            <Badge tone={product.kind === "Produit" ? "info" : "accent"}>{product.kind}</Badge>
            {!product.active && <Badge tone="warning">Archivé</Badge>}
          </span>
        )
      }
      footer={
        product &&
        isManager && (
          <div className="row-wrap" style={{ justifyContent: "flex-end", width: "100%" }}>
            <Button variant="ghost" icon={<Power />} loading={toggle.isPending} onClick={archive}>
              {product.active ? "Archiver" : "Réactiver"}
            </Button>
            <Button variant="primary" icon={<Pencil />} onClick={() => onEdit(product)}>
              Modifier
            </Button>
          </div>
        )
      }
    >
      {err ? (
        <ErrorState error={err} />
      ) : loading ? (
        <Skeleton height={240} />
      ) : !product ? (
        <EmptyState title="Article introuvable">Il a peut-être été supprimé, ou le lien est incorrect.</EmptyState>
      ) : (
        <div className="stack" style={{ gap: 18 }}>
          <div className="doc-meta">
            <div>
              <div className="label">Prix de vente HT</div>
              <div className="value num">{money(product.price)}</div>
            </div>
            <div>
              <div className="label">Coût</div>
              <div className="value num">{money(product.cost)}</div>
            </div>
            <div>
              <div className="label">Marge</div>
              <div className="value num">
                {pct(product.margin)} <span className="faint small">({money(product.price - product.cost)})</span>
              </div>
            </div>
            <div>
              <div className="label">Ventes confirmées</div>
              <div className="value num">
                {num(product.sales?.transactions ?? 0)} <span className="faint small">· {moneyShort(product.sales?.revenue ?? 0)}</span>
              </div>
            </div>
          </div>
          {product.description && <p className="small" style={{ margin: 0 }}>{product.description}</p>}
          <KeyValues items={[["Catégorie", product.category], ["Unité", product.unit]]} />

          {product.kind === "Produit" && (
            <div className="card" style={{ padding: 14 }}>
              <div className="spread">
                <span className="row strong">
                  <Boxes size={16} /> Stock
                </span>
                <Link to="/stock" className="small">
                  Gérer le stock
                </Link>
              </div>
              {stockItem ? (
                <div className="row-wrap small" style={{ marginTop: 8, gap: 14 }}>
                  <span>
                    Physique <b className="num">{num(stockItem.onHand)}</b>
                  </span>
                  <span>
                    Réservé <b className="num">{num(stockItem.reserved)}</b>
                  </span>
                  <span>
                    Disponible <b className="num">{num(stockItem.available)}</b>
                  </span>
                  <span>
                    Seuil <b className="num">{num(stockItem.minimum)}</b>
                  </span>
                  <Badge tone={stockItem.level === "rupture" ? "danger" : stockItem.level === "faible" ? "warning" : "success"} dot>
                    {stockItem.level === "rupture" ? "Rupture" : stockItem.level === "faible" ? "Stock faible" : "Normal"}
                  </Badge>
                </div>
              ) : (
                <p className="muted small" style={{ margin: "8px 0 0" }}>{stock.isLoading ? "Chargement…" : "Pas de suivi de stock pour cet article."}</p>
              )}
            </div>
          )}
          {product.kind === "Service" && (
            <p className="muted small row" style={{ margin: 0, gap: 6 }}>
              <Wrench size={14} /> Service : pas de suivi de stock.
            </p>
          )}

          <div>
            <div className="section-title row" style={{ gap: 6 }}>
              <History size={15} /> Historique des prix
            </div>
            {history.error ? (
              <ErrorState error={history.error} onRetry={() => history.refetch()} />
            ) : history.isLoading ? (
              <Skeleton height={180} />
            ) : series.length === 0 ? (
              <p className="muted small" style={{ margin: 0 }}>Prix inchangé depuis la création de l'article ({money(product.price)} HT).</p>
            ) : (
              <>
                <LineChart series={series} height={220} curve="step" yFormat={(v) => moneyShort(v, "")} ariaLabel="Évolution du prix de vente" />
                <div className="timeline small" style={{ marginTop: 10 }}>
                  {[...(history.data ?? [])].map((h) => {
                    const delta = h.oldPrice ? ((h.newPrice - h.oldPrice) / h.oldPrice) * 100 : 0;
                    return (
                      <div key={h.changedAt} className="timeline-item spread">
                        <span>{date(h.changedAt)}</span>
                        <span className="num">
                          {money(h.oldPrice)} → <b>{money(h.newPrice)}</b>{" "}
                          <span className={delta > 0 ? "text-success" : "text-danger"}>
                            ({delta > 0 ? "+" : ""}
                            {num(delta, 1)} %)
                          </span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}

/* ================================================================== formulaire */
function ProductForm({ product, categories, onClose }: { product: Product | null; categories: string[]; onClose: () => void }) {
  const navigate = useNavigate();
  const editing = !!product;
  const [f, setF] = useState({
    reference: product?.reference ?? "",
    name: product?.name ?? "",
    category: product?.category ?? "",
    kind: (product?.kind ?? "Produit") as Kind,
    price: String(product?.price ?? ""),
    cost: String(product?.cost ?? "0"),
    unit: product?.unit ?? "unité",
    description: product?.description ?? "",
    active: product?.active ?? true,
    minimum: "5",
    location: "",
    supplier: "",
    leadTimeDays: "14",
    initialQuantity: "0",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const n = (s: string) => Math.round(Number(s.replace(/\s/g, "").replace(",", ".")));

  const price = n(f.price);
  const cost = n(f.cost);
  const margin = Number.isFinite(price) && Number.isFinite(cost) ? marginPct(price, cost) : 0;
  const priceChanged = editing && Number.isFinite(price) && price !== product!.price;

  const create = useApiMutation<Product, { body: unknown }>("post", "/products", {
    invalidate: ["/products", "/stock"],
    success: (r) => `Article ${r.reference} créé.`,
    onSuccess: (r) => {
      onClose();
      navigate(`/catalogue/${r.id}`);
    },
  });
  const update = useApiMutation<Product, { body: unknown }>("patch", `/products/${product?.id}`, {
    invalidate: ["/products", "/stock"],
    success: priceChanged ? "Article mis à jour. L'ancien prix est conservé dans l'historique." : "Article mis à jour.",
    onSuccess: onClose,
  });
  const m = editing ? update : create;
  const err = m.error;

  const submit = () => {
    const e: Record<string, string> = {};
    if (!editing && !f.reference.trim()) e.reference = "Référence obligatoire.";
    if (f.name.trim().length < 2) e.name = "Nom de 2 caractères minimum.";
    if (f.category.trim().length < 2) e.category = "Catégorie de 2 caractères minimum.";
    if (!Number.isFinite(price) || price < 0 || f.price.trim() === "") e.price = "Prix positif obligatoire.";
    if (!Number.isFinite(cost) || cost < 0) e.cost = "Coût positif ou nul.";
    if (!editing && f.kind === "Produit") {
      for (const k of ["minimum", "leadTimeDays", "initialQuantity"] as const) {
        const v = n(f[k] || "0");
        if (!Number.isFinite(v) || v < 0) e[k] = "Nombre positif ou nul.";
      }
    }
    setErrors(e);
    if (Object.keys(e).length) return;
    const common = { name: f.name.trim(), category: f.category.trim(), price, cost, unit: f.unit.trim() || "unité", description: f.description.trim() || null, active: f.active };
    if (editing) {
      update.mutate({ body: common });
    } else {
      const stock =
        f.kind === "Produit"
          ? { minimum: n(f.minimum || "0"), location: f.location.trim() || null, supplier: f.supplier.trim() || null, leadTimeDays: n(f.leadTimeDays || "14"), initialQuantity: n(f.initialQuantity || "0") }
          : {};
      create.mutate({ body: { ...common, reference: f.reference.trim(), kind: f.kind, ...stock } });
    }
  };

  const fe = (k: string) => errors[k] ?? err?.fieldError(k);

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={editing ? `Modifier ${product!.reference}` : "Nouvel article"}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" loading={m.isPending} onClick={submit}>
            {editing ? "Enregistrer" : "Créer l'article"}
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
          <Input label="Référence" required value={f.reference} onChange={set("reference")} disabled={editing} maxLength={40} placeholder="Ex. : PC-012" error={fe("reference")} hint={editing ? "La référence ne se modifie pas." : undefined} />
          <Select label="Type" value={f.kind} onChange={set("kind")} disabled={editing} options={[{ value: "Produit", label: "Produit (stock suivi)" }, { value: "Service", label: "Service" }]} hint={editing ? "Le type ne se modifie pas." : undefined} />
          <Input fieldClassName="full" label="Désignation" required value={f.name} onChange={set("name")} maxLength={200} error={fe("name")} />
          <Field label="Catégorie" required htmlFor="catalog-category" error={fe("category")}>
            <input id="catalog-category" className="input" list="catalog-categories" required value={f.category} onChange={set("category")} maxLength={80} />
            <datalist id="catalog-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Input label="Unité" value={f.unit} onChange={set("unit")} placeholder="unité, licence, jour…" />
          <Input label="Prix de vente HT (Ar)" type="number" min={0} step={1000} required value={f.price} onChange={set("price")} error={fe("price")} />
          <Input
            label="Coût de revient (Ar)"
            type="number"
            min={0}
            step={1000}
            value={f.cost}
            onChange={set("cost")}
            error={fe("cost")}
            hint={Number.isFinite(price) && price > 0 ? `Marge : ${pct(margin)} (${money(price - cost)} par ${f.unit || "unité"})` : undefined}
          />
          <Textarea fieldClassName="full" label="Description" rows={3} value={f.description} onChange={set("description")} hint="Utilisée dans les devis et par l'assistant IA (base de connaissances)." />
        </div>
        {priceChanged && (
          <Callout tone="info">
            Nouveau prix : {money(price)} au lieu de {money(product!.price)}. L'ancien prix est conservé dans l'historique ; les devis et factures déjà émis ne changent pas.
          </Callout>
        )}
        {margin < 0 && <Callout tone="warning">Le prix de vente est inférieur au coût : cet article sera vendu à perte.</Callout>}
        {!editing && f.kind === "Produit" && (
          <div className="stack-sm">
            <div className="section-title">Stock initial</div>
            <div className="form-grid">
              <Input label="Quantité en stock" type="number" min={0} value={f.initialQuantity} onChange={set("initialQuantity")} error={fe("initialQuantity")} hint="Enregistrée comme une entrée « Stock initial »." />
              <Input label="Seuil d'alerte" type="number" min={0} value={f.minimum} onChange={set("minimum")} error={fe("minimum")} />
              <Input label="Fournisseur" value={f.supplier} onChange={set("supplier")} />
              <Input label="Délai fournisseur (jours)" type="number" min={0} value={f.leadTimeDays} onChange={set("leadTimeDays")} error={fe("leadTimeDays")} />
              <Input fieldClassName="full" label="Emplacement" value={f.location} onChange={set("location")} placeholder="Ex. : Entrepôt Antanimena" />
            </div>
          </div>
        )}
        <Checkbox label="Article actif (proposé dans les devis)" checked={f.active} onChange={(e) => setF((x) => ({ ...x, active: e.target.checked }))} />
        <FormError error={err} />
      </form>
    </Modal>
  );
}
