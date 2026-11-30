"""Donne un nouveau mot de passe provisoire à un ou plusieurs comptes (ligne de commande, accès serveur requis).

Cas d'usage : le seul Responsable a perdu son mot de passe, ou remise des accès après une installation.
Le mot de passe provisoire est affiché une seule fois ; il doit être changé à la première connexion et toutes les
sessions ouvertes du compte sont fermées. L'opération est inscrite au journal d'audit.

Usage :
    python -m scripts.reinitialiser_mot_de_passe responsable@nexatech.example [autre@…]
    python -m scripts.reinitialiser_mot_de_passe --tous      # tous les comptes actifs
"""

import argparse
import asyncio

from sqlalchemy import func, select

from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models import User
from app.services import audit
from app.services.auth import revoke_all, temporary_password


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("emails", nargs="*")
    parser.add_argument("--tous", action="store_true", help="tous les comptes actifs de l'organisation")
    args = parser.parse_args()
    if not args.emails and not args.tous:
        raise SystemExit("Indiquez au moins une adresse e-mail, ou --tous.")
    async with SessionLocal() as db:
        stmt = select(User).where(User.status == "active")
        if not args.tous:
            stmt = stmt.where(func.lower(User.email).in_([e.strip().lower() for e in args.emails]))
        users = (await db.execute(stmt.order_by(User.role, User.email))).scalars().all()
        if not users:
            raise SystemExit("Aucun compte actif correspondant.")
        lignes = []
        for u in users:
            mdp = temporary_password()
            u.password_hash = hash_password(mdp)
            u.must_change_password = True
            await revoke_all(db, u)
            await audit.record(db, "user.password_reset_cli", "user", u.id, actor_label="ligne de commande", org_id=u.organization_id)
            lignes.append((u.role, u.email, mdp))
        await db.commit()
    print("Mots de passe PROVISOIRES (affichés une seule fois, à changer à la première connexion) :")
    for role, email, mdp in lignes:
        print(f"  {role:<12} {email:<34} {mdp}")


if __name__ == "__main__":
    asyncio.run(main())
