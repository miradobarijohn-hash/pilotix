"""Passerelle unique vers les modèles de langage.

Règles appliquées à chaque appel : consigne versionnée, sortie validée par schéma Pydantic, délai
maximal, nouvelle tentative avec attente croissante, bascule vers le fournisseur de secours, cache
pour les tâches déterministes, quota par utilisateur, journalisation dans llm_calls.
Si aucun fournisseur ne répond, LlmUnavailable est levée : chaque module a sa solution de repli.
"""

import asyncio
import hashlib
import json
import logging
import math
import random
import re
import time
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, TypeVar

from pydantic import BaseModel, ValidationError

from app.core.config import settings
from app.core.errors import AppError
from app.core.redis import cache_get, cache_set, daily_counter
from app.db.session import SessionLocal
from app.integrations.llm_providers import ProviderError, providers
from app.models import LlmCall

log = logging.getLogger("pilotix.ai")
T = TypeVar("T", bound=BaseModel)

# Estimation indicative si l'offre devenait payante (USD par million de jetons).
PRICE_PER_M = {"in": 0.30, "out": 2.50}


class LlmUnavailable(Exception):
    pass


@dataclass
class LlmResult:
    text: str
    data: Any = None
    provider: str = ""
    model: str = ""
    status: str = "ok"
    prompt_version: str | None = None
    sources: list[dict] = field(default_factory=list)

    @property
    def meta(self) -> dict:
        return {"provider": self.provider, "model": self.model, "promptVersion": self.prompt_version, "status": self.status}


def is_available() -> bool:
    return bool(providers())


async def _log_call(task: str, provider: str, model: str, prompt_version: str | None, prompt_hash: str,
                    tokens_in: int, tokens_out: int, latency_ms: int, status: str, error: str | None, user_id) -> None:
    try:
        async with SessionLocal() as db:
            db.add(LlmCall(
                id=uuid.uuid4(), at=datetime.now(UTC), user_id=user_id, task=task, provider=provider, model=model,
                prompt_version=prompt_version, prompt_hash=prompt_hash, tokens_in=tokens_in, tokens_out=tokens_out,
                latency_ms=latency_ms, status=status, error=(error or "")[:500] or None,
                cost_estimate=(tokens_in * PRICE_PER_M["in"] + tokens_out * PRICE_PER_M["out"]) / 1_000_000,
            ))
            await db.commit()
    except Exception:  # la journalisation ne doit jamais casser l'appel
        log.warning("llm_log_failed", exc_info=True)


async def _check_quota(user_id) -> None:
    if user_id is None:
        return
    used = await daily_counter(f"llm_user:{user_id}")
    if used >= settings.llm_daily_quota_per_user:
        raise AppError(429, "Quota IA atteint", "Vous avez atteint votre quota quotidien d'appels à l'IA.", code="llm_quota")
    await daily_counter(f"llm_user:{user_id}", 1)


def _extract_json(text: str) -> Any:
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(.+?)```", text, re.S)
    if fence:
        text = fence.group(1).strip()
    start = min([i for i in (text.find("{"), text.find("[")) if i >= 0], default=-1)
    if start > 0:
        text = text[start:]
    return json.loads(text)


async def complete(
    task: str,
    prompt: str,
    *,
    system: str | None = None,
    schema: type[T] | None = None,
    fast: bool = False,
    temperature: float = 0.4,
    user_id: uuid.UUID | None = None,
    prompt_version: str | None = None,
    use_cache: bool = False,
    grounding: bool = False,
    max_tokens: int = 2048,
) -> LlmResult:
    chain = providers()
    if not chain:
        raise LlmUnavailable("Aucun fournisseur de LLM configuré.")
    prompt_hash = hashlib.sha256(f"{system}|{prompt}|{schema.__name__ if schema else ''}".encode()).hexdigest()
    cache_key = f"llm:{task}:{prompt_hash}"
    if use_cache:
        cached = await cache_get(cache_key)
        if cached:
            data = schema.model_validate(cached["data"]) if schema and cached.get("data") is not None else cached.get("data")
            await _log_call(task, cached["provider"], cached["model"], prompt_version, prompt_hash, 0, 0, 0, "cached", None, user_id)
            return LlmResult(cached["text"], data, cached["provider"], cached["model"], "cached", prompt_version, cached.get("sources", []))
    await _check_quota(user_id)

    last_error = ""
    for index, provider in enumerate(chain):
        model = settings.gemini_model_fast if fast else settings.gemini_model_generation
        for attempt in range(3):
            started = time.perf_counter()
            try:
                raw = await asyncio.wait_for(
                    provider.generate(prompt, model=model, system=system, temperature=temperature,
                                      json_schema=schema, grounding=grounding, max_tokens=max_tokens),
                    timeout=settings.llm_timeout_seconds,
                )
                data = None
                if schema is not None:
                    data = schema.model_validate(_extract_json(raw.text))
                latency = int((time.perf_counter() - started) * 1000)
                status = "ok" if index == 0 else "fallback"
                await _log_call(task, raw.provider, raw.model, prompt_version, prompt_hash, raw.tokens_in, raw.tokens_out, latency, status, None, user_id)
                result = LlmResult(raw.text, data, raw.provider, raw.model, status, prompt_version, raw.sources or [])
                if use_cache:
                    await cache_set(cache_key, {"text": raw.text, "data": data.model_dump() if data is not None else None,
                                                "provider": raw.provider, "model": raw.model, "sources": raw.sources or []}, 86400)
                return result
            except (ValidationError, json.JSONDecodeError, ValueError) as exc:
                last_error = f"sortie invalide : {exc}"[:300]
                if attempt >= 1:
                    break  # une seule nouvelle tentative sur sortie invalide
            except (ProviderError, TimeoutError) as exc:
                last_error = str(exc)[:300] or "délai dépassé"
                if isinstance(exc, ProviderError) and not exc.retryable:
                    break
                await asyncio.sleep(min(8, (2 ** attempt) + random.random()))
            latency = int((time.perf_counter() - started) * 1000)
            await _log_call(task, getattr(provider, "name", "?"), model, prompt_version, prompt_hash, 0, 0, latency, "error", last_error, user_id)
    raise LlmUnavailable(last_error or "Fournisseurs indisponibles.")


async def stream(task: str, prompt: str, *, system: str | None = None, temperature: float = 0.6,
                 user_id: uuid.UUID | None = None, prompt_version: str | None = None) -> AsyncIterator[str]:
    """Flux de texte. Lève LlmUnavailable avant le premier fragment si rien ne répond."""
    chain = providers()
    if not chain:
        raise LlmUnavailable("Aucun fournisseur de LLM configuré.")
    await _check_quota(user_id)
    for index, provider in enumerate(chain):
        started = time.perf_counter()
        produced = False
        try:
            async for piece in provider.stream(prompt, model=settings.gemini_model_generation, system=system, temperature=temperature):
                produced = True
                yield piece
            await _log_call(task, provider.name, settings.gemini_model_generation, prompt_version, "", 0, 0,
                            int((time.perf_counter() - started) * 1000), "ok" if index == 0 else "fallback", None, user_id)
            return
        except ProviderError as exc:
            await _log_call(task, provider.name, settings.gemini_model_generation, prompt_version, "", 0, 0,
                            int((time.perf_counter() - started) * 1000), "error", str(exc), user_id)
            if produced:
                return
    raise LlmUnavailable("Fournisseurs indisponibles.")


# --------------------------------------------------------------------------- embeddings

LOCAL_EMBEDDING_MODEL = f"local-hash-{settings.embedding_dim}"
_TOKEN_RE = re.compile(r"[a-zà-öø-ÿ0-9]+", re.I)


def _normalize(vec: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [v / norm for v in vec]


def local_embedding(text: str) -> list[float]:
    """Embedding de secours sans service externe : hachage de mots, bigrammes et trigrammes de
    caractères. Moins fin qu'un vrai modèle, mais rend la recherche sémantique utilisable hors ligne."""
    dim = settings.embedding_dim
    vec = [0.0] * dim
    words = [w.lower() for w in _TOKEN_RE.findall(text)]
    feats: list[tuple[str, float]] = [(w, 1.0) for w in words]
    feats += [(f"{a} {b}", 0.7) for a, b in zip(words, words[1:], strict=False)]
    for w in words:
        padded = f"#{w}#"
        feats += [(padded[i:i + 3], 0.3) for i in range(len(padded) - 2)]
    for feat, weight in feats:
        h = int(hashlib.md5(feat.encode()).hexdigest(), 16)
        vec[h % dim] += weight if (h >> 64) & 1 else -weight
    return _normalize(vec)


async def embed(texts: list[str], task_type: str = "RETRIEVAL_DOCUMENT", prefer_local: bool = False) -> tuple[list[list[float]], str]:
    chain = [p for p in providers() if hasattr(p, "embed")]
    if chain and not prefer_local:
        started = time.perf_counter()
        try:
            vectors = await chain[0].embed(texts, task_type)
            await _log_call("embedding", "gemini", settings.gemini_embedding_model, None, "", sum(len(t) // 4 for t in texts), 0,
                            int((time.perf_counter() - started) * 1000), "ok", None, None)
            return [_normalize(v) for v in vectors], settings.gemini_embedding_model
        except ProviderError as exc:
            log.warning("embedding_fallback", extra={"error": str(exc)[:200]})
    return [local_embedding(t) for t in texts], LOCAL_EMBEDDING_MODEL
