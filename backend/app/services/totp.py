"""Double authentification par application (TOTP, RFC 6238) — AUTH-09.

Implémentation sans dépendance externe (hmac + base32) compatible Google Authenticator, Authy, Microsoft
Authenticator. Le secret en attente de confirmation est gardé dans Redis (10 minutes) : la colonne
`users.totp_secret` ne contient donc que des secrets ACTIFS, ce qui évite toute migration.
"""

import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote

from app.core.errors import AppError
from app.core.redis import cache_get, cache_set, hit

PERIOD = 30
DIGITS = 6
PENDING_TTL = 600


def new_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def _code_at(secret: str, counter: int) -> str:
    key = base64.b32decode(secret + "=" * (-len(secret) % 8), casefold=True)
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = (struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF) % (10 ** DIGITS)
    return str(value).zfill(DIGITS)


def verify_code(secret: str, code: str, window: int = 1, at: float | None = None) -> bool:
    """Accepte le code courant et ceux des `window` périodes voisines (décalage d'horloge)."""
    code = (code or "").strip().replace(" ", "")
    if len(code) != DIGITS or not code.isdigit():
        return False
    counter = int((at if at is not None else time.time()) // PERIOD)
    return any(hmac.compare_digest(_code_at(secret, counter + d), code) for d in range(-window, window + 1))


def provisioning_uri(secret: str, email: str, issuer: str = "Pilotix") -> str:
    label = quote(f"{issuer}:{email}")
    return f"otpauth://totp/{label}?secret={secret}&issuer={quote(issuer)}&algorithm=SHA1&digits={DIGITS}&period={PERIOD}"


async def start_setup(user_id) -> str:
    secret = new_secret()
    await cache_set(f"totp:pending:{user_id}", {"secret": secret}, PENDING_TTL)
    return secret


async def pending_secret(user_id) -> str | None:
    data = await cache_get(f"totp:pending:{user_id}")
    return data["secret"] if data else None


async def check_or_raise(user, code: str | None, ip: str | None) -> None:
    """Appelé à la connexion quand le compte a un secret actif. Compte comme un échec de connexion."""
    if not code:
        raise AppError(401, "Code requis", "Saisissez le code à 6 chiffres de votre application d'authentification.", code="totp_required")
    await hit(f"totp:{user.id}", 5, 900)
    if not verify_code(user.totp_secret, code):
        raise AppError(401, "Code incorrect", "Code d'authentification incorrect ou expiré.", code="totp_invalid")
