import csv
import io
import uuid
from datetime import UTC, date, datetime
from typing import Literal

from fastapi import APIRouter, Query
from fastapi.responses import PlainTextResponse, StreamingResponse
from pydantic import EmailStr, Field
from sqlalchemy import delete, func, select

from app.core.deps import DB, Current, LabReader, Manager, Paging
from app.core.errors import BadRequest, Forbidden, NotFound
from app.core.security import email_hash
from app.models import (
    Account,
    AuditEvent,
    Consent,
    Contact,
    DsrRequest,
    ImpactAssessment,
    ProcessingActivity,
    SuppressionEntry,
)
from app.repositories.base import get_scoped, paginate
from app.schemas.common import Message, PageOut, Schema
from app.services import audit
from app.services import compliance as svc
from app.services.workers_bridge import enqueue

router = APIRouter(tags=["Conformité et journal d'audit"])


# ------------------------------------------------------------------ journal d'audit
def _audit_stmt(current, actor_id, action, entity, entity_id, ai_involved, start, end):
    stmt = select(AuditEvent).where(AuditEvent.organization_id == current.org_id)
    if current.role == "commercial":
        stmt = stmt.where(AuditEvent.actor_id == current.id)
    if actor_id:
        stmt = stmt.where(AuditEvent.actor_id == actor_id)
    if action:
        stmt = stmt.where(AuditEvent.action.startswith(action))
    if entity:
        stmt = stmt.where(AuditEvent.entity == entity)
    if entity_id:
        stmt = stmt.where(AuditEvent.entity_id == entity_id)
    if ai_involved is not None:
        stmt = stmt.where(AuditEvent.ai_involved.is_(ai_involved))
    if start:
        stmt = stmt.where(AuditEvent.at >= datetime.combine(start, datetime.min.time(), UTC))
    if end:
        stmt = stmt.where(AuditEvent.at < datetime.combine(end, datetime.max.time(), UTC))
    return stmt.order_by(AuditEvent.seq.desc())


def audit_out(e: AuditEvent, current) -> dict:
    d = {"seq": e.seq, "id": e.id, "at": e.at, "actorId": e.actor_id, "actor": e.actor_label, "action": e.action, "entity": e.entity,
         "entityId": e.entity_id, "detail": e.detail, "before": e.before, "after": e.after, "aiInvolved": e.ai_involved, "aiMeta": e.ai_meta,
         "ip": str(e.ip) if e.ip else None, "hash": e.hash}
    if current.is_evaluator:
        d["ip"] = None
    return d


@router.get("/audit", response_model=PageOut[dict])
async def list_audit(current: Current, db: DB, paging: Paging, actor_id: uuid.UUID | None = Query(None, alias="actorId"), action: str | None = None,
                     entity: str | None = None, entity_id: str | None = Query(None, alias="entityId"),
                     ai_involved: bool | None = Query(None, alias="aiInvolved"), start: date | None = None, end: date | None = None):
    rows, total = await paginate(db, _audit_stmt(current, actor_id, action, entity, entity_id, ai_involved, start, end), paging)
    return PageOut(items=[audit_out(e, current) for e in rows], total=total, page=paging.page, page_size=paging.page_size)


@router.get("/audit/export.csv")
async def export_audit(current: LabReader, db: DB, action: str | None = None, entity: str | None = None,
                       ai_involved: bool | None = Query(None, alias="aiInvolved"), start: date | None = None, end: date | None = None):
    if current.role == "commercial":
        raise Forbidden()
    rows = (await db.execute(_audit_stmt(current, None, action, entity, None, ai_involved, start, end).limit(100_000))).scalars()
    buf = io.StringIO()
    buf.write("﻿")
    w = csv.writer(buf, delimiter=";")
    w.writerow(["N°", "Date", "Acteur", "Action", "Entité", "Identifiant", "IA impliquée", "Détail", "Empreinte"])
    for e in rows:
        w.writerow([e.seq, e.at.strftime("%d/%m/%Y %H:%M:%S"), e.actor_label, e.action, e.entity, e.entity_id or "", "oui" if e.ai_involved else "non",
                    e.detail or "", e.hash])
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": 'attachment; filename="journal-audit.csv"'})


@router.get("/audit/verify")
async def verify(current: LabReader, db: DB):
    """Recalcule la chaîne de hash : toute ligne modifiée ou supprimée est détectée."""
    return await audit.verify_chain(db)


