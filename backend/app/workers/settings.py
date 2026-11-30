"""Configuration du worker arq (tâches de fond et planification locale)."""

import asyncio
import logging

from arq import cron
from arq.connections import RedisSettings
from arq.worker import Worker, func

from app.core.config import settings
from app.workers.tasks import TASKS

log = logging.getLogger("pilotix.worker")


async def _tick(ctx):
    return await TASKS["cron_tick"](ctx)


class WorkerSettings:
    functions = [func(f, name=name, timeout=1800) for name, f in TASKS.items()]
    cron_jobs = [cron(_tick, minute=set(range(0, 60, 5)), run_at_startup=True)]
    redis_settings = RedisSettings.from_dsn(settings.redis_url)
    max_jobs = 2  # mémoire limitée sur l'hébergement gratuit
    job_timeout = 1800
    keep_result = 3600
    poll_delay = settings.worker_poll_seconds


async def run_worker_in_background() -> None:
    """Hébergement gratuit : le worker tourne dans le processus de l'API (pas de worker séparé gratuit)."""
    while True:
        try:
            worker = Worker(functions=WorkerSettings.functions, cron_jobs=WorkerSettings.cron_jobs,
                            redis_settings=WorkerSettings.redis_settings, max_jobs=WorkerSettings.max_jobs,
                            job_timeout=WorkerSettings.job_timeout, keep_result=WorkerSettings.keep_result,
                            poll_delay=WorkerSettings.poll_delay, handle_signals=False)
            await worker.async_run()
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("worker_crashed_restarting")
            await asyncio.sleep(10)
