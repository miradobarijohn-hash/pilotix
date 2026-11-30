"""Création du premier compte Responsable (aucune inscription publique n'existe).

Usage : python -m scripts.create_admin --email dg@entreprise.mg --name "Nom Prénom" --org "Nom de l'entreprise"
Le mot de passe est demandé de façon masquée (ou lu dans ADMIN_PASSWORD pour l'automatisation)."""

import argparse
import asyncio
import getpass
import os

from sqlalchemy import func, select

from app.db.session import SessionLocal
from app.models import User
from app.services.auth import create_first_manager


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--email", required=True)
    parser.add_argument("--name", required=True)
    parser.add_argument("--org", default="NexaTech Solutions")
    args = parser.parse_args()
    password = os.environ.get("ADMIN_PASSWORD") or getpass.getpass("Mot de passe (12 caractères minimum) : ")
    async with SessionLocal() as db:
        exists = (await db.execute(select(User).where(func.lower(User.email) == args.email.lower()))).scalar_one_or_none()
        if exists:
            raise SystemExit("Un compte existe déjà avec cette adresse.")
        user = await create_first_manager(db, args.org, args.email, args.name, password)
        await db.commit()
    print(f"Compte Responsable créé : {user.email}")


if __name__ == "__main__":
    asyncio.run(main())
