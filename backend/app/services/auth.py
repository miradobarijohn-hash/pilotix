import secrets
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import Response
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.deps import CurrentUser
from app.core.errors import AppError, BadRequest
from app.core.redis import hit
from app.core.security import (
    create_access_token,
    hash_password,
    new_token,
    password_problems,
    sha256,
    verify_password,
)
from app.models import Account, OneTimeToken, Opportunity, Organization, RefreshToken, User
from app.services import audit, totp
from app.services.mailer import send_template

REFRESH_COOKIE = "pilotix_refresh"
ROLE_LABELS = {"responsable": "Responsable", "commercial": "Commercial", "evaluateur": "Évaluateur"}


def now() -> datetime:
    return datetime.now(UTC)


def set_refresh_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        REFRESH_COOKIE, token, max_age=settings.refresh_token_days * 86400, httponly=True,
        secure=settings.cookie_secure, samesite="lax", path="/api/v1/auth",
    )


def clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(REFRESH_COOKIE, path="/api/v1/auth")


async def issue_session(db: AsyncSession, user: User, ip: str | None, user_agent: str | None, family: uuid.UUID | None = None) -> tuple[str, str]:
    raw = new_token()
    db.add(RefreshToken(
        user_id=user.id, token_hash=sha256(raw), family_id=family or uuid.uuid4(),
        expires_at=now() + timedelta(days=settings.refresh_token_days), ip=ip, user_agent=(user_agent or "")[:300],
    ))
    await db.flush()
    return create_access_token(user.id, user.role, user.session_version), raw


async def login(db: AsyncSession, email: str, password: str, ip: str | None, user_agent: str | None, totp_code: str | None = None) -> tuple[User, str, str]:
    email = email.strip().lower()
    await hit(f"login:ip:{ip}", settings.login_max_attempts * 4, settings.login_window_seconds)
    failures_key = f"login:email:{email}"
    user = (await db.execute(select(User).where(func.lower(User.email) == email))).scalar_one_or_none()
    if not user or not verify_password(password, user.password_hash) or user.status != "active":
        try:
            await hit(failures_key, settings.login_max_attempts, settings.login_window_seconds)
        finally:
            await audit.record(db, "auth.login_failed", "user", user.id if user else None,
                               actor_label=email, org_id=user.organization_id if user else None, ip=ip)
            await db.commit()
        raise AppError(401, "Connexion refusée", "Identifiants incorrects.", code="invalid_credentials")
    if user.totp_secret:  # AUTH-09 : second facteur, vérifié après le mot de passe
        try:
            await totp.check_or_raise(user, totp_code, ip)
        except AppError as exc:
            if exc.code == "totp_invalid":
                await audit.record(db, "auth.totp_failed", "user", user.id, actor_label=email, org_id=user.organization_id, ip=ip)
                await db.commit()
            raise
    user.last_login_at = now()
    access, refresh = await issue_session(db, user, ip, user_agent)
    await audit.record(db, "auth.login", "user", user.id, actor_label=user.full_name, org_id=user.organization_id, ip=ip)
    return user, access, refresh


async def refresh(db: AsyncSession, raw: str | None, ip: str | None, user_agent: str | None) -> tuple[User, str, str]:
    if not raw:
        raise AppError(401, "Non authentifié", "Aucune session.", code="no_session")
    token = (await db.execute(select(RefreshToken).where(RefreshToken.token_hash == sha256(raw)))).scalar_one_or_none()
    if token is None or token.expires_at < now():
        raise AppError(401, "Session expirée", "Reconnectez-vous.", code="session_expired")
    if token.revoked_at is not None:
        # Réutilisation d'un jeton déjà renouvelé : signe de vol. On révoque toute la famille.
        await db.execute(update(RefreshToken).where(RefreshToken.family_id == token.family_id, RefreshToken.revoked_at.is_(None))
                         .values(revoked_at=now()))
        await audit.record(db, "auth.refresh_reuse_detected", "user", token.user_id, actor_label="système", ip=ip)
        await db.commit()
        raise AppError(401, "Session révoquée", "Par sécurité, reconnectez-vous.", code="token_reuse")
    user = await db.get(User, token.user_id)
    if not user or user.status != "active":
        raise AppError(401, "Non authentifié", "Compte inactif.", code="inactive")
    token.revoked_at = now()
    access, new_raw = await issue_session(db, user, ip, user_agent, family=token.family_id)
    token.replaced_by = (await db.execute(select(RefreshToken.id).where(RefreshToken.token_hash == sha256(new_raw)))).scalar_one()
    return user, access, new_raw


