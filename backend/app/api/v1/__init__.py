from fastapi import APIRouter

from app.api.v1 import (
    accounts,
    auth,
    catalog,
    compliance,
    documents,
    inbox,
    insights,
    intelligence,
    knowledge,
    lab,
    messages,
    pipeline,
    platform,
    prospecting,
    scoring,
    sequences,
    users,
    webhooks,
)

router = APIRouter()

# Authentification & Utilisateurs
router.include_router(auth.router)
router.include_router(users.router)

# CRM, Comptes & Prospection
router.include_router(accounts.router)
router.include_router(prospecting.router)
router.include_router(scoring.router)

# Gestion commerciale & Stock
router.include_router(catalog.router)
router.include_router(pipeline.router)
router.include_router(documents.router)

# Prospection IA, Séquences & Boîte de réception
router.include_router(knowledge.router)
router.include_router(messages.router)
router.include_router(sequences.router)
router.include_router(inbox.router)

# Pilotage, Laboratoire IA, Conformité & Administration
router.include_router(insights.router)
router.include_router(intelligence.router)
router.include_router(lab.router)
router.include_router(compliance.router)
router.include_router(platform.router)

# Webhooks & Routes internes
router.include_router(webhooks.router)