import uuid
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import delete, func, or_, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import CurrentUser
from app.core.errors import AppError, BadRequest, Forbidden
from app.core.security import email_hash
from app.models import (
    Account,
    BuyingSignal,
    Consent,
    Contact,
    Conversation,
    Opportunity,
    OutreachMessage,
    Reply,
    SequenceEnrollment,
    SuppressionEntry,
    Task,
)
from app.services import audit, normalize, scoring

DEFAULT_RETENTION_YEARS = 3
QUALIFICATION_ITEMS = {
    "decisionMaker": "Identifier le décideur et les personnes impliquées",
    "needConfirmed": "Confirmer le besoin métier et le problème à résoudre",
    "budgetTiming": "Vérifier le budget indicatif et le calendrier",
    "consentSource": "Confirmer le consentement et la source des données",
}


def now() -> datetime:
    return datetime.now(UTC)


async def is_suppressed(db: AsyncSession, org_id: uuid.UUID, email: str | None) -> bool:
    if not email:
        return False
    domain = normalize.domain_of(email)
    stmt = select(func.count()).select_from(SuppressionEntry).where(
        SuppressionEntry.organization_id == org_id,
        or_(SuppressionEntry.value_hash == email_hash(email), (SuppressionEntry.kind == "domain") & (SuppressionEntry.domain == domain)),
    )
    return (await db.execute(stmt)).scalar_one() > 0


async def suppress(db: AsyncSession, org_id: uuid.UUID, email: str, reason: str) -> None:
    h = email_hash(email)
    exists = (await db.execute(select(SuppressionEntry.id).where(SuppressionEntry.organization_id == org_id, SuppressionEntry.value_hash == h))).first()
    if not exists:
        db.add(SuppressionEntry(organization_id=org_id, kind="email", value_hash=h, reason=reason))


def make_consent(data: dict | None, source_fallback: str) -> Consent:
    data = data or {}
    years = data.get("retention_years", DEFAULT_RETENTION_YEARS)
    return Consent(
        basis=data.get("basis", "intérêt légitime"), source=data.get("source") or source_fallback,
        collected_at=now(), retention_until=date.today() + timedelta(days=365 * years),
    )


async def add_contact(db: AsyncSession, current: CurrentUser, account: Account, data: dict, source: str) -> Contact:
    email = (data.get("email") or "").strip().lower() or None
    if email and await is_suppressed(db, current.org_id, email):
        raise AppError(409, "Contact exclu", "Cette adresse figure dans la liste d'exclusion (opposition ou effacement).", code="suppressed")
    consent_data = data.pop("consent", None)
    contact = Contact(
        account_id=account.id, first_name=normalize.normalize_name(data.get("first_name")),
        last_name=normalize.normalize_name(data.get("last_name")), job_title=data.get("job_title"), email=email,
        phone=normalize.normalize_phone(data.get("phone")), linkedin_url=data.get("linkedin_url"),
        is_primary=data.get("is_primary") or not account.contacts,
    )
    if email:
        ok, _ = normalize.check_syntax(email)
        contact.email_status = "unknown" if ok else "invalid"
    contact.consents.append(make_consent(consent_data, source))
    if contact.is_primary:
        for other in account.contacts:
            other.is_primary = False
    account.contacts.append(contact)
    await db.flush()
    return contact


async def create(db: AsyncSession, current: CurrentUser, data: dict) -> Account:
    contact_data = data.pop("contact", None)
    owner_id = data.pop("owner_id", None)
    if current.role == "commercial":
        owner_id = current.id  # un commercial crée pour lui-même
    account = Account(
        organization_id=current.org_id, owner_id=owner_id or current.id, contacts=[],
        **{**data, "name": normalize.normalize_name(data["name"]), "sector": normalize.normalize_sector(data.get("sector")),
           "domain": normalize.domain_of(data.get("website") or (contact_data or {}).get("email"))},
    )
    db.add(account)
    await db.flush()
    if contact_data:
        await add_contact(db, current, account, contact_data, data.get("origin") or "saisie manuelle")
    await scoring.score_one(db, account)
    await audit.record(db, "account.created", "account", account.id, current=current, after={"name": account.name, "kind": account.kind})
    return account


