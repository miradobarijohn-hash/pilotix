"""Conversion des URL de base de données fournies par Neon pour le pilote asyncpg."""

from app.core.config import Settings


def test_neon_pooled_url_is_converted():
    s = Settings(database_url="postgresql://u:p@ep-x-123-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require")
    assert s.database_url.startswith("postgresql+asyncpg://u:p@ep-x-123-pooler")
    assert "ssl=require" in s.database_url and "sslmode" not in s.database_url and "channel_binding" not in s.database_url
    assert "prepared_statement_cache_size=0" in s.database_url
    assert s.db_connect_args == {"statement_cache_size": 0}


def test_direct_and_local_urls():
    direct = Settings(database_url="postgres://u:p@ep-x.eu-central-1.aws.neon.tech/neondb?sslmode=require")
    assert direct.database_url == "postgresql+asyncpg://u:p@ep-x.eu-central-1.aws.neon.tech/neondb?ssl=require"
    assert direct.db_connect_args == {}
    local = Settings(database_url="postgresql+asyncpg://pilotix:pilotix@localhost:5432/pilotix")
    assert local.database_url == "postgresql+asyncpg://pilotix:pilotix@localhost:5432/pilotix"
