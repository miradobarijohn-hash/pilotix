import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Query
from fastapi.responses import Response
from sqlalchemy import and_, select

from app.core.deps import DB, Current, Paging, Writer
from app.core.errors import AppError, BadRequest, Forbidden
from app.models import Account, Opportunity, Score, Task
from app.repositories.base import apply_patch, bump, check_version, get_scoped, paginate, scoped
from app.schemas.commerce import (
    MoveIn,
    OpportunityIn,
    OpportunityOut,
    OpportunityPatch,
    TaskIn,
    TaskOut,
    TaskPatch,
)
from app.schemas.common import Message, PageOut
from app.services import audit

router = APIRouter(tags=["Pipeline et activités"])

STAGES = ["Découverte", "Qualification", "Proposition", "Négociation"]
DEFAULT_PROBABILITY = {"Découverte": 10, "Qualification": 30, "Proposition": 55, "Négociation": 75, "Gagnée": 100, "Perdue": 0}
STALE_DAYS = 14


def now() -> datetime:
    return datetime.now(UTC)


async def _account_names(db, ids) -> dict:
    ids = list({i for i in ids if i})
    return dict((await db.execute(select(Account.id, Account.name).where(Account.id.in_(ids)))).all()) if ids else {}


async def _ml_probabilities(db, account_ids) -> dict:
    """Dernière probabilité estimée par le modèle actif (PIP-06), par compte. Indicatif : absente si aucun modèle n'a scoré le compte."""
    ids = list({i for i in account_ids if i})
    if not ids:
        return {}
    rows = (await db.execute(select(Score.account_id, Score.probability, Score.ci_low, Score.ci_high, Score.model_version)
                             .where(Score.account_id.in_(ids), Score.method == "ml", Score.probability.is_not(None))
                             .order_by(Score.computed_at.desc()))).all()
    out: dict = {}
    for acc_id, prob, lo, hi, version in rows:
        if acc_id not in out:  # la première ligne est la plus récente
            out[acc_id] = {"probability": round(float(prob) * 100), "ciLow": None if lo is None else round(float(lo) * 100),
                           "ciHigh": None if hi is None else round(float(hi) * 100), "modelVersion": version}
    return out


def opp_out(o: Opportunity, names: dict, ml: dict | None = None) -> dict:
    d = OpportunityOut.model_validate(o).model_dump(by_alias=True, mode="json")
    d["accountName"] = names.get(o.account_id)
    d["weightedAmount"] = round(o.amount * o.probability / 100)
    ref = o.stage_changed_at or o.updated_at
    d["stale"] = o.stage in STAGES and ref is not None and (now() - ref).days >= STALE_DAYS
    d["dueSoon"] = bool(o.due_date and o.stage in STAGES and (o.due_date - now().date()).days <= 7)
    d["mlWinProbability"] = (ml or {}).get(o.account_id)  # indicatif (PIP-06), à côté de la probabilité saisie
    return d


@router.get("/opportunities")
async def list_opportunities(current: Current, db: DB, stage: str | None = None, owner_id: uuid.UUID | None = Query(None, alias="ownerId"),
                             q: str | None = None, include_closed: bool = Query(False, alias="includeClosed")):
    stmt = scoped(select(Opportunity), Opportunity, current)
    if stage:
        stmt = stmt.where(Opportunity.stage == stage)
    elif not include_closed:
        stmt = stmt.where(Opportunity.stage.in_(STAGES))
    if owner_id:
        stmt = stmt.where(Opportunity.owner_id == owner_id)
    if q:
        stmt = stmt.where(Opportunity.name.ilike(f"%{q}%"))
    rows = (await db.execute(stmt.order_by(Opportunity.due_date.asc().nulls_last()))).scalars().all()
    names = await _account_names(db, [o.account_id for o in rows])
    ml = await _ml_probabilities(db, [o.account_id for o in rows])
    items = [opp_out(o, names, ml) for o in rows]
    columns = []
    for s in STAGES + (["Gagnée", "Perdue"] if include_closed else []):
        col = [i for i in items if i["stage"] == s]
        columns.append({"stage": s, "count": len(col), "total": sum(i["amount"] for i in col),
                        "weighted": sum(i["weightedAmount"] for i in col), "items": col})
    open_items = [i for i in items if i["stage"] in STAGES]
    return {"columns": columns, "summary": {
        "openValue": sum(i["amount"] for i in open_items), "weightedValue": sum(i["weightedAmount"] for i in open_items),
        "negotiation": sum(1 for i in open_items if i["stage"] == "Négociation"),
        "stale": sum(1 for i in open_items if i["stale"]), "dueSoon": sum(1 for i in open_items if i["dueSoon"])}}


@router.post("/opportunities", status_code=201)
async def create_opportunity(body: OpportunityIn, current: Writer, db: DB):
    account = await get_scoped(db, Account, body.account_id, current, "Compte")
    data = body.model_dump()
    owner = data.pop("owner_id")
    if current.role == "commercial":
        owner = current.id
    o = Opportunity(organization_id=current.org_id, owner_id=owner or account.owner_id or current.id,
                    probability=data.pop("probability") if data.get("probability") is not None else DEFAULT_PROBABILITY[data["stage"]],
                    stage_changed_at=now(), **{k: v for k, v in data.items() if k != "probability"})
    db.add(o)
    await db.flush()
    await audit.record(db, "opportunity.created", "opportunity", o.id, current=current, after={"name": o.name, "amount": o.amount})
    return opp_out(o, {account.id: account.name})


@router.get("/opportunities/{opp_id}")
async def get_opportunity(opp_id: uuid.UUID, current: Current, db: DB):
    o = await get_scoped(db, Opportunity, opp_id, current, "Opportunité")
    return opp_out(o, await _account_names(db, [o.account_id]), await _ml_probabilities(db, [o.account_id]))


@router.patch("/opportunities/{opp_id}")
async def update_opportunity(opp_id: uuid.UUID, body: OpportunityPatch, current: Writer, db: DB):
    o = await get_scoped(db, Opportunity, opp_id, current, "Opportunité")
    check_version(o, body.version)
    data = body.model_dump(exclude_unset=True)
    if "owner_id" in data and not current.is_manager:
        raise Forbidden("Seul le Responsable peut réattribuer une opportunité.")
    before = apply_patch(o, data)
    if before:
        bump(o)
        await audit.record(db, "opportunity.updated", "opportunity", o.id, current=current, before=before)
    return opp_out(o, await _account_names(db, [o.account_id]))


@router.post("/opportunities/{opp_id}/move")
async def move(opp_id: uuid.UUID, body: MoveIn, current: Writer, db: DB):
    o = await get_scoped(db, Opportunity, opp_id, current, "Opportunité")
    if body.stage == "Perdue" and not body.lost_reason:
        raise AppError(422, "Motif obligatoire", "Choisissez un motif de perte (prix, concurrent, pas de budget, pas de réponse, autre).", code="lost_reason")
    before = {"stage": o.stage, "probability": o.probability}
    o.stage, o.probability, o.stage_changed_at = body.stage, DEFAULT_PROBABILITY[body.stage], now()
    o.lost_reason = body.lost_reason if body.stage == "Perdue" else None
    o.closed_at = now() if body.stage in ("Gagnée", "Perdue") else None
    bump(o)
    await audit.record(db, "opportunity.moved", "opportunity", o.id, current=current, before=before, after={"stage": o.stage, "lostReason": o.lost_reason})
    out = opp_out(o, await _account_names(db, [o.account_id]))
    if body.stage == "Gagnée":
        out["suggestion"] = "Créez le devis ou la vente correspondante."
    return out


@router.delete("/opportunities/{opp_id}", response_model=Message)
async def delete_opportunity(opp_id: uuid.UUID, current: Writer, db: DB):
    o = await get_scoped(db, Opportunity, opp_id, current, "Opportunité")
    await audit.record(db, "opportunity.deleted", "opportunity", o.id, current=current, before={"name": o.name})
    await db.delete(o)
    return Message(message="Opportunité supprimée.")