async def logout(db: AsyncSession, raw: str | None) -> None:
    if raw:
        await db.execute(update(RefreshToken).where(RefreshToken.token_hash == sha256(raw)).values(revoked_at=now()))


async def revoke_all(db: AsyncSession, user: User) -> None:
    user.session_version += 1
    await db.execute(update(RefreshToken).where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None)).values(revoked_at=now()))


async def _create_token(db: AsyncSession, user: User, purpose: str, ttl: timedelta, created_by=None) -> str:
    await db.execute(update(OneTimeToken).where(OneTimeToken.user_id == user.id, OneTimeToken.purpose == purpose,
                                                OneTimeToken.used_at.is_(None)).values(used_at=now()))
    raw = new_token()
    db.add(OneTimeToken(purpose=purpose, user_id=user.id, token_hash=sha256(raw), expires_at=now() + ttl, created_by=created_by))
    await db.flush()
    return raw


async def _consume_token(db: AsyncSession, raw: str, purpose: str, consume: bool = True) -> tuple[OneTimeToken, User]:
    tok = (await db.execute(select(OneTimeToken).where(OneTimeToken.token_hash == sha256(raw), OneTimeToken.purpose == purpose))).scalar_one_or_none()
    if tok is None or tok.used_at is not None or tok.expires_at < now():
        raise BadRequest("Ce lien n'est plus valable. Demandez-en un nouveau.", "invalid_token")
    user = await db.get(User, tok.user_id)
    if user is None:
        raise BadRequest("Ce lien n'est plus valable.", "invalid_token")
    if consume:
        tok.used_at = now()
    return tok, user


def _check_password(password: str) -> None:
    problems = password_problems(password)
    if problems:
        raise AppError(422, "Mot de passe trop faible", " ".join(problems), errors=[{"field": "password", "message": p} for p in problems], code="weak_password")


async def invite(db: AsyncSession, current: CurrentUser, email: str, full_name: str, role: str) -> User:
    email = email.strip().lower()
    existing = (await db.execute(select(User).where(func.lower(User.email) == email))).scalar_one_or_none()
    if existing:
        raise AppError(409, "Conflit", "Cette adresse e-mail est déjà utilisée par un compte.", code="email_taken")
    user = User(organization_id=current.org_id, email=email, full_name=full_name.strip(), role=role, status="invited")
    db.add(user)
    await db.flush()
    await send_invitation(db, current, user)
    await audit.record(db, "user.invited", "user", user.id, current=current, after={"email": email, "role": role})
    return user


async def send_invitation(db: AsyncSession, current: CurrentUser, user: User) -> None:
    raw = await _create_token(db, user, "invitation", timedelta(hours=settings.invitation_hours), current.id)
    await send_template(
        user.email, "Invitation à rejoindre Pilotix", "invitation.html", to_name=user.full_name,
        name=user.full_name, inviter=current.user.full_name, role_label=ROLE_LABELS[user.role],
        hours=settings.invitation_hours, link=f"{settings.frontend_origin}/activation?token={raw}",
    )


async def invitation_info(db: AsyncSession, raw: str) -> User:
    _, user = await _consume_token(db, raw, "invitation", consume=False)
    return user


async def accept_invitation(db: AsyncSession, raw: str, password: str) -> User:
    _check_password(password)
    _, user = await _consume_token(db, raw, "invitation")
    if user.status == "disabled":
        raise BadRequest("Ce compte a été désactivé.", "disabled")
    user.password_hash = hash_password(password)
    user.status = "active"
    user.must_change_password = False
    await audit.record(db, "user.activated", "user", user.id, actor_label=user.full_name, org_id=user.organization_id)
    return user


