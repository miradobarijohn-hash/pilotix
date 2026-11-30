from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.lab_metrics import compute_threshold_confusion_matrix, thompson_sampling_allocation
from app.core.deps import get_current_user, get_db
from app.models.ml import ModelVersion
from app.models.user import User
from app.services.audit import log_audit_event

router = APIRouter(prefix="/lab", tags=["Laboratoire IA"])


class ThresholdSimulationRequest(BaseModel):
    modelId: UUID
    threshold: float = Field(..., ge=0.05, le=0.95)


class BanditSimulationRequest(BaseModel):
    variants: list[dict]


@router.get("/models")
async def list_model_versions(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """LAB-01 : Liste des modèles (Règles, Régression logistique, Forêt aléatoire, Gradient Boosting)."""
    stmt = (
        select(ModelVersion)
        .where(ModelVersion.organization_id == current_user.organization_id)
        .order_by(ModelVersion.trained_at.desc())
    )
    models = (await db.execute(stmt)).scalars().all()
    return [
        {
            "id": str(m.id),
            "name": m.name,
            "modelType": m.model_type,
            "isActive": m.is_active,
            "trainedAt": m.trained_at.isoformat() if m.trained_at else None,
            "metrics": m.metrics,
            "curves": m.curves,
            "datasetNotice": "Données d'exemple fictives (générateur synthétique à graine fixe)",
        }
        for m in models
    ]


@router.post("/models/{model_id}/activate")
async def activate_model_version(
    model_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    LAB-09 & Matrice des droits (4.12) : Seul le Responsable peut promouvoir un modèle actif.
    L'Évaluateur (jury) reçoit 403 (Recette R12).
    """
    if current_user.role != "responsable":
        raise HTTPException(
            status_code=403,
            detail="Seul le Responsable peut changer le modèle de scoring actif.",
        )

    stmt = select(ModelVersion).where(ModelVersion.organization_id == current_user.organization_id)
    all_models = (await db.execute(stmt)).scalars().all()
    target = next((m for m in all_models if m.id == model_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Version de modèle introuvable.")

    for m in all_models:
        m.is_active = m.id == model_id

    await log_audit_event(
        db,
        organization_id=current_user.organization_id,
        actor_id=current_user.id,
        action="ML_MODEL_ACTIVATED",
        entity_type="model_version",
        entity_id=str(target.id),
        ai_involved=True,
        model_version=target.name,
        after_data={"activated_model": target.name, "model_type": target.model_type},
    )
    await db.commit()
    return {"status": "activated", "activeModelId": str(target.id), "name": target.name}


@router.post("/threshold-preview")
async def preview_decision_threshold(
    payload: ThresholdSimulationRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """LAB-04 : Calcul interactif de la matrice de confusion selon le seuil choisi."""
    model = await db.get(ModelVersion, payload.modelId)
    if not model or model.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Modèle introuvable.")

    test_preds = (model.curves or {}).get("test_predictions", [])
    y_true = [int(p["y_true"]) for p in test_preds]
    y_prob = [float(p["y_prob"]) for p in test_preds]
    return compute_threshold_confusion_matrix(y_true, y_prob, payload.threshold)


@router.post("/experiments/bandit-preview")
async def preview_thompson_bandit(
    payload: BanditSimulationRequest,
    current_user: User = Depends(get_current_user),
):
    """EXP-02 & EXP-03 : Allocation dynamique par Bandit de Thompson."""
    return {"variants": thompson_sampling_allocation(payload.variants)}