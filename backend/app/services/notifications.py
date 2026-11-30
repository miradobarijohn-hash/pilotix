import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.redis import publish
from app.models import Notification, User


async def notify(db: AsyncSession, user_id: uuid.UUID | None, kind: str, title: str, link: str | None = None) -> None:
    if user_id is None:
        return
    n = Notification(user_id=user_id, kind=kind, title=title, link=link)
    db.add(n)
    await db.flush()
    try:
        await publish(f"notif:{user_id}", {"id": str(n.id), "kind": kind, "title": title, "link": link})
    except Exception:  # Redis indisponible : la notification reste en base
        pass


async def notify_managers(db: AsyncSession, org_id: uuid.UUID, kind: str, title: str, link: str | None = None) -> None:
    ids = (await db.execute(
        select(User.id).where(User.organization_id == org_id, User.role == "responsable", User.status == "active")
    )).scalars().all()
    for uid in ids:
        await notify(db, uid, kind, title, link)
