"""Tâches de fond (arq). Chaque tâche ouvre sa propre session, est idempotente et met à jour
sa ligne Job quand elle est suivie par l'utilisateur."""

import logging
import uuid
from collections.abc import Awaitable, Callable

from app.db.session import SessionLocal
from app.models import Job

log = logging.getLogger("pilotix.worker")
TASKS: dict[str, Callable[..., Awaitable]] = {}


def task(fn):
    TASKS[fn.__name__] = fn
    return fn


async def _fail(job_id: str | None, exc: Exception) -> None:
    if not job_id:
        return
    async with SessionLocal() as db:
        job = await db.get(Job, uuid.UUID(job_id))
        if job:
            job.status, job.error = "failed", str(exc)[:500]
            await db.commit()


def tracked(fn):
    async def wrapper(ctx, **kwargs):
        try:
            return await fn(ctx, **kwargs)
        except Exception as exc:
            log.exception("task_failed", extra={"task": fn.__name__})
            await _fail(kwargs.get("job_id"), exc)
            raise

    wrapper.__name__ = fn.__name__
    return task(wrapper)


@tracked
async def rescore_org(ctx, org_id: str, job_id: str | None = None):
    from app.services import scoring

    async with SessionLocal() as db:
        count = await scoring.rescore_all(db, uuid.UUID(org_id))
        if job_id:
            job = await db.get(Job, uuid.UUID(job_id))
            job.status, job.progress, job.total, job.result = "done", count, count, {"rescored": count}
        await db.commit()
    return count


@tracked
async def import_accounts(ctx, org_id: str, user_id: str, user_role: str, content: str, mapping: dict | None, source: str,
                          basis: str, owner_id: str | None, include_errors: bool, job_id: str):
    from app.services import importer

    async with SessionLocal() as db:
        return await importer.run(db, uuid.UUID(job_id), uuid.UUID(org_id), uuid.UUID(user_id), user_role, content, mapping,
                                  source, basis, uuid.UUID(owner_id) if owner_id else None, include_errors)


@tracked
async def enrich_account(ctx, account_id: str, user_id: str | None = None):
    from app.models import Account
    from app.services import enrichment

    async with SessionLocal() as db:
        account = await db.get(Account, uuid.UUID(account_id))
        if account:
            await enrichment.enrich(db, account, uuid.UUID(user_id) if user_id else None)
            await db.commit()


@tracked
async def sync_product_knowledge(ctx, product_id: str):
    from app.services import knowledge

    async with SessionLocal() as db:
        await knowledge.sync_product(db, uuid.UUID(product_id))
        await db.commit()


@tracked
async def index_document(ctx, doc_id: str):
    from app.models import KnowledgeDoc
    from app.services import knowledge

    async with SessionLocal() as db:
        doc = await db.get(KnowledgeDoc, uuid.UUID(doc_id))
        if doc:
            try:
                await knowledge.index_doc(db, doc)
            except Exception:
                doc.index_status = "failed"
                await db.commit()
                raise
            await db.commit()


@tracked
async def generate_batch(ctx, user_id: str, account_ids: list[str], channel: str, tone: str, language: str, length: str,
                         offer_text: str | None, job_id: str):
    from app.core.deps import CurrentUser
    from app.models import Account, User
    from app.services import outreach

    async with SessionLocal() as db:
        user = await db.get(User, uuid.UUID(user_id))
        current = CurrentUser(user=user)
        job = await db.get(Job, uuid.UUID(job_id))
        job.status, job.total = "running", len(account_ids)
        await db.commit()
        created, skipped, failed = [], [], []
        uid, jid = user.id, job.id
        for i, aid in enumerate(account_ids, start=1):
            try:
                account = await db.get(Account, uuid.UUID(aid))
                if not account or account.organization_id != user.organization_id or (user.role == "commercial" and account.owner_id not in (user.id, None)):
                    skipped.append(aid)
                    job.progress = i
                    await db.commit()
                    continue
                contact = next((c for c in account.contacts if c.is_primary), account.contacts[0] if account.contacts else None)
                msgs = await outreach.generate(db, current, account, contact, channel=channel, tone=tone, language=language, length=length,
                                               variants=["A"], offer_doc_ids=None, offer_text=offer_text, signal_id=None)
                for m in msgs:
                    m.status = "à valider"
                created += [str(m.id) for m in msgs]
                job.progress = i
                await db.commit()
            except Exception as exc:  # un compte en échec ne doit pas faire échouer tout le lot
                log.exception("generate_batch_account_failed", extra={"account": aid, "language": language})
                await db.rollback()
                user = await db.get(User, uid)
                current = CurrentUser(user=user)
                job = await db.get(Job, jid)
                failed.append({"accountId": aid, "error": f"{type(exc).__name__}: {str(exc)[:160]}"})
                job.progress = i
                await db.commit()
        if account_ids and not created and failed:
            job.status, job.error = "failed", f"Aucun message généré ({len(failed)} échec(s)). Premier motif : {failed[0]['error']}"
            job.result = {"created": 0, "messageIds": [], "skipped": skipped, "failed": failed}
            await db.commit()
            return job.result
        job.status, job.result = "done", {"created": len(created), "messageIds": created, "skipped": skipped, "failed": failed}
        await db.commit()
        return job.result



@task
async def dispatch_sequences(ctx):
    from app.core.redis import lock
    from app.services import sequences

    async with lock("dispatch_sequences", ttl=600) as acquired:
        if not acquired:
            return {"skipped": "déjà en cours"}
        async with SessionLocal() as db:
            result = await sequences.dispatch(db)
            await db.commit()
            return result


@tracked
async def train_models(ctx, activate_best: bool = False, job_id: str | None = None):
    import asyncio

    from app.ai import training
    from app.services import lab

    trained = await asyncio.to_thread(training.train_all)
    async with SessionLocal() as db:
        best = max(trained, key=lambda t: t.metrics["auc"])
        registered = [await lab.register(db, t, activate=activate_best and t is best) for t in trained]
        result = {"models": [{"name": m.name, "auc": m.metrics["auc"], "active": m.is_active} for m in registered]}
        if job_id:
            job = await db.get(Job, uuid.UUID(job_id))
            job.status, job.progress, job.total, job.result = "done", len(trained), len(trained), result
        await db.commit()
        return result


@tracked
async def watch_signals(ctx, org_id: str, job_id: str | None = None):
    from app.services import signals

    async with SessionLocal() as db:
        result = await signals.watch(db, uuid.UUID(org_id))
        if job_id:
            job = await db.get(Job, uuid.UUID(job_id))
            job.status, job.result = "done", result
        await db.commit()
        return result


@tracked
async def retention_purge(ctx, org_id: str, job_id: str | None = None):
    from app.services import compliance

    async with SessionLocal() as db:
        result = await compliance.purge(db, uuid.UUID(org_id))
        if job_id:
            job = await db.get(Job, uuid.UUID(job_id))
            job.status, job.result = "done", result
        await db.commit()
        return result


async def _orgs():
    from sqlalchemy import select

    from app.models import Organization

    async with SessionLocal() as db:
        return [o for (o,) in (await db.execute(select(Organization.id))).all()]


@task
async def daily_maintenance(ctx):
    """Devis expirés, factures en retard, opportunités dormantes, demandes de droits proches du délai."""
    from datetime import date, timedelta

    from sqlalchemy import select

    from app.models import DsrRequest, Opportunity
    from app.services import documents, notifications

    async with SessionLocal() as db:
        expired = await documents.expire_quotes(db)
        overdue = await documents.flag_overdue(db)
        stale_limit = date.today() - timedelta(days=14)
        stale = (await db.execute(select(Opportunity).where(Opportunity.stage.in_(("Découverte", "Qualification", "Proposition", "Négociation")),
                                                            Opportunity.updated_at < stale_limit))).scalars().all()
        for o in stale:
            await notifications.notify(db, o.owner_id, "opportunity_stale", f"« {o.name} » n'a pas évolué depuis 14 jours", f"/pipeline/{o.id}")
        dsr = (await db.execute(select(DsrRequest).where(DsrRequest.status == "ouverte", DsrRequest.due_at <= date.today() + timedelta(days=5)))).scalars().all()
        for r in dsr:
            await notifications.notify_managers(db, r.organization_id, "dsr_due", f"Demande de droits ({r.type}) à traiter avant le {r.due_at:%d/%m/%Y}", "/conformite")
        await db.commit()
        return {"expiredQuotes": expired, "overdueInvoices": overdue, "staleOpportunities": len(stale), "dsrReminders": len(dsr)}


@task
async def nightly_rescore(ctx):
    from app.services import scoring

    total = 0
    for org_id in await _orgs():
        async with SessionLocal() as db:
            total += await scoring.rescore_all(db, org_id)
    return {"rescored": total}


@task
async def watch_all_signals(ctx):
    from app.services import signals

    out = {}
    for org_id in await _orgs():
        async with SessionLocal() as db:
            out[str(org_id)] = await signals.watch(db, org_id)
            await db.commit()
    return out


@task
async def drift_check(ctx):
    from app.services import lab

    async with SessionLocal() as db:
        result = await lab.drift_check(db)
        if result and result["alert"]:
            from sqlalchemy import select

            from app.models import Organization
            from app.services import notifications

            for (org_id,) in (await db.execute(select(Organization.id))).all():
                await notifications.notify_managers(db, org_id, "drift", "Dérive détectée sur le modèle de scoring", "/labo/modeles")
        await db.commit()
        return result


@task
async def weekly_retention(ctx):
    from app.services import compliance

    out = {}
    for org_id in await _orgs():
        async with SessionLocal() as db:
            out[str(org_id)] = await compliance.purge(db, org_id)
            await db.commit()
    return out


@task
async def daily_digest(ctx):
    """Récapitulatif du matin par e-mail, pour les utilisateurs qui l'ont activé."""
    from datetime import UTC, datetime, timedelta

    from sqlalchemy import select

    from app.core.deps import CurrentUser
    from app.models import Task, User
    from app.services import analytics
    from app.services.mailer import send_template

    sent = 0
    async with SessionLocal() as db:
        users = (await db.execute(select(User).where(User.status == "active"))).scalars().all()
        for u in users:
            if not (u.notification_prefs or {}).get("dailyDigest"):
                continue
            start = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
            tasks = (await db.execute(select(Task).where(Task.owner_id == u.id, Task.done.is_(False), Task.due_at < start + timedelta(days=1))
                                      .order_by(Task.due_at).limit(15))).scalars().all()
            alerts = await analytics.alerts(db, CurrentUser(user=u))
            if not tasks and not alerts:
                continue
            await send_template(u.email, "Votre journée sur Pilotix", "daily_digest.html", name=u.full_name,
                                tasks=[t.title for t in tasks], alerts=[a["title"] for a in alerts])
            sent += 1
        await db.commit()
    return {"sent": sent}


@task
async def cron_tick(ctx):
    from app.services import cron

    async with SessionLocal() as db:
        return await cron.tick(db)


@tracked
async def seed_demo(ctx, org_id: str, reset: bool = True, with_model: bool = False, job_id: str | None = None):
    import os
    import secrets

    from scripts.seed_demo import seed

    async with SessionLocal() as db:
        result = await seed(db, os.environ.get("DEMO_PASSWORD") or secrets.token_urlsafe(12), reset=reset, with_model=with_model)
    if job_id:
        async with SessionLocal() as db:
            job = await db.get(Job, uuid.UUID(job_id))
            if job:
                job.status, job.result = "done", result
                await db.commit()
    return result
