"""Fournisseurs de modèles de langage. Aucun module métier ne les appelle directement : tout passe
par app.ai.gateway, qui applique quotas, cache, journalisation, validation et bascule."""

import json
from collections.abc import AsyncIterator
from dataclasses import dataclass

import httpx

from app.core.config import settings


@dataclass
class RawResult:
    text: str
    tokens_in: int
    tokens_out: int
    model: str
    provider: str
    sources: list[dict] | None = None


class ProviderError(Exception):
    def __init__(self, message: str, retryable: bool = True):
        super().__init__(message)
        self.retryable = retryable


class GeminiProvider:
    name = "gemini"

    def __init__(self) -> None:
        from google import genai

        self._client = genai.Client(api_key=settings.gemini_api_key)

    def _config(self, system: str | None, temperature: float, json_schema: type | None, grounding: bool, max_tokens: int):
        from google.genai import types

        kwargs: dict = {"temperature": temperature, "max_output_tokens": max_tokens}
        if system:
            kwargs["system_instruction"] = system
        if grounding:
            kwargs["tools"] = [types.Tool(google_search=types.GoogleSearch())]
        elif json_schema is not None:
            kwargs["response_mime_type"] = "application/json"
            kwargs["response_schema"] = json_schema
        return types.GenerateContentConfig(**kwargs)

    async def generate(self, prompt: str, *, model: str, system: str | None, temperature: float,
                       json_schema: type | None, grounding: bool = False, max_tokens: int = 2048) -> RawResult:
        try:
            resp = await self._client.aio.models.generate_content(
                model=model, contents=prompt, config=self._config(system, temperature, json_schema, grounding, max_tokens)
            )
        except Exception as exc:  # erreurs réseau, quota (429), serveur (5xx)
            msg = str(exc)
            raise ProviderError(msg, retryable=any(c in msg for c in ("429", "500", "503", "UNAVAILABLE", "RESOURCE_EXHAUSTED", "timeout"))) from exc
        usage = getattr(resp, "usage_metadata", None)
        sources = None
        if grounding:
            sources = []
            try:
                meta = resp.candidates[0].grounding_metadata
                for chunk in (meta.grounding_chunks or []):
                    if chunk.web:
                        sources.append({"title": chunk.web.title, "url": chunk.web.uri})
            except (AttributeError, IndexError, TypeError):
                pass
        return RawResult(
            text=resp.text or "",
            tokens_in=getattr(usage, "prompt_token_count", 0) or 0,
            tokens_out=getattr(usage, "candidates_token_count", 0) or 0,
            model=model, provider=self.name, sources=sources,
        )

    async def stream(self, prompt: str, *, model: str, system: str | None, temperature: float, max_tokens: int = 2048) -> AsyncIterator[str]:
        try:
            iterator = await self._client.aio.models.generate_content_stream(
                model=model, contents=prompt, config=self._config(system, temperature, None, False, max_tokens)
            )
            async for chunk in iterator:
                if chunk.text:
                    yield chunk.text
        except Exception as exc:
            raise ProviderError(str(exc)) from exc

    async def embed(self, texts: list[str], task_type: str) -> list[list[float]]:
        from google.genai import types

        out: list[list[float]] = []
        for start in range(0, len(texts), 50):
            batch = texts[start:start + 50]
            try:
                resp = await self._client.aio.models.embed_content(
                    model=settings.gemini_embedding_model, contents=batch,
                    config=types.EmbedContentConfig(task_type=task_type, output_dimensionality=settings.embedding_dim),
                )
            except Exception as exc:
                raise ProviderError(str(exc)) from exc
            out.extend([list(e.values) for e in resp.embeddings])
        return out


class OpenAICompatibleProvider:
    """Groq, Mistral, OpenRouter… : même format d'API « chat completions »."""

    name = "openai_compat"

    def __init__(self) -> None:
        self.base = settings.fallback_llm_base_url.rstrip("/")  # type: ignore[union-attr]
        self.headers = {"Authorization": f"Bearer {settings.fallback_llm_api_key}"}

    def _body(self, prompt: str, system: str | None, temperature: float, json_mode: bool, max_tokens: int, stream: bool = False) -> dict:
        messages = ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": prompt}]
        body: dict = {"model": settings.fallback_llm_model, "messages": messages, "temperature": temperature,
                      "max_tokens": max_tokens, "stream": stream}
        if json_mode:
            body["response_format"] = {"type": "json_object"}
        return body

    async def generate(self, prompt: str, *, model: str, system: str | None, temperature: float,
                       json_schema: type | None, grounding: bool = False, max_tokens: int = 2048) -> RawResult:
        if json_schema is not None:
            schema = json.dumps(json_schema.model_json_schema(), ensure_ascii=False)
            prompt = f"{prompt}\n\nRéponds uniquement par un objet JSON valide conforme à ce schéma :\n{schema}"
        async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as client:
            resp = await client.post(f"{self.base}/chat/completions", headers=self.headers,
                                     json=self._body(prompt, system, temperature, json_schema is not None, max_tokens))
        if resp.status_code >= 400:
            raise ProviderError(f"{resp.status_code} {resp.text[:200]}", retryable=resp.status_code in (429, 500, 502, 503))
        data = resp.json()
        usage = data.get("usage", {})
        return RawResult(data["choices"][0]["message"]["content"] or "", usage.get("prompt_tokens", 0),
                         usage.get("completion_tokens", 0), settings.fallback_llm_model or "", self.name)

    async def stream(self, prompt: str, *, model: str, system: str | None, temperature: float, max_tokens: int = 2048) -> AsyncIterator[str]:
        async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as client:
            async with client.stream("POST", f"{self.base}/chat/completions", headers=self.headers,
                                     json=self._body(prompt, system, temperature, False, max_tokens, stream=True)) as resp:
                if resp.status_code >= 400:
                    raise ProviderError(f"{resp.status_code}")
                async for line in resp.aiter_lines():
                    if not line.startswith("data: ") or line.endswith("[DONE]"):
                        continue
                    delta = json.loads(line[6:])["choices"][0].get("delta", {}).get("content")
                    if delta:
                        yield delta


_providers: list | None = None


def providers() -> list:
    global _providers
    if _providers is None:
        found: list = []
        if settings.gemini_api_key:
            found.append(GeminiProvider())
        if settings.fallback_llm_base_url and settings.fallback_llm_api_key and settings.fallback_llm_model:
            found.append(OpenAICompatibleProvider())
        _providers = found
    return _providers


def reset_providers() -> None:
    global _providers
    _providers = None
