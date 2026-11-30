from collections.abc import AsyncIterator, Awaitable, Callable
from contextvars import ContextVar

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import settings

engine = create_async_engine(
    settings.database_url,
    pool_pre_ping=True,
    connect_args=settings.db_connect_args,
    # Neon et l'offre gratuite limitent les connexions : petit pool en production, pas de pool en test.
    **({"poolclass": NullPool} if settings.env == "test" else {"pool_size": 5, "max_overflow": 5}),
)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)

# Actions à lancer seulement après la validation de la transaction de la requête
# (mise en file des tâches de fond : le worker doit voir les données déjà enregistrées).
after_commit: ContextVar[list[Callable[[], Awaitable[None]]] | None] = ContextVar("after_commit", default=None)


async def get_db() -> AsyncIterator[AsyncSession]:
    hooks: list = []
    token = after_commit.set(hooks)
    try:
        async with SessionLocal() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise
        for hook in hooks:
            await hook()
    finally:
        after_commit.reset(token)
