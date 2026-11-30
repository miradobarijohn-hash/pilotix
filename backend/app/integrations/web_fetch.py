"""Lecture de pages web pour l'enrichissement et la veille : respect de robots.txt, taille et
fréquence limitées par domaine. Le texte récupéré est une donnée, jamais une instruction."""

import asyncio
import hashlib
import time
import urllib.robotparser
from dataclasses import dataclass
from urllib.parse import urljoin, urlparse

import httpx

USER_AGENT = "PilotixBot/1.0 (+veille commerciale ; respecte robots.txt)"
MAX_BYTES = 1_500_000
_last_hit: dict[str, float] = {}
_robots: dict[str, urllib.robotparser.RobotFileParser] = {}


class FetchError(Exception):
    pass


@dataclass
class Page:
    url: str
    html: str
    text: str
    title: str | None
    description: str | None

    @property
    def digest(self) -> str:
        return hashlib.sha256(self.text.encode()).hexdigest()


def normalize_url(url: str) -> str:
    url = url.strip()
    if not url.startswith(("http://", "https://")):
        url = "https://" + url
    return url


async def _allowed(client: httpx.AsyncClient, url: str) -> bool:
    parsed = urlparse(url)
    base = f"{parsed.scheme}://{parsed.netloc}"
    rp = _robots.get(base)
    if rp is None:
        rp = urllib.robotparser.RobotFileParser()
        try:
            resp = await client.get(urljoin(base, "/robots.txt"), timeout=5)
            rp.parse(resp.text.splitlines() if resp.status_code == 200 else [])
        except httpx.HTTPError:
            rp.parse([])
        _robots[base] = rp
    return rp.can_fetch(USER_AGENT, url)


async def fetch(url: str, min_interval: float = 2.0) -> Page:
    url = normalize_url(url)
    host = urlparse(url).netloc
    if not host or host.endswith((".example", ".test", ".local", "localhost")) or host.replace(".", "").isdigit():
        raise FetchError("Adresse non autorisée.")
    wait = _last_hit.get(host, 0) + min_interval - time.monotonic()
    if wait > 0:
        await asyncio.sleep(wait)
    _last_hit[host] = time.monotonic()
    async with httpx.AsyncClient(headers={"User-Agent": USER_AGENT}, follow_redirects=True, timeout=10) as client:
        if not await _allowed(client, url):
            raise FetchError("Le site interdit la lecture automatique de cette page (robots.txt).")
        try:
            resp = await client.get(url)
        except httpx.HTTPError as exc:
            raise FetchError(f"Site injoignable : {type(exc).__name__}") from exc
    if resp.status_code >= 400:
        raise FetchError(f"Le site a répondu {resp.status_code}.")
    html = resp.text[:MAX_BYTES]
    return Page(str(resp.url), html, extract_text(html), _meta(html, "title"), _meta(html, "description"))


def extract_text(html: str) -> str:
    try:
        import trafilatura

        text = trafilatura.extract(html, include_comments=False, include_tables=False) or ""
    except Exception:
        text = ""
    if not text:
        import re

        text = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", html, flags=re.S | re.I)
        text = re.sub(r"<[^>]+>", " ", text)
        text = re.sub(r"\s+", " ", text)
    return text.strip()[:20000]


def _meta(html: str, kind: str) -> str | None:
    import re

    if kind == "title":
        m = re.search(r"<title[^>]*>(.*?)</title>", html, re.S | re.I)
    else:
        m = re.search(r'<meta[^>]+name=["\']description["\'][^>]+content=["\']([^"\']+)', html, re.I)
    return re.sub(r"\s+", " ", m.group(1)).strip()[:300] if m else None
