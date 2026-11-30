import csv
import io
import uuid

from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import func, or_, select

from app.core.deps import DB, Current, Manager, Paging, Writer
from app.core.errors import Forbidden, NotFound
from app.models import PriceHistory, Product, Sale, StockItem, StockMovement
from app.repositories.base import apply_patch, paginate
from app.schemas.commerce import InventoryIn, MovementIn, ProductIn, ProductOut, ProductPatch, StockItemPatch
from app.schemas.common import PageOut
from app.services import audit, stock

router = APIRouter(tags=["Catalogue et stock"])


def stock_out(it: StockItem) -> dict:
    return {"id": it.id, "productId": it.product_id, "reference": it.product.reference, "name": it.product.name,
            "category": it.product.category, "onHand": it.on_hand, "reserved": it.reserved, "available": it.available,
            "incoming": it.incoming, "minimum": it.minimum, "level": it.level, "location": it.location, "supplier": it.supplier,
            "leadTimeDays": it.lead_time_days, "avgCost": it.avg_cost, "value": it.on_hand * it.avg_cost}


@router.get("/products", response_model=PageOut[dict])
async def list_products(current: Current, db: DB, paging: Paging, q: str | None = None, category: str | None = None,
                        kind: str | None = None, active: bool | None = True):
    stmt = select(Product).where(Product.organization_id == current.org_id)
    if q:
        stmt = stmt.where(or_(Product.name.ilike(f"%{q}%"), Product.reference.ilike(f"%{q}%"), Product.category.ilike(f"%{q}%")))
    for col, val in ((Product.category, category), (Product.kind, kind), (Product.active, active)):
        if val is not None:
            stmt = stmt.where(col == val)
    rows, total = await paginate(db, stmt.order_by(Product.category, Product.name), paging)
    perf = dict((await db.execute(select(Sale.product_id, func.json_build_object("transactions", func.count(), "quantity", func.sum(Sale.quantity),
                                                                               "revenue", func.sum(Sale.amount)))
                                  .where(Sale.status == "Confirmée", Sale.product_id.in_([p.id for p in rows])).group_by(Sale.product_id))).all())
    items = []
    for p in rows:
        d = ProductOut.model_validate(p).model_dump(by_alias=True)
        d["sales"] = perf.get(p.id) or {"transactions": 0, "quantity": 0, "revenue": 0}
        items.append(d)
    return PageOut(items=items, total=total, page=paging.page, page_size=paging.page_size)


@router.get("/products/categories")
async def categories(current: Current, db: DB):
    return [c for (c,) in (await db.execute(select(Product.category).where(Product.organization_id == current.org_id).distinct().order_by(Product.category)))]


@router.get("/products/{product_id}")
async def get_product(product_id: uuid.UUID, current: Current, db: DB):
    p = await db.get(Product, product_id)
    if not p or p.organization_id != current.org_id:
        raise NotFound("Produit")
    d = ProductOut.model_validate(p).model_dump(by_alias=True)
    row = (await db.execute(select(func.count(), func.coalesce(func.sum(Sale.quantity), 0), func.coalesce(func.sum(Sale.amount), 0))
                            .where(Sale.product_id == p.id, Sale.status == "Confirmée"))).one()
    d["sales"] = {"transactions": row[0], "quantity": int(row[1]), "revenue": int(row[2])}
    return d


@router.post("/products", status_code=201)
async def create_product(body: ProductIn, current: Manager, db: DB):
    data = body.model_dump()
    stock_fields = {k: data.pop(k) for k in ("minimum", "location", "supplier", "lead_time_days", "initial_quantity")}
    p = Product(organization_id=current.org_id, **data)
    db.add(p)
    await db.flush()
    if p.kind == "Produit":
        it = StockItem(organization_id=current.org_id, product_id=p.id, minimum=stock_fields["minimum"] or 0,
                       location=stock_fields["location"], supplier=stock_fields["supplier"],
                       lead_time_days=stock_fields["lead_time_days"] or 14, avg_cost=p.cost)
        db.add(it)
        await db.flush()
        await db.refresh(it, ["product"])
        if stock_fields["initial_quantity"]:
            await stock.move(db, it, "Entrée", stock_fields["initial_quantity"], "Stock initial", current.id, unit_cost=p.cost)
    await audit.record(db, "product.created", "product", p.id, current=current, after={"reference": p.reference, "price": p.price})
    from app.services.workers_bridge import enqueue

    await enqueue("sync_product_knowledge", product_id=str(p.id))
    return ProductOut.model_validate(p).model_dump(by_alias=True)


@router.patch("/products/{product_id}")
async def update_product(product_id: uuid.UUID, body: ProductPatch, current: Manager, db: DB):
    p = await db.get(Product, product_id)
    if not p or p.organization_id != current.org_id:
        raise NotFound("Produit")
    data = body.model_dump(exclude_unset=True)
    if "price" in data and data["price"] != p.price:
        # L'historique garde l'ancien prix ; les devis et factures déjà émis ne changent pas.
        db.add(PriceHistory(product_id=p.id, old_price=p.price, new_price=data["price"], changed_by=current.id))
    before = apply_patch(p, data)
    await audit.record(db, "product.updated", "product", p.id, current=current, before=before, after=data)
    from app.services.workers_bridge import enqueue

    await enqueue("sync_product_knowledge", product_id=str(p.id))
    return ProductOut.model_validate(p).model_dump(by_alias=True)