async def delete_account(db: AsyncSession, current: CurrentUser, account: Account, reason: str = "suppression") -> None:
    """Efface les données personnelles et garde seulement l'empreinte des e-mails dans la liste d'exclusion."""
    if current.role == "commercial" and account.owner_id != current.id:
        raise Forbidden()
    has_docs = (await db.execute(text("SELECT EXISTS(SELECT 1 FROM quotes WHERE account_id=:a) OR EXISTS(SELECT 1 FROM invoices WHERE account_id=:a) OR EXISTS(SELECT 1 FROM sales WHERE account_id=:a)"), {"a": account.id})).scalar()
    for c in account.contacts:
        if c.email:
            await suppress(db, current.org_id, c.email, reason)
    if has_docs:
        # Des documents comptables y font référence : on anonymise au lieu de supprimer.
        for c in list(account.contacts):
            await db.delete(c)
        account.need_summary = account.next_action = account.ai_summary = None
        account.status = "Archivé"
        await audit.record(db, "account.anonymized", "account", account.id, current=current, detail=reason)
        return
    await audit.record(db, "account.deleted", "account", account.id, current=current, before={"name": account.name}, detail=reason)
    await db.delete(account)


async def find_duplicates(db: AsyncSession, current: CurrentUser, limit: int = 100) -> list[dict]:
    """Paires probables : nom proche (trigrammes ≥ 0,55), même domaine ou même e-mail."""
    owner_filter = "AND (a.owner_id = :me OR a.owner_id IS NULL) AND (b.owner_id = :me OR b.owner_id IS NULL)" if current.role == "commercial" else ""
    sql = text(f"""
        SELECT a.id AS a_id, b.id AS b_id, a.name AS a_name, b.name AS b_name, similarity(a.name, b.name) AS sim,
               (a.domain IS NOT NULL AND a.domain = b.domain) AS same_domain
        FROM accounts a JOIN accounts b ON a.id < b.id AND a.organization_id = b.organization_id
        WHERE a.organization_id = :org {owner_filter}
          AND (similarity(a.name, b.name) >= 0.55 OR (a.domain IS NOT NULL AND a.domain = b.domain
               AND a.domain NOT IN ('gmail.com','yahoo.fr','yahoo.com','hotmail.com','outlook.com')))
        ORDER BY sim DESC LIMIT :limit""")
    rows = (await db.execute(sql, {"org": current.org_id, "me": current.id, "limit": limit})).mappings().all()
    email_sql = text(f"""
        SELECT DISTINCT LEAST(ca.account_id, cb.account_id) AS a_id, GREATEST(ca.account_id, cb.account_id) AS b_id
        FROM contacts ca JOIN contacts cb ON lower(ca.email) = lower(cb.email) AND ca.account_id <> cb.account_id
        JOIN accounts a ON a.id = ca.account_id JOIN accounts b ON b.id = cb.account_id
        WHERE a.organization_id = :org {owner_filter}""")
    emails = {(r["a_id"], r["b_id"]) for r in (await db.execute(email_sql, {"org": current.org_id, "me": current.id})).mappings()}
    pairs: dict[tuple, dict] = {}
    for r in rows:
        reasons = []
        if r["sim"] >= 0.55:
            reasons.append(f"nom similaire à {round(r['sim'] * 100)} %")
        if r["same_domain"]:
            reasons.append("même domaine")
        pairs[(r["a_id"], r["b_id"])] = {"aId": r["a_id"], "bId": r["b_id"], "aName": r["a_name"], "bName": r["b_name"],
                                         "similarity": round(float(r["sim"]), 2), "reasons": reasons}
    for key in emails:
        entry = pairs.get(key)
        if entry:
            entry["reasons"].append("même e-mail de contact")
        else:
            a, b = await db.get(Account, key[0]), await db.get(Account, key[1])
            pairs[key] = {"aId": key[0], "bId": key[1], "aName": a.name, "bName": b.name, "similarity": 1.0, "reasons": ["même e-mail de contact"]}
    return sorted(pairs.values(), key=lambda p: (-len(p["reasons"]), -p["similarity"]))


