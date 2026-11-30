"""Protection des données : droits des personnes, purge, minimisation, registre d'usage de l'IA."""

import uuid
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import CurrentUser
from app.models import (
    Account,
    AuditEvent,
    Consent,
    Contact,
    DsrRequest,
    EnrichmentResult,
    OutreachMessage,
    Reply,
    SequenceEnrollment,
)
from app.services import accounts as acc_svc
from app.services import audit

LEGAL_DELAY_DAYS = 30
INACTIVITY_YEARS = 3
DEFAULT_REGISTER = [
    {"name": "Prospection commerciale B2B", "purpose": "Identifier, qualifier et contacter des entreprises susceptibles d'acheter des produits et services informatiques.",
     "legal_basis": "intérêt légitime", "data_categories": ["identité professionnelle", "coordonnées professionnelles", "poste", "historique des échanges"],
     "retention": "3 ans après le dernier contact", "recipients": ["équipe commerciale"],
     "processors": ["Brevo (envoi d'e-mails)", "Google (Gemini, IA)", "Cloudinary (fichiers)", "Render, Neon, Upstash, Vercel (hébergement)"],
     "transfers": "Hors de Madagascar (UE, États-Unis) : à encadrer contractuellement.", "security_measures": "Chiffrement en transit, contrôle d'accès par rôle, journal d'audit, pseudonymisation avant IA."},
    {"name": "Gestion des clients et facturation", "purpose": "Devis, factures, paiements et suivi de la relation client.", "legal_basis": "contrat",
     "data_categories": ["identité", "coordonnées", "données de facturation"], "retention": "10 ans pour les pièces comptables (à confirmer)",
     "recipients": ["équipe commerciale", "comptabilité"], "processors": ["Cloudinary (PDF)", "hébergeurs"], "transfers": None,
     "security_measures": "Factures non modifiables après émission, journal d'audit."},
    {"name": "Aide à la décision par IA", "purpose": "Scoring, rédaction assistée, classification des réponses, avec validation humaine.",
     "legal_basis": "intérêt légitime", "data_categories": ["données d'entreprise", "textes des échanges (pseudonymisés)"],
     "retention": "Identique au traitement principal ; journaux d'appels IA 12 mois", "recipients": ["équipe commerciale"],
     "processors": ["Google (Gemini)", "fournisseur LLM de secours"], "transfers": "Oui (fournisseurs d'IA)",
     "security_measures": "Pseudonymisation, quotas, aucune décision automatique."},
]


def now() -> datetime:
    return datetime.now(UTC)


async def export_contact(db: AsyncSession, contact: Contact) -> dict:
    """Droit d'accès : toutes les données détenues sur la personne, en JSON."""
    account = await db.get(Account, contact.account_id)
    messages = (await db.execute(select(OutreachMessage).where(OutreachMessage.contact_id == contact.id))).scalars().all()
    replies_ = (await db.execute(select(Reply).where(Reply.contact_id == contact.id))).scalars().all()
    enrollments = (await db.execute(select(SequenceEnrollment).where(SequenceEnrollment.contact_id == contact.id))).scalars().all()
    return {
        "exportedAt": now().isoformat(),
        "person": {"firstName": contact.first_name, "lastName": contact.last_name, "jobTitle": contact.job_title, "email": contact.email,
                   "phone": contact.phone, "linkedinUrl": contact.linkedin_url, "unsubscribed": contact.unsubscribed},
        "company": {"name": account.name, "sector": account.sector, "city": account.city} if account else None,
        "legalBasis": [{"basis": c.basis, "source": c.source, "collectedAt": c.collected_at.isoformat(), "optedOut": c.opted_out,
                        "retentionUntil": c.retention_until.isoformat()} for c in contact.consents],
        "messages": [{"sentAt": m.sent_at.isoformat() if m.sent_at else None, "subject": m.subject, "body": m.body, "status": m.status,
                      "writtenWithAI": m.generation_method == "llm"} for m in messages],
        "replies": [{"receivedAt": r.received_at.isoformat(), "body": r.body, "classification": r.corrected_label or r.label} for r in replies_],
        "sequences": [{"status": e.status, "since": e.created_at.isoformat()} for e in enrollments],
        "automatedDecisions": "Aucune décision automatique : les scores et suggestions sont validés par un humain.",
    }


