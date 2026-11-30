import uuid
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Query
from pydantic import Field
from sqlalchemy import select, update

from app.ai import bandit
from app.core.deps import DB, Current, Manager, Writer
from app.core.errors import AppError, BadRequest, NotFound
from app.models import (
    Account,
    Contact,
    Experiment,
    ExperimentVariant,
    MessageTemplate,
    Sequence,
    SequenceEnrollment,
    SequenceStep,
)
from app.repositories.base import get_scoped, scoped
from app.schemas.common import Message, Schema
from app.services import audit
from app.services import sequences as svc

router = APIRouter(tags=["Séquences et expériences A/B"])


class StepIn(Schema):
    channel: Literal["email", "linkedin", "appel"]
    delay_days: int = Field(0, ge=0, le=90)
    condition: Literal["toujours", "sans réponse", "a ouvert", "a cliqué"] = "toujours"
    subject_template: str | None = Field(None, max_length=300)
    body_template: str | None = Field(None, max_length=10000)
    use_ai: bool = False


class SequenceIn(Schema):
    name: str = Field(min_length=2, max_length=200)
    stop_on_reply: bool = True
    send_days: list[int] = Field([1, 2, 3, 4, 5], min_length=1)
    send_from: str = Field("08:30", pattern=r"^\d{2}:\d{2}$")
    send_to: str = Field("17:30", pattern=r"^\d{2}:\d{2}$")
    timezone: str = "Indian/Antananarivo"
    daily_cap: int = Field(50, ge=1, le=300)
    tone: Literal["direct", "formel", "chaleureux", "expert"] = "direct"
    experiment_id: uuid.UUID | None = None
    steps: list[StepIn] = []


class EnrollIn(Schema):
    contact_ids: list[uuid.UUID] = []
    account_ids: list[uuid.UUID] = []


def seq_out(s: Sequence) -> dict:
    return {"id": s.id, "name": s.name, "active": s.active, "archived": s.archived, "stopOnReply": s.stop_on_reply, "sendDays": s.send_days,
            "sendFrom": s.send_from, "sendTo": s.send_to, "timezone": s.timezone, "dailyCap": s.daily_cap, "tone": s.tone,
            "experimentId": s.experiment_id, "ownerId": s.owner_id, "version": s.version, "createdAt": s.created_at,
            "steps": [{"id": st.id, "order": st.order, "channel": st.channel, "delayDays": st.delay_days, "condition": st.condition,
                       "subjectTemplate": st.subject_template, "bodyTemplate": st.body_template, "useAi": st.use_ai} for st in s.steps]}


def _steps(data: list[dict]) -> list[SequenceStep]:
    return [SequenceStep(order=i + 1, **st) for i, st in enumerate(data)]


@router.get("/sequences")
async def list_sequences(current: Current, db: DB, archived: bool = False):
    rows = (await db.execute(scoped(select(Sequence).where(Sequence.archived.is_(archived)), Sequence, current).order_by(Sequence.created_at.desc()))).scalars().all()
    return [{**seq_out(s), "stats": await svc.stats(db, s)} for s in rows]


@router.post("/sequences", status_code=201)
async def create_sequence(body: SequenceIn, current: Writer, db: DB):
    data = body.model_dump()
    steps = data.pop("steps")
    s = Sequence(organization_id=current.org_id, owner_id=current.id, steps=_steps(steps), **data)
    db.add(s)
    await db.flush()
    await audit.record(db, "sequence.created", "sequence", s.id, current=current, after={"name": s.name, "steps": len(steps)})
    return seq_out(s)


@router.get("/sequences/{seq_id}")
async def get_sequence(seq_id: uuid.UUID, current: Current, db: DB):
    s = await get_scoped(db, Sequence, seq_id, current, "Séquence")
    return {**seq_out(s), "stats": await svc.stats(db, s)}


