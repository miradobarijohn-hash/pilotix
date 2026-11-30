import os

os.environ.update({
    "ENV": "test",
    "DATABASE_URL": os.environ.get("TEST_DATABASE_URL", "postgresql+asyncpg://pilotix:pilotix@localhost:5432/pilotix_test"),
    "REDIS_URL": os.environ.get("TEST_REDIS_URL", "redis://localhost:6379/1"),
    "TASKS_EAGER": "true",
    "EMAIL_PROVIDER": "console",
    "GEMINI_API_KEY": "",
    "FALLBACK_LLM_BASE_URL": "",
    "LOCAL_STORAGE_DIR": "/tmp/pilotix-test-storage",
    "MODEL_DIR": "/tmp/pilotix-test-models",
    "JWT_SECRET": "test-secret-test-secret-test-secret-123",
    "BREVO_WEBHOOK_SECRET": "test-webhook-secret",
    "CRON_SECRET": "test-cron-secret",
    "DEMO_MODE": "true",
    "EMAIL_REPLY_DOMAIN": "",
    "CLOUDINARY_URL": "",
})

import pytest  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.core.redis import get_redis  # noqa: E402
from app.db.base import Base  # noqa: E402
from app.db.session import SessionLocal, engine  # noqa: E402
from app.integrations import email as email_mod  # noqa: E402
from app.main import app  # noqa: E402

PASSWORD = "Pilotix-Test-2026!"


@pytest.fixture(scope="session", autouse=True)
async def schema():
    async with engine.begin() as conn:
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    yield
    await engine.dispose()


@pytest.fixture(autouse=True)
async def clean():
    tables = ", ".join(f'"{t.name}"' for t in Base.metadata.sorted_tables)
    async with engine.begin() as conn:
        await conn.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
    await get_redis().flushdb()
    email_mod.outbox.clear()
    yield


@pytest.fixture
async def client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c


@pytest.fixture
async def db():
    async with SessionLocal() as session:
        yield session
        await session.commit()


async def make_user(role: str, email: str, name: str | None = None):
    async with SessionLocal() as db:
        from sqlalchemy import select

        from app.core.security import hash_password
        from app.models import Organization, User

        org = (await db.execute(select(Organization).limit(1))).scalar_one_or_none()
        if org is None:
            org = Organization(name="NexaTech Solutions", currency="MGA", tax_rate=20, settings={})
            db.add(org)
            await db.flush()
        user = User(organization_id=org.id, email=email, full_name=name or email.split("@")[0], role=role,
                    status="active", password_hash=hash_password(PASSWORD))
        db.add(user)
        await db.commit()
        return user


async def login(client: AsyncClient, email: str) -> dict:
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['accessToken']}"}


@pytest.fixture
async def manager(client):
    user = await make_user("responsable", "responsable@pilotix.example", "Rova Responsable")
    return user, await login(client, user.email)


@pytest.fixture
async def rep(client, manager):
    user = await make_user("commercial", "miora@pilotix.example", "Miora Randria")
    return user, await login(client, user.email)


@pytest.fixture
async def rep2(client, manager):
    user = await make_user("commercial", "tiana@pilotix.example", "Tiana Rakoto")
    return user, await login(client, user.email)


@pytest.fixture
async def evaluator(client, manager):
    user = await make_user("evaluateur", "jury@pilotix.example", "Jury Master")
    return user, await login(client, user.email)
