from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user, get_db
from app.models.commerce import Invoice
from app.models.user import User
from app.services.commerce_engine import (
    convert_quote_to_invoice,
    create_credit_note_for_invoice,
    record_invoice_payment,
)

router = APIRouter(prefix="/commerce", tags=["Commerce"])


class PaymentCreateRequest(BaseModel):
    amount: int = Field(..., gt=0, description="Montant payé en Ariary (entier)")
    method: str = Field(..., pattern="^(virement|especes|cheque|mobile_money)$")
    payment_date: date = Field(default_factory=date.today)
    reference: str | None = None


class CreditNoteRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)


@router.post("/quotes/{quote_id}/convert-to-invoice")
async def api_convert_quote_to_invoice(
    quote_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "evaluateur":
        raise HTTPException(status_code=403, detail="Accès en lecture seule pour l'évaluateur.")
    invoice = await convert_quote_to_invoice(
        db,
        organization_id=current_user.organization_id,
        quote_id=quote_id,
        actor_id=current_user.id,
    )
    await db.commit()
    return {"id": str(invoice.id), "number": invoice.number, "status": invoice.status, "totalTtc": invoice.total_ttc}


@router.patch("/invoices/{invoice_id}")
async def api_block_issued_invoice_edit(
    invoice_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Recette R3 : Bloque toute modification d'une facture déjà émise."""
    invoice = await db.get(Invoice, invoice_id)
    if not invoice or invoice.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Facture introuvable.")
    if invoice.status != "brouillon":
        raise HTTPException(
            status_code=409,
            detail="Une facture émise ne peut plus être modifiée ni supprimée. Veuillez émettre un avoir.",
        )
    return {"status": "ok"}


@router.post("/invoices/{invoice_id}/payments")
async def api_add_invoice_payment(
    invoice_id: UUID,
    payload: PaymentCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "evaluateur":
        raise HTTPException(status_code=403, detail="Accès en lecture seule.")
    invoice = await record_invoice_payment(
        db,
        organization_id=current_user.organization_id,
        invoice_id=invoice_id,
        amount=payload.amount,
        method=payload.method,
        payment_date=payload.payment_date,
        actor_id=current_user.id,
        reference=payload.reference,
    )
    await db.commit()
    return {
        "id": str(invoice.id),
        "number": invoice.number,
        "status": invoice.status,
        "amountPaid": invoice.amount_paid,
        "amountDue": invoice.amount_due,
    }


@router.post("/invoices/{invoice_id}/credit-note")
async def api_issue_credit_note(
    invoice_id: UUID,
    payload: CreditNoteRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "evaluateur":
        raise HTTPException(status_code=403, detail="Accès en lecture seule.")
    credit_note = await create_credit_note_for_invoice(
        db,
        organization_id=current_user.organization_id,
        invoice_id=invoice_id,
        reason=payload.reason,
        actor_id=current_user.id,
    )
    await db.commit()
    return {"id": str(credit_note.id), "number": credit_note.number, "totalTtc": credit_note.total_ttc}