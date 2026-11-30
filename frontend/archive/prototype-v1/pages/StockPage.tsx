import { useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  Package,
  Plus,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { PageTitle, Panel, StatCard, StatusBadge } from "../components/Shared";
import { currentRep, type Period, type Role } from "../data/demo";
import type { StockItem, StockMovement } from "../data/operations-demo";
import { formatDate, formatMoney } from "../lib/format";

type Props = {
  role: Role;
  period: Period;
  onDetail: (title: string, rows: [string, string][]) => void;
  inventory: StockItem[];
  setInventory: (items: StockItem[]) => void;
  stockMovements: StockMovement[];
  setStockMovements: (movements: StockMovement[]) => void;
};

type MovementKind = StockMovement["kind"];
type StockStatus = "Normal" | "Stock faible" | "Rupture";

function available(item: StockItem) {
  return Math.max(0, item.onHand - item.reserved);
}
function stockStatus(item: StockItem): StockStatus {
  const count = available(item);
  if (count <= 0) return "Rupture";
  if (count <= item.minimum) return "Stock faible";
  return "Normal";
}
function statusTone(status: StockStatus): "green" | "amber" | "red" {
  if (status === "Rupture") return "red";
  if (status === "Stock faible") return "amber";
  return "green";
}

export default function StockPage({
  role,
  onDetail,
  inventory,
  setInventory,
  stockMovements,
  setStockMovements,
}: Props) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("Tous les niveaux");
  const [formOpen, setFormOpen] = useState(false);
  const [itemId, setItemId] = useState(inventory[0]?.id ?? "");
  const [kind, setKind] = useState<MovementKind>("Entrée");
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState("");
  const [formError, setFormError] = useState("");
  const filtered = useMemo(
    () =>
      inventory.filter((item) => {
        const status = stockStatus(item);
        return (
          `${item.name} ${item.id} ${item.category} ${item.supplier}`
            .toLowerCase()
            .includes(query.toLowerCase()) &&
          (statusFilter === "Tous les niveaux" || status === statusFilter)
        );
      }),
    [inventory, query, statusFilter],
  );
  const lowCount = inventory.filter(
    (item) => stockStatus(item) === "Stock faible",
  ).length;
  const outCount = inventory.filter(
    (item) => stockStatus(item) === "Rupture",
  ).length;
  const stockValue = inventory.reduce(
    (sum, item) => sum + item.onHand * item.unitCost,
    0,
  );
  const selectedItem = inventory.find((item) => item.id === itemId);
  const recentMovements = stockMovements.slice(0, 8);

  const submitMovement = (event: FormEvent) => {
    event.preventDefault();
    const item = inventory.find((candidate) => candidate.id === itemId);
    if (!item) return;
    const updatedCount =
      kind === "Entrée"
        ? item.onHand + quantity
        : kind === "Sortie"
          ? item.onHand - quantity
          : quantity;
    if (kind === "Sortie" && quantity > available(item)) {
      setFormError(
        `Sortie refusée : ${available(item)} unité(s) seulement sont disponibles.`,
      );
      return;
    }
    if (updatedCount < item.reserved) {
      setFormError(
        `Le stock physique ne peut pas passer sous les ${item.reserved} unité(s) réservées.`,
      );
      return;
    }
    const delta = kind === "Ajustement" ? updatedCount - item.onHand : quantity;
    setInventory(
      inventory.map((candidate) =>
        candidate.id === item.id
          ? { ...candidate, onHand: updatedCount }
          : candidate,
      ),
    );
    const movement: StockMovement = {
      id: `MV-DEMO-${String(Date.now()).slice(-5)}`,
      itemId: item.id,
      itemName: item.name,
      kind,
      quantity: delta,
      date: new Date().toISOString(),
      reason: reason.trim() || "Mouvement de démonstration",
      owner: role === "Commercial" ? currentRep : "Tiana Rakoto",
    };
    setStockMovements([movement, ...stockMovements]);
    setFormOpen(false);
    setFormError("");
    setReason("");
    setQuantity(1);
  };

  const showItem = (item: StockItem) =>
    onDetail(item.name, [
      ["Référence démo", item.id],
      ["Catégorie", item.category],
      ["Stock physique", `${item.onHand} unité(s)`],
      ["Réservé", `${item.reserved} unité(s)`],
      ["Disponible", `${available(item)} unité(s)`],
      ["Seuil minimum", `${item.minimum} unité(s)`],
      ["En commande", `${item.incoming} unité(s)`],
      ["Emplacement démo", item.location],
      ["Fournisseur fictif", item.supplier],
      [
        "Valeur indicative au coût démo",
        formatMoney(item.onHand * item.unitCost),
      ],
    ]);

  return (
    <>
      <PageTitle
        eyebrow="OPÉRATIONS · INVENTAIRE"
        title="Gestion de stock"
        subtitle="Surveillez les produits physiques, leurs seuils et les mouvements d’inventaire du scénario."
        action={
          <button
            className="button primary"
            onClick={() => {
              setFormOpen(true);
              setFormError("");
            }}
          >
            <Plus size={14} /> Nouveau mouvement
          </button>
        }
      />
      <div className="document-notice">
        <Boxes size={14} />
        <span>
          Jeu de stock fictif en mémoire du navigateur. Les services numériques
          et prestations ne sont pas traités comme du stock matériel.
        </span>
      </div>
      <div className="stat-grid">
        <StatCard
          label="Références physiques"
          value={String(inventory.length)}
          change="démo"
          trend="neutral"
          icon={<Package size={16} />}
          detail="produits suivis"
        />
        <StatCard
          label="À réapprovisionner"
          value={String(lowCount)}
          change="au seuil minimum"
          trend={lowCount ? "down" : "neutral"}
          icon={<AlertTriangle size={16} />}
          detail="alerte indicative"
        />
        <StatCard
          label="En rupture"
          value={String(outCount)}
          change="disponible nul"
          trend={outCount ? "down" : "neutral"}
          icon={<SlidersHorizontal size={16} />}
          detail="hors quantités réservées"
        />
        <StatCard
          label="Valeur du stock · démo"
          value={formatMoney(stockValue, true)}
          change="au coût simulé"
          trend="neutral"
          icon={<span>Ar</span>}
          detail="ne constitue pas un inventaire comptable"
        />
      </div>
      <div className="toolbar">
        <label className="input-wrap">
          <Search size={14} />
          <input
            placeholder="Produit, référence, catégorie ou fournisseur…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <select
          className="select-control"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
        >
          <option>Tous les niveaux</option>
          <option>Normal</option>
          <option>Stock faible</option>
          <option>Rupture</option>
        </select>
        <span className="toolbar-spacer" />
        <span className="table-count">{filtered.length} références</span>
      </div>
      <Panel
        title="État des stocks"
        hint="Disponible = stock physique moins les quantités réservées ; alerte si disponible ≤ seuil minimum."
      >
        <div className="table-scroll">
          <table className="data-table operations-table stock-table">
            <thead>
              <tr>
                <th>ARTICLE / RÉFÉRENCE</th>
                <th>CATÉGORIE</th>
                <th>PHYSIQUE</th>
                <th>RÉSERVÉ</th>
                <th>DISPONIBLE</th>
                <th>SEUIL</th>
                <th>EN COMMANDE</th>
                <th>STATUT</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => {
                const level = stockStatus(item);
                return (
                  <tr key={item.id} onClick={() => showItem(item)}>
                    <td>
                      <span className="table-entity">
                        <i className="entity-mark">
                          <Package size={12} />
                        </i>
                        <span>
                          <b>{item.name}</b>
                          <small>
                            {item.id} · {item.location}
                          </small>
                        </span>
                      </span>
                    </td>
                    <td>{item.category}</td>
                    <td>{item.onHand}</td>
                    <td>{item.reserved}</td>
                    <td>
                      <b
                        className={
                          available(item) <= item.minimum
                            ? "stock-quantity-alert"
                            : ""
                        }
                      >
                        {available(item)}
                      </b>
                    </td>
                    <td>{item.minimum}</td>
                    <td>{item.incoming}</td>
                    <td>
                      <StatusBadge tone={statusTone(level)}>
                        {level}
                      </StatusBadge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filtered.length === 0 && (
            <div className="empty-state">
              Aucun produit ne correspond à ces filtres.
            </div>
          )}
        </div>
      </Panel>
      <Panel
        title="Derniers mouvements"
        hint="Les modifications de cette page restent actives uniquement jusqu’au rechargement de la maquette."
      >
        <div className="table-scroll">
          <table className="data-table operations-table">
            <thead>
              <tr>
                <th>DATE</th>
                <th>ARTICLE</th>
                <th>MOUVEMENT</th>
                <th>QUANTITÉ / ÉCART</th>
                <th>MOTIF</th>
                <th>ACTEUR DÉMO</th>
              </tr>
            </thead>
            <tbody>
              {recentMovements.map((movement) => (
                <tr key={movement.id}>
                  <td>{formatDate(movement.date.slice(0, 10))}</td>
                  <td>
                    <b>{movement.itemName}</b>
                    <small className="cell-subtitle">{movement.itemId}</small>
                  </td>
                  <td>
                    <span
                      className={`movement-kind ${movement.kind === "Entrée" ? "incoming" : movement.kind === "Sortie" ? "outgoing" : "adjustment"}`}
                    >
                      {movement.kind === "Entrée" ? (
                        <ArrowDownToLine size={12} />
                      ) : (
                        <ArrowUpFromLine size={12} />
                      )}
                      {movement.kind}
                    </span>
                  </td>
                  <td
                    className={
                      movement.quantity < 0 || movement.kind === "Sortie"
                        ? "stock-quantity-alert"
                        : ""
                    }
                  >
                    {movement.kind === "Ajustement"
                      ? `${movement.quantity > 0 ? "+" : ""}${movement.quantity}`
                      : `${movement.kind === "Sortie" ? "−" : "+"}${movement.quantity}`}
                  </td>
                  <td>{movement.reason}</td>
                  <td>{movement.owner}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {recentMovements.length === 0 && (
            <div className="empty-state">
              Aucun mouvement enregistré dans cette session.
            </div>
          )}
        </div>
      </Panel>
      <div className="page-footnote">
        Seuils, réservations, coûts et fournisseurs sont fictifs. Valider les
        unités, emplacements, droits de mouvement et méthodes de valorisation
        avec l’entreprise avant tout usage réel.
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
            aria-labelledby="movement-title"
          >
            <div className="dialog-head">
              <div>
                <p className="eyebrow">INVENTAIRE · DÉMO</p>
                <h2 id="movement-title">Nouveau mouvement</h2>
              </div>
              <button
                className="icon-button"
                onClick={() => setFormOpen(false)}
                aria-label="Fermer"
              >
                ×
              </button>
            </div>
            <form className="operation-form" onSubmit={submitMovement}>
              <label>
                Article
                <select
                  value={itemId}
                  onChange={(event) => setItemId(event.target.value)}
                >
                  {inventory.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · disponible {available(item)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Type de mouvement
                <select
                  value={kind}
                  onChange={(event) => {
                    setKind(event.target.value as MovementKind);
                    setFormError("");
                  }}
                >
                  <option>Entrée</option>
                  <option>Sortie</option>
                  <option>Ajustement</option>
                </select>
              </label>
              <label>
                {kind === "Ajustement" ? "Nouveau stock physique" : "Quantité"}
                <input
                  type="number"
                  min={
                    kind === "Ajustement" ? (selectedItem?.reserved ?? 0) : 1
                  }
                  step="1"
                  required
                  value={quantity}
                  onChange={(event) =>
                    setQuantity(
                      Math.max(
                        kind === "Ajustement"
                          ? (selectedItem?.reserved ?? 0)
                          : 1,
                        Number(event.target.value),
                      ),
                    )
                  }
                />
              </label>
              <label>
                Motif
                <input
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Réception, commande, inventaire…"
                />
              </label>
              {formError && (
                <div className="form-error" role="alert">
                  {formError}
                </div>
              )}
              <div className="operation-form-actions">
                <button
                  type="button"
                  className="button"
                  onClick={() => setFormOpen(false)}
                >
                  Annuler
                </button>
                <button type="submit" className="button primary">
                  Appliquer en démo
                </button>
              </div>
            </form>
            <div className="operation-modal-note">
              Cette opération n’est ni sauvegardée sur un serveur ni
              synchronisée avec un logiciel de gestion.
            </div>
          </section>
        </div>
      )}
    </>
  );
}
