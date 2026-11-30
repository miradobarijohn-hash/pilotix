"""Accès aux données avec filtrage automatique par organisation et par propriétaire.

Un Commercial ne voit que ses ressources et celles non attribuées ; le Responsable et l'Évaluateur
voient tout (l'Évaluateur en lecture seule et pseudonymisé). Le filtre est appliqué ici, une fois
pour toutes, et non dans chaque route.
"""

import uuid
from typing import Any, TypeVar

from sqlalchemy import Select, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import CurrentUser, Page
from app.core.errors import Conflict, NotFound

M = TypeVar("M")


def scoped(stmt: Select, model: Any, current: CurrentUser, include_unassigned: bool = True) -> Select:
    if hasattr(model, "organization_id"):
        stmt = stmt.where(model.organization_id == current.org_id)
    if current.role == "commercial" and hasattr(model, "owner_id"):
        cond = model.owner_id == current.id
        stmt = stmt.where(or_(cond, model.owner_id.is_(None)) if include_unassigned else cond)
    return stmt


async def get_scoped(db: AsyncSession, model: type[M], obj_id: uuid.UUID, current: CurrentUser, what: str = "Ressource") -> M:
    """Renvoie 404 (et non 403) pour une ressource hors périmètre : on ne révèle pas son existence."""
    stmt = scoped(select(model).where(model.id == obj_id), model, current)
    obj = (await db.execute(stmt)).scalar_one_or_none()
    if obj is None:
        raise NotFound(what)
    return obj


async def paginate(db: AsyncSession, stmt: Select, page: Page) -> tuple[list, int]:
    total = (await db.execute(select(func.count()).select_from(stmt.order_by(None).subquery()))).scalar_one()
    rows = (await db.execute(stmt.limit(page.page_size).offset(page.offset))).scalars().unique().all()
    return list(rows), total


def apply_sort(stmt: Select, model: Any, sort: str | None, allowed: dict[str, Any], default: Any) -> Select:
    if not sort:
        return stmt.order_by(default)
    desc = sort.startswith("-")
    column = allowed.get(sort.lstrip("-"))
    if column is None:
        return stmt.order_by(default)
    return stmt.order_by(column.desc().nulls_last() if desc else column.asc().nulls_last())


def check_version(obj: Any, version: int | None) -> None:
    if version is not None and getattr(obj, "version", None) is not None and obj.version != version:
        raise Conflict("Cette fiche a été modifiée par quelqu'un d'autre. Rechargez la page avant de réessayer.", "stale_version")


def bump(obj: Any) -> None:
    if hasattr(obj, "version"):
        obj.version = (obj.version or 1) + 1


def apply_patch(obj: Any, data: dict, exclude: set[str] = frozenset()) -> dict:
    """Applique un dict de modifications, renvoie l'état avant pour l'audit."""
    before = {}
    for key, value in data.items():
        if key in exclude or key == "version":
            continue
        old = getattr(obj, key, None)
        if old != value:
            before[key] = old
            setattr(obj, key, value)
    return before
