"""Dépendances FastAPI : utilisateur courant, contrôle des rôles, pagination."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated

import jwt
from fastapi import Depends, Query, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, Forbidden
from app.db.session import get_db
from app.models import User

bearer = HTTPBearer(auto_error=False)
DB = Annotated[AsyncSession, Depends(get_db)]


@dataclass
class CurrentUser:
    user: User
    ip: str | None = None

    def __post_init__(self) -> None:
        # Copie des attributs clés : ils restent lisibles même si l'objet ORM expire (annulation de transaction).
        self.id = self.user.id
        self.org_id = self.user.organization_id
        self.role: str = self.user.role
        self._label = f"{self.user.full_name} ({self.user.role})"

    @property
    def is_manager(self) -> bool:
        return self.role == "responsable"

    @property
    def is_evaluator(self) -> bool:
        return self.role == "evaluateur"

    @property
    def label(self) -> str:
        return self._label


def client_ip(request: Request) -> str | None:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else None


async def get_current_user(
    request: Request,
    db: DB,
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
) -> CurrentUser:
    token = creds.credentials if creds else request.query_params.get("access_token")  # SSE (EventSource)
    if not token:
        raise AppError(401, "Non authentifié", "Connectez-vous pour continuer.", code="unauthenticated")
    try:
        from app.core.security import decode_access_token

        payload = decode_access_token(token)
    except jwt.ExpiredSignatureError as exc:
        raise AppError(401, "Session expirée", "Votre session a expiré.", code="token_expired") from exc
    except jwt.InvalidTokenError as exc:
        raise AppError(401, "Non authentifié", "Jeton invalide.", code="invalid_token") from exc
    import uuid

    user = await db.get(User, uuid.UUID(payload["sub"]))
    if not user or user.status != "active" or user.session_version != payload.get("sv"):
        raise AppError(401, "Non authentifié", "Session révoquée.", code="session_revoked")
    if user.must_change_password and request.url.path not in PASSWORD_CHANGE_ALLOWED:
        # Mot de passe provisoire : tant qu'il n'est pas remplacé, seules ces routes sont ouvertes.
        raise AppError(403, "Mot de passe à changer", "Choisissez votre propre mot de passe pour continuer.", code="password_change_required")
    return CurrentUser(user=user, ip=client_ip(request))


PASSWORD_CHANGE_ALLOWED = {"/api/v1/auth/me", "/api/v1/auth/password/change", "/api/v1/auth/logout-all"}


Current = Annotated[CurrentUser, Depends(get_current_user)]


def require_roles(*roles: str) -> Callable:
    async def checker(current: Current) -> CurrentUser:
        if current.role not in roles:
            raise Forbidden()
        return current

    return checker


Manager = Annotated[CurrentUser, Depends(require_roles("responsable"))]
Writer = Annotated[CurrentUser, Depends(require_roles("responsable", "commercial"))]
Reader = Current
LabReader = Annotated[CurrentUser, Depends(require_roles("responsable", "evaluateur", "commercial"))]


@dataclass
class Page:
    page: int
    page_size: int

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.page_size


def pagination(page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200, alias="pageSize")) -> Page:
    return Page(page, page_size)


Paging = Annotated[Page, Depends(pagination)]
