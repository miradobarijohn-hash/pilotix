import hashlib
import hmac
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.compliance import SuppressionList
from app.models.crm import Account, Contact
from app.models.outreach import (
    OutreachMessage,
    Sequence,
    SequenceEnrollment,
    SequenceStep,
)
from app.models.tasks import Task
from app.services.audit import log_audit_event

DEFAULT_DAILY_PROSPECTING_CAP = 200  # Plafond Brevo gratuit avec marge transactionnelle (SEQ-02)
MAX_MESSAGES_PER_14_DAYS = 3       # Règle anti-sur-sollicitation (SEQ-02 / NBA-03)


def generate_unsubscribe_token(contact_id: UUID, organization_id: UUID) -> str:
    """Génère un jeton signé HMAC pour le lien /u/{token} (R9)."""
    payload = f"{organization_id}:{contact_id}"
    sig = hmac.new(
        settings.secret_key.encode("utf-8"),
        payload.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()[:24]
    return f"{organization_id}.{contact_id}.{sig}"


def verify_unsubscribe_token(token: str) -> tuple[UUID, UUID]:
    """Vérifie la signature du jeton de désinscription et extrait (organization_id, contact_id)."""
    parts = token.split(".")
    if len(parts) != 3:
        raise HTTPException(status_code=400, detail="Lien de désinscription invalide.")
    org_str, contact_str, provided_sig = parts
    try:
        org_id = UUID(org_str)
        contact_id = UUID(contact_str)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Lien de désinscription corrompu.") from exc

    expected = generate_unsubscribe_token(contact_id, org_id).split(".")[2]
    if not hmac.compare_digest(provided_sig, expected):
        raise HTTPException(status_code=403, detail="Signature du lien de désinscription invalide.")
    return org_id, contact_id


def _is_within_sending_window(sequence: Sequence, now_utc: datetime) -> bool:
    """Vérifie si l'heure locale (Indian/Antananarivo par défaut) est dans la fenêtre d'envoi."""
    tz_name = getattr(sequence, "timezone", None) or "Indian/Antananarivo"
    local_dt = now_utc.astimezone(ZoneInfo(tz_name))
    allowed_days = getattr(sequence, "allowed_days", None) or [0, 1, 2, 3, 4]  # Lun-Ven
    start_hour = getattr(sequence, "start_hour", 8)
    end_hour = getattr(sequence, "end_hour", 18)

    if local_dt.weekday() not in allowed_days:
        return False
    return start_hour <= local_dt.hour < end_hour


async def check_contact_eligibility(
    db: AsyncSession, *, organization_id: UUID, contact: Contact, account: Account
) -> tuple[bool, str | None]:
    """
    Garde-fous automatiques SEQ-03 :
    Vérifie consentement, liste d'exclusion, validité e-mail, statut du compte et pression commerciale.
    """
    if contact.is_unsubscribed:
        return False, "Contact désinscrit"
    if contact.email_status == "invalide" or not contact.email:
        return False, "Adresse e-mail invalide ou absente"
    if not getattr(contact, "legal_basis", None):
        return False, "Aucune base légale documentée"
    if account.qualification_stage in ("negociation", "gagne", "perdu") or account.account_type == "client":
        return False, "Compte déjà client ou en négociation"

    # Vérifier la liste d'exclusion globale (e-mail ou domaine)
    email_hash = hashlib.sha256(contact.email.lower().encode("utf-8")).hexdigest()
    domain = contact.email.lower().split("@")[-1]
    domain_hash = hashlib.sha256(domain.encode("utf-8")).hexdigest()

    suppressed = (
        await db.execute(
            select(SuppressionList).where(
                SuppressionList.organization_id == organization_id,
                SuppressionList.email_hash.in_([email_hash, domain_hash]),
            )
        )
    ).scalar_one_or_none()
    if suppressed:
        return False, "Contact ou domaine présent dans la liste d'exclusion"

    # Pression commerciale : max 3 messages sur 14 jours glissants
    fourteen_days_ago = datetime.now(UTC) - timedelta(days=14)
    recent_count = (
        await db.execute(
            select(func.count(OutreachMessage.id)).where(
                OutreachMessage.contact_id == contact.id,
                OutreachMessage.status == "envoye",
                OutreachMessage.sent_at >= fourteen_days_ago,
            )
        )
    ).scalar_one()

    if recent_count >= MAX_MESSAGES_PER_14_DAYS:
        return False, f"Plafond de pression commerciale atteint ({MAX_MESSAGES_PER_14_DAYS} messages / 14j)"

    return True, None


async def dispatch_due_sequence_steps(
    db: AsyncSession, *, organization_id: UUID, email_sender: Any
) -> dict[str, int]:
    """
    Tâche planifiée toutes les 15 minutes (4.7) :
    Exécute les étapes arrivées à échéance (e-mail automatique ou création de tâche LinkedIn/appel).
    """
    now = datetime.now(UTC)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)

    # Compter les e-mails déjà envoyés aujourd'hui pour respecter le plafond Brevo (200/j)
    sent_today = (
        await db.execute(
            select(func.count(OutreachMessage.id)).where(
                OutreachMessage.organization_id == organization_id,
                OutreachMessage.status == "envoye",
                OutreachMessage.sent_at >= today_start,
            )
        )
    ).scalar_one()

    remaining_quota = max(0, DEFAULT_DAILY_PROSPECTING_CAP - sent_today)

    due_stmt = (
        select(SequenceEnrollment)
        .where(
            SequenceEnrollment.organization_id == organization_id,
            SequenceEnrollment.status == "active",
            SequenceEnrollment.next_run_at <= now,
        )
        .limit(100)
        .with_for_update(skip_locked=True)
    )
    enrollments = (await db.execute(due_stmt)).scalars().all()

    stats = {"processed": 0, "emails_sent": 0, "tasks_created": 0, "stopped": 0}

    for enrollment in enrollments:
        sequence = await db.get(Sequence, enrollment.sequence_id)
        if not sequence or not sequence.is_active:
            continue
        if not _is_within_sending_window(sequence, now):
            continue

        contact = await db.get(Contact, enrollment.contact_id)
        account = await db.get(Account, contact.account_id) if contact else None
        if not contact or not account:
            enrollment.status = "stopped"
            stats["stopped"] += 1
            continue

        eligible, reason = await check_contact_eligibility(
            db, organization_id=organization_id, contact=contact, account=account
        )
        if not eligible:
            enrollment.status = "stopped"
            enrollment.stop_reason = reason
            stats["stopped"] += 1
            continue

        step = (
            await db.execute(
                select(SequenceStep).where(
                    SequenceStep.sequence_id == sequence.id,
                    SequenceStep.step_order == enrollment.current_step,
                )
            )
        ).scalar_one_or_none()

        if not step:
            enrollment.status = "completed"
            continue

        if step.channel == "email":
            if remaining_quota <= 0:
                continue  # Reporté au lendemain

            unsub_token = generate_unsubscribe_token(contact.id, organization_id)
            unsub_url = f"{settings.frontend_origin}/u/{unsub_token}"

            # Création et envoi du message avec lien de désinscription obligatoire
            body_with_footer = (
                f"{step.body_template}\n\n---\n"
                f"Si vous ne souhaitez plus recevoir nos messages : {unsub_url}"
            )
            provider_msg_id = await email_sender.send_email(
                to_email=contact.email,
                to_name=f"{contact.first_name} {contact.last_name}".strip(),
                subject=step.subject_template or f"Échange avec {account.name}",
                text_body=body_with_footer,
                headers={
                    "List-Unsubscribe": f"<{unsub_url}>",
                    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
                },
            )

            db.add(
                OutreachMessage(
                    organization_id=organization_id,
                    account_id=account.id,
                    contact_id=contact.id,
                    sequence_id=sequence.id,
                    channel="email",
                    subject=step.subject_template,
                    body=body_with_footer,
                    status="envoye",
                    sent_at=now,
                    provider_message_id=provider_msg_id,
                    created_by=sequence.created_by,
                )
            )
            remaining_quota -= 1
            stats["emails_sent"] += 1
        else:
            # LinkedIn ou Appel : reste toujours une tâche manuelle (Section 1.5 & SEQ-01)
            db.add(
                Task(
                    organization_id=organization_id,
                    account_id=account.id,
                    title=f"[Séquence {sequence.name}] Étape {step.step_order} ({step.channel}) — {contact.first_name} {contact.last_name}",
                    task_type=step.channel,
                    due_date=now.date(),
                    priority="haute",
                    owner_id=account.owner_id,
                    status="a_faire",
                    origin="sequence",
                )
            )
            stats["tasks_created"] += 1

        # Planifier l'étape suivante ou terminer
        next_step = (
            await db.execute(
                select(SequenceStep).where(
                    SequenceStep.sequence_id == sequence.id,
                    SequenceStep.step_order == enrollment.current_step + 1,
                )
            )
        ).scalar_one_or_none()

        if next_step:
            enrollment.current_step += 1
            enrollment.next_run_at = now + timedelta(days=next_step.delay_days)
        else:
            enrollment.status = "completed"

        stats["processed"] += 1

    await db.flush()
    return stats


