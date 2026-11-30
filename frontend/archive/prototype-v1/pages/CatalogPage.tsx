import { useMemo, useState } from "react";
import { Boxes, BriefcaseBusiness, Package, Plus, Search } from "lucide-react";
import { PageTitle, Panel, StatusBadge } from "../components/Shared";
import { catalog, type Period, type Role } from "../data/demo";
import { formatMoney } from "../lib/format";

type Props = {
  role: Role;
  period: Period;
  onDetail: (title: string, rows: [string, string][]) => void;
};
export default function CatalogPage({ onDetail }: Props) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("Tous");
  const [category, setCategory] = useState("Toutes les catégories");
  const categories = Array.from(new Set(catalog.map((item) => item.category)));
  const rows = useMemo(
    () =>
      catalog.filter(
        (item) =>
          `${item.name} ${item.category} ${item.description}`
            .toLowerCase()
            .includes(query.toLowerCase()) &&
          (kind === "Tous" || item.kind === kind) &&
          (category === "Toutes les catégories" || item.category === category),
      ),
    [query, kind, category],
  );
  const totalRevenue = rows.reduce((sum, item) => sum + item.revenue, 0);
  const detail = (item: (typeof catalog)[number]) =>
    onDetail(item.name, [
      ["Référence fictive", item.id],
      ["Catégorie", item.category],
      ["Type d’offre", item.kind],
      ["Tarif indicatif", formatMoney(item.price)],
      ["Ventes associées (démo)", String(item.sold)],
      ["CA associé", formatMoney(item.revenue)],
      ["Marge illustrative", `${item.margin}%`],
      ["Description", item.description],
    ]);
  return (
    <>
      <PageTitle
        eyebrow="OFFRE COMMERCIALE"
        title="Produits & services"
        subtitle="Catalogue de démonstration avec repères de performance commerciale."
        action={
          <button
            className="button primary"
            onClick={() =>
              onDetail("Ajouter une offre — démonstration", [
                ["Mode", "Prototype seulement"],
                ["Persistance", "Non disponible avant le backend"],
                [
                  "Informations à confirmer",
                  "Tarifs, devises, coûts et catégories réels",
                ],
              ])
            }
          >
            <Plus size={14} /> Ajouter une offre
          </button>
        }
      />
      <div className="catalog-summary">
        <span>
          <Boxes size={15} />
          <b>{catalog.length}</b> offres fictives
        </span>
        <span>
          <Package size={15} />
          <b>{catalog.filter((item) => item.kind === "Produit").length}</b>{" "}
          produits
        </span>
        <span>
          <BriefcaseBusiness size={15} />
          <b>{catalog.filter((item) => item.kind === "Service").length}</b>{" "}
          services
        </span>
        <span className="catalog-total">
          <small>CA associé · démo</small>
          <strong>{formatMoney(totalRevenue, true)}</strong>
        </span>
      </div>
      <div className="toolbar">
        <label className="input-wrap">
          <Search size={14} />
          <input
            placeholder="Rechercher dans le catalogue…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div className="segment-tabs">
          {["Tous", "Produit", "Service"].map((item) => (
            <button
              key={item}
              className={kind === item ? "selected" : ""}
              onClick={() => setKind(item)}
            >
              {item === "Tous"
                ? item
                : item === "Produit"
                  ? "Produits"
                  : "Services"}
            </button>
          ))}
        </div>
        <select
          className="select-control"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        >
          <option>Toutes les catégories</option>
          {categories.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      </div>
      <Panel
        title="Catalogue des offres"
        hint="Tarifs et performances sont des valeurs fictives, exprimées en ariary (Ar)."
      >
        <div className="catalog-grid">
          {rows.map((item) => (
            <article
              className="product-card"
              role="button"
              tabIndex={0}
              key={item.id}
              onClick={() => detail(item)}
              onKeyDown={(event) => {
                if (event.key === "Enter") detail(item);
              }}
            >
              <div className="product-card-top">
                <span
                  className={`product-icon ${item.kind === "Service" ? "service" : ""}`}
                >
                  {item.kind === "Service" ? (
                    <BriefcaseBusiness size={16} />
                  ) : (
                    <Package size={16} />
                  )}
                </span>
                <StatusBadge tone={item.kind === "Service" ? "green" : "blue"}>
                  {item.kind}
                </StatusBadge>
              </div>
              <h3>{item.name}</h3>
              <span className="product-category">
                {item.category} · réf. {item.id}
              </span>
              <p className="product-description">{item.description}</p>
              <div className="product-price-row">
                <span>
                  Tarif indicatif<b>{formatMoney(item.price, true)}</b>
                </span>
                <span className="product-stats">
                  {item.sold} ventes ·{" "}
                  <strong>{item.margin}% marge démo</strong>
                </span>
              </div>
            </article>
          ))}
        </div>
        {rows.length === 0 && (
          <div className="empty-state">
            Aucune offre ne correspond à la recherche.
          </div>
        )}
      </Panel>
      <div className="page-footnote">
        Les tarifs, volumes vendus et marges sont fictifs. Les prix réels, la
        fiscalité et le stock devront être validés avec l’entreprise.
      </div>
    </>
  );
}