async def merge(db: AsyncSession, current: CurrentUser, keep: Account, other: Account) -> Account:
    if keep.id == other.id:
        raise BadRequest("Impossible de fusionner une fiche avec elle-même.")
    before = {"merged": str(other.id), "name": other.name}
    for field in ("sector", "city", "address", "website", "domain", "employees", "estimated_budget", "offer_type",
                  "expected_offer", "origin", "need_summary", "next_action"):
        if getattr(keep, field) in (None, "") and getattr(other, field) not in (None, ""):
            setattr(keep, field, getattr(other, field))
    keep.tags = sorted(set(keep.tags or []) | set(other.tags or []))
    for col in ("engagement", "need_intensity", "urgency"):
        setattr(keep, col, max(getattr(keep, col), getattr(other, col)))
    existing = {(c.email or "").lower() for c in keep.contacts}
    for c in list(other.contacts):
        if c.email and c.email.lower() in existing:
            continue
        c.is_primary = False
        await db.execute(update(Contact).where(Contact.id == c.id).values(account_id=keep.id, is_primary=False))
    for model in (Opportunity, Task, BuyingSignal, Conversation, OutreachMessage, Reply, SequenceEnrollment):
        await db.execute(update(model).where(model.account_id == other.id).values(account_id=keep.id))
    for tbl in ("quotes", "invoices", "sales"):
        await db.execute(text(f"UPDATE {tbl} SET account_id=:k WHERE account_id=:o"), {"k": keep.id, "o": other.id})
    await db.execute(delete(Account).where(Account.id == other.id))
    await db.flush()
    await db.refresh(keep)
    await scoring.score_one(db, keep)
    await audit.record(db, "account.merged", "account", keep.id, current=current, before=before)
    return keep


async def convert(db: AsyncSession, current: CurrentUser, account: Account, data: dict) -> Opportunity:
    problems = []
    primary = next((c for c in account.contacts if c.is_primary), None)
    if not primary:
        problems.append("aucun contact identifié")
    if not account.need_summary:
        problems.append("besoin non renseigné")
    if not primary or not primary.consents or primary.consents[0].opted_out:
        problems.append("base légale non documentée")
    if problems:
        raise AppError(422, "Conversion impossible", "Avant de convertir : " + ", ".join(problems) + ".", code="conversion_blocked")
    opp = Opportunity(
        organization_id=current.org_id, owner_id=account.owner_id or current.id, account_id=account.id,
        name=data.get("name") or f"{account.expected_offer or 'Opportunité'} — {account.name}", stage="Découverte",
        amount=data.get("amount") or account.estimated_budget or 0, probability=10, due_date=data.get("due_date"),
        offer_type=account.offer_type, source=account.origin, stage_changed_at=now(),
    )
    db.add(opp)
    account.stage = "Converti"
    await db.flush()
    await audit.record(db, "account.converted", "account", account.id, current=current, after={"opportunityId": str(opp.id)})
    return opp


async def bulk(db: AsyncSession, current: CurrentUser, accounts: list[Account], action: str, value: str | None) -> dict:
    done = 0
    if action == "owner" and not current.is_manager:
        raise Forbidden("Seul le Responsable peut réattribuer des fiches.")
    for a in accounts:
        if action == "stage":
            a.stage = value
        elif action == "tag" and value:
            a.tags = sorted(set(a.tags or []) | {value})
        elif action == "untag" and value:
            a.tags = [t for t in (a.tags or []) if t != value]
        elif action == "owner":
            a.owner_id = uuid.UUID(value) if value else None
        elif action == "delete":
            await delete_account(db, current, a)
        done += 1
    if action == "rescore":
        await scoring.score_accounts(db, accounts)
    await audit.record(db, f"account.bulk_{action}", "account", None, current=current, after={"count": done, "value": value})
    return {"updated": done}