# ------------------------------------------------------------------ registre des traitements
class ProcessingIn(Schema):
    name: str = Field(min_length=2, max_length=200)
    purpose: str
    legal_basis: str
    data_categories: list[str] = []
    retention: str
    recipients: list[str] = []
    processors: list[str] = []
    transfers: str | None = None
    security_measures: str | None = None


def proc_out(p: ProcessingActivity) -> dict:
    return {"id": p.id, "name": p.name, "purpose": p.purpose, "legalBasis": p.legal_basis, "dataCategories": p.data_categories, "retention": p.retention,
            "recipients": p.recipients, "processors": p.processors, "transfers": p.transfers, "securityMeasures": p.security_measures, "updatedAt": p.updated_at}


@router.get("/compliance/register")
async def register(current: LabReader, db: DB):
    rows = (await db.execute(select(ProcessingActivity).where(ProcessingActivity.organization_id == current.org_id))).scalars().all()
    if not rows:
        rows = [ProcessingActivity(organization_id=current.org_id, **d) for d in svc.DEFAULT_REGISTER]
        db.add_all(rows)
        await db.flush()
    return [proc_out(p) for p in rows]


@router.post("/compliance/register", status_code=201)
async def add_processing(body: ProcessingIn, current: Manager, db: DB):
    p = ProcessingActivity(organization_id=current.org_id, **body.model_dump())
    db.add(p)
    await db.flush()
    await audit.record(db, "compliance.register_added", "compliance", p.id, current=current)
    return proc_out(p)


@router.put("/compliance/register/{pid}")
async def update_processing(pid: uuid.UUID, body: ProcessingIn, current: Manager, db: DB):
    p = await db.get(ProcessingActivity, pid)
    if not p or p.organization_id != current.org_id:
        raise NotFound("Traitement")
    for k, v in body.model_dump().items():
        setattr(p, k, v)
    await audit.record(db, "compliance.register_updated", "compliance", p.id, current=current)
    return proc_out(p)


@router.delete("/compliance/register/{pid}", response_model=Message)
async def delete_processing(pid: uuid.UUID, current: Manager, db: DB):
    await db.execute(delete(ProcessingActivity).where(ProcessingActivity.id == pid, ProcessingActivity.organization_id == current.org_id))
    return Message(message="Traitement supprimé du registre.")


@router.get("/compliance/register/export.md", response_class=PlainTextResponse)
async def register_md(current: LabReader, db: DB):
    rows = await register(current, db)
    lines = ["# Registre des traitements", ""]
    for p in rows:
        lines += [f"## {p['name']}", "", f"- Finalité : {p['purpose']}", f"- Base légale : {p['legalBasis']}",
                  f"- Données : {', '.join(p['dataCategories'])}", f"- Conservation : {p['retention']}", f"- Destinataires : {', '.join(p['recipients'])}",
                  f"- Sous-traitants : {', '.join(p['processors'])}", f"- Transferts : {p['transfers'] or 'aucun'}",
                  f"- Sécurité : {p['securityMeasures'] or '—'}", ""]
    return "\n".join(lines)


# ------------------------------------------------------------------ consentements
@router.get("/compliance/consents", response_model=PageOut[dict])
async def consents(current: Current, db: DB, paging: Paging, status: Literal["actif", "opposition", "expiré"] | None = None):
    stmt = select(Consent, Contact, Account.name).join(Contact, Contact.id == Consent.contact_id).join(Account, Account.id == Contact.account_id) \
        .where(Account.organization_id == current.org_id)
    if current.role == "commercial":
        stmt = stmt.where((Account.owner_id == current.id) | Account.owner_id.is_(None))
    if status == "opposition":
        stmt = stmt.where(Consent.opted_out.is_(True))
    elif status == "expiré":
        stmt = stmt.where(Consent.retention_until < date.today())
    elif status == "actif":
        stmt = stmt.where(Consent.opted_out.is_(False), Consent.retention_until >= date.today())
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(Consent.collected_at.desc()).limit(paging.page_size).offset(paging.offset))).all()
    items = [{"contactId": c.id, "name": f"Contact #{str(c.id)[:4].upper()}" if current.is_evaluator else c.full_name, "company": company,
              "basis": cs.basis, "source": cs.source, "collectedAt": cs.collected_at, "optedOut": cs.opted_out, "optedOutAt": cs.opted_out_at,
              "retentionUntil": cs.retention_until} for cs, c, company in rows]
    return PageOut(items=items, total=total, page=paging.page, page_size=paging.page_size)


