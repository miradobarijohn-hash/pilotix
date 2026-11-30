"""Tâches planifiées. Sur l'hébergement gratuit, le serveur s'endort : un workflow GitHub Actions appelle
POST /api/v1/internal/cron/tick toutes les 15 minutes ; en local, le worker arq appelle la même
fonction toutes les 5 minutes. Chaque tâche est idempotente et protégée par un verrou Redis."""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.redis import lock
from app.models import CronRun

TZ = ZoneInfo("Indian/Antananarivo")
# nom : (intervalle minimal, heure locale à partir de laquelle la tâche peut tourner)
SCHEDULE: dict[str, tuple[timedelta, int | None]] = {
    "dispatch_sequences": (timedelta(minutes=14), None),
    "daily_maintenance": (timedelta(hours=20), 0),
    "nightly_rescore": (timedelta(hours=20), 2),
    "watch_all_signals": (timedelta(hours=20), 6),
    "daily_digest": (timedelta(hours=20), 7),
    "drift_check": (timedelta(days=6, hours=20), 3),
    "weekly_retention": (timedelta(days=6, hours=20), 4),
}


async def due_jobs(db: AsyncSession, now: datetime | None = None) -> list[str]:
    now = now or datetime.now(UTC)
    local_hour = now.astimezone(TZ).hour
    runs = {r.name: r for r in (await db.execute(select(CronRun))).scalars()}
    due = []
    for name, (interval, hour) in SCHEDULE.items():
        last = runs.get(name)
        if hour is not None and local_hour < hour:
            continue
        if last is None or now - last.last_run_at >= interval:
            due.append(name)
    return due


async def mark(db: AsyncSession, name: str, status: str, detail: str | None = None) -> None:
    run = await db.get(CronRun, name)
    if run is None:
        db.add(CronRun(name=name, last_run_at=datetime.now(UTC), last_status=status, detail=detail))
    else:
        run.last_run_at, run.last_status, run.detail = datetime.now(UTC), status, detail


async def tick(db: AsyncSession) -> dict:
    from app.services.workers_bridge import enqueue

    async with lock("cron_tick", ttl=120) as acquired:
        if not acquired:
            return {"skipped": True}
        due = await due_jobs(db)
        for name in due:
            await mark(db, name, "queued")
        await db.commit()
        for name in due:
            await enqueue(name)
        return {"queued": due}