@router.get("/products/{product_id}/price-history")
async def price_history(product_id: uuid.UUID, current: Current, db: DB):
    rows = (await db.execute(select(PriceHistory).join(Product).where(PriceHistory.product_id == product_id, Product.organization_id == current.org_id)
                             .order_by(PriceHistory.created_at.desc()))).scalars()
    return [{"oldPrice": r.old_price, "newPrice": r.new_price, "changedAt": r.created_at} for r in rows]


@router.get("/stock")
async def list_stock(current: Current, db: DB, level: str | None = None, q: str | None = None):
    stmt = select(StockItem).join(Product).where(StockItem.organization_id == current.org_id, Product.active.is_(True))
    if q:
        stmt = stmt.where(or_(Product.name.ilike(f"%{q}%"), Product.reference.ilike(f"%{q}%"), StockItem.supplier.ilike(f"%{q}%")))
    items = [stock_out(it) for it in (await db.execute(stmt.order_by(Product.name))).scalars()]
    if level:
        items = [i for i in items if i["level"] == level]
    return {"items": items, "summary": {
        "references": len(items), "lowStock": sum(1 for i in items if i["level"] == "faible"),
        "outOfStock": sum(1 for i in items if i["level"] == "rupture"), "value": sum(i["value"] for i in items)}}


@router.patch("/stock/{item_id}")
async def update_stock_item(item_id: uuid.UUID, body: StockItemPatch, current: Manager, db: DB):
    it = await db.get(StockItem, item_id)
    if not it or it.organization_id != current.org_id:
        raise NotFound("Article")
    before = apply_patch(it, body.model_dump(exclude_unset=True))
    await audit.record(db, "stock.item_updated", "stock", it.id, current=current, before=before)
    return stock_out(it)


@router.post("/stock/movements", status_code=201)
async def create_movement(body: MovementIn, current: Writer, db: DB):
    it = (await db.execute(select(StockItem).where(StockItem.id == body.stock_item_id).with_for_update())).scalar_one_or_none()
    if not it or it.organization_id != current.org_id:
        raise NotFound("Article")
    if current.role == "commercial" and body.kind != "Sortie":
        raise Forbidden("Les commerciaux ne peuvent enregistrer que des sorties liées à leurs ventes.")
    mv = await stock.move(db, it, body.kind, body.quantity, body.reason, current.id, unit_cost=body.unit_cost)
    await audit.record(db, "stock.movement", "stock", it.id, current=current, after={"kind": body.kind, "quantity": mv.quantity, "reason": body.reason})
    return {"movementId": mv.id, "item": stock_out(it)}


@router.get("/stock/movements")
async def list_movements(current: Current, db: DB, paging: Paging, item_id: uuid.UUID | None = Query(None, alias="itemId"),
                         kind: str | None = None, export: bool = False):
    stmt = select(StockMovement, Product.name).join(StockItem, StockItem.id == StockMovement.stock_item_id).join(Product) \
        .where(StockMovement.organization_id == current.org_id)
    if item_id:
        stmt = stmt.where(StockMovement.stock_item_id == item_id)
    if kind:
        stmt = stmt.where(StockMovement.kind == kind)
    stmt = stmt.order_by(StockMovement.created_at.desc())
    if export:
        rows = (await db.execute(stmt.limit(20000))).all()
        buf = io.StringIO()
        buf.write("﻿")
        w = csv.writer(buf, delimiter=";")
        w.writerow(["Date", "Article", "Type", "Quantité", "Motif"])
        for mv, name in rows:
            w.writerow([mv.created_at.strftime("%d/%m/%Y %H:%M"), name, mv.kind, mv.quantity, mv.reason])
        return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv; charset=utf-8",
                                 headers={"Content-Disposition": 'attachment; filename="mouvements-stock.csv"'})
    total = (await db.execute(select(func.count()).select_from(stmt.order_by(None).subquery()))).scalar_one()
    rows = (await db.execute(stmt.limit(paging.page_size).offset(paging.offset))).all()
    return {"items": [{"id": mv.id, "itemId": mv.stock_item_id, "itemName": name, "kind": mv.kind, "quantity": mv.quantity,
                       "unitCost": mv.unit_cost, "reason": mv.reason, "documentType": mv.document_type, "documentId": mv.document_id,
                       "date": mv.created_at, "authorId": mv.author_id} for mv, name in rows],
            "total": total, "page": paging.page, "pageSize": paging.page_size}


@router.post("/stock/inventory")
async def inventory(body: InventoryIn, current: Manager, db: DB):
    """Saisie des quantités comptées : génère les ajustements nécessaires."""
    adjustments = []
    for item_id, counted in body.counts.items():
        it = (await db.execute(select(StockItem).where(StockItem.id == item_id).with_for_update())).scalar_one_or_none()
        if not it or it.organization_id != current.org_id:
            continue
        delta = counted - it.on_hand
        if delta:
            await stock.move(db, it, "Ajustement", delta, body.reason, current.id)
            adjustments.append({"itemId": it.id, "name": it.product.name, "delta": delta})
    await audit.record(db, "stock.inventory", "stock", None, current=current, after={"adjustments": len(adjustments)})
    return {"adjustments": adjustments}


@router.get("/stock/replenishment")
async def replenishment(current: Current, db: DB):
    return await stock.replenishment(db, current.org_id)
