"""Devis, factures, avoirs, paiements et ventes.

- Numérotation continue par année sans trou, attribuée dans une transaction verrouillée.
- Totaux toujours recalculés par le serveur, montants entiers en ariary.
- Un devis envoyé n'est plus modifiable (nouvelle version) ; une facture émise ne l'est jamais
  (correction par avoir)."""

import uuid
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import CurrentUser
from app.core.errors import AppError, BadRequest, Conflict, Forbidden
from app.models import (
    Account,
    DocumentCounter,
    Invoice,
    InvoiceLine,
    Organization,
    Payment,
    Product,
    Quote,
    QuoteLine,
    Sale,
)
from app.services import audit, notifications, stock

PREFIX = {"quote": "DEV", "invoice": "FAC", "credit": "AV", "sale": "VEN"}
DEFAULT_APPROVAL = {"quoteApprovalAmount": 50_000_000, "maxDiscountPct": 15, "paymentTermsDays": 30}


def today() -> date:
    return date.today()


async def next_number(db: AsyncSession, org_id: uuid.UUID, doc_type: str, year: int | None = None) -> str:
    year = year or today().year
    await db.execute(insert(DocumentCounter).values(organization_id=org_id, doc_type=doc_type, year=year, last_number=0)
                     .on_conflict_do_nothing())
    counter = (await db.execute(select(DocumentCounter).where(
        DocumentCounter.organization_id == org_id, DocumentCounter.doc_type == doc_type, DocumentCounter.year == year
    ).with_for_update())).scalar_one()
    counter.last_number += 1
    await db.flush()
    return f"{PREFIX[doc_type]}-{year}-{counter.last_number:04d}"


async def org_rules(db: AsyncSession, org_id: uuid.UUID) -> dict:
    org = await db.get(Organization, org_id)
    return {**DEFAULT_APPROVAL, **((org.settings or {}).get("documents") or {})}


async def build_lines(db: AsyncSession, org_id: uuid.UUID, lines_in: list[dict], line_cls) -> list:
    lines = []
    for pos, li in enumerate(lines_in, start=1):
        product = None
        if li.get("product_id"):
            product = await db.get(Product, li["product_id"])
            if not product or product.organization_id != org_id:
                raise BadRequest(f"Ligne {pos} : produit introuvable.")
        unit = li.get("unit_price") if li.get("unit_price") is not None else (product.price if product else None)
        if unit is None:
            raise BadRequest(f"Ligne {pos} : prix unitaire manquant.")
        qty, disc = int(li["quantity"]), float(li.get("discount_pct") or 0)
        lines.append(line_cls(
            position=pos, product_id=product.id if product else None,
            description=li.get("description") or (product.name if product else "Ligne libre"),
            kind=product.kind if product else li.get("kind"), quantity=qty, unit_price=int(unit), discount_pct=disc,
            line_total=round(qty * int(unit) * (1 - disc / 100)),
        ))
    return lines


def compute_totals(doc) -> None:
    gross = sum(li.quantity * li.unit_price for li in doc.lines)
    net = sum(li.line_total for li in doc.lines)
    doc.subtotal = gross
    doc.discount_total = gross - net
    doc.tax_amount = round(net * float(doc.tax_rate) / 100)
    doc.total = net + doc.tax_amount


async def _check_approval(db, quote: Quote) -> None:
    rules = await org_rules(db, quote.organization_id)
    max_disc = max((float(li.discount_pct) for li in quote.lines), default=0)
    quote.needs_approval = quote.total >= rules["quoteApprovalAmount"] or max_disc > rules["maxDiscountPct"]
    if not quote.needs_approval:
        quote.approved_by = quote.approved_at = None


# ------------------------------------------------------------------ devis
async def create_quote(db: AsyncSession, current: CurrentUser, data: dict) -> Quote:
    account = await db.get(Account, data["account_id"])
    if not account or account.organization_id != current.org_id:
        raise BadRequest("Client introuvable.")
    if current.role == "commercial" and account.owner_id not in (current.id, None):
        raise Forbidden("Ce compte appartient à un autre commercial.")
    org = await db.get(Organization, current.org_id)
    quote = Quote(
        organization_id=current.org_id, owner_id=current.id if current.role == "commercial" else (account.owner_id or current.id),
        account_id=account.id, contact_id=data.get("contact_id"), opportunity_id=data.get("opportunity_id"),
        status="Brouillon", issued_at=data.get("issued_at") or today(),
        valid_until=data.get("valid_until") or today() + timedelta(days=30),
        tax_rate=data.get("tax_rate") if data.get("tax_rate") is not None else org.tax_rate,
        terms=data.get("terms") or org.payment_terms, notes=data.get("notes"), lines=[],
        number=await next_number(db, current.org_id, "quote"),
    )
    quote.lines = await build_lines(db, current.org_id, data["lines"], QuoteLine)
    compute_totals(quote)
    await _check_approval(db, quote)
    db.add(quote)
    await db.flush()
    await audit.record(db, "quote.created", "quote", quote.id, current=current, after={"number": quote.number, "total": quote.total})
    return quote


async def update_quote(db: AsyncSession, current: CurrentUser, quote: Quote, data: dict) -> Quote:
    if quote.status != "Brouillon":
        raise Conflict("Un devis envoyé n'est plus modifiable : créez une nouvelle version.", "quote_locked")
    for key in ("contact_id", "valid_until", "tax_rate", "terms", "notes", "issued_at"):
        if key in data and data[key] is not None:
            setattr(quote, key, data[key])
    if data.get("lines") is not None:
        quote.lines.clear()
        await db.flush()
        quote.lines.extend(await build_lines(db, current.org_id, data["lines"], QuoteLine))
    compute_totals(quote)
    await _check_approval(db, quote)
    quote.version += 1
    await audit.record(db, "quote.updated", "quote", quote.id, current=current, after={"total": quote.total})
    return quote


async def approve_quote(db: AsyncSession, current: CurrentUser, quote: Quote) -> Quote:
    if not current.is_manager:
        raise Forbidden("Seul le Responsable peut approuver un devis.")
    quote.approved_by, quote.approved_at = current.id, datetime.now(UTC)
    await audit.record(db, "quote.approved", "quote", quote.id, current=current)
    return quote


async def mark_sent(db: AsyncSession, current: CurrentUser, quote: Quote) -> Quote:
    if quote.status not in ("Brouillon", "Envoyé"):
        raise Conflict(f"Un devis « {quote.status} » ne peut pas être envoyé.")
    if quote.needs_approval and not quote.approved_at:
        raise AppError(409, "Approbation requise", "Ce devis dépasse le montant ou la remise autorisés : il doit d'abord être approuvé par le Responsable.", code="approval_required")
    if not quote.lines:
        raise BadRequest("Un devis doit contenir au moins une ligne.")
    quote.status, quote.sent_at = "Envoyé", datetime.now(UTC)
    await audit.record(db, "quote.sent", "quote", quote.id, current=current)
    return quote


async def decide_quote(db: AsyncSession, current: CurrentUser, quote: Quote, accepted: bool) -> tuple[Quote, list[str]]:
    if quote.status not in ("Envoyé", "Brouillon"):
        raise Conflict(f"Ce devis est déjà « {quote.status} ».")
    if quote.needs_approval and not quote.approved_at:
        raise AppError(409, "Approbation requise", "Le devis doit être approuvé avant d'être accepté.", code="approval_required")
    warnings: list[str] = []
    quote.status, quote.decided_at = ("Accepté" if accepted else "Refusé"), datetime.now(UTC)
    if accepted:
        warnings = await stock.reserve_lines(db, quote.lines, f"Réservation pour le devis {quote.number}", ("quote", quote.id), current.id)
    await audit.record(db, "quote.accepted" if accepted else "quote.refused", "quote", quote.id, current=current)
    return quote, warnings


async def expire_quotes(db: AsyncSession) -> int:
    rows = (await db.execute(select(Quote).where(Quote.status.in_(("Brouillon", "Envoyé")), Quote.valid_until < today()))).scalars().all()
    for q in rows:
        q.status = "Expiré"
        await audit.record(db, "quote.expired", "quote", q.id, actor_label="système", org_id=q.organization_id)
    return len(rows)


async def new_version(db: AsyncSession, current: CurrentUser, quote: Quote) -> Quote:
    base = quote.number.split("-V")[0] if quote.number else None
    clone = Quote(
        organization_id=quote.organization_id, owner_id=quote.owner_id, account_id=quote.account_id, contact_id=quote.contact_id,
        opportunity_id=quote.opportunity_id, status="Brouillon", issued_at=today(), valid_until=today() + timedelta(days=30),
        tax_rate=quote.tax_rate, terms=quote.terms, notes=quote.notes, revision=quote.revision + 1, parent_id=quote.id,
        number=f"{base}-V{quote.revision + 1}" if base else None, lines=[],
    )
    clone.lines = [QuoteLine(position=li.position, product_id=li.product_id, description=li.description, kind=li.kind,
                             quantity=li.quantity, unit_price=li.unit_price, discount_pct=li.discount_pct, line_total=li.line_total)
                   for li in quote.lines]
    compute_totals(clone)
    await _check_approval(db, clone)
    db.add(clone)
    await db.flush()
    await audit.record(db, "quote.new_version", "quote", clone.id, current=current, after={"from": str(quote.id)})
    return clone


async def duplicate_quote(db: AsyncSession, current: CurrentUser, quote: Quote) -> Quote:
    data = {"account_id": quote.account_id, "contact_id": quote.contact_id, "tax_rate": quote.tax_rate, "terms": quote.terms,
            "notes": quote.notes, "lines": [{"product_id": li.product_id, "description": li.description, "quantity": li.quantity,
                                             "unit_price": li.unit_price, "discount_pct": float(li.discount_pct), "kind": li.kind}
                                            for li in quote.lines]}
    return await create_quote(db, current, data)


# ------------------------------------------------------------------ factures
async def invoice_from_quote(db: AsyncSession, current: CurrentUser, quote: Quote) -> Invoice:
    if quote.status != "Accepté":
        raise Conflict("Seul un devis accepté peut être transformé en facture.")
    existing = (await db.execute(select(Invoice).where(Invoice.quote_id == quote.id, Invoice.kind == "facture"))).scalar_one_or_none()
    if existing:
        raise Conflict(f"Une facture existe déjà pour ce devis ({existing.number or 'brouillon'}).")
    inv = Invoice(organization_id=quote.organization_id, owner_id=quote.owner_id, quote_id=quote.id, account_id=quote.account_id,
                  status="Brouillon", tax_rate=quote.tax_rate, terms=quote.terms, lines=[], payments=[])
    inv.lines = [InvoiceLine(position=li.position, product_id=li.product_id, description=li.description, kind=li.kind,
                             quantity=li.quantity, unit_price=li.unit_price, discount_pct=li.discount_pct, line_total=li.line_total)
                 for li in quote.lines]
    compute_totals(inv)
    db.add(inv)
    await db.flush()
    await audit.record(db, "invoice.created_from_quote", "invoice", inv.id, current=current, after={"quote": quote.number})
    return inv


async def create_invoice(db: AsyncSession, current: CurrentUser, data: dict) -> Invoice:
    account = await db.get(Account, data["account_id"])
    if not account or account.organization_id != current.org_id:
        raise BadRequest("Client introuvable.")
    org = await db.get(Organization, current.org_id)
    inv = Invoice(organization_id=current.org_id, owner_id=account.owner_id or current.id, account_id=account.id, status="Brouillon",
                  tax_rate=data.get("tax_rate") if data.get("tax_rate") is not None else org.tax_rate,
                  terms=data.get("terms") or org.payment_terms, due_at=data.get("due_at"), lines=[], payments=[])
    inv.lines = await build_lines(db, current.org_id, data["lines"], InvoiceLine)
    compute_totals(inv)
    db.add(inv)
    await db.flush()
    await audit.record(db, "invoice.created", "invoice", inv.id, current=current, after={"total": inv.total})
    return inv


def ensure_draft(inv: Invoice) -> None:
    if inv.status != "Brouillon":
        raise AppError(409, "Facture émise", "Une facture émise ne peut plus être modifiée ni supprimée. Pour la corriger, créez un avoir.", code="invoice_locked")


async def update_invoice(db: AsyncSession, current: CurrentUser, inv: Invoice, data: dict) -> Invoice:
    ensure_draft(inv)
    for key in ("tax_rate", "terms", "due_at"):
        if data.get(key) is not None:
            setattr(inv, key, data[key])
    if data.get("lines") is not None:
        inv.lines.clear()
        await db.flush()
        inv.lines.extend(await build_lines(db, current.org_id, data["lines"], InvoiceLine))
    compute_totals(inv)
    inv.version += 1
    return inv


async def issue_invoice(db: AsyncSession, current: CurrentUser, inv: Invoice) -> Invoice:
    """Émission : numéro FAC, échéance, création des ventes confirmées et sortie de stock."""
    ensure_draft(inv)
    if not inv.lines:
        raise BadRequest("Une facture doit contenir au moins une ligne.")
    rules = await org_rules(db, inv.organization_id)
    inv.number = await next_number(db, inv.organization_id, "invoice")
    inv.issued_at = today()
    inv.due_at = inv.due_at or today() + timedelta(days=rules["paymentTermsDays"])
    inv.status = "Impayée"
    account = await db.get(Account, inv.account_id)
    from_reservation = inv.quote_id is not None
    for li in inv.lines:
        sale = Sale(organization_id=inv.organization_id, owner_id=inv.owner_id, account_id=inv.account_id,
                    reference=await next_number(db, inv.organization_id, "sale"), item=li.description, product_id=li.product_id,
                    kind=li.kind or "Service", quantity=li.quantity, sold_at=today(),
                    amount=round(li.line_total * (1 + float(inv.tax_rate) / 100)), status="Confirmée",
                    quote_id=inv.quote_id, invoice_id=inv.id)
        if li.product_id and li.kind == "Produit":
            sale.stock_applied = await stock.ship(db, li.product_id, li.quantity, f"Facture {inv.number}", ("invoice", inv.id),
                                                  current.id, from_reservation=from_reservation)
        db.add(sale)
    if account.kind != "client":
        account.kind, account.stage = "client", "Converti"
    account.lifetime_revenue = (account.lifetime_revenue or 0) + inv.total
    await db.flush()
    await audit.record(db, "invoice.issued", "invoice", inv.id, current=current, after={"number": inv.number, "total": inv.total})
    return inv


async def add_payment(db: AsyncSession, current: CurrentUser, inv: Invoice, data: dict) -> Invoice:
    if inv.status in ("Brouillon", "Annulée par avoir") or inv.kind != "facture":
        raise Conflict("Les paiements ne s'enregistrent que sur une facture émise.")
    amount = int(data["amount"])
    if amount <= 0 or amount > inv.balance:
        raise BadRequest(f"Montant invalide : le reste dû est de {inv.balance} Ar.")
    inv.payments.append(Payment(paid_at=data.get("paid_at") or today(), amount=amount, method=data["method"],
                                reference=data.get("reference"), recorded_by=current.id))
    inv.paid_amount = sum(p.amount for p in inv.payments)
    inv.status = "Payée" if inv.paid_amount >= inv.total else "Partiellement payée"
    await db.flush()
    await audit.record(db, "invoice.payment_recorded", "invoice", inv.id, current=current, after={"amount": amount, "status": inv.status})
    return inv


async def credit_note(db: AsyncSession, current: CurrentUser, inv: Invoice, data: dict) -> Invoice:
    if inv.status == "Brouillon" or inv.kind != "facture":
        raise Conflict("Un avoir ne peut viser qu'une facture émise.")
    line_ids = set(data.get("line_ids") or [])
    source = [li for li in inv.lines if not line_ids or li.id in line_ids]
    credit = Invoice(organization_id=inv.organization_id, owner_id=inv.owner_id, account_id=inv.account_id, kind="avoir",
                     credited_invoice_id=inv.id, status="Émis", issued_at=today(), tax_rate=inv.tax_rate,
                     number=await next_number(db, inv.organization_id, "credit"), lines=[], payments=[],
                     terms=data.get("reason"))
    credit.lines = [InvoiceLine(position=li.position, product_id=li.product_id, description=f"Avoir : {li.description}", kind=li.kind,
                                quantity=-li.quantity, unit_price=li.unit_price, discount_pct=li.discount_pct, line_total=-li.line_total)
                    for li in source]
    compute_totals(credit)
    db.add(credit)
    full = len(source) == len(inv.lines)
    sales = (await db.execute(select(Sale).where(Sale.invoice_id == inv.id))).scalars().all()
    credited_products = {li.product_id for li in source}
    for s in sales:
        if full or s.product_id in credited_products:
            s.status, s.cancel_reason = "Annulée", f"Avoir {credit.number}"
            if data.get("restock") and s.stock_applied and s.product_id:
                item = await stock.item_for_product(db, s.product_id)
                if item:
                    await stock.move(db, item, "Entrée", s.quantity, f"Retour — avoir {credit.number}", current.id, document=("credit", credit.id))
    if full:
        inv.status = "Annulée par avoir"
    account = await db.get(Account, inv.account_id)
    account.lifetime_revenue = max(0, (account.lifetime_revenue or 0) + credit.total)
    await db.flush()
    await audit.record(db, "invoice.credit_note", "invoice", credit.id, current=current, after={"credits": inv.number, "total": credit.total, "reason": data.get("reason")})
    return credit


async def flag_overdue(db: AsyncSession) -> int:
    rows = (await db.execute(select(Invoice).where(Invoice.status.in_(("Impayée", "Partiellement payée")), Invoice.due_at < today()))).scalars().all()
    for inv in rows:
        inv.status = "En retard"
        await notifications.notify(db, inv.owner_id, "invoice_overdue", f"Facture {inv.number} en retard de paiement", f"/facturation/{inv.id}")
        await notifications.notify_managers(db, inv.organization_id, "invoice_overdue", f"Facture {inv.number} en retard", f"/facturation/{inv.id}")
        await audit.record(db, "invoice.overdue", "invoice", inv.id, actor_label="système", org_id=inv.organization_id)
    return len(rows)


# ------------------------------------------------------------------ ventes manuelles
async def create_sale(db: AsyncSession, current: CurrentUser, data: dict) -> Sale:
    account = await db.get(Account, data["account_id"])
    if not account or account.organization_id != current.org_id:
        raise BadRequest("Client introuvable.")
    product = await db.get(Product, data["product_id"]) if data.get("product_id") else None
    sale = Sale(organization_id=current.org_id, owner_id=data.get("owner_id") if current.is_manager and data.get("owner_id") else current.id,
                account_id=account.id, reference=await next_number(db, current.org_id, "sale"),
                item=data.get("item") or (product.name if product else "Vente"), product_id=product.id if product else None,
                kind=product.kind if product else data.get("kind", "Service"), quantity=data.get("quantity", 1),
                sold_at=data.get("sold_at") or today(), amount=data["amount"], status=data.get("status", "En attente"),
                opportunity_id=data.get("opportunity_id"))
    db.add(sale)
    await db.flush()
    if sale.status == "Confirmée":
        await confirm_sale(db, current, sale, already_logged=False)
    await audit.record(db, "sale.created", "sale", sale.id, current=current, after={"amount": sale.amount, "status": sale.status})
    return sale


async def confirm_sale(db: AsyncSession, current: CurrentUser, sale: Sale, already_logged: bool = True) -> Sale:
    sale.status = "Confirmée"
    if sale.product_id and sale.kind == "Produit" and not sale.stock_applied:
        sale.stock_applied = await stock.ship(db, sale.product_id, sale.quantity, f"Vente {sale.reference}", ("sale", sale.id),
                                              current.id, from_reservation=False)
    account = await db.get(Account, sale.account_id)
    if account.kind != "client":
        account.kind, account.stage = "client", "Converti"
    account.lifetime_revenue = (account.lifetime_revenue or 0) + sale.amount
    if already_logged:
        await audit.record(db, "sale.confirmed", "sale", sale.id, current=current)
    return sale


async def cancel_sale(db: AsyncSession, current: CurrentUser, sale: Sale, reason: str) -> Sale:
    if sale.status == "Annulée":
        raise Conflict("Cette vente est déjà annulée.")
    if sale.invoice_id:
        raise Conflict("Cette vente provient d'une facture : annulez-la par un avoir.")
    if sale.stock_applied and sale.product_id:
        item = await stock.item_for_product(db, sale.product_id)
        if item:
            await stock.move(db, item, "Entrée", sale.quantity, f"Annulation vente {sale.reference}", current.id, document=("sale", sale.id))
    if sale.status == "Confirmée":
        account = await db.get(Account, sale.account_id)
        account.lifetime_revenue = max(0, (account.lifetime_revenue or 0) - sale.amount)
    sale.status, sale.cancel_reason = "Annulée", reason
    await audit.record(db, "sale.cancelled", "sale", sale.id, current=current, detail=reason)
    return sale