async def erase_contact(db: AsyncSession, current: CurrentUser | None, contact: Contact, reason: str) -> None:
    """Droit à l'effacement : suppression des données, empreinte conservée dans la liste d'exclusion."""
    org_id = current.org_id if current else None
    if contact.email:
        account = await db.get(Account, contact.account_id)
        await acc_svc.suppress(db, account.organization_id, contact.email, "effacement")
        org_id = account.organization_id
    for r in (await db.execute(select(Reply).where(Reply.contact_id == contact.id))).scalars():
        await db.delete(r)
    for m in (await db.execute(select(OutreachMessage).where(OutreachMessage.contact_id == contact.id))).scalars():
        await db.delete(m)
    await audit.record(db, "contact.erased", "contact", contact.id, current=current, actor_label=None if current else "purge automatique",
                       org_id=org_id, detail=reason)
    await db.delete(contact)


async def open_dsr(db: AsyncSession, current: CurrentUser, data: dict) -> DsrRequest:
    contact = None
    if data.get("contact_id"):
        contact = await db.get(Contact, data["contact_id"])
    elif data.get("requester_email"):
        contact = (await db.execute(select(Contact).join(Account, Account.id == Contact.account_id).where(
            Account.organization_id == current.org_id, func.lower(Contact.email) == data["requester_email"].lower()).limit(1))).scalar_one_or_none()
    received = data.get("received_at") or date.today()
    req = DsrRequest(organization_id=current.org_id, contact_id=contact.id if contact else None, requester_email=data["requester_email"],
                     type=data["type"], received_at=received, due_at=received + timedelta(days=LEGAL_DELAY_DAYS))
    db.add(req)
    await db.flush()
    await audit.record(db, "dsr.opened", "dsr", req.id, current=current, after={"type": req.type, "matchedContact": bool(contact)})
    return req


async def retention_candidates(db: AsyncSession, org_id: uuid.UUID) -> list[Contact]:
    limit = now() - timedelta(days=365 * INACTIVITY_YEARS)
    stmt = (select(Contact).join(Account, Account.id == Contact.account_id)
            .where(Account.organization_id == org_id, Account.kind == "prospect",
                   func.coalesce(Contact.last_interaction_at, Contact.created_at) < limit))
    expired_consent = (select(Contact).join(Account, Account.id == Contact.account_id).join(Consent, Consent.contact_id == Contact.id)
                       .where(Account.organization_id == org_id, Account.kind == "prospect", Consent.retention_until < date.today()))
    rows = {c.id: c for c in (await db.execute(stmt)).scalars()}
    rows.update({c.id: c for c in (await db.execute(expired_consent)).scalars()})
    return list(rows.values())


async def purge(db: AsyncSession, org_id: uuid.UUID, dry_run: bool = False) -> dict:
    candidates = await retention_candidates(db, org_id)
    if not dry_run:
        for c in candidates:
            await erase_contact(db, None, c, "durée de conservation dépassée")
        await audit.record(db, "retention.purged", "compliance", None, actor_label="purge automatique", org_id=org_id, after={"erased": len(candidates)})
    return {"count": len(candidates), "dryRun": dry_run,
            "rule": f"Prospects sans interaction depuis {INACTIVITY_YEARS} ans, ou dont la durée de conservation est dépassée."}