@router.put("/sequences/{seq_id}")
async def update_sequence(seq_id: uuid.UUID, body: SequenceIn, current: Writer, db: DB):
    s = await get_scoped(db, Sequence, seq_id, current, "Séquence")
    data = body.model_dump()
    steps = data.pop("steps")
    for k, v in data.items():
        setattr(s, k, v)
    s.steps.clear()
    await db.flush()
    s.steps.extend(_steps(steps))
    if s.active:
        s.active = False  # toute modification impose une nouvelle relecture avant réactivation
    s.version += 1
    await audit.record(db, "sequence.updated", "sequence", s.id, current=current)
    return seq_out(s)


@router.post("/sequences/{seq_id}/activate")
async def activate(seq_id: uuid.UUID, current: Writer, db: DB):
    """Activer = valider humainement les modèles des étapes : ils pourront partir automatiquement."""
    s = await get_scoped(db, Sequence, seq_id, current, "Séquence")
    if not s.steps:
        raise BadRequest("Ajoutez au moins une étape.")
    missing = [st.order for st in s.steps if st.channel == "email" and not st.use_ai and not (st.body_template and st.subject_template)]
    if missing:
        raise AppError(422, "Modèles incomplets", f"Étapes sans objet ou sans texte : {missing}. Rédigez-les ou activez la rédaction par l'IA (avec validation).", code="templates")
    s.active = True
    await audit.record(db, "sequence.activated", "sequence", s.id, current=current, detail="modèles relus et validés par l'utilisateur")
    return seq_out(s)


@router.post("/sequences/{seq_id}/pause")
async def pause(seq_id: uuid.UUID, current: Writer, db: DB):
    s = await get_scoped(db, Sequence, seq_id, current, "Séquence")
    s.active = False
    await audit.record(db, "sequence.paused", "sequence", s.id, current=current)
    return seq_out(s)


@router.post("/sequences/{seq_id}/duplicate", status_code=201)
async def duplicate(seq_id: uuid.UUID, current: Writer, db: DB):
    s = await get_scoped(db, Sequence, seq_id, current, "Séquence")
    copy = Sequence(organization_id=s.organization_id, owner_id=current.id, name=f"{s.name} (copie)", stop_on_reply=s.stop_on_reply,
                    send_days=s.send_days, send_from=s.send_from, send_to=s.send_to, timezone=s.timezone, daily_cap=s.daily_cap, tone=s.tone,
                    steps=[SequenceStep(order=st.order, channel=st.channel, delay_days=st.delay_days, condition=st.condition,
                                        subject_template=st.subject_template, body_template=st.body_template, use_ai=st.use_ai) for st in s.steps])
    db.add(copy)
    await db.flush()
    return seq_out(copy)


@router.post("/sequences/{seq_id}/archive", response_model=Message)
async def archive(seq_id: uuid.UUID, current: Writer, db: DB):
    s = await get_scoped(db, Sequence, seq_id, current, "Séquence")
    s.active, s.archived = False, True
    # Les inscriptions en cours sont arrêtées : sinon les contacts resteraient bloqués (« déjà inscrit »).
    stopped = await db.execute(update(SequenceEnrollment).where(SequenceEnrollment.sequence_id == s.id,
                                                                SequenceEnrollment.status.in_(["active", "paused"])).values(status="stopped"))
    return Message(message=f"Séquence archivée ({stopped.rowcount} inscription(s) arrêtée(s)).")


async def _contacts(db, current, body: EnrollIn) -> list[uuid.UUID]:
    ids = list(body.contact_ids)
    for aid in body.account_ids:
        a = await get_scoped(db, Account, aid, current, "Compte")
        primary = next((c for c in a.contacts if c.is_primary), a.contacts[0] if a.contacts else None)
        if primary:
            ids.append(primary.id)
    if not ids:
        raise BadRequest("Sélectionnez au moins un prospect.")
    return list(dict.fromkeys(ids))


@router.post("/sequences/{seq_id}/enroll")
async def enroll(seq_id: uuid.UUID, body: EnrollIn, current: Writer, db: DB):
    s = await get_scoped(db, Sequence, seq_id, current, "Séquence")
    return await svc.enroll(db, current, s, await _contacts(db, current, body))


