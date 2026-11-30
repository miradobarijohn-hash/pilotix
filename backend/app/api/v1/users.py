import uuid

from fastapi import APIRouter, Query
from sqlalchemy import select

from app.core.deps import DB, Current, Manager
from app.core.errors import NotFound
from app.models import User
from app.schemas.auth import CreatedUserOut, CreateUserIn, InviteIn, ReassignIn, UserOut, UserPatch
from app.schemas.common import Message
from app.services import auth as svc

router = APIRouter(prefix="/users", tags=["Utilisateurs"])


async def _get(db, current, user_id: uuid.UUID) -> User:
    user = await db.get(User, user_id)
    if not user or user.organization_id != current.org_id or user.status == "deleted":
        raise NotFound("Utilisateur")
    return user


@router.get("", response_model=list[UserOut])
async def list_users(current: Current, db: DB):
    """Liste de l'équipe : visible par tous (choix d'un propriétaire), modifiable par le Responsable."""
    rows = await db.execute(select(User).where(User.organization_id == current.org_id, User.status != "deleted").order_by(User.full_name))
    return rows.scalars().all()


@router.post("", response_model=CreatedUserOut, status_code=201)
async def create(body: CreateUserIn, current: Manager, db: DB):
    """Crée un compte actif avec un mot de passe provisoire (affiché une seule fois, à changer à la première connexion)."""
    user, password = await svc.create_user(db, current, body.email, body.full_name, body.role, body.sales_target)
    return CreatedUserOut(user=UserOut.model_validate(user), temporary_password=password)


@router.post("/invitations", response_model=UserOut, status_code=201)
async def invite(body: InviteIn, current: Manager, db: DB):
    return await svc.invite(db, current, body.email, body.full_name, body.role)


@router.post("/{user_id}/resend-invitation", response_model=Message)
async def resend(user_id: uuid.UUID, current: Manager, db: DB):
    user = await _get(db, current, user_id)
    if user.status != "invited":
        from app.core.errors import BadRequest

        raise BadRequest("Ce compte est déjà activé.")
    await svc.send_invitation(db, current, user)
    return Message(message="Invitation renvoyée.")


@router.patch("/{user_id}", response_model=UserOut)
async def update(user_id: uuid.UUID, body: UserPatch, current: Manager, db: DB):
    user = await _get(db, current, user_id)
    return await svc.update_user(db, current, user, body.model_dump(exclude_unset=True))


@router.post("/{user_id}/reassign")
async def reassign(user_id: uuid.UUID, body: ReassignIn, current: Manager, db: DB):
    source = await _get(db, current, user_id)
    target = await _get(db, current, body.to_user_id)
    return await svc.reassign_portfolio(db, current, source, target)


@router.post("/{user_id}/reset-password", response_model=CreatedUserOut)
async def reset_password(user_id: uuid.UUID, current: Manager, db: DB):
    """Nouveau mot de passe provisoire (sessions fermées, changement obligatoire à la prochaine connexion)."""
    user = await _get(db, current, user_id)
    password = await svc.reset_user_password(db, current, user)
    return CreatedUserOut(user=UserOut.model_validate(user), temporary_password=password)


@router.delete("/{user_id}")
async def delete(user_id: uuid.UUID, current: Manager, db: DB, transfer_to_id: uuid.UUID | None = Query(None, alias="transferToId")):
    """Supprime un compte : portefeuille transféré (à l'auteur par défaut), données personnelles anonymisées."""
    user = await _get(db, current, user_id)
    target = await _get(db, current, transfer_to_id) if transfer_to_id else None
    result = await svc.delete_user(db, current, user, target)
    return {"message": "Compte supprimé.", **result}
