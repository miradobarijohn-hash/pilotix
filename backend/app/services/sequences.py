"""Séquences multi-étapes : inscription avec garde-fous, calendrier dans la fenêtre d'envoi,
exécution des étapes (e-mail, tâche LinkedIn, appel), conditions, simulation et statistiques.

Validation humaine : une étape rédigée par l'IA crée un message « à valider » et l'inscription attend.
Une étape à partir d'un modèle relu et validé à l'activation de la séquence part automatiquement si
sa qualité le permet."""

import uuid
from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo

import numpy as np
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import bandit
from app.ai import generation as gen
from app.core.config import settings
from app.core.deps import CurrentUser
from app.core.errors import AppError
from app.core.redis import daily_counter
from app.integrations.email import EmailBlocked
from app.models import (
    Account,
    Contact,
    EmailEvent,
    Experiment,
    OutreachMessage,
    Reply,
    Sequence,
    SequenceEnrollment,
    Task,
    User,
)
from app.services import accounts as acc_svc
from app.services import audit, notifications, outreach


def now() -> datetime:
    return datetime.now(UTC)


def next_slot(seq: Sequence, after: datetime) -> datetime:
    """Prochain instant dans la fenêtre d'envoi (jours ouvrés et heures, fuseau de la séquence)."""
    tz = ZoneInfo(seq.timezone or "Indian/Antananarivo")
    local = after.astimezone(tz)
    h_from, h_to = (time.fromisoformat(seq.send_from), time.fromisoformat(seq.send_to))
    for _ in range(15):
        if local.isoweekday() in (seq.send_days or [1, 2, 3, 4, 5]):
            start = local.replace(hour=h_from.hour, minute=h_from.minute, second=0, microsecond=0)
            end = local.replace(hour=h_to.hour, minute=h_to.minute, second=0, microsecond=0)
            if local < start:
                return start.astimezone(UTC)
            if local <= end:
                return local.astimezone(UTC)
        local = (local + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return after


async def exclusion_reason(db: AsyncSession, contact: Contact, account: Account, seq: Sequence) -> str | None:
    if contact.unsubscribed:
        return "désinscrit"
    if contact.email and await acc_svc.is_suppressed(db, account.organization_id, contact.email):
        return "liste d'exclusion"
    consent = contact.consents[0] if contact.consents else None
    if not consent or consent.opted_out:
        return "pas de base légale valide"
    if consent.retention_until < now().date():
        return "durée de conservation dépassée"
    needs_email = any(s.channel == "email" for s in seq.steps)
    if needs_email and (not contact.email or contact.email_status == "invalid"):
        return "e-mail absent ou invalide"
    if account.stage in ("Converti", "Perdu") or account.kind == "client":
        return "déjà client, converti ou perdu"
    meeting = (await db.execute(select(func.count()).where(Task.account_id == account.id, Task.type == "Rendez-vous", Task.done.is_(False)))).scalar_one()
    if meeting:
        return "déjà en rendez-vous"
    active = (await db.execute(select(func.count()).where(SequenceEnrollment.contact_id == contact.id,
                                                          SequenceEnrollment.status.in_(("active", "paused"))))).scalar_one()
    if active:
        return "déjà inscrit dans une séquence"
    return None


async def enroll(db: AsyncSession, current: CurrentUser, seq: Sequence, contact_ids: list[uuid.UUID]) -> dict:
    if not seq.steps:
        raise AppError(422, "Séquence vide", "Ajoutez au moins une étape avant d'inscrire des prospects.", code="empty_sequence")
    enrolled, excluded = [], []
    first_delay = timedelta(days=seq.steps[0].delay_days)
    for cid in contact_ids:
        contact = await db.get(Contact, cid)
        account = await db.get(Account, contact.account_id) if contact else None
        if not contact or not account or account.organization_id != current.org_id or \
                (current.role == "commercial" and account.owner_id not in (current.id, None)):
            excluded.append({"contactId": cid, "reason": "introuvable"})
            continue
        reason = await exclusion_reason(db, contact, account, seq)
        if reason:
            excluded.append({"contactId": cid, "name": contact.full_name, "reason": reason})
            continue
        e = SequenceEnrollment(organization_id=current.org_id, sequence_id=seq.id, contact_id=contact.id, account_id=account.id,
                               next_run_at=next_slot(seq, now() + first_delay), status="active")
        db.add(e)
        enrolled.append(cid)
    await db.flush()
    await audit.record(db, "sequence.enrolled", "sequence", seq.id, current=current, after={"enrolled": len(enrolled), "excluded": len(excluded)})
    return {"enrolled": len(enrolled), "excluded": excluded}


async def _condition_met(db: AsyncSession, e: SequenceEnrollment, condition: str) -> bool:
    if condition == "toujours":
        return True
    if condition == "sans réponse":
        n = (await db.execute(select(func.count()).where(Reply.contact_id == e.contact_id, Reply.received_at >= e.created_at))).scalar_one()
        return n == 0
    last = (await db.execute(select(OutreachMessage).where(OutreachMessage.sequence_enrollment_id == e.id, OutreachMessage.status == "envoyé")
                             .order_by(OutreachMessage.sent_at.desc()).limit(1))).scalar_one_or_none()
    if not last:
        return False
    kinds = {"a ouvert": ("opened", "clicked"), "a cliqué": ("clicked",)}[condition]
    n = (await db.execute(select(func.count()).where(EmailEvent.message_id == last.id, EmailEvent.type.in_(kinds)))).scalar_one()
    return n > 0


async def _advance(db: AsyncSession, seq: Sequence, e: SequenceEnrollment) -> None:
    e.current_step += 1
    e.awaiting_validation_message_id = None
    if e.current_step >= len(seq.steps):
        e.status, e.next_run_at, e.stop_reason = "completed", None, "séquence terminée"
    else:
        e.next_run_at = next_slot(seq, now() + timedelta(days=seq.steps[e.current_step].delay_days))


async def _pick_variant(db: AsyncSession, seq: Sequence) -> tuple[Experiment | None, str | None, dict | None]:
    if not seq.experiment_id:
        return None, None, None
    exp = await db.get(Experiment, seq.experiment_id)
    if not exp or exp.status != "en cours" or not exp.variants:
        return None, None, None
    variants = [{"label": v.label, "sent": v.sent, "replies": v.replies, "meetings": v.meetings} for v in exp.variants]
    metric = "meetings" if exp.metric == "taux de rdv" else "replies"
    label = bandit.choose_variant(variants, exp.algorithm, metric, np.random.default_rng())
    v = next(x for x in exp.variants if x.label == label)
    return exp, label, {"subject": v.subject, "body": v.body}


async def run_step(db: AsyncSession, seq: Sequence, e: SequenceEnrollment) -> str:
    step = seq.steps[e.current_step]
    contact = await db.get(Contact, e.contact_id)
    account = await db.get(Account, e.account_id)
    if contact.unsubscribed or await exclusion_reason_light(db, contact, account):
        e.status, e.next_run_at, e.stop_reason = "stopped", None, "garde-fou avant envoi"
        return "stopped"
    if not await _condition_met(db, e, step.condition):
        await _advance(db, seq, e)
        return "skipped"
    owner = await db.get(User, account.owner_id or seq.owner_id) if (account.owner_id or seq.owner_id) else None
    if step.channel in ("linkedin", "appel"):
        db.add(Task(organization_id=seq.organization_id, owner_id=account.owner_id or seq.owner_id, account_id=account.id, origin="séquence",
                    type="LinkedIn" if step.channel == "linkedin" else "Appel", due_at=now(),
                    title=f"{'Message LinkedIn' if step.channel == 'linkedin' else 'Appel'} — {contact.full_name} ({seq.name})",
                    payload={"sequenceId": str(seq.id), "body": gen.fill_variables(step.body_template, _vars(contact, account))}))
        await _advance(db, seq, e)
        return "task"
    current = CurrentUser(user=owner) if owner else None
    exp, variant, var_tpl = await _pick_variant(db, seq)
    if step.use_ai and current and not var_tpl:
        msgs = await outreach.generate(db, current, account, contact, channel="email", tone=seq.tone, language="fr", length="moyen",
                                       variants=["A"], offer_doc_ids=None, offer_text=account.expected_offer, signal_id=None)
        msg = msgs[0]
        msg.sequence_enrollment_id, msg.status = e.id, "à valider"
        e.awaiting_validation_message_id = msg.id
        e.next_run_at = None
        await notifications.notify(db, msg.owner_id, "message_to_validate", f"Message à valider pour {account.name} ({seq.name})", f"/messages/{msg.id}")
        return "awaiting_validation"
    subject = gen.fill_variables((var_tpl or {}).get("subject") or step.subject_template, _vars(contact, account))
    body = gen.fill_variables((var_tpl or {}).get("body") or step.body_template or "", _vars(contact, account))
    msg = OutreachMessage(organization_id=seq.organization_id, owner_id=account.owner_id or seq.owner_id, account_id=account.id,
                          contact_id=contact.id, channel="email", tone=seq.tone, subject=subject, body=body, original_body=body,
                          status="à valider", generation_method="template", prompt_version="modele-sequence",
                          sequence_enrollment_id=e.id, experiment_id=exp.id if exp else None, variant=variant)
    db.add(msg)
    await db.flush()
    await outreach.evaluate(db, msg, None, [], None, use_judge=False)
    if not msg.quality.get("sendable"):
        e.awaiting_validation_message_id, e.next_run_at = msg.id, None
        await notifications.notify(db, msg.owner_id, "message_blocked", f"Message bloqué par un garde-fou ({account.name})", f"/messages/{msg.id}")
        return "blocked"
    # Modèle validé par un humain à l'activation de la séquence : validation tracée au nom du propriétaire.
    msg.status, msg.validated_by, msg.validated_at = "validé", seq.owner_id, now()
    try:
        await outreach.send(db, None, msg)
    except (AppError, EmailBlocked) as exc:
        e.next_run_at = now() + timedelta(days=1)  # plafond ou garde-fou : on réessaie demain
        msg.status = "à valider"
        return f"postponed: {exc.detail}"
    await _advance(db, seq, e)
    return "sent"


async def exclusion_reason_light(db: AsyncSession, contact: Contact, account: Account) -> bool:
    return bool(contact.email and await acc_svc.is_suppressed(db, account.organization_id, contact.email))


def _vars(contact: Contact, account: Account) -> dict:
    return {"prenom": contact.first_name, "nom": contact.last_name, "entreprise": account.name, "secteur": account.sector,
            "ville": account.city, "offre": account.expected_offer}


async def dispatch(db: AsyncSession, limit: int = 200) -> dict:
    """Exécute les étapes arrivées à échéance, dans la fenêtre d'envoi et sous les plafonds."""
    due = (await db.execute(select(SequenceEnrollment, Sequence).join(Sequence, Sequence.id == SequenceEnrollment.sequence_id)
                            .where(SequenceEnrollment.status == "active", SequenceEnrollment.next_run_at <= now(),
                                   Sequence.active.is_(True), Sequence.archived.is_(False))
                            .order_by(SequenceEnrollment.next_run_at).limit(limit))).all()
    stats: dict[str, int] = {}
    for e, seq in due:
        if next_slot(seq, now()) > now() + timedelta(minutes=1):
            e.next_run_at = next_slot(seq, now())
            stats["rescheduled"] = stats.get("rescheduled", 0) + 1
            continue
        sent_today = await daily_counter(f"seq:{seq.id}")
        if sent_today >= seq.daily_cap:
            e.next_run_at = next_slot(seq, now() + timedelta(days=1))
            stats["capped"] = stats.get("capped", 0) + 1
            continue
        outcome = await run_step(db, seq, e)
        key = outcome.split(":")[0]
        stats[key] = stats.get(key, 0) + 1
        if outcome == "sent":
            await daily_counter(f"seq:{seq.id}", 1)
        await db.commit()
    return stats


async def resume_after_send(db: AsyncSession, msg: OutreachMessage) -> None:
    """Appelée après l'envoi manuel d'un message de séquence validé : l'inscription reprend."""
    if not msg.sequence_enrollment_id:
        return
    e = await db.get(SequenceEnrollment, msg.sequence_enrollment_id)
    if e and e.awaiting_validation_message_id == msg.id and e.status == "active":
        seq = await db.get(Sequence, e.sequence_id)
        await _advance(db, seq, e)


async def simulate(db: AsyncSession, seq: Sequence, contacts: list[tuple[Contact, Account]], start: datetime | None = None) -> dict:
    """« Que se passerait-il pour ces prospects ? » : calendrier prévisionnel, sans rien envoyer.
    Hypothèse : aucune réponse et toutes les conditions remplies."""
    start = start or now()
    calendar: dict[str, int] = {}
    plan, excluded = [], []
    per_day: dict[str, int] = {}
    for contact, account in contacts:
        reason = await exclusion_reason(db, contact, account, seq)
        if reason:
            excluded.append({"contactId": contact.id, "name": contact.full_name, "reason": reason})
            continue
        at = start
        steps = []
        for step in seq.steps:
            at = next_slot(seq, at + timedelta(days=step.delay_days))
            day = at.astimezone(ZoneInfo(seq.timezone)).date().isoformat()
            while step.channel == "email" and per_day.get(day, 0) >= seq.daily_cap:  # plafond quotidien
                at = next_slot(seq, at + timedelta(days=1))
                day = at.astimezone(ZoneInfo(seq.timezone)).date().isoformat()
            if step.channel == "email":
                per_day[day] = per_day.get(day, 0) + 1
            calendar[day] = calendar.get(day, 0) + 1
            steps.append({"order": step.order, "channel": step.channel, "at": at.isoformat()})
        plan.append({"contactId": contact.id, "name": contact.full_name, "steps": steps})
    return {"calendar": dict(sorted(calendar.items())), "plan": plan[:100], "excluded": excluded,
            "assumption": "Aucune réponse reçue et conditions remplies ; plafond quotidien respecté.",
            "providerDailyLimit": settings.email_daily_cap}


async def stats(db: AsyncSession, seq: Sequence) -> dict:
    enr = dict((await db.execute(select(SequenceEnrollment.status, func.count()).where(SequenceEnrollment.sequence_id == seq.id)
                                 .group_by(SequenceEnrollment.status))).all())
    msg_ids = select(OutreachMessage.id).join(SequenceEnrollment, SequenceEnrollment.id == OutreachMessage.sequence_enrollment_id) \
        .where(SequenceEnrollment.sequence_id == seq.id)
    sent = (await db.execute(select(func.count()).where(OutreachMessage.id.in_(msg_ids), OutreachMessage.status == "envoyé"))).scalar_one()
    events = dict((await db.execute(select(EmailEvent.type, func.count(func.distinct(EmailEvent.message_id)))
                                    .where(EmailEvent.message_id.in_(msg_ids)).group_by(EmailEvent.type))).all())
    replies = dict((await db.execute(select(Reply.label, func.count()).where(Reply.message_id.in_(msg_ids)).group_by(Reply.label))).all())
    total_replies = sum(v for k, v in replies.items() if k != "absence")
    meetings = (await db.execute(select(func.count()).select_from(Task).where(
        Task.type == "Rendez-vous", Task.account_id.in_(select(SequenceEnrollment.account_id).where(SequenceEnrollment.sequence_id == seq.id))))).scalar_one()
    return {"enrolled": sum(enr.values()), "byStatus": enr, "sent": sent, "opened": events.get("opened", 0), "clicked": events.get("clicked", 0),
            "bounced": events.get("bounced", 0), "replies": total_replies, "replyRate": round(total_replies / sent * 100, 1) if sent else 0.0,
            "meetings": meetings, "unsubscribed": replies.get("désinscription", 0) + events.get("unsubscribed", 0), "repliesByLabel": replies,
            "note": "Les ouvertures sont peu fiables (ouverture automatique par certaines messageries)."}
