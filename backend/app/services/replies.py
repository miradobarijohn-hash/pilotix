"""Réception des réponses : rattachement, classification, arrêt des séquences, désinscription.

Une réponse « désinscription » avec une confiance ≥ 0,8 désinscrit immédiatement le contact.
En dessous, la réponse passe en tête de file pour validation humaine et les envois vers ce contact
sont suspendus en attendant."""

import re
import uuid
from datetime import UTC, datetime, time, timedelta

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import classify
from app.core.security import read_signed_token
from app.models import Account, Contact, ExperimentVariant, OutreachMessage, Reply, SequenceEnrollment, Task
from app.services import accounts as acc_svc
from app.services import audit, notifications

UNSUB_THRESHOLD = 0.8


def now() -> datetime:
    return datetime.now(UTC)


async def find_message(db: AsyncSession, to_addresses: list[str], in_reply_to: str | None, references: str | None) -> OutreachMessage | None:
    for addr in to_addresses:
        m = re.search(r"reply\+([\w.]+)@", addr or "")
        if m:
            value = read_signed_token(m.group(1), "reply")
            if value:
                return await db.get(OutreachMessage, uuid.UUID(hex=value))
    for header in filter(None, [in_reply_to, *(references or "").split()]):
        msg = (await db.execute(select(OutreachMessage).where(OutreachMessage.provider_message_id == header.strip()))).scalar_one_or_none()
        if msg:
            return msg
    return None


async def ingest(db: AsyncSession, *, body: str, from_email: str | None, subject: str | None, message: OutreachMessage | None,
                 received_at: datetime | None = None) -> Reply:
    contact = await db.get(Contact, message.contact_id) if message and message.contact_id else None
    if contact is None and from_email:
        contact = (await db.execute(select(Contact).where(func.lower(Contact.email) == from_email.lower()).limit(1))).scalar_one_or_none()
    account = await db.get(Account, contact.account_id) if contact else (await db.get(Account, message.account_id) if message else None)
    if account is None:
        raise ValueError("Réponse impossible à rattacher à un prospect.")
    body = strip_quoted(body)
    result, method, meta = await classify.classify_reply(body, names=[contact.full_name] if contact else [], sender=from_email)
    confidence = result.probabilities.get(result.label, 0)
    reply = Reply(
        organization_id=account.organization_id, owner_id=account.owner_id, message_id=message.id if message else None,
        contact_id=contact.id if contact else None, account_id=account.id, from_email=from_email, subject=subject, body=body,
        received_at=received_at or now(), label=result.label, confidence=confidence, probabilities=result.probabilities,
        sentiment=result.sentiment, extracted=result.extracted.model_dump(by_alias=True), suggested_action=classify.suggested_action(result),
        method=method,
    )
    db.add(reply)
    await db.flush()
    actor = "boîte de réception"
    if result.label == "désinscription" and contact:
        if confidence >= UNSUB_THRESHOLD:
            await acc_svc.unsubscribe_contact(db, contact, f"réponse classée désinscription (confiance {confidence:.2f})", actor, account.organization_id)
            reply.handled = True
        else:
            reply.needs_review = True
            await db.execute(update(SequenceEnrollment).where(SequenceEnrollment.contact_id == contact.id, SequenceEnrollment.status == "active")
                             .values(status="paused", stop_reason="désinscription à vérifier"))
    elif result.label == "absence" and contact:
        back = classify.parse_return_date(result.extracted.return_date)
        resume = datetime.combine(back, time(9), UTC) if back else now() + timedelta(days=7)
        await db.execute(update(SequenceEnrollment).where(SequenceEnrollment.contact_id == contact.id, SequenceEnrollment.status == "active")
                         .values(next_run_at=resume))
        reply.handled = True
    elif contact:
        await db.execute(update(SequenceEnrollment).where(SequenceEnrollment.contact_id == contact.id, SequenceEnrollment.status.in_(("active", "paused")))
                         .values(status="stopped", stop_reason="réponse reçue", next_run_at=None))
    if result.label != "absence":
        account.engagement = min(100, (account.engagement or 0) + (25 if result.label == "intéressé" else 10))
        account.last_contact_at = now()
        if contact:
            contact.last_interaction_at = now()
    if result.label == "intéressé":
        db.add(Task(organization_id=account.organization_id, owner_id=account.owner_id, title=f"Répondre à {contact.full_name if contact else account.name} (intéressé)",
                    type="Rendez-vous" if result.extracted.proposed_date else "Relance", account_id=account.id, due_at=now(), priority="Haute",
                    origin="ia", payload={"replyId": str(reply.id)}))
    if message and message.experiment_id and message.variant and result.label != "absence":
        v = (await db.execute(select(ExperimentVariant).where(ExperimentVariant.experiment_id == message.experiment_id,
                                                              ExperimentVariant.label == message.variant))).scalar_one_or_none()
        if v:
            if result.label in ("intéressé", "objection", "pas maintenant", "mauvaise personne"):
                v.replies += 1
            if result.label == "intéressé" and result.extracted.proposed_date:
                v.meetings += 1
    await notifications.notify(db, account.owner_id, "reply", f"Nouvelle réponse de {account.name} : {result.label}", f"/inbox/{reply.id}")
    await audit.record(db, "reply.received", "reply", reply.id, actor_label=actor, org_id=account.organization_id,
                       after={"label": result.label, "confidence": confidence}, ai_meta={"method": method, **(meta or {})})
    return reply


