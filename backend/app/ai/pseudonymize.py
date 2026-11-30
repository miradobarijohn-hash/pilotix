"""Pseudonymisation avant envoi à un service d'IA externe.

Les e-mails, numéros de téléphone et noms connus sont remplacés par des jetons ([EMAIL_1],
[CONTACT_1]…) puis restaurés dans la réponse. Sur l'offre gratuite de Gemini, les contenus peuvent
servir à Google : on n'envoie que ce qui est nécessaire.
"""

import re

from app.core.config import settings

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
PHONE_RE = re.compile(r"(?:\+?\d[\d .\-]{7,}\d)")
URL_RE = re.compile(r"https?://\S+")


class Pseudonymizer:
    def __init__(self, names: list[str] | None = None, enabled: bool | None = None):
        self.enabled = settings.pseudonymize_llm_inputs if enabled is None else enabled
        self.mapping: dict[str, str] = {}
        self._counters: dict[str, int] = {}
        self.names = sorted({n.strip() for n in (names or []) if n and len(n.strip()) > 2}, key=len, reverse=True)

    def _token(self, kind: str, value: str) -> str:
        for tok, val in self.mapping.items():
            if val == value and tok.startswith(f"[{kind}_"):
                return tok
        self._counters[kind] = self._counters.get(kind, 0) + 1
        tok = f"[{kind}_{self._counters[kind]}]"
        self.mapping[tok] = value
        return tok

    def mask(self, text: str) -> str:
        if not self.enabled or not text:
            return text
        urls: dict[str, str] = {}

        def keep_url(m: re.Match) -> str:  # les URL ne sont pas des données personnelles ici : on les protège du masquage
            key = f"\x00{len(urls)}\x00"
            urls[key] = m.group(0)
            return key

        text = URL_RE.sub(keep_url, text)
        text = EMAIL_RE.sub(lambda m: self._token("EMAIL", m.group(0)), text)
        text = PHONE_RE.sub(lambda m: self._token("TEL", m.group(0)), text)
        for name in self.names:
            text = re.sub(rf"\b{re.escape(name)}\b", lambda m, n=name: self._token("CONTACT", n), text, flags=re.IGNORECASE)
        for key, url in urls.items():
            text = text.replace(key, url)
        return text

    def unmask(self, text: str) -> str:
        if not self.enabled or not text:
            return text
        for tok, val in self.mapping.items():
            text = text.replace(tok, val)
        return text

    def unmask_obj(self, obj):
        if isinstance(obj, str):
            return self.unmask(obj)
        if isinstance(obj, list):
            return [self.unmask_obj(x) for x in obj]
        if isinstance(obj, dict):
            return {k: self.unmask_obj(v) for k, v in obj.items()}
        return obj