async def forgot_password(db: AsyncSession, email: str, ip: str | None) -> None:
    await hit(f"forgot:{ip}", 10, 3600)
    user = (await db.execute(select(User).where(func.lower(User.email) == email.strip().lower()))).scalar_one_or_none()
    if not user or user.status != "active":
        return  # réponse identique : on ne révèle pas si l'e-mail existe
    raw = await _create_token(db, user, "password_reset", timedelta(minutes=settings.password_reset_minutes))
    await send_template(user.email, "Réinitialisation de votre mot de passe Pilotix", "password_reset.html",
                        name=user.full_name, minutes=settings.password_reset_minutes,
                        link=f"{settings.frontend_origin}/mot-de-passe/nouveau?token={raw}")
    await audit.record(db, "auth.password_reset_requested", "user", user.id, actor_label=user.full_name, org_id=user.organization_id, ip=ip)


async def reset_password(db: AsyncSession, raw: str, password: str) -> None:
    _check_password(password)
    _, user = await _consume_token(db, raw, "password_reset")
    user.password_hash = hash_password(password)
    user.must_change_password = False
    await revoke_all(db, user)
    await audit.record(db, "auth.password_reset", "user", user.id, actor_label=user.full_name, org_id=user.organization_id)


async def change_password(db: AsyncSession, current: CurrentUser, old: str, new: str) -> None:
    if not verify_password(old, current.user.password_hash):
        raise BadRequest("Le mot de passe actuel est incorrect.", "wrong_password")
    _check_password(new)
    if verify_password(new, current.user.password_hash):
        raise BadRequest("Le nouveau mot de passe doit être différent de l'actuel.", "same_password")
    current.user.password_hash = hash_password(new)
    current.user.must_change_password = False
    await audit.record(db, "auth.password_changed", "user", current.id, current=current)


async def _active_managers(db: AsyncSession, org_id) -> int:
    return (await db.execute(select(func.count()).where(User.organization_id == org_id, User.role == "responsable", User.status == "active"))).scalar_one()


async def update_user(db: AsyncSession, current: CurrentUser, user: User, data: dict) -> User:
    if data.get("email"):
        data["email"] = data["email"].strip().lower()
        if data["email"] != user.email:
            await _ensure_email_free(db, data["email"])
    if user.id == current.id and (data.get("status") == "disabled" or (data.get("role") and data["role"] != user.role)):
        raise AppError(409, "Action impossible", "Vous ne pouvez pas modifier votre propre rôle ni désactiver votre compte.", code="self_change")
    leaving_manager = user.role == "responsable" and user.status == "active" and (
        data.get("status") == "disabled" or (data.get("role") and data["role"] != "responsable"))
    if leaving_manager and await _active_managers(db, user.organization_id) <= 1:
        raise AppError(409, "Action impossible", "Il doit toujours rester au moins un Responsable actif.", code="last_manager")
    before = {k: getattr(user, k) for k in data}
    for key, value in data.items():
        setattr(user, key, value)
    if data.get("status") == "disabled" or "role" in data:
        await revoke_all(db, user)
    await audit.record(db, "user.updated", "user", user.id, current=current, before=before, after=data)
    return user


async def _ensure_email_free(db: AsyncSession, email: str) -> None:
    existing = (await db.execute(select(User).where(func.lower(User.email) == email.lower()))).scalar_one_or_none()
    if existing:
        raise AppError(409, "Conflit", "Cette adresse e-mail est déjà utilisée par un compte.", code="email_taken",
                       errors=[{"field": "email", "message": "Adresse déjà utilisée."}])


def temporary_password() -> str:
    """Mot de passe provisoire lisible (16 caractères, sans caractères ambigus), à changer à la première connexion."""
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
    while True:
        raw = "".join(secrets.choice(alphabet) for _ in range(14))
        candidate = f"{raw[:7]}-{raw[7:]}!"
        if not password_problems(candidate):
            return candidate