@router.post("/sequences/{seq_id}/simulate")
async def simulate(seq_id: uuid.UUID, body: EnrollIn, current: Writer, db: DB):
    s = await get_scoped(db, Sequence, seq_id, current, "Séquence")
    pairs = []
    for cid in await _contacts(db, current, body):
        c = await db.get(Contact, cid)
        if c:
            pairs.append((c, await db.get(Account, c.account_id)))
    return await svc.simulate(db, s, pairs)


@router.get("/sequences/{seq_id}/enrollments")
async def enrollments(seq_id: uuid.UUID, current: Current, db: DB, status: str | None = None):
    s = await get_scoped(db, Sequence, seq_id, current, "Séquence")
    stmt = select(SequenceEnrollment, Account.name).join(Account, Account.id == SequenceEnrollment.account_id).where(SequenceEnrollment.sequence_id == s.id)
    if status:
        stmt = stmt.where(SequenceEnrollment.status == status)
    rows = (await db.execute(stmt.order_by(SequenceEnrollment.created_at.desc()).limit(500))).all()
    return [{"id": e.id, "accountId": e.account_id, "accountName": name, "contactId": e.contact_id, "currentStep": e.current_step,
             "status": e.status, "stopReason": e.stop_reason, "nextRunAt": e.next_run_at, "awaitingValidationMessageId": e.awaiting_validation_message_id}
            for e, name in rows]


@router.post("/sequences/enrollments/{enrollment_id}/{action}")
async def enrollment_action(enrollment_id: uuid.UUID, action: Literal["pause", "resume", "stop"], current: Writer, db: DB):
    e = await db.get(SequenceEnrollment, enrollment_id)
    if not e or e.organization_id != current.org_id:
        raise NotFound("Inscription")
    s = await get_scoped(db, Sequence, e.sequence_id, current, "Inscription")
    if action == "resume":
        contact = await db.get(Contact, e.contact_id)
        if contact.unsubscribed:
            raise BadRequest("Ce contact s'est désinscrit : reprise impossible.")
        e.status, e.next_run_at = "active", svc.next_slot(s, datetime.now(UTC))
    else:
        e.status = "paused" if action == "pause" else "stopped"
        e.stop_reason = "action manuelle"
    return {"id": e.id, "status": e.status}


# ------------------------------------------------------------------ expériences
class VariantIn(Schema):
    label: Literal["A", "B", "C"]
    subject: str | None = Field(None, max_length=300)
    body: str = Field(min_length=10, max_length=10000)


class ExperimentIn(Schema):
    name: str = Field(min_length=2, max_length=200)
    hypothesis: str = Field(min_length=5)
    metric: Literal["taux de réponse", "taux de rdv"] = "taux de réponse"
    algorithm: Literal["A/B classique", "bandit Thompson"] = "A/B classique"
    target_sample: int = Field(200, ge=10, le=100_000)
    variants: list[VariantIn] = Field(min_length=2, max_length=3)


def exp_out(e: Experiment) -> dict:
    metric = "meetings" if e.metric == "taux de rdv" else "replies"
    variants = [{"label": v.label, "subject": v.subject, "body": v.body, "sent": v.sent, "replies": v.replies, "meetings": v.meetings,
                 "allocation": v.allocation} for v in e.variants]
    res = bandit.results(variants, metric, e.target_sample, e.algorithm) if variants else {}
    return {"id": e.id, "name": e.name, "hypothesis": e.hypothesis, "metric": e.metric, "algorithm": e.algorithm, "status": e.status,
            "targetSample": e.target_sample, "startedAt": e.started_at, "endedAt": e.ended_at, "winner": e.winner,
            "allocationHistory": e.allocation_history, **res}


async def _exp(db, current, exp_id) -> Experiment:
    e = await db.get(Experiment, exp_id)
    if not e or e.organization_id != current.org_id:
        raise NotFound("Expérience")
    return e


@router.get("/experiments")
async def list_experiments(current: Current, db: DB):
    rows = (await db.execute(select(Experiment).where(Experiment.organization_id == current.org_id).order_by(Experiment.created_at.desc()))).scalars().all()
    return [exp_out(e) for e in rows]