async def similar(db: AsyncSession, current: CurrentUser, account: Account, limit: int = 5) -> list[dict]:
    """Prospects les plus proches par profil (secteur, taille, budget, type d'offre) et leur issue."""
    import math

    rows = (await db.execute(select(Account).where(Account.organization_id == current.org_id, Account.id != account.id).limit(2000))).scalars()

    def vec(a):
        return (math.log1p(a.employees or 0), math.log1p((a.estimated_budget or 0) / 1e6), (a.engagement or 0) / 100, (a.need_intensity or 0) / 100)

    base = vec(account)
    scored = []
    for a in rows:
        d = math.dist(base, vec(a)) + (0 if a.sector == account.sector else 1.0) + (0 if a.offer_type == account.offer_type else 0.5)
        outcome = "gagné" if a.kind == "client" else ("perdu" if a.stage == "Perdu" else "en cours")
        scored.append((d, {"id": a.id, "name": a.name, "sector": a.sector, "employees": a.employees, "outcome": outcome,
                           "similarity": round(1 / (1 + d), 2), "scoreValue": a.score_value}))
    return [s for _, s in sorted(scored, key=lambda x: x[0])[:limit]]


async def timeline(db: AsyncSession, account: Account) -> list[dict]:
    from app.models import AuditEvent

    events = []
    for ev in (await db.execute(select(AuditEvent).where(AuditEvent.entity_id == str(account.id)).order_by(AuditEvent.at.desc()).limit(100))).scalars():
        events.append({"at": ev.at, "kind": "audit", "title": ev.action, "actor": ev.actor_label, "aiInvolved": ev.ai_involved})
    for m in (await db.execute(select(OutreachMessage).where(OutreachMessage.account_id == account.id))).scalars():
        events.append({"at": m.sent_at or m.created_at, "kind": "message", "title": f"Message {m.status} : {m.subject or ''}", "id": m.id})
    for r in (await db.execute(select(Reply).where(Reply.account_id == account.id))).scalars():
        events.append({"at": r.received_at, "kind": "reply", "title": f"Réponse : {r.corrected_label or r.label}", "id": r.id})
    for t in (await db.execute(select(Task).where(Task.account_id == account.id))).scalars():
        events.append({"at": t.due_at or t.created_at, "kind": "task", "title": t.title, "done": t.done, "id": t.id})
    for s in (await db.execute(select(BuyingSignal).where(BuyingSignal.account_id == account.id))).scalars():
        events.append({"at": s.detected_at, "kind": "signal", "title": s.title, "id": s.id})
    return sorted(events, key=lambda e: e["at"], reverse=True)


async def active_enrollments_count(db: AsyncSession, contact_id: uuid.UUID) -> int:
    return (await db.execute(select(func.count()).select_from(SequenceEnrollment).where(
        SequenceEnrollment.contact_id == contact_id, SequenceEnrollment.status == "active"))).scalar_one()


async def unsubscribe_contact(db: AsyncSession, contact: Contact, reason: str, actor_label: str = "système", org_id=None) -> None:
    """Désinscription : effet immédiat, retrait de toutes les séquences, trace dans le journal."""
    if contact.unsubscribed:
        return
    contact.unsubscribed = True
    contact.unsubscribed_at = now()
    for c in contact.consents:
        if not c.opted_out:
            c.opted_out, c.opted_out_at = True, now()
    await db.execute(update(SequenceEnrollment).where(SequenceEnrollment.contact_id == contact.id, SequenceEnrollment.status.in_(("active", "paused")))
                     .values(status="stopped", stop_reason="désinscription", next_run_at=None))
    account = await db.get(Account, contact.account_id)
    org = org_id or (account.organization_id if account else None)
    if contact.email and org:
        await suppress(db, org, contact.email, "opposition")
    await audit.record(db, "contact.unsubscribed", "contact", contact.id, actor_label=actor_label, org_id=org, detail=reason)

