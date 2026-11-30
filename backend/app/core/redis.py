"""Client Redis partagé : cache, limitation de débit, verrous, quotas, notifications."""

import json
import time
from contextlib import asynccontextmanager
from typing import Any

import redis.asyncio as aioredis

from app.core.config import settings
from app.core.errors import AppError

_client: aioredis.Redis | None = None


def get_redis() -> aioredis.Redis:
    global _client
    if _client is None:
        _client = aioredis.from_url(settings.redis_url, decode_responses=True)
    return _client


async def close_redis() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


async def cache_get(key: str) -> Any | None:
    raw = await get_redis().get(f"cache:{key}")
    return json.loads(raw) if raw else None


async def cache_set(key: str, value: Any, ttl: int) -> None:
    await get_redis().set(f"cache:{key}", json.dumps(value, default=str), ex=ttl)


async def cache_delete_prefix(prefix: str) -> None:
    r = get_redis()
    async for key in r.scan_iter(f"cache:{prefix}*"):
        await r.delete(key)


async def hit(key: str, limit: int, window: int) -> int:
    """Compteur à fenêtre fixe. Lève 429 si la limite est dépassée."""
    r = get_redis()
    bucket = f"rl:{key}:{int(time.time() // window)}"
    count = await r.incr(bucket)
    if count == 1:
        await r.expire(bucket, window)
    if count > limit:
        raise AppError(429, "Trop de requêtes", "Trop de tentatives. Réessayez dans quelques minutes.", code="rate_limited")
    return count


async def daily_counter(name: str, increment: int = 0) -> int:
    key = f"quota:{name}:{time.strftime('%Y-%m-%d')}"
    r = get_redis()
    if increment:
        value = await r.incrby(key, increment)
        await r.expire(key, 2 * 86400)
        return value
    return int(await r.get(key) or 0)


@asynccontextmanager
async def lock(name: str, ttl: int = 300):
    """Verrou simple : empêche une tâche planifiée de tourner deux fois en même temps."""
    r = get_redis()
    acquired = await r.set(f"lock:{name}", "1", nx=True, ex=ttl)
    try:
        yield bool(acquired)
    finally:
        if acquired:
            await r.delete(f"lock:{name}")


async def publish(channel: str, message: dict) -> None:
    await get_redis().publish(channel, json.dumps(message, default=str))
