import hashlib
import hmac
import secrets
import uuid
from datetime import UTC, datetime, timedelta

import jwt
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher

from app.core.config import settings

_hasher = PasswordHash((Argon2Hasher(),))

# Petite liste de mots de passe trop courants (complétée par la règle de longueur).
COMMON_PASSWORDS = {
    "motdepasse123", "password1234", "azertyuiop12", "123456789012", "qwertyuiop12",
    "pilotixdemo2026!", "administrateur", "bonjour12345", "soleil123456", "madagascar123",
}


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    if not password_hash:
        # Comparaison factice pour un temps de réponse constant.
        _hasher.verify(password, _DUMMY_HASH)
        return False
    return _hasher.verify(password, password_hash)


_DUMMY_HASH = _hasher.hash("pilotix-dummy-password")


def password_problems(password: str) -> list[str]:
    problems = []
    if len(password) < 12:
        problems.append("Le mot de passe doit contenir au moins 12 caractères.")
    if password.lower() in COMMON_PASSWORDS:
        problems.append("Ce mot de passe est trop courant.")
    if password.isdigit() or password.isalpha():
        problems.append("Mélangez lettres et chiffres ou symboles.")
    return problems


def create_access_token(user_id: uuid.UUID, role: str, session_version: int) -> str:
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "role": role,
        "sv": session_version,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.access_token_minutes)).timestamp()),
        "typ": "access",
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def decode_access_token(token: str) -> dict:
    payload = jwt.decode(token, settings.jwt_secret, algorithms=["HS256"])
    if payload.get("typ") != "access":
        raise jwt.InvalidTokenError("type de jeton invalide")
    return payload


def new_token() -> str:
    return secrets.token_urlsafe(32)


def sha256(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def email_hash(email: str) -> str:
    return sha256(email.strip().lower())


def sign(value: str, purpose: str) -> str:
    """Signature HMAC courte pour les liens (désinscription, adresses de réponse)."""
    mac = hmac.new(f"{settings.jwt_secret}:{purpose}".encode(), value.encode(), hashlib.sha256)
    return mac.hexdigest()[:20]


def make_signed_token(value: str, purpose: str) -> str:
    return f"{value}.{sign(value, purpose)}"


def read_signed_token(token: str, purpose: str) -> str | None:
    value, _, signature = token.rpartition(".")
    if not value or not hmac.compare_digest(signature, sign(value, purpose)):
        return None
    return value
