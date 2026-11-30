"""Journal d'audit en ajout seul, chaîné par hash (chaque ligne contient l'empreinte de la précédente)."""

import hashlib
import json
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import CurrentUser
from app.models import AuditEvent

GENESIS = "0" * 64
CACHE_ENTITIES = {"sale", "invoice", "opportunity", "quote", "account", "message", "reply"}
_LOCK_KEY = 7_240_001  # verrou consultatif PostgreSQL dédié au chaînage


def _jsonable(data: dict | None) -> dict | None:
    if data is None:
        return None
    return json.loads(json.dumps(data, default=str))


def compute_hash(prev_hash: str, payload: dict) -> str:
    raw = prev_hash + json.dumps(payload, sort_keys=True, default=str, ensure_ascii=False)
    return hashlib.sha256(raw.encode()).hexdigest()


async def record(
    db: AsyncSession,
    action: str,
    entity: str,
    entity_id: Any = None,
    *,
    current: CurrentUser | None = None,
    actor_label: str | None = None,
    org_id: uuid.UUID | None = None,
    detail: str | None = None,
    before: dict | None = None,
    after: dict | None = None,
    ai_meta: dict | None = None,
    ip: str | None = None,
) -> AuditEvent:
    await db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": _LOCK_KEY})
    prev = (await db.execute(select(AuditEvent.hash).order_by(AuditEvent.seq.desc()).limit(1))).scalar_one_or_none()
    prev_hash = prev or GENESIS
    at = datetime.now(UTC)
    payload = {
        "at": at.isoformat(),
        "actor_id": str(current.id) if current else None,
        "action": action,
        "entity": entity,
        "entity_id": str(entity_id) if entity_id is not None else None,
        "detail": detail,
        "before": _jsonable(before),
        "after": _jsonable(after),
        "ai_meta": _jsonable(ai_meta),
    }
    event = AuditEvent(
        id=uuid.uuid4(),
        organization_id=org_id or (current.org_id if current else None),
        at=at,
        actor_id=current.id if current else None,
        actor_label=actor_label or (current.label if current else "système"),
        action=action,
        entity=entity,
        entity_id=payload["entity_id"],
        detail=detail,
        before=payload["before"],
        after=payload["after"],
        ai_involved=ai_meta is not None,
        ai_meta=payload["ai_meta"],
        ip=ip or (current.ip if current else None),
        prev_hash=prev_hash,
        hash=compute_hash(prev_hash, payload),
    )
    db.add(event)
    await db.flush()
    if entity in CACHE_ENTITIES and event.organization_id:
        try:
            from app.core.redis import cache_delete_prefix

            await cache_delete_prefix(f"dash:{event.organization_id}")
        except Exception:
            pass
    return event


async def verify_chain(db: AsyncSession) -> dict:
    """Recalcule toute la chaîne ; renvoie la première ligne altérée s'il y en a une."""
    prev_hash = GENESIS
    count = 0
    rows = (await db.execute(select(AuditEvent).order_by(AuditEvent.seq))).scalars()
    for ev in rows:
        payload = {
            "at": ev.at.isoformat(),
            "actor_id": str(ev.actor_id) if ev.actor_id else None,
            "action": ev.action,
            "entity": ev.entity,
            "entity_id": ev.entity_id,
            "detail": ev.detail,
            "before": ev.before,
            "after": ev.after,
            "ai_meta": ev.ai_meta,
        }
        if ev.prev_hash != prev_hash or compute_hash(prev_hash, payload) != ev.hash:
            return {"valid": False, "checked": count, "brokenAt": ev.seq}
        prev_hash = ev.hash
        count += 1
    return {"valid": True, "checked": count, "brokenAt": None}
