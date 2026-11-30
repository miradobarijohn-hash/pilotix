"""Mise en file des tâches de fond (arq), ou exécution immédiate en mode TASKS_EAGER (tests)."""

import logging
import uuid

from app.core.config import settings
from app.db.session import SessionLocal, after_commit

log = logging.getLogger("pilotix.jobs")
_pool = None


async def _arq_pool():
    global _pool
    if _pool is None:
        from arq import create_pool
        from arq.connections import RedisSettings

        _pool = await create_pool(RedisSettings.from_dsn(settings.redis_url))
    return _pool


async def _dispatch(name: str, kwargs: dict) -> None:
    if settings.tasks_eager:
        from app.workers.tasks import TASKS

        try:
            await TASKS[name]({}, **kwargs)
        except Exception:
            log.exception("eager_task_failed", extra={"task": name})
            if settings.env == "test":
                raise
        return
    pool = await _arq_pool()
    await pool.enqueue_job(name, **kwargs)


async def enqueue(name: str, track: tuple | None = None, **kwargs) -> dict:
    """track=(kind, current) crée une ligne Job visible par l'utilisateur pour suivre la progression."""
    job_info: dict = {"queued": True, "task": name}
    if track:
        from app.models import Job

        kind, current = track
        async with SessionLocal() as db:
            job = Job(id=uuid.uuid4(), organization_id=current.org_id, kind=kind, user_id=current.id,
                      params={k: v for k, v in kwargs.items() if k != "content"})
            db.add(job)
            await db.commit()
        kwargs["job_id"] = str(job.id)
        job_info = {"id": str(job.id), "kind": kind, "status": "queued", "progress": 0, "total": 0}

    hooks = after_commit.get()
    if hooks is not None:
        hooks.append(lambda: _dispatch(name, kwargs))
    else:
        await _dispatch(name, kwargs)
    return job_info
