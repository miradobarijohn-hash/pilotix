"""Stock : mouvements, réservations, coût moyen pondéré, suggestions de réapprovisionnement.

Règles : disponible = physique − réservé ; une sortie qui rendrait le physique négatif est
refusée ; les mouvements ne se suppriment pas (une erreur se corrige par un ajustement inverse)."""

import math
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Product, StockItem, StockMovement


class StockError(AppError):
    def __init__(self, detail: str):
        super().__init__(409, "Stock insuffisant", detail, code="stock")


async def item_for_product(db: AsyncSession, product_id: uuid.UUID | None, lock: bool = True) -> StockItem | None:
    if product_id is None:
        return None
    stmt = select(StockItem).where(StockItem.product_id == product_id)
    if lock:
        stmt = stmt.with_for_update()
    return (await db.execute(stmt)).scalar_one_or_none()


async def move(db: AsyncSession, item: StockItem, kind: str, quantity: int, reason: str, author_id=None,
               unit_cost: int | None = None, document: tuple[str, uuid.UUID] | None = None) -> StockMovement:
    if quantity == 0:
        raise AppError(422, "Quantité invalide", "La quantité ne peut pas être nulle.", code="quantity")
    name = item.product.name if item.product else "article"
    if kind == "Entrée":
        if quantity < 0:
            raise AppError(422, "Quantité invalide", "Une entrée doit être positive.", code="quantity")
        cost = unit_cost if unit_cost is not None else item.avg_cost
        total_before = item.on_hand * item.avg_cost
        item.on_hand += quantity
        item.avg_cost = round((total_before + quantity * cost) / item.on_hand) if item.on_hand else cost
        item.incoming = max(0, item.incoming - quantity)
    elif kind == "Sortie":
        quantity = abs(quantity)
        if item.on_hand - quantity < 0:
            raise StockError(f"Stock physique insuffisant pour « {name} » : {item.on_hand} en stock, {quantity} demandés.")
        item.on_hand -= quantity
        quantity = -quantity
    elif kind == "Ajustement":
        if item.on_hand + quantity < 0:
            raise StockError(f"L'ajustement rendrait le stock de « {name} » négatif.")
        item.on_hand += quantity
        item.reserved = min(item.reserved, item.on_hand)
    elif kind == "Réservation":
        quantity = abs(quantity)
        item.reserved += quantity
    elif kind == "Libération":
        quantity = abs(quantity)
        item.reserved = max(0, item.reserved - quantity)
        quantity = -quantity
    else:
        raise AppError(422, "Type invalide", f"Type de mouvement inconnu : {kind}.", code="kind")
    mv = StockMovement(organization_id=item.organization_id, stock_item_id=item.id, kind=kind, quantity=quantity,
                       unit_cost=unit_cost, reason=reason, author_id=author_id,
                       document_type=document[0] if document else None, document_id=document[1] if document else None)
    db.add(mv)
    await db.flush()
    return mv


async def reserve_lines(db: AsyncSession, lines, reason: str, doc: tuple[str, uuid.UUID], author_id=None, release: bool = False) -> list[str]:
    """Réserve (ou libère) les produits physiques d'un document. Renvoie des avertissements si le
    disponible est insuffisant (la réservation est faite quand même, l'alerte est visible)."""
    warnings = []
    for line in lines:
        item = await item_for_product(db, line.product_id)
        if not item:
            continue
        if release:
            await move(db, item, "Libération", min(line.quantity, item.reserved), reason, author_id, document=doc)
        else:
            if item.available < line.quantity:
                warnings.append(f"« {item.product.name} » : {item.available} disponibles pour {line.quantity} réservés.")
            await move(db, item, "Réservation", line.quantity, reason, author_id, document=doc)
    return warnings


async def ship(db: AsyncSession, product_id: uuid.UUID, quantity: int, reason: str, doc: tuple[str, uuid.UUID],
               author_id=None, from_reservation: bool = True) -> bool:
    item = await item_for_product(db, product_id)
    if not item:
        return False
    if from_reservation and item.reserved:
        await move(db, item, "Libération", min(quantity, item.reserved), reason, author_id, document=doc)
    await move(db, item, "Sortie", quantity, reason, author_id, document=doc)
    return True


async def replenishment(db: AsyncSession, org_id: uuid.UUID) -> list[dict]:
    """Quantité conseillée = consommation journalière (90 j) × délai fournisseur + seuil − disponible − en commande."""
    since = datetime.now(UTC) - timedelta(days=90)
    exits = dict((await db.execute(
        select(StockMovement.stock_item_id, func.sum(-StockMovement.quantity))
        .where(StockMovement.organization_id == org_id, StockMovement.kind == "Sortie", StockMovement.created_at >= since)
        .group_by(StockMovement.stock_item_id))).all())
    items = (await db.execute(select(StockItem).join(Product).where(StockItem.organization_id == org_id, Product.active.is_(True)))).scalars()
    out = []
    for it in items:
        daily = (exits.get(it.id) or 0) / 90
        need = math.ceil(daily * it.lead_time_days + it.minimum - it.available - it.incoming)
        if it.level != "normal" or need > 0:
            out.append({
                "stockItemId": it.id, "productId": it.product_id, "name": it.product.name, "available": it.available,
                "minimum": it.minimum, "incoming": it.incoming, "level": it.level, "dailyUsage": round(daily, 2),
                "suggestedQuantity": max(need, 0), "supplier": it.supplier, "leadTimeDays": it.lead_time_days,
                "method": "Consommation des 90 derniers jours × délai fournisseur + seuil − disponible − en commande",
            })
    return sorted(out, key=lambda x: (x["level"] != "rupture", x["level"] != "faible", -x["suggestedQuantity"]))