async def create_user(db: AsyncSession, current: CurrentUser, email: str, full_name: str, role: str, sales_target: int | None = None) -> tuple[User, str]:
    """Création directe (sans e-mail d'invitation) : compte actif avec un mot de passe provisoire à changer."""
    email = email.strip().lower()
    await _ensure_email_free(db, email)
    password = temporary_password()
    user = User(organization_id=current.org_id, email=email, full_name=full_name.strip(), role=role, status="active",
                password_hash=hash_password(password), must_change_password=True, sales_target=sales_target)
    db.add(user)
    await db.flush()
    await audit.record(db, "user.created", "user", user.id, current=current, after={"email": email, "role": role})
    return user, password


async def reset_user_password(db: AsyncSession, current: CurrentUser, user: User) -> str:
    """Le Responsable remet un mot de passe provisoire : toutes les sessions du compte sont fermées."""
    if user.status == "invited":
        raise BadRequest("Ce compte n'est pas encore activé : renvoyez plutôt l'invitation.", "not_activated")
    password = temporary_password()
    user.password_hash = hash_password(password)
    user.must_change_password = True
    if user.status != "disabled":
        user.status = "active"
    await revoke_all(db, user)
    await audit.record(db, "user.password_reset_by_manager", "user", user.id, current=current)
    return password


async def delete_user(db: AsyncSession, current: CurrentUser, user: User, transfer_to: User | None) -> dict:
    """Suppression d'un compte : portefeuille transféré, sessions fermées, données personnelles anonymisées.

    Le compte n'est pas effacé physiquement : ses actions passées (journal d'audit chaîné, ventes, messages)
    restent attribuées à « Utilisateur supprimé », sans nom ni adresse."""
    if user.id == current.id:
        raise AppError(409, "Action impossible", "Vous ne pouvez pas supprimer votre propre compte.", code="self_delete")
    if user.role == "responsable" and user.status == "active" and await _active_managers(db, user.organization_id) <= 1:
        raise AppError(409, "Action impossible", "Il doit toujours rester au moins un Responsable actif.", code="last_manager")
    target = transfer_to or current.user
    if target.id == user.id or target.status != "active" or target.role == "evaluateur":
        raise BadRequest("Choisissez un compte actif (Responsable ou Commercial) pour reprendre le portefeuille.", "bad_transfer")
    moved = await reassign_portfolio(db, current, user, target)
    before = {"email": user.email, "fullName": user.full_name, "role": user.role}
    await revoke_all(db, user)
    user.email = f"supprime-{user.id}@invalid.local"
    user.full_name = "Utilisateur supprimé"
    user.status = "deleted"
    user.password_hash = None
    user.avatar_url = user.email_signature = user.totp_secret = None
    user.notification_prefs = {}
    user.deleted_at = datetime.now(UTC)
    await db.execute(update(OneTimeToken).where(OneTimeToken.user_id == user.id, OneTimeToken.used_at.is_(None)).values(used_at=datetime.now(UTC)))
    await audit.record(db, "user.deleted", "user", user.id, current=current, before=before, after={"transferredTo": str(target.id), **moved})
    return {"transferredTo": str(target.id), **moved}


async def reassign_portfolio(db: AsyncSession, current: CurrentUser, from_user: User, to_user: User) -> dict:
    accounts = await db.execute(update(Account).where(Account.owner_id == from_user.id).values(owner_id=to_user.id))
    opps = await db.execute(update(Opportunity).where(Opportunity.owner_id == from_user.id).values(owner_id=to_user.id))
    result = {"accounts": accounts.rowcount, "opportunities": opps.rowcount}
    await audit.record(db, "user.portfolio_reassigned", "user", from_user.id, current=current, after={"to": str(to_user.id), **result})
    return result


async def create_first_manager(db: AsyncSession, org_name: str, email: str, full_name: str, password: str) -> User:
    _check_password(password)
    org = (await db.execute(select(Organization).limit(1))).scalar_one_or_none()
    if org is None:
        org = Organization(name=org_name, currency="MGA", tax_rate=20, settings={})
        db.add(org)
        await db.flush()
    user = User(organization_id=org.id, email=email.strip().lower(), full_name=full_name, role="responsable",
                status="active", password_hash=hash_password(password))
    db.add(user)
    await db.flush()
    await audit.record(db, "user.bootstrap_manager", "user", user.id, actor_label="ligne de commande", org_id=org.id)
    return user