async def minimization(db: AsyncSession, org_id: uuid.UUID) -> list[dict]:
    """Champs collectés et usage : un champ rempli mais jamais utilisé est à remettre en question."""
    used_by = {"first_name": "personnalisation des messages", "last_name": "personnalisation des messages", "job_title": "qualification et messages",
               "email": "envoi des messages", "phone": "appels (tâches)", "linkedin_url": "étapes LinkedIn manuelles"}
    total, *counts = (await db.execute(select(
        func.count(), *[func.count(getattr(Contact, f)) for f in used_by]).join(Account, Account.id == Contact.account_id)
        .where(Account.organization_id == org_id))).one()
    out = []
    for (field, usage), filled in zip(used_by.items(), counts, strict=True):
        out.append({"field": field, "filledPct": round(filled / total * 100, 1) if total else 0, "usage": usage, "personal": True})
    return out


async def ai_usage(db: AsyncSession, org_id: uuid.UUID) -> dict:
    msgs = (await db.execute(select(
        func.count(), func.count().filter(OutreachMessage.status == "envoyé"),
        func.count().filter((OutreachMessage.status == "envoyé") & OutreachMessage.edited_by_human.is_(False)),
        func.count().filter((OutreachMessage.status == "envoyé") & OutreachMessage.edited_by_human.is_(True)),
        func.count().filter(OutreachMessage.status == "rejeté"),
    ).where(OutreachMessage.organization_id == org_id, OutreachMessage.generation_method.in_(("llm", "template"))))).one()
    rep = (await db.execute(select(func.count(), func.count(Reply.corrected_label),
                                   func.sum(case((Reply.corrected_label.isnot(None) & (Reply.corrected_label != Reply.label), 1), else_=0)))
                            .where(Reply.organization_id == org_id))).one()
    enr = dict((await db.execute(select(EnrichmentResult.status, func.count()).join(Account, Account.id == EnrichmentResult.account_id)
                                 .where(Account.organization_id == org_id).group_by(EnrichmentResult.status))).all())
    decisions = (await db.execute(select(AuditEvent.action, func.count()).where(AuditEvent.organization_id == org_id, AuditEvent.ai_involved.is_(True))
                                  .group_by(AuditEvent.action).order_by(func.count().desc()))).all()
    return {
        "messages": {"generated": msgs[0], "sent": msgs[1], "sentAsIs": msgs[2], "sentEdited": msgs[3], "rejected": msgs[4],
                     "humanValidationRate": 100.0 if msgs[1] else None},
        "replies": {"classified": rep[0], "reviewed": rep[1], "corrected": int(rep[2] or 0)},
        "enrichment": {"proposed": sum(enr.values()), "accepted": enr.get("accepted", 0), "rejected": enr.get("rejected", 0)},
        "aiEvents": [{"action": a, "count": c} for a, c in decisions],
        "principle": "Aucune décision automatique : chaque envoi est validé par un humain, chaque score est une aide au tri.",
    }


IMPACT_QUESTIONS = [
    ("purpose", "Quelle est la finalité du traitement ?"),
    ("data", "Quelles catégories de données sont traitées ?"),
    ("necessity", "Chaque donnée est-elle nécessaire à la finalité ?"),
    ("legal_basis", "Quelle est la base légale et comment est-elle documentée ?"),
    ("information", "Comment les personnes sont-elles informées (origine des données, usage de l'IA) ?"),
    ("rights", "Comment les personnes exercent-elles leurs droits ?"),
    ("ai", "Quel est le rôle de l'IA et comment la décision humaine est-elle garantie ?"),
    ("bias", "Quels risques de biais et quelles mesures de suivi ?"),
    ("processors", "Quels sous-traitants et quels transferts hors de Madagascar ?"),
    ("security", "Quelles mesures de sécurité ?"),
    ("residual", "Quels risques résiduels et sont-ils acceptables ?"),
]


def impact_markdown(title: str, answers: dict, risk: str) -> str:
    lines = [f"# Évaluation d'impact — {title}", "", f"Niveau de risque estimé : **{risk}**", f"Date : {date.today():%d/%m/%Y}", ""]
    for key, question in IMPACT_QUESTIONS:
        lines += [f"## {question}", "", answers.get(key) or "_À compléter._", ""]
    lines += ["---", "Document généré par Pilotix ; à faire valider par un juriste (loi n° 2014-038 et, le cas échéant, RGPD)."]
    return "\n".join(lines)
