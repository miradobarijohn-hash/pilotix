import uuid
from typing import Literal

from fastapi import APIRouter, Query
from sqlalchemy import exists, func, or_, select

from app.core.deps import DB, Current, Paging, Writer
from app.core.errors import NotFound
from app.models import Account, BuyingSignal, Consent, Contact
from app.repositories.base import apply_patch, apply_sort, bump, check_version, get_scoped, paginate, scoped
from app.schemas.common import Message, PageOut, Schema
from app.schemas.crm import (
    AccountIn,
    AccountOut,
    AccountPatch,
    BulkIn,
    ContactIn,
    ContactOut,
    ContactPatch,
    ConvertIn,
    MergeIn,
)
from app.services import accounts as svc
from app.services import audit, churn, nl_search, normalize, scoring

router = APIRouter(tags=["Comptes et contacts"])


def pseudo(text_id: uuid.UUID) -> str:
    return f"Contact #{str(text_id)[:4].upper()}"


def contact_out(c: Contact, current) -> dict:
    data = ContactOut.model_validate(c).model_dump(by_alias=True)
    if current.is_evaluator:
        data.update(firstName=None, lastName=None, fullName=pseudo(c.id), email=None, phone=None, linkedinUrl=None)
    return data


def account_out(a: Account, current) -> dict:
    data = AccountOut.model_validate(a).model_dump(by_alias=True, exclude={"contacts"})
    data["contacts"] = [contact_out(c, current) for c in a.contacts]
    data["primaryContact"] = next((c for c in data["contacts"] if c["isPrimary"]), data["contacts"][0] if data["contacts"] else None)
    return data


SORTS = {"name": Account.name, "score": Account.score_value, "updatedAt": Account.updated_at, "createdAt": Account.created_at,
         "dataQuality": Account.data_quality, "budget": Account.estimated_budget, "lastContactAt": Account.last_contact_at}


@router.get("/accounts", response_model=PageOut[dict])
async def list_accounts(
    current: Current, db: DB, paging: Paging,
    kind: Literal["prospect", "client"] | None = None, stage: str | None = None, tier: str | None = None,
    sector: str | None = None, city: str | None = None, owner_id: uuid.UUID | None = Query(None, alias="ownerId"),
    segment_id: uuid.UUID | None = Query(None, alias="segmentId"), has_signal: bool | None = Query(None, alias="hasSignal"),
    min_quality: int | None = Query(None, alias="minQuality"), consent: Literal["valid", "opted_out", "missing"] | None = None,
    tag: str | None = None, offer_type: str | None = Query(None, alias="offerType"),
    min_employees: int | None = Query(None, alias="minEmployees"), max_employees: int | None = Query(None, alias="maxEmployees"),
    q: str | None = None, sort: str | None = "-score",
):
    stmt = scoped(select(Account), Account, current)
    filters = {Account.kind: kind, Account.stage: stage, Account.score_tier: tier, Account.sector: sector, Account.city: city,
               Account.owner_id: owner_id, Account.segment_id: segment_id, Account.offer_type: offer_type}
    for col, val in filters.items():
        if val is not None:
            stmt = stmt.where(col == val)
    if min_quality is not None:
        stmt = stmt.where(Account.data_quality >= min_quality)
    if min_employees is not None:
        stmt = stmt.where(Account.employees >= min_employees)
    if max_employees is not None:
        stmt = stmt.where(Account.employees <= max_employees)
    if tag:
        stmt = stmt.where(Account.tags.any(tag))
    if has_signal is not None:
        sig = exists().where(BuyingSignal.account_id == Account.id, BuyingSignal.verified.isnot(False))
        stmt = stmt.where(sig if has_signal else ~sig)
    if consent:
        has_opt_out = exists().where(Contact.account_id == Account.id, Contact.unsubscribed.is_(True))
        has_consent = exists().where(Contact.account_id == Account.id, Consent.contact_id == Contact.id)
        stmt = stmt.where({"opted_out": has_opt_out, "valid": has_consent & ~has_opt_out, "missing": ~has_consent}[consent])
    if q:
        like = f"%{q.strip()}%"
        contact_match = exists().where(Contact.account_id == Account.id, or_(
            (Contact.first_name + " " + Contact.last_name).ilike(like), Contact.email.ilike(like)))
        stmt = stmt.where(or_(Account.name.ilike(like), Account.need_summary.ilike(like), Account.city.ilike(like),
                              Account.expected_offer.ilike(like), func.similarity(Account.name, q) > 0.35, contact_match))
    stmt = apply_sort(stmt, Account, sort, SORTS, Account.updated_at.desc())
    rows, total = await paginate(db, stmt, paging)
    return PageOut(items=[account_out(a, current) for a in rows], total=total, page=paging.page, page_size=paging.page_size)


class NlSearchIn(Schema):
    query: str


@router.post("/accounts/nl-search")
async def natural_language_search(body: NlSearchIn, current: Current, db: DB):
    """PRO-05 : traduit une phrase en filtres visibles et modifiables (aucune requête libre, aucun LLM)."""
    cities = [c for c in (await db.execute(
        scoped(select(Account.city).distinct(), Account, current).where(Account.city.isnot(None)).limit(500))).scalars().all() if c]
    return nl_search.parse(body.query[:300], cities)


@router.post("/accounts", status_code=201)
async def create_account(body: AccountIn, current: Writer, db: DB):
    account = await svc.create(db, current, body.model_dump())
    return account_out(account, current)


@router.get("/accounts/duplicates")
async def duplicates(current: Writer, db: DB):
    return await svc.find_duplicates(db, current)


@router.post("/accounts/merge")
async def merge(body: MergeIn, current: Writer, db: DB):
    keep = await get_scoped(db, Account, body.keep_id, current, "Compte")
    other = await get_scoped(db, Account, body.merge_id, current, "Compte")
    return account_out(await svc.merge(db, current, keep, other), current)


@router.post("/accounts/bulk")
async def bulk(body: BulkIn, current: Writer, db: DB):
    rows = list((await db.execute(scoped(select(Account).where(Account.id.in_(body.ids)), Account, current))).scalars())
    return await svc.bulk(db, current, rows, body.action, body.value)


@router.get("/accounts/churn-risk")
async def churn_risk_list(current: Current, db: DB, min_level: Literal["Moyen", "Élevé"] = Query("Moyen", alias="minLevel"), limit: int = Query(50, ge=1, le=200)):
    """Clients à risque de départ (CLI-07), du plus exposé au moins exposé. Respecte le périmètre de l'utilisateur."""
    clients = list((await db.execute(scoped(select(Account).where(Account.kind == "client", Account.status == "Actif"), Account, current)
                                    .order_by(Account.last_contact_at.asc().nulls_first()).limit(500))).scalars())
    risks = await churn.compute(db, clients)
    floor = 60 if min_level == "Élevé" else 30
    items = [{"accountId": str(a.id), "name": a.name, "sector": a.sector, "lifetimeRevenue": a.lifetime_revenue, **risks[a.id]}
             for a in clients if risks[a.id]["score"] >= floor]
    items.sort(key=lambda i: (-i["score"], -(i["lifetimeRevenue"] or 0)))
    return {"items": items[:limit], "total": len(items)}


@router.get("/accounts/{account_id}/churn-risk")
async def churn_risk_one(account_id: uuid.UUID, current: Current, db: DB):
    account = await get_scoped(db, Account, account_id, current, "Compte")
    return (await churn.compute(db, [account]))[account.id]


@router.get("/accounts/{account_id}")
async def get_account(account_id: uuid.UUID, current: Current, db: DB):
    a = await get_scoped(db, Account, account_id, current, "Compte")
    data = account_out(a, current)
    data["scores"] = await scoring.latest_scores(db, a.id)
    data["qualificationItems"] = svc.QUALIFICATION_ITEMS
    from app.services import data_quality

    data["dataQualityDetail"] = data_quality.compute(a, a.contacts)
    return data


@router.patch("/accounts/{account_id}")
async def update_account(account_id: uuid.UUID, body: AccountPatch, current: Writer, db: DB):
    a = await get_scoped(db, Account, account_id, current, "Compte")
    check_version(a, body.version)
    data = body.model_dump(exclude_unset=True)
    if "owner_id" in data and current.role == "commercial" and data["owner_id"] != current.id:
        from app.core.errors import Forbidden

        raise Forbidden("Seul le Responsable peut réattribuer une fiche.")
    if "sector" in data:
        data["sector"] = normalize.normalize_sector(data["sector"])
    if "website" in data:
        data["domain"] = normalize.domain_of(data["website"])
    before = apply_patch(a, data)
    if before:
        bump(a)
        await scoring.score_one(db, a)
        await audit.record(db, "account.updated", "account", a.id, current=current, before=before,
                           after={k: data[k] for k in before})
    return account_out(a, current)


@router.delete("/accounts/{account_id}", response_model=Message)
async def delete_account(account_id: uuid.UUID, current: Writer, db: DB):
    a = await get_scoped(db, Account, account_id, current, "Compte")
    await svc.delete_account(db, current, a)
    return Message(message="Fiche supprimée. Les e-mails ont été ajoutés à la liste d'exclusion.")


@router.get("/accounts/{account_id}/timeline")
async def account_timeline(account_id: uuid.UUID, current: Current, db: DB):
    return await svc.timeline(db, await get_scoped(db, Account, account_id, current, "Compte"))


@router.get("/accounts/{account_id}/similar")
async def similar(account_id: uuid.UUID, current: Current, db: DB):
    return await svc.similar(db, current, await get_scoped(db, Account, account_id, current, "Compte"))


@router.post("/accounts/{account_id}/convert", status_code=201)
async def convert(account_id: uuid.UUID, body: ConvertIn, current: Writer, db: DB):
    opp = await svc.convert(db, current, await get_scoped(db, Account, account_id, current, "Compte"), body.model_dump())
    return {"opportunityId": opp.id, "name": opp.name, "stage": opp.stage}


@router.post("/accounts/{account_id}/contacts", status_code=201)
async def add_contact(account_id: uuid.UUID, body: ContactIn, current: Writer, db: DB):
    a = await get_scoped(db, Account, account_id, current, "Compte")
    c = await svc.add_contact(db, current, a, body.model_dump(), a.origin or "saisie manuelle")
    await scoring.score_one(db, a)
    await audit.record(db, "contact.created", "contact", c.id, current=current)
    return contact_out(c, current)


async def _contact(db, current, contact_id: uuid.UUID) -> Contact:
    c = await db.get(Contact, contact_id)
    if c is None:
        raise NotFound("Contact")
    await get_scoped(db, Account, c.account_id, current, "Contact")
    return c


@router.patch("/contacts/{contact_id}")
async def update_contact(contact_id: uuid.UUID, body: ContactPatch, current: Writer, db: DB):
    c = await _contact(db, current, contact_id)
    data = body.model_dump(exclude_unset=True)
    if "phone" in data:
        data["phone"] = normalize.normalize_phone(data["phone"])
    if "email" in data and data["email"]:
        data["email"] = data["email"].lower()
        if await svc.is_suppressed(db, current.org_id, data["email"]):
            from app.core.errors import AppError

            raise AppError(409, "Contact exclu", "Cette adresse figure dans la liste d'exclusion.", code="suppressed")
        data["email_status"] = "unknown"
    if data.get("is_primary"):
        account = await db.get(Account, c.account_id)
        for other in account.contacts:
            other.is_primary = other.id == c.id
    before = apply_patch(c, data)
    await audit.record(db, "contact.updated", "contact", c.id, current=current, before=before)
    return contact_out(c, current)


@router.delete("/contacts/{contact_id}", response_model=Message)
async def delete_contact(contact_id: uuid.UUID, current: Writer, db: DB):
    c = await _contact(db, current, contact_id)
    if c.email:
        await svc.suppress(db, current.org_id, c.email, "suppression")
    await audit.record(db, "contact.deleted", "contact", c.id, current=current)
    await db.delete(c)
    return Message(message="Contact supprimé.")


@router.post("/contacts/{contact_id}/unsubscribe", response_model=Message)
async def unsubscribe(contact_id: uuid.UUID, current: Writer, db: DB):
    c = await _contact(db, current, contact_id)
    await svc.unsubscribe_contact(db, c, "opposition saisie par un utilisateur", current.label, current.org_id)
    return Message(message="Le contact est désinscrit et retiré de toutes les séquences.")