# ------------------------------------------------------------------ droits des personnes
class DsrIn(Schema):
    requester_email: EmailStr
    type: Literal["accès", "rectification", "effacement", "opposition"]
    contact_id: uuid.UUID | None = None
    received_at: date | None = None


class DsrClose(Schema):
    response: str = Field(min_length=3, max_length=5000)
    execute: bool = True


def dsr_out(r: DsrRequest) -> dict:
    return {"id": r.id, "contactId": r.contact_id, "requesterEmail": r.requester_email, "type": r.type, "receivedAt": r.received_at, "dueAt": r.due_at,
            "daysLeft": (r.due_at - date.today()).days, "status": r.status, "response": r.response, "closedAt": r.closed_at}


@router.get("/compliance/requests")
async def list_dsr(current: Manager, db: DB, status: str | None = None):
    stmt = select(DsrRequest).where(DsrRequest.organization_id == current.org_id)
    if status:
        stmt = stmt.where(DsrRequest.status == status)
    return [dsr_out(r) for r in (await db.execute(stmt.order_by(DsrRequest.due_at))).scalars()]


@router.post("/compliance/requests", status_code=201)
async def open_dsr(body: DsrIn, current: Manager, db: DB):
    return dsr_out(await svc.open_dsr(db, current, body.model_dump()))


@router.post("/compliance/requests/{rid}/close")
async def close_dsr(rid: uuid.UUID, body: DsrClose, current: Manager, db: DB):
    r = await db.get(DsrRequest, rid)
    if not r or r.organization_id != current.org_id:
        raise NotFound("Demande")
    result = None
    if body.execute and r.contact_id:
        contact = await db.get(Contact, r.contact_id)
        if contact and r.type == "effacement":
            await svc.erase_contact(db, current, contact, f"demande d'effacement {r.id}")
        elif contact and r.type == "opposition":
            from app.services import accounts as acc_svc

            await acc_svc.unsubscribe_contact(db, contact, f"demande d'opposition {r.id}", current.label, current.org_id)
        elif contact and r.type == "accès":
            result = await svc.export_contact(db, contact)
    r.status, r.response, r.closed_at, r.handled_by = "close", body.response, datetime.now(UTC), current.id
    await audit.record(db, "dsr.closed", "dsr", r.id, current=current, after={"type": r.type, "executed": body.execute, "onTime": date.today() <= r.due_at})
    return {**dsr_out(r), "export": result}


@router.get("/contacts/{contact_id}/export")
async def export_contact(contact_id: uuid.UUID, current: Manager, db: DB, format: Literal["json", "csv"] = "json"):
    contact = await db.get(Contact, contact_id)
    if not contact:
        raise NotFound("Contact")
    await get_scoped(db, Account, contact.account_id, current, "Contact")
    data = await svc.export_contact(db, contact)
    await audit.record(db, "contact.exported", "contact", contact.id, current=current)
    if format == "csv":
        buf = io.StringIO()
        buf.write("﻿")
        w = csv.writer(buf, delimiter=";")
        w.writerow(["Rubrique", "Champ", "Valeur"])
        for k, v in data["person"].items():
            w.writerow(["Personne", k, v])
        for m in data["messages"]:
            w.writerow(["Message", m["sentAt"], m["subject"]])
        for r in data["replies"]:
            w.writerow(["Réponse", r["receivedAt"], r["body"][:200]])
        return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv; charset=utf-8",
                                 headers={"Content-Disposition": f'attachment; filename="donnees-{contact.id}.csv"'})
    return data


@router.post("/contacts/{contact_id}/erase", response_model=Message)
async def erase_contact(contact_id: uuid.UUID, current: Manager, db: DB):
    contact = await db.get(Contact, contact_id)
    if not contact:
        raise NotFound("Contact")
    await get_scoped(db, Account, contact.account_id, current, "Contact")
    await svc.erase_contact(db, current, contact, "effacement demandé")
    return Message(message="Données effacées. L'empreinte de l'e-mail est conservée dans la liste d'exclusion.")


