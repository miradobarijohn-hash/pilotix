from datetime import UTC, date, datetime
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.commerce import (
    DocumentCounter,
    Invoice,
    InvoiceLine,
    Payment,
    Quote,
    QuoteLine,
    Sale,
)
from app.models.stock import Product, StockItem, StockMovement
from app.services.audit import log_audit_event


async def next_document_number(
    db: AsyncSession, organization_id: UUID, doc_type: str, year: int | None = None
) -> str:
    """
    Génère un numéro continu sans trou par année via verrouillage de ligne (SELECT ... FOR UPDATE).
    Exemples : DEV-2026-0001, FAC-2026-0001, AV-2026-0001.
    """
    target_year = year or datetime.now(UTC).year
    prefixes = {"QUOTE": "DEV", "INVOICE": "FAC", "CREDIT_NOTE": "AV"}
    prefix = prefixes.get(doc_type, doc_type)

    stmt = (
        select(DocumentCounter)
        .where(
            DocumentCounter.organization_id == organization_id,
            DocumentCounter.doc_type == doc_type,
            DocumentCounter.year == target_year,
        )
        .with_for_update()
    )
    counter = (await db.execute(stmt)).scalar_one_or_none()

    if counter is None:
        counter = DocumentCounter(
            organization_id=organization_id,
            doc_type=doc_type,
            year=target_year,
            last_number=1,
        )
        db.add(counter)
    else:
        counter.last_number += 1

    await db.flush()
    return f"{prefix}-{target_year}-{counter.last_number:04d}"


def compute_totals_ariary(lines: list[dict], default_tax_rate: int = 20) -> dict:
    """
    Calcule les totaux en entiers (Ariary sans décimale) pour éviter toute erreur d'arrondi.
    """
    total_ht = 0
    total_tax = 0
    computed_lines = []

    for line in lines:
        qty = int(line["quantity"])
        unit_price = int(line["unit_price"])
        discount_pct = float(line.get("discount_pct", 0.0))
        tax_rate = int(line.get("tax_rate", default_tax_rate))

        gross = qty * unit_price
        discount_amount = round(gross * (discount_pct / 100.0))
        line_ht = max(0, gross - discount_amount)
        line_tax = round(line_ht * (tax_rate / 100.0))
        line_ttc = line_ht + line_tax

        total_ht += line_ht
        total_tax += line_tax
        computed_lines.append(
            {
                **line,
                "line_ht": line_ht,
                "line_tax": line_tax,
                "line_ttc": line_ttc,
            }
        )

    return {
        "total_ht": total_ht,
        "total_tax": total_tax,
        "total_ttc": total_ht + total_tax,
        "lines": computed_lines,
    }


async def reserve_or_release_quote_stock(
    db: AsyncSession,
    *,
    organization_id: UUID,
    quote: Quote,
    actor_id: UUID,
    action: str,  # "reserve" | "release"
) -> None:
    """
    STK-04 : Réserve le stock à l'acceptation d'un devis, ou libère si refusé/expiré.
    """
    stmt = select(QuoteLine).where(QuoteLine.quote_id == quote.id)
    lines = (await db.execute(stmt)).scalars().all()

    for line in lines:
        if not line.product_id:
            continue
        product = await db.get(Product, line.product_id)
        if not product or product.product_type != "produit":
            continue

        stock_stmt = (
            select(StockItem)
            .where(StockItem.product_id == product.id)
            .with_for_update()
        )
        stock = (await db.execute(stock_stmt)).scalar_one_or_none()
        if not stock:
            continue

        qty = int(line.quantity)
        if action == "reserve":
            available = stock.physical_qty - stock.reserved_qty
            if available < qty:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Stock disponible insuffisant pour {product.name} (disponible : {available}, demandé : {qty}).",
                )
            stock.reserved_qty += qty
        elif action == "release":
            stock.reserved_qty = max(0, stock.reserved_qty - qty)

    await db.flush()


