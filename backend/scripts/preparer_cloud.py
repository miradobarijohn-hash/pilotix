"""Vérifie la configuration « services en ligne » et prépare la base pour Render.

1. Teste chaque service : PostgreSQL (Neon, extensions vector et pg_trgm, migrations), Redis (Upstash),
   Cloudinary, Brevo, Gemini (génération et embeddings).
2. Envoie sur Cloudinary les modèles de scoring encore stockés en local (le disque de Render est effacé à chaque
   redémarrage) et met à jour leur emplacement dans la base.
3. Réindexe la base de connaissances avec les embeddings Gemini si la clé est configurée (sinon la recherche
   reste en mode local, cohérente mais moins bonne sur les reformulations).

Usage : docker compose -f docker-compose.cloud.yml exec api python -m scripts.preparer_cloud [--sans-reindexation]
Aucune donnée n'est supprimée ; le script peut être relancé sans risque.
"""

import argparse
import asyncio
from pathlib import Path

from sqlalchemy import select, text

from app.core.config import settings
from app.db.session import SessionLocal

OK, KO, INFO = "✔", "✘", "•"


async def verifier() -> bool:
    bon = True
    async with SessionLocal() as db:
        try:
            version = (await db.execute(text("SELECT version_num FROM alembic_version"))).scalar_one_or_none()
            ext = {r[0] for r in (await db.execute(text("SELECT extname FROM pg_extension"))).all()}
            print(f"{OK} PostgreSQL joignable — migration {version} — extensions : {', '.join(sorted(ext & {'vector', 'pg_trgm'}))}")
            if not {"vector", "pg_trgm"} <= ext:
                print(f"{KO} extensions manquantes : lancez « alembic upgrade head » (les crée automatiquement)")
                bon = False
        except Exception as exc:  # noqa: BLE001
            print(f"{KO} PostgreSQL : {exc}")
            return False
    try:
        from app.core.redis import get_redis

        r = get_redis()
        await r.ping()
        print(f"{OK} Redis joignable ({settings.redis_url.split('@')[-1]}) — interrogation du worker toutes les {settings.worker_poll_seconds} s")
    except Exception as exc:  # noqa: BLE001
        print(f"{KO} Redis : {exc}")
        bon = False
    from app.integrations import storage

    if storage.using_cloudinary():
        try:
            await asyncio.to_thread(storage._cloudinary().api.ping)
            print(f"{OK} Cloudinary joignable")
        except Exception as exc:  # noqa: BLE001
            print(f"{KO} Cloudinary : {exc}")
            bon = False
    else:
        print(f"{KO} CLOUDINARY_URL vide : sur Render, fichiers et modèles seraient perdus à chaque redémarrage")
        bon = False
    if settings.email_provider == "brevo":
        import httpx

        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get("https://api.brevo.com/v3/account", headers={"api-key": settings.brevo_api_key or ""})
        if resp.status_code == 200:
            plan = resp.json().get("plan", [{}])
            print(f"{OK} Brevo joignable — expéditeur {settings.email_from} — offre {plan[0].get('type', '?') if plan else '?'}")
        else:
            print(f"{KO} Brevo a répondu {resp.status_code} (clé API invalide ?)")
            bon = False
    else:
        print(f"{INFO} E-mails : {settings.email_provider} (pas Brevo)")
    from app.ai import gateway

    if settings.gemini_api_key:
        try:
            res = await gateway.complete("integration_test", "Réponds uniquement : OK", temperature=0, max_tokens=5)
            vec, model = await gateway.embed(["test"], "RETRIEVAL_QUERY")
            print(f"{OK} Gemini : génération {res.model} « {res.text.strip()[:10]} », embeddings {model} ({len(vec[0])} dimensions)")
        except Exception as exc:  # noqa: BLE001
            print(f"{KO} Gemini : {exc}")
            bon = False
    else:
        print(f"{INFO} GEMINI_API_KEY vide : l'IA fonctionnera avec ses replis locaux (signalés à l'écran)")
    return bon


async def envoyer_modeles() -> None:
    from app.ai import ml
    from app.integrations import storage
    from app.models import ModelVersion

    if not storage.using_cloudinary():
        return
    async with SessionLocal() as db:
        versions = (await db.execute(select(ModelVersion).where(ModelVersion.artifact_path.like("local:%")))).scalars().all()
        for v in versions:
            chemin = Path(v.artifact_path[6:])
            if not chemin.exists():
                chemin = ml.model_dir() / chemin.name
            if not chemin.exists():
                print(f"{KO} modèle {v.name} : fichier {chemin.name} introuvable (réentraîner depuis le laboratoire)")
                continue
            stored = await storage.put(chemin.read_bytes(), "models", chemin.name, private=True)
            v.artifact_path = f"cloudinary:{stored.public_id}"
            print(f"{OK} modèle {v.name}{' (actif)' if v.is_active else ''} envoyé sur Cloudinary")
        await db.commit()
        if not versions:
            print(f"{OK} modèles : déjà sur Cloudinary")


async def reindexer() -> None:
    from app.models import KnowledgeDoc
    from app.services import knowledge

    if not settings.gemini_api_key:
        return
    async with SessionLocal() as db:
        docs = (await db.execute(select(KnowledgeDoc))).scalars().all()
        for d in docs:
            if d.embedding_model == settings.gemini_embedding_model:
                continue
            await knowledge.index_doc(db, d)
            await db.commit()
        print(f"{OK} base de connaissances : {len(docs)} document(s) indexé(s) avec {settings.gemini_embedding_model}")


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--sans-reindexation", action="store_true")
    args = parser.parse_args()
    print("Vérification des services :")
    bon = await verifier()
    print("\nPréparation :")
    await envoyer_modeles()
    if not args.sans_reindexation:
        await reindexer()
    print("\n" + ("Tout est prêt pour Render." if bon else "Corrigez les points marqués ✘ avant de déployer."))


if __name__ == "__main__":
    asyncio.run(main())
