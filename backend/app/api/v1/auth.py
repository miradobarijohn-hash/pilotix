from fastapi import APIRouter, Header, Request, Response

from app.core.config import settings
from app.core.deps import DB, Current, client_ip
from app.core.errors import AppError
from app.schemas.auth import (
    AcceptInvitationIn,
    ChangePasswordIn,
    ForgotIn,
    LoginIn,
    ProfileIn,
    ResetIn,
    TokenOut,
    TotpCodeIn,
    TotpDisableIn,
    UserOut,
)
from app.schemas.common import Message
from app.services import audit, totp
from app.services import auth as svc

router = APIRouter(prefix="/auth", tags=["Authentification"])


def _token_out(user, access: str) -> TokenOut:
    return TokenOut(access_token=access, expires_in=settings.access_token_minutes * 60, user=UserOut.model_validate(user))


@router.post("/login", response_model=TokenOut)
async def login(body: LoginIn, request: Request, response: Response, db: DB):
    user, access, refresh = await svc.login(db, body.email, body.password, client_ip(request), request.headers.get("user-agent"), body.totp_code)
    svc.set_refresh_cookie(response, refresh)
    return _token_out(user, access)


@router.post("/refresh", response_model=TokenOut)
async def refresh(request: Request, response: Response, db: DB, x_requested_with: str | None = Header(None)):
    # En-tête personnalisé obligatoire : bloque les requêtes intersites (CSRF) sur la seule route à cookie.
    if x_requested_with != "pilotix":
        raise AppError(403, "Accès refusé", "En-tête X-Requested-With manquant.", code="csrf")
    user, access, new_refresh = await svc.refresh(db, request.cookies.get(svc.REFRESH_COOKIE), client_ip(request), request.headers.get("user-agent"))
    svc.set_refresh_cookie(response, new_refresh)
    return _token_out(user, access)


@router.post("/logout", response_model=Message)
async def logout(request: Request, response: Response, db: DB):
    await svc.logout(db, request.cookies.get(svc.REFRESH_COOKIE))
    svc.clear_refresh_cookie(response)
    return Message(message="Vous êtes déconnecté.")


@router.post("/logout-all", response_model=Message)
async def logout_all(current: Current, response: Response, db: DB):
    await svc.revoke_all(db, current.user)
    svc.clear_refresh_cookie(response)
    return Message(message="Toutes vos sessions ont été fermées.")


@router.get("/me", response_model=UserOut)
async def me(current: Current):
    return current.user


@router.patch("/me", response_model=UserOut)
async def update_me(body: ProfileIn, current: Current):
    for key, value in body.model_dump(exclude_unset=True).items():
        setattr(current.user, key, value)
    return current.user


@router.post("/password/change", response_model=Message)
async def change_password(body: ChangePasswordIn, current: Current, db: DB):
    await svc.change_password(db, current, body.current_password, body.new_password)
    return Message(message="Mot de passe modifié.")


@router.post("/password/forgot", response_model=Message)
async def forgot(body: ForgotIn, request: Request, db: DB):
    await svc.forgot_password(db, body.email, client_ip(request))
    return Message(message="Si un compte existe pour cette adresse, un e-mail de réinitialisation vient d'être envoyé.")


@router.post("/password/reset", response_model=Message)
async def reset(body: ResetIn, db: DB):
    await svc.reset_password(db, body.token, body.password)
    return Message(message="Mot de passe modifié. Vous pouvez vous connecter.")


@router.get("/invitations/{token}")
async def invitation(token: str, db: DB):
    user = await svc.invitation_info(db, token)
    return {"email": user.email, "fullName": user.full_name, "role": user.role}


@router.post("/invitations/{token}/accept", response_model=TokenOut)
async def accept(token: str, body: AcceptInvitationIn, request: Request, response: Response, db: DB):
    user = await svc.accept_invitation(db, token, body.password)
    access, refresh = await svc.issue_session(db, user, client_ip(request), request.headers.get("user-agent"))
    svc.set_refresh_cookie(response, refresh)
    return _token_out(user, access)


# ------------------------------------------------------------------ double authentification (AUTH-09)
@router.post("/2fa/setup")
async def totp_setup(current: Current):
    """Génère un secret à scanner (QR code) ; il n'est actif qu'après confirmation par un code valide."""
    if current.user.totp_secret:
        raise AppError(409, "Déjà active", "La double authentification est déjà activée.", code="totp_already_enabled")
    secret = await totp.start_setup(current.id)
    return {"secret": secret, "otpauthUri": totp.provisioning_uri(secret, current.user.email)}


@router.post("/2fa/enable", response_model=Message)
async def totp_enable(body: TotpCodeIn, current: Current, db: DB):
    secret = await totp.pending_secret(current.id)
    if not secret:
        raise AppError(400, "Configuration expirée", "Relancez la configuration de la double authentification.", code="totp_no_pending")
    if not totp.verify_code(secret, body.code):
        raise AppError(422, "Code incorrect", "Code incorrect : vérifiez l'heure de votre téléphone.", code="totp_invalid")
    current.user.totp_secret = secret
    await audit.record(db, "auth.totp_enabled", "user", current.id, current=current)
    return Message(message="Double authentification activée.")


@router.post("/2fa/disable", response_model=Message)
async def totp_disable(body: TotpDisableIn, current: Current, db: DB):
    from app.core.security import verify_password

    if not current.user.totp_secret:
        raise AppError(409, "Non activée", "La double authentification n'est pas activée.", code="totp_not_enabled")
    if not verify_password(body.password, current.user.password_hash) or not totp.verify_code(current.user.totp_secret, body.code):
        raise AppError(403, "Vérification échouée", "Mot de passe ou code incorrect.", code="totp_invalid")
    current.user.totp_secret = None
    await audit.record(db, "auth.totp_disabled", "user", current.id, current=current)
    return Message(message="Double authentification désactivée.")
