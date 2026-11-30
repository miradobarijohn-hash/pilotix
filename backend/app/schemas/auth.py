import uuid
from datetime import datetime
from typing import Literal

from pydantic import EmailStr, Field

from app.schemas.common import Schema

Role = Literal["responsable", "commercial", "evaluateur"]


class LoginIn(Schema):
    email: EmailStr
    password: str = Field(min_length=1, max_length=200)
    totp_code: str | None = Field(None, max_length=12)


class UserOut(Schema):
    id: uuid.UUID
    email: str
    full_name: str
    role: str
    status: str
    timezone: str
    avatar_url: str | None = None
    email_signature: str | None = None
    notification_prefs: dict = {}
    last_login_at: datetime | None = None
    sales_target: int | None = None
    must_change_password: bool = False
    totp_enabled: bool = False
    created_at: datetime


class TokenOut(Schema):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserOut


class ForgotIn(Schema):
    email: EmailStr


class ResetIn(Schema):
    token: str
    password: str = Field(min_length=12, max_length=200)


class AcceptInvitationIn(Schema):
    password: str = Field(min_length=12, max_length=200)


class ChangePasswordIn(Schema):
    current_password: str
    new_password: str = Field(min_length=12, max_length=200)


class ProfileIn(Schema):
    full_name: str | None = Field(None, min_length=2, max_length=160)
    timezone: str | None = None
    email_signature: str | None = Field(None, max_length=2000)
    notification_prefs: dict | None = None
    avatar_url: str | None = None


class InviteIn(Schema):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=160)
    role: Role = "commercial"


class CreateUserIn(Schema):
    """Création directe par un Responsable : un mot de passe provisoire est généré et affiché une seule fois."""

    email: EmailStr
    full_name: str = Field(min_length=2, max_length=160)
    role: Role = "commercial"
    sales_target: int | None = Field(None, ge=0)


class CreatedUserOut(Schema):
    user: UserOut
    temporary_password: str


class DeleteUserIn(Schema):
    """Portefeuille (comptes, opportunités) transféré à ce compte avant la suppression ; par défaut, à l'auteur."""

    transfer_to_id: uuid.UUID | None = None


class UserPatch(Schema):
    email: EmailStr | None = None
    role: Role | None = None
    status: Literal["active", "disabled"] | None = None
    sales_target: int | None = Field(None, ge=0)
    full_name: str | None = Field(None, min_length=2, max_length=160)


class ReassignIn(Schema):
    to_user_id: uuid.UUID


class TotpCodeIn(Schema):
    code: str = Field(min_length=6, max_length=12)


class TotpDisableIn(Schema):
    code: str = Field(min_length=6, max_length=12)
    password: str = Field(min_length=1, max_length=200)