async def process_unsubscribe(
    db: AsyncSession,
    *,
    organization_id: UUID,
    contact_id: UUID,
    reason: str = "Lien de désinscription",
    ip_address: str | None = None,
) -> Contact:
    """
    R8 & R9 : Désinscrit immédiatement le contact, l'ajoute à la liste d'exclusion
    et stoppe toutes ses séquences actives.
    """
    contact = await db.get(Contact, contact_id)
    if not contact or contact.organization_id != organization_id:
        raise HTTPException(status_code=404, detail="Contact introuvable.")

    contact.is_unsubscribed = True
    contact.unsubscribed_at = datetime.now(UTC)

    if contact.email:
        email_hash = hashlib.sha256(contact.email.lower().encode("utf-8")).hexdigest()
        exists = (
            await db.execute(
                select(SuppressionList).where(
                    SuppressionList.organization_id == organization_id,
                    SuppressionList.email_hash == email_hash,
                )
            )
        ).scalar_one_or_none()
        if not exists:
            db.add(
                SuppressionList(
                    organization_id=organization_id,
                    email_hash=email_hash,
                    reason=reason,
                )
            )

    # Stopper toutes les séquences en cours pour ce contact
    active_enrollments = (
        await db.execute(
            select(SequenceEnrollment).where(
                SequenceEnrollment.contact_id == contact.id,
                SequenceEnrollment.status == "active",
            )
        )
    ).scalars().all()
    for enr in active_enrollments:
        enr.status = "stopped"
        enr.stop_reason = reason

    await log_audit_event(
        db,
        organization_id=organization_id,
        actor_id=None,
        action="CONTACT_UNSUBSCRIBED",
        entity_type="contact",
        entity_id=str(contact.id),
        after_data={"reason": reason, "stopped_sequences": len(active_enrollments)},
        ip_address=ip_address,
    )
    await db.flush()
    return contact