@router.get("/experiments/sample-size")
async def sample_size(current: Current, baseline: float = Query(0.08, gt=0, lt=1), mde: float = Query(0.04, gt=0, lt=1),
                      power: float = Query(0.8, ge=0.5, le=0.99), alpha: float = Query(0.05, gt=0, lt=0.5)):
    n = bandit.sample_size(baseline, mde, power, alpha)
    return {"perVariant": n, "total2Variants": 2 * n, "daysAt200PerDay": round(2 * n / 200, 1),
            "explanation": f"Pour détecter un passage de {baseline:.0%} à {baseline + mde:.0%} avec une puissance de {power:.0%}, il faut environ {n} envois par variante."}


@router.post("/experiments", status_code=201)
async def create_experiment(body: ExperimentIn, current: Manager, db: DB):
    data = body.model_dump()
    variants = data.pop("variants")
    if len({v["label"] for v in variants}) != len(variants):
        raise BadRequest("Les variantes doivent avoir des libellés différents.")
    e = Experiment(organization_id=current.org_id, owner_id=current.id, **data,
                   variants=[ExperimentVariant(**v, allocation=round(1 / len(variants), 4)) for v in variants])
    db.add(e)
    await db.flush()
    await audit.record(db, "experiment.created", "experiment", e.id, current=current)
    return exp_out(e)


@router.get("/experiments/{exp_id}")
async def get_experiment(exp_id: uuid.UUID, current: Current, db: DB):
    return exp_out(await _exp(db, current, exp_id))


@router.post("/experiments/{exp_id}/start")
async def start(exp_id: uuid.UUID, current: Manager, db: DB):
    e = await _exp(db, current, exp_id)
    e.status, e.started_at = "en cours", e.started_at or datetime.now(UTC)
    return exp_out(e)


@router.post("/experiments/{exp_id}/refresh-allocation")
async def refresh_allocation(exp_id: uuid.UUID, current: Manager, db: DB):
    """Recalcule la répartition (bandit) et l'ajoute à l'historique, pour la courbe d'évolution."""
    e = await _exp(db, current, exp_id)
    metric = "meetings" if e.metric == "taux de rdv" else "replies"
    variants = [{"label": v.label, "sent": v.sent, "replies": v.replies, "meetings": v.meetings} for v in e.variants]
    alloc = bandit.thompson_allocation(variants, metric) if e.algorithm == "bandit Thompson" else {v["label"]: round(1 / len(variants), 4) for v in variants}
    for v in e.variants:
        v.allocation = alloc[v.label]
    e.allocation_history = [*(e.allocation_history or []), {"at": datetime.now(UTC).isoformat(), **alloc}]
    return exp_out(e)


@router.post("/experiments/{exp_id}/declare-winner")
async def declare_winner(exp_id: uuid.UUID, current: Manager, db: DB, label: Literal["A", "B", "C"] = Query(...), force: bool = False):
    e = await _exp(db, current, exp_id)
    out = exp_out(e)
    if not out.get("conclusive") and not force:
        raise AppError(409, "Résultat non concluant", "L'échantillon est insuffisant ou l'écart n'est pas significatif. Vous pouvez tout de même déclarer un gagnant : ce choix sera tracé dans le journal d'audit.", code="not_conclusive")
    v = next((x for x in e.variants if x.label == label), None)
    if not v:
        raise NotFound("Variante")
    e.winner, e.status, e.ended_at = label, "terminée", datetime.now(UTC)
    db.add(MessageTemplate(organization_id=current.org_id, name=f"{e.name} — gagnant {label}", subject=v.subject, body=v.body, source="expérience",
                           stats={"sent": v.sent, "replies": v.replies, "meetings": v.meetings, "conclusive": out.get("conclusive")}))
    await audit.record(db, "experiment.winner_declared", "experiment", e.id, current=current, after={"winner": label, "forced": force and not out.get("conclusive")})
    return exp_out(e)


@router.get("/message-templates")
async def templates(current: Current, db: DB):
    rows = (await db.execute(select(MessageTemplate).where(MessageTemplate.organization_id == current.org_id).order_by(MessageTemplate.created_at.desc()))).scalars()
    return [{"id": t.id, "name": t.name, "subject": t.subject, "body": t.body, "source": t.source, "stats": t.stats} for t in rows]