# ------------------------------------------------------------------ tâches
@router.get("/tasks", response_model=PageOut[dict])
async def list_tasks(current: Current, db: DB, paging: Paging, view: str | None = None, type: str | None = None,
                     priority: str | None = None, owner_id: uuid.UUID | None = Query(None, alias="ownerId"),
                     account_id: uuid.UUID | None = Query(None, alias="accountId")):
    stmt = scoped(select(Task), Task, current, include_unassigned=False)
    start = now().replace(hour=0, minute=0, second=0, microsecond=0)
    end = start + timedelta(days=1)
    views = {
        "today": and_(Task.done.is_(False), Task.due_at >= start, Task.due_at < end),
        "overdue": and_(Task.done.is_(False), Task.due_at < start),
        "upcoming": and_(Task.done.is_(False), Task.due_at >= end),
        "done": Task.done.is_(True),
        "open": Task.done.is_(False),
    }
    if view:
        if view not in views:
            raise BadRequest("Vue inconnue (today, overdue, upcoming, done, open).")
        stmt = stmt.where(views[view])
    for col, val in ((Task.type, type), (Task.priority, priority), (Task.owner_id, owner_id), (Task.account_id, account_id)):
        if val:
            stmt = stmt.where(col == val)
    rows, total = await paginate(db, stmt.order_by(Task.done, Task.due_at.asc().nulls_last()), paging)
    names = await _account_names(db, [t.account_id for t in rows])
    items = []
    for t in rows:
        d = TaskOut.model_validate(t).model_dump(by_alias=True, mode="json")
        d["accountName"] = names.get(t.account_id)
        d["overdue"] = bool(not t.done and t.due_at and t.due_at < start)
        items.append(d)
    return PageOut(items=items, total=total, page=paging.page, page_size=paging.page_size)


@router.post("/tasks", status_code=201)
async def create_task(body: TaskIn, current: Writer, db: DB):
    data = body.model_dump()
    if data["account_id"]:
        await get_scoped(db, Account, data["account_id"], current, "Compte")
    owner = data.pop("owner_id") if current.is_manager else None
    t = Task(organization_id=current.org_id, owner_id=owner or current.id, **{k: v for k, v in data.items() if k != "owner_id"})
    db.add(t)
    await db.flush()
    return TaskOut.model_validate(t).model_dump(by_alias=True, mode="json")


@router.patch("/tasks/{task_id}")
async def update_task(task_id: uuid.UUID, body: TaskPatch, current: Writer, db: DB):
    t = await get_scoped(db, Task, task_id, current, "Tâche")
    data = body.model_dump(exclude_unset=True)
    if "owner_id" in data and not current.is_manager:
        data.pop("owner_id")
    if "done" in data:
        data["done_at"] = now() if data["done"] else None
        if data["done"] and t.account_id:
            acc = await db.get(Account, t.account_id)
            if acc and t.type in ("Appel", "Rendez-vous", "Relance", "E-mail", "LinkedIn"):
                acc.last_contact_at = now()
    apply_patch(t, data)
    return TaskOut.model_validate(t).model_dump(by_alias=True, mode="json")


@router.delete("/tasks/{task_id}", response_model=Message)
async def delete_task(task_id: uuid.UUID, current: Writer, db: DB):
    t = await get_scoped(db, Task, task_id, current, "Tâche")
    await db.delete(t)
    return Message(message="Tâche supprimée.")


def _ics_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


@router.get("/tasks/calendar.ics")
async def calendar(current: Current, db: DB):
    """Export des rendez-vous et tâches à venir vers un agenda (fichier .ics)."""
    stmt = scoped(select(Task).where(Task.done.is_(False), Task.due_at.isnot(None)), Task, current, include_unassigned=False)
    rows = (await db.execute(stmt.order_by(Task.due_at).limit(500))).scalars().all()
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Pilotix//FR", "CALSCALE:GREGORIAN"]
    stamp = now().strftime("%Y%m%dT%H%M%SZ")
    for t in rows:
        start = t.due_at.astimezone(UTC)
        dur = timedelta(hours=1 if t.type == "Rendez-vous" else 0, minutes=0 if t.type == "Rendez-vous" else 30)
        lines += ["BEGIN:VEVENT", f"UID:{t.id}@pilotix", f"DTSTAMP:{stamp}", f"DTSTART:{start:%Y%m%dT%H%M%SZ}",
                  f"DTEND:{(start + dur):%Y%m%dT%H%M%SZ}", f"SUMMARY:{_ics_escape(f'{t.type} — {t.title}')}",
                  f"DESCRIPTION:{_ics_escape(t.notes or '')}", "END:VEVENT"]
    lines.append("END:VCALENDAR")
    return Response("\r\n".join(lines) + "\r\n", media_type="text/calendar; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="pilotix.ics"'})