async def convert_quote_to_invoice(
    db: AsyncSession,
    *,
    organization_id: UUID,
    quote_id: UUID,
    actor_id: UUID,
    due_days: int = 30,
) -> Invoice:
    """
    DEV-08 & FAC-01 : Transforme un devis accepté en facture en un clic.
    """
    quote = await db.get(Quote, quote_id)
    if not quote or quote.organization_id != organization_id:
        raise HTTPException(status_code=404, detail="Devis introuvable.")
    if quote.status != "accepte":
        raise HTTPException(
            status_code=400,
            detail="Seul un devis au statut « accepté » peut être transformé en facture.",
        )

    invoice_number = await next_document_number(db, organization_id, "INVOICE")
    today = date.today()

    invoice = Invoice(
        organization_id=organization_id,
        number=invoice_number,
        account_id=quote.account_id,
        contact_id=quote.contact_id,
        quote_id=quote.id,
        owner_id=quote.owner_id,
        status="emise",
        issue_date=today,
        due_date=date.fromordinal(today.toordinal() + due_days),
        total_ht=quote.total_ht,
        total_tax=quote.total_tax,
        total_ttc=quote.total_ttc,
        amount_paid=0,
        amount_due=quote.total_ttc,
        created_by=actor_id,
    )
    db.add(invoice)
    await db.flush()

    q_lines = (
        await db.execute(select(QuoteLine).where(QuoteLine.quote_id == quote.id))
    ).scalars().all()

    for ql in q_lines:
        db.add(
            InvoiceLine(
                invoice_id=invoice.id,
                product_id=ql.product_id,
                label=ql.label,
                quantity=ql.quantity,
                unit_price=ql.unit_price,
                discount_pct=ql.discount_pct,
                tax_rate=ql.tax_rate,
                line_ht=ql.line_ht,
                line_tax=ql.line_tax,
                line_ttc=ql.line_ttc,
            )
        )

    await log_audit_event(
        db,
        organization_id=organization_id,
        actor_id=actor_id,
        action="INVOICE_CREATED_FROM_QUOTE",
        entity_type="invoice",
        entity_id=str(invoice.id),
        after_data={"number": invoice.number, "quote_number": quote.number, "total_ttc": invoice.total_ttc},
    )
    await db.flush()
    return invoice


async def record_invoice_payment(
    db: AsyncSession,
    *,
    organization_id: UUID,
    invoice_id: UUID,
    amount: int,
    method: str,
    payment_date: date,
    actor_id: UUID,
    reference: str | None = None,
) -> Invoice:
    """
    FAC-03 : Enregistre un paiement (virement, espèces, chèque, Mobile Money),
    recalcule le reste dû, passe en 'payée' et déclenche la vente + sortie de stock.
    """
    stmt = (
        select(Invoice)
        .where(Invoice.id == invoice_id, Invoice.organization_id == organization_id)
        .with_for_update()
    )
    invoice = (await db.execute(stmt)).scalar_one_or_none()
    if not invoice:
        raise HTTPException(status_code=404, detail="Facture introuvable.")
    if invoice.status in ("payée", "annulee_par_avoir"):
        raise HTTPException(status_code=400, detail="Cette facture ne peut plus recevoir de paiement.")
    if amount <= 0 or amount > invoice.amount_due:
        raise HTTPException(
            status_code=400,
            detail=f"Montant invalide. Reste dû actuel : {invoice.amount_due} Ar.",
        )

    payment = Payment(
        organization_id=organization_id,
        invoice_id=invoice.id,
        amount=amount,
        method=method,
        payment_date=payment_date,
        reference=reference,
        created_by=actor_id,
    )
    db.add(payment)

    invoice.amount_paid += amount
    invoice.amount_due = max(0, invoice.total_ttc - invoice.amount_paid)
    invoice.status = "payée" if invoice.amount_due == 0 else "partiellement_payee"

    # Si intégralement payée : confirmer la vente et décrémenter le stock physique
    if invoice.status == "payée":
        await _finalize_sale_and_stock_exit(db, organization_id=organization_id, invoice=invoice, actor_id=actor_id)

    await log_audit_event(
        db,
        organization_id=organization_id,
        actor_id=actor_id,
        action="PAYMENT_RECORDED",
        entity_type="invoice",
        entity_id=str(invoice.id),
        after_data={"amount": amount, "method": method, "status": invoice.status, "amount_due": invoice.amount_due},
    )
    await db.flush()
    return invoice


async def _finalize_sale_and_stock_exit(
    db: AsyncSession, *, organization_id: UUID, invoice: Invoice, actor_id: UUID
) -> None:
    """Crée la vente confirmée et exécute la sortie définitive de stock."""
    inv_lines = (
        await db.execute(select(InvoiceLine).where(InvoiceLine.invoice_id == invoice.id))
    ).scalars().all()

    for line in inv_lines:
        if not line.product_id:
            continue
        product = await db.get(Product, line.product_id)
        if not product or product.product_type != "produit":
            continue

        stock_stmt = (
            select(StockItem)
            .where(StockItem.product_id == product.id)
            .with_for_update()
        )
        stock = (await db.execute(stock_stmt)).scalar_one_or_none()
        if not stock:
            continue

        qty = int(line.quantity)
        if stock.physical_qty < qty:
            raise HTTPException(
                status_code=409,
                detail=f"Stock physique insuffisant pour sortir {qty}x {product.name}.",
            )

        stock.physical_qty -= qty
        if invoice.quote_id:
            stock.reserved_qty = max(0, stock.reserved_qty - qty)

        db.add(
            StockMovement(
                organization_id=organization_id,
                product_id=product.id,
                movement_type="sortie",
                quantity=-qty,
                reason=f"Vente sur facture {invoice.number}",
                document_ref=invoice.number,
                created_by=actor_id,
            )
        )

    db.add(
        Sale(
            organization_id=organization_id,
            account_id=invoice.account_id,
            invoice_id=invoice.id,
            quote_id=invoice.quote_id,
            owner_id=invoice.owner_id,
            offer_label=f"Facture {invoice.number}",
            offer_type="mixte",
            sale_date=date.today(),
            amount=invoice.total_ttc,
            status="confirmée",
            created_by=actor_id,
        )
    )


async def create_credit_note_for_invoice(
    db: AsyncSession,
    *,
    organization_id: UUID,
    invoice_id: UUID,
    reason: str,
    actor_id: UUID,
) -> Invoice:
    """
    FAC-07 & Règle légale R3 : Une facture émise ne se modifie/supprime jamais.
    Toute annulation génère un avoir (AV-2026-XXXX) et passe la facture en 'annulee_par_avoir'.
    """
    invoice = await db.get(Invoice, invoice_id)
    if not invoice or invoice.organization_id != organization_id:
        raise HTTPException(status_code=404, detail="Facture introuvable.")
    if invoice.status == "brouillon":
        raise HTTPException(
            status_code=400,
            detail="Une facture brouillon peut être modifiée directement sans créer d'avoir.",
        )
    if invoice.status == "annulee_par_avoir":
        raise HTTPException(status_code=400, detail="Un avoir a déjà été émis pour cette facture.")

    av_number = await next_document_number(db, organization_id, "CREDIT_NOTE")
    credit_note = Invoice(
        organization_id=organization_id,
        number=av_number,
        account_id=invoice.account_id,
        contact_id=invoice.contact_id,
        quote_id=invoice.quote_id,
        owner_id=invoice.owner_id,
        status="emise",
        issue_date=date.today(),
        due_date=date.today(),
        total_ht=-invoice.total_ht,
        total_tax=-invoice.total_tax,
        total_ttc=-invoice.total_ttc,
        amount_paid=0,
        amount_due=0,
        notes=f"Avoir d'annulation de la facture {invoice.number} — Motif : {reason}",
        created_by=actor_id,
    )
    invoice.status = "annulee_par_avoir"
    invoice.amount_due = 0
    db.add(credit_note)

    await log_audit_event(
        db,
        organization_id=organization_id,
        actor_id=actor_id,
        action="CREDIT_NOTE_ISSUED",
        entity_type="invoice",
        entity_id=str(invoice.id),
        after_data={"credit_note_number": av_number, "cancelled_invoice": invoice.number, "reason": reason},
    )
    await db.flush()
    return credit_note