def strip_quoted(body: str) -> str:
    """Retire l'historique cité (« Le … a écrit : », lignes commençant par >)."""
    lines = []
    for line in body.replace("\r", "").split("\n"):
        if re.match(r"^\s*(Le .+ a écrit\s*:|On .+ wrote:|-----\s*Original Message|De\s*:.+)$", line, re.I):
            break
        if not line.lstrip().startswith(">"):
            lines.append(line)
    return "\n".join(lines).strip() or body.strip()


async def correct(db: AsyncSession, current, reply: Reply, label: str) -> Reply:
    before = reply.corrected_label or reply.label
    reply.corrected_label = label
    reply.handled = True
    reply.needs_review = False
    contact = await db.get(Contact, reply.contact_id) if reply.contact_id else None
    if label == "désinscription" and contact:
        await acc_svc.unsubscribe_contact(db, contact, "désinscription confirmée par un humain", current.label, current.org_id)
    elif before == "désinscription" and label != "désinscription" and contact and not contact.unsubscribed:
        await db.execute(update(SequenceEnrollment).where(SequenceEnrollment.contact_id == contact.id, SequenceEnrollment.status == "paused",
                                                          SequenceEnrollment.stop_reason == "désinscription à vérifier")
                         .values(status="stopped", stop_reason="réponse reçue"))
    await audit.record(db, "reply.label_corrected", "reply", reply.id, current=current, before={"label": before}, after={"label": label},
                       ai_meta={"originalLabel": reply.label, "agreement": label == reply.label})
    return reply


async def classifier_quality(db: AsyncSession, org_id: uuid.UUID) -> dict:
    """Taux d'accord, matrice de confusion et kappa de Cohen à partir des corrections humaines."""
    rows = (await db.execute(select(Reply.label, Reply.corrected_label).where(Reply.organization_id == org_id, Reply.corrected_label.isnot(None)))).all()
    labels = classify.LABELS
    matrix = {a: dict.fromkeys(labels, 0) for a in labels}
    for pred, true in rows:
        matrix[true][pred] += 1
    n = len(rows)
    agree = sum(1 for p, t in rows if p == t)
    po = agree / n if n else None
    kappa = None
    if n:
        pe = sum((sum(matrix[lab].values()) / n) * (sum(matrix[t][lab] for t in labels) / n) for lab in labels)
        kappa = round((po - pe) / (1 - pe), 3) if pe < 1 else 1.0
    per_class = {}
    for lab in labels:
        tp = matrix[lab][lab]
        fp = sum(matrix[t][lab] for t in labels if t != lab)
        fn = sum(matrix[lab][p] for p in labels if p != lab)
        prec = tp / (tp + fp) if tp + fp else None
        rec = tp / (tp + fn) if tp + fn else None
        f1 = 2 * prec * rec / (prec + rec) if prec and rec else None
        per_class[lab] = {"precision": prec, "recall": rec, "f1": f1, "support": tp + fn}
    f1s = [v["f1"] for v in per_class.values() if v["f1"] is not None]
    return {"corrections": n, "agreementRate": round(po, 3) if po is not None else None, "kappa": kappa, "confusion": matrix,
            "perClass": per_class, "macroF1": round(sum(f1s) / len(f1s), 3) if f1s else None,
            "note": "Mesuré sur les réponses corrigées par un humain ; peu fiable sous 50 corrections."}
