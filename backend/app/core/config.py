"""Configuration lue uniquement dans les variables d'environnement (voir .env.example)."""

from functools import lru_cache
from typing import Literal
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    env: Literal["development", "test", "production"] = "development"
    app_name: str = "Pilotix API"
    log_level: str = "INFO"

    # Base de données et Redis
    database_url: str = "postgresql+asyncpg://pilotix:pilotix@localhost:5432/pilotix"
    redis_url: str = "redis://localhost:6379/0"  # Upstash : rediss://default:<mot de passe>@<hôte>.upstash.io:6379
    # Intervalle d'interrogation de la file arq : 0,5 s en local ; 10 s sur Upstash gratuit (quota de commandes mensuel).
    worker_poll_seconds: float = 0.5

    # Sécurité
    jwt_secret: str = Field(default="change-me-in-production-please-32-bytes-min", min_length=32)
    access_token_minutes: int = 15
    refresh_token_days: int = 14
    invitation_hours: int = 72
    password_reset_minutes: int = 60
    cookie_secure: bool = False
    frontend_origin: str = "http://localhost:3000"
    public_api_url: str = "http://localhost:8000"
    cron_secret: str = "change-me-cron-secret"
    login_max_attempts: int = 5
    login_window_seconds: int = 900

    # Tâches de fond
    run_worker_in_process: bool = False
    tasks_eager: bool = False  # exécute les tâches immédiatement (tests, dépannage)

    # IA
    gemini_api_key: str | None = None
    gemini_model_generation: str = "gemini-2.5-flash"
    gemini_model_fast: str = "gemini-2.5-flash-lite"
    gemini_embedding_model: str = "gemini-embedding-001"
    embedding_dim: int = 768
    fallback_llm_base_url: str | None = None  # ex. https://api.groq.com/openai/v1
    fallback_llm_api_key: str | None = None
    fallback_llm_model: str | None = None  # ex. llama-3.3-70b-versatile
    llm_daily_quota_per_user: int = 200
    llm_timeout_seconds: int = 30
    pseudonymize_llm_inputs: bool = True
    model_dir: str = "./models"

    # E-mail
    email_provider: Literal["brevo", "smtp", "console"] = "console"
    brevo_api_key: str | None = None
    brevo_webhook_secret: str = "change-me-webhook-secret"
    email_from: str = "prospection@pilotix.example"
    email_from_name: str = "Pilotix"
    email_reply_domain: str | None = None  # ex. reply.domaine.mg
    email_daily_cap: int = 200
    email_transactional_reserve: int = 100
    smtp_host: str = "localhost"
    smtp_port: int = 1025
    demo_mode: bool = True
    demo_email_allowlist: str = ""

    # Fichiers
    cloudinary_url: str | None = None
    local_storage_dir: str = "./storage"

    sentry_dsn: str | None = None

    @field_validator("cloudinary_url", "gemini_api_key", "brevo_api_key", "fallback_llm_base_url", "fallback_llm_api_key",
                     "fallback_llm_model", "email_reply_domain", "sentry_dsn", mode="before")
    @classmethod
    def _empty_if_comment(cls, v):
        """« CLOUDINARY_URL=   # commentaire » : Docker Compose transmet le commentaire comme valeur ; on l'ignore."""
        if isinstance(v, str):
            v = v.strip()
            if not v or v.startswith("#"):
                return None
        return v

    @field_validator("database_url")
    @classmethod
    def _normalize_database_url(cls, v: str) -> str:
        """Accepte l'URL telle que fournie par Neon (postgres:// ou postgresql://, ?sslmode=require&channel_binding=require)
        et la convertit pour le pilote asyncpg (postgresql+asyncpg://…?ssl=require)."""
        v = v.strip()
        for prefix in ("postgres://", "postgresql://"):
            if v.startswith(prefix):
                v = "postgresql+asyncpg://" + v[len(prefix):]
        parts = urlsplit(v)
        params = dict(parse_qsl(parts.query))
        mode = params.pop("sslmode", None)
        params.pop("channel_binding", None)  # non géré par asyncpg (TLS reste exigé par ssl=require)
        if mode and "ssl" not in params:
            params["ssl"] = "require" if mode in ("require", "verify-ca", "verify-full", "prefer") else mode
        if _is_pooler(parts.hostname):
            params.setdefault("prepared_statement_cache_size", "0")  # paramètre SQLAlchemy (cache côté dialecte)
        return urlunsplit(parts._replace(query=urlencode(params)))

    @property
    def db_connect_args(self) -> dict:
        """Pooler Neon (PgBouncer en mode transaction) : pas de requêtes préparées en cache, sinon erreurs aléatoires."""
        return {"statement_cache_size": 0} if _is_pooler(urlsplit(self.database_url).hostname) else {}

    @property
    def is_production(self) -> bool:
        return self.env == "production"

    @property
    def demo_allowlist(self) -> set[str]:
        return {e.strip().lower() for e in self.demo_email_allowlist.split(",") if e.strip()}


def _is_pooler(host: str | None) -> bool:
    return bool(host) and ("-pooler" in host or "pgbouncer" in host)


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
