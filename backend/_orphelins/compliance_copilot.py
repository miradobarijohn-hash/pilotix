import hashlib
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user, get_db
from app.models.commerce import Invoice, Opportunity, Sale
from app.models.compliance import SuppressionList
from app.models.crm import Account, Contact
from app.models.stock import StockItem
from app.models.user import User
from app.services.audit import log_audit_event

router = APIRouter(tags=["Conformité & Copilote"])


class CopilotQuestionRequest(BaseModel):
    tool: str = Field(
        ...,
        pattern="^(sales_summary|top_prospects|low_stock_alerts|overdue_invoices|at_risk_opportunities)$",
    )
    days: int = Field(default=30, ge=7, le=365)


# ==============================================================================
# 1. CONFORMITÉ RGPD / LOI 2014-038 (RGP-03 & SCÉNARIO R11)
# ==============================================================================


@router.get("/compliance/contacts/{contact_id}/export")
async def export_contact_personal_data(
    contact_id: UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """RGP-03 : Export portable au format JSON de toutes les données d'une personne."""
    if current_user.role != "responsable":
        raise HTTPException(status_code=403, detail="Réservé au Responsable (protection des données).")

    contact = await db.get(Contact, contact_id)
    if not contact or contact.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Contact introuvable.")

    account = await db.get(Account, contact.account_id)
    export_payload = {
        "exportedAt": datetime.now(UTC).isoformat(),
        "legalFramework": "Loi malgache n° 2014-038 / RGPD",
        "person": {
            "id": str(contact.id),
            "firstName": contact.first_name,
            "lastName": contact.last_name,
            "role": contact.job_title,
            "email": contact.email,
            "phone": contact.phone,
            "legalBasis": getattr(contact, "legal_basis", None),
            "consentSource": getattr(contact, "consent_source", None),
            "isUnsubscribed": contact.is_unsubscribed,
        },
        "company": {
            "id": str(account.id) if account else None,
            "name": account.name if account else None,
            "sector": account.sector if account else None,
            "city": account.city if account else None,
        },
    }

    await log_audit_event(
        db,
        organization_id=current_user.organization_id,
        actor_id=current_user.id,
        action="DSR_CONTACT_DATA_EXPORTED",
        entity_type="contact",
        entity_id=str(contact.id),
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()
    return export_payload


@router.post("/compliance/contacts/{contact_id}/erase")
async def erase_contact_right_to_be_forgotten(
    contact_id: UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    RGP-03 & Scénario R11 :
    Efface toutes les données personnelles du contact et conserve uniquement
    l'empreinte SHA-256 de son e-mail dans la liste d'exclusion pour bloquer tout réimport.
    """
    if current_user.role != "responsable":
        raise HTTPException(status_code=403, detail="Réservé au Responsable.")

    contact = await db.get(Contact, contact_id)
    if not contact or contact.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Contact introuvable.")

    if contact.email:
        email_hash = hashlib.sha256(contact.email.strip().lower().encode("utf-8")).hexdigest()
        exists = (
            await db.execute(
                select(SuppressionList).where(
                    SuppressionList.organization_id == current_user.organization_id,
                    SuppressionList.email_hash == email_hash,
                )
            )
        ).scalar_one_or_none()
        if not exists:
            db.add(
                SuppressionList(
                    organization_id=current_user.organization_id,
                    email_hash=email_hash,
                    reason="Droit à l'effacement exercé (Loi 2014-038 / RGPD)",
                )
            )

    # Anonymisation irréversible en base (pseudonyme déterministe pour préserver l'intégrité référentielle)
    short_tag = str(contact.id).split("-")[0].upper()
    contact.first_name = "Contact"
    contact.last_name = f"#{short_tag}"
    contact.email = None
    contact.phone = None
    contact.linkedin_url = None
    contact.is_unsubscribed = True

    await log_audit_event(
        db,
        organization_id=current_user.organization_id,
        actor_id=current_user.id,
        action="DSR_CONTACT_ERASED",
        entity_type="contact",
        entity_id=str(contact.id),
        after_data={"pseudonym": f"Contact #{short_tag}", "added_to_suppression_list": True},
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()
    return {
        "status": "erased",
        "pseudonym": f"Contact #{short_tag}",
        "suppressionListUpdated": True,
    }


# ==============================================================================
# 2. COPILOTE D'ANALYSE À OUTILS FERMÉS (ANA-03 / 4.8.7 — ZÉRO SQL LIBRE)
# ==============================================================================


@router.post("/copilot/ask")
async def ask_analytical_copilot(
    payload: CopilotQuestionRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    4.8.7 : Exécute exclusivement une fonction métier validée et filtrée selon le rôle
    de l'utilisateur connecté (un Commercial ne voit que son propre portefeuille).
    """
    org_id = current_user.organization_id
    is_commercial = current_user.role == "commercial"

    if payload.tool == "sales_summary":
        stmt = select(func.count(Sale.id), func.coalesce(func.sum(Sale.amount), 0)).where(
            Sale.organization_id == org_id,
            Sale.status == "confirmée",
        )
        if is_commercial:
            stmt = stmt.where(Sale.owner_id == current_user.id)
        count, total_ar = (await db.execute(stmt)).one()
        return {
            "toolUsed": "sales_summary",
            "scope": "portefeuille_personnel" if is_commercial else "equipe_complete",
            "answer": f"{count} vente(s) confirmée(s) pour un chiffre d'affaires total de {int(total_ar):,} Ar.".replace(",", " "),
            "data": {"confirmedCount": count, "totalAmountAr": int(total_ar)},
        }

    if payload.tool == "low_stock_alerts":
        stmt = select(StockItem).where(
            StockItem.organization_id == org_id,
            (StockItem.physical_qty - StockItem.reserved_qty) <= StockItem.min_threshold,
        )
        items = (await db.execute(stmt)).scalars().all()
        return {
            "toolUsed": "low_stock_alerts",
            "answer": f"{len(items)} article(s) ont atteint ou dépassé leur seuil critique de stock.",
            "data": [
                {
                    "productId": str(i.product_id),
                    "available": i.physical_qty - i.reserved_qty,
                    "minThreshold": i.min_threshold,
                }
                for i in items
            ],
        }

    if payload.tool == "overdue_invoices":
        stmt = select(Invoice).where(
            Invoice.organization_id == org_id,
            Invoice.status == "en_retard",
        )
        if is_commercial:
            stmt = stmt.where(Invoice.owner_id == current_user.id)
        invoices = (await db.execute(stmt)).scalars().all()
        total_due = sum(inv.amount_due for inv in invoices)
        return {
            "toolUsed": "overdue_invoices",
            "answer": f"{len(invoices)} facture(s) en retard pour un reste dû cumulé de {total_due:,} Ar.".replace(",", " "),
            "data": [
                {"number": inv.number, "amountDueAr": inv.amount_due, "dueDate": str(inv.due_date)}
                for inv in invoices
            ],
        }

    if payload.tool == "top_prospects":
        stmt = select(Account).where(
            Account.organization_id == org_id,
            Account.account_type == "prospect",
        ).limit(5)
        if is_commercial:
            stmt = stmt.where(Account.owner_id == current_user.id)
        prospects = (await db.execute(stmt)).scalars().all()
        return {
            "toolUsed": "top_prospects",
            "answer": f"Voici les {len(prospects)} prospects prioritaires à contacter dans votre périmètre.",
            "data": [{"id": str(p.id), "name": p.name, "sector": p.sector} for p in prospects],
        }

    # at_risk_opportunities
    stmt = select(Opportunity).where(
        Opportunity.organization_id == org_id,
        Opportunity.stage.notin_(["gagnee", "perdue"]),
    )
    if is_commercial:
        stmt = stmt.where(Opportunity.owner_id == current_user.id)
    opps = (await db.execute(stmt)).scalars().all()
    return {
        "toolUsed": "at_risk_opportunities",
        "answer": f"{len(opps)} opportunité(s) ouverte(s) suivie(s) dans le pipeline.",
        "data": [{"id": str(o.id), "name": o.name, "amountAr": o.amount, "stage": o.stage} for o in opps],
    }