# ------------------------------------------------------------------ liste d'exclusion
class SuppressionIn(Schema):
    kind: Literal["email", "domain"]
    value: str = Field(min_length=3, max_length=254)
    reason: str = "ajout manuel"


@router.get("/suppression-list")
async def suppression_list(current: Manager, db: DB):
    rows = (await db.execute(select(SuppressionEntry).where(SuppressionEntry.organization_id == current.org_id).order_by(SuppressionEntry.created_at.desc()))).scalars()
    return [{"id": s.id, "kind": s.kind, "display": s.domain if s.kind == "domain" else f"empreinte {s.value_hash[:12]}…", "reason": s.reason,
             "createdAt": s.created_at} for s in rows]


@router.post("/suppression-list", status_code=201)
async def add_suppression(body: SuppressionIn, current: Manager, db: DB):
    value = body.value.strip().lower()
    if body.kind == "email" and "@" not in value:
        raise BadRequest("Adresse e-mail invalide.")
    s = SuppressionEntry(organization_id=current.org_id, kind=body.kind, value_hash=email_hash(value) if body.kind == "email" else email_hash(value),
                         domain=value if body.kind == "domain" else None, reason=body.reason)
    db.add(s)
    await audit.record(db, "suppression.added", "compliance", None, current=current, after={"kind": body.kind})
    await db.flush()
    return {"id": s.id, "kind": s.kind}


@router.delete("/suppression-list/{sid}", response_model=Message)
async def delete_suppression(sid: uuid.UUID, current: Manager, db: DB):
    await db.execute(delete(SuppressionEntry).where(SuppressionEntry.id == sid, SuppressionEntry.organization_id == current.org_id))
    await audit.record(db, "suppression.removed", "compliance", sid, current=current)
    return Message(message="Entrée retirée de la liste d'exclusion.")


# ------------------------------------------------------------------ conservation, minimisation, IA
@router.get("/compliance/retention")
async def retention_preview(current: Manager, db: DB):
    return await svc.purge(db, current.org_id, dry_run=True)


@router.post("/compliance/retention/purge")
async def retention_purge(current: Manager):
    return await enqueue("retention_purge", track=("purge", current), org_id=str(current.org_id))


@router.get("/compliance/minimization")
async def minimization(current: LabReader, db: DB):
    return await svc.minimization(db, current.org_id)


@router.get("/compliance/ai-usage")
async def ai_usage(current: LabReader, db: DB):
    return await svc.ai_usage(db, current.org_id)


# ------------------------------------------------------------------ évaluation d'impact
class ImpactIn(Schema):
    title: str = Field(min_length=2, max_length=200)
    answers: dict[str, str] = {}
    risk_level: Literal["faible", "modéré", "élevé", "à évaluer"] = "à évaluer"


@router.get("/compliance/impact/questions")
async def impact_questions(current: LabReader):
    return [{"key": k, "question": q} for k, q in svc.IMPACT_QUESTIONS]


@router.get("/compliance/impact")
async def list_impact(current: LabReader, db: DB):
    rows = (await db.execute(select(ImpactAssessment).where(ImpactAssessment.organization_id == current.org_id))).scalars()
    return [{"id": r.id, "title": r.title, "answers": r.answers, "riskLevel": r.risk_level, "updatedAt": r.updated_at} for r in rows]


@router.post("/compliance/impact", status_code=201)
async def create_impact(body: ImpactIn, current: Manager, db: DB):
    r = ImpactAssessment(organization_id=current.org_id, title=body.title, answers=body.answers, risk_level=body.risk_level)
    db.add(r)
    await db.flush()
    return {"id": r.id}


@router.put("/compliance/impact/{iid}")
async def update_impact(iid: uuid.UUID, body: ImpactIn, current: Manager, db: DB):
    r = await db.get(ImpactAssessment, iid)
    if not r or r.organization_id != current.org_id:
        raise NotFound("Évaluation")
    r.title, r.answers, r.risk_level = body.title, body.answers, body.risk_level
    return {"id": r.id}


@router.get("/compliance/impact/{iid}/export.md", response_class=PlainTextResponse)
async def export_impact(iid: uuid.UUID, current: LabReader, db: DB):
    r = await db.get(ImpactAssessment, iid)
    if not r or r.organization_id != current.org_id:
        raise NotFound("Évaluation")
    return svc.impact_markdown(r.title, r.answers, r.risk_level)

