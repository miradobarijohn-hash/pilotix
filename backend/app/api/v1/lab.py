import uuid

from fastapi import APIRouter, Query
from fastapi.responses import PlainTextResponse
from pydantic import Field
from sqlalchemy import select

from app.core.deps import DB, LabReader, Manager
from app.core.errors import AppError, NotFound
from app.models import Account, ModelVersion, OutreachMessage
from app.repositories.base import get_scoped
from app.schemas.common import JobOut, Schema
from app.services import audit, lab, replies, scoring
from app.services.workers_bridge import enqueue

router = APIRouter(prefix="/lab", tags=["Laboratoire IA"])


async def _model(db, model_id: uuid.UUID) -> ModelVersion:
    mv = await db.get(ModelVersion, model_id)
    if not mv:
        raise NotFound("Modèle")
    return mv


@router.get("/models")
async def models(current: LabReader, db: DB):
    rows = (await db.execute(select(ModelVersion).order_by(ModelVersion.trained_at.desc()))).scalars().all()
    return {"models": [lab.summary(m) for m in rows], "rulesReference": lab.rules_reference()}


@router.get("/models/compare")
async def compare_models(current: LabReader, db: DB, ids: list[uuid.UUID] = Query(...)):
    rows = [await _model(db, i) for i in ids]
    keys = ["auc", "prAuc", "precision", "recall", "f1", "accuracy", "brierScore"]
    return {"models": [{"id": m.id, "name": m.name, "type": m.type, **{k: m.metrics.get(k) for k in keys},
                        "precisionAt20": m.metrics.get("precisionAtK", {}).get("20"), "precisionAt50": m.metrics.get("precisionAtK", {}).get("50"),
                        "cvMean": m.cv.get("mean"), "cvStd": m.cv.get("std"), "roc": m.curves.get("roc"), "pr": m.curves.get("pr")} for m in rows],
            "baselines": rows[0].metrics.get("baselines") if rows else None}


@router.get("/models/{model_id}")
async def model_detail(model_id: uuid.UUID, current: LabReader, db: DB):
    mv = await _model(db, model_id)
    curves = {k: v for k, v in mv.curves.items() if k not in ("testSample", "dependence", "driftBaseline")}
    return {**lab.summary(mv), "curves": curves, "fairness": mv.fairness, "features": mv.features}


@router.get("/models/{model_id}/threshold")
async def threshold(model_id: uuid.UUID, current: LabReader, db: DB, value: float = Query(0.5, ge=0, le=1)):
    """Seuil de décision interactif : précision, rappel, F1 et matrice de confusion recalculés."""
    return lab.threshold_view(await _model(db, model_id), value)


@router.get("/models/{model_id}/dependence")
async def dependence(model_id: uuid.UUID, current: LabReader, db: DB, feature: str = Query(...)):
    mv = await _model(db, model_id)
    points = (mv.curves.get("dependence") or {}).get(feature)
    if points is None:
        raise NotFound("Variable")
    return {"feature": feature, "points": points,
            "howToRead": "Chaque point est un prospect du test : en abscisse la valeur de la variable, en ordonnée son effet sur le score (log-odds)."}


@router.get("/models/{model_id}/card.md", response_class=PlainTextResponse)
async def card(model_id: uuid.UUID, current: LabReader, db: DB):
    return (await _model(db, model_id)).card_md or ""


class ActivateIn(Schema):
    confirm: bool = Field(description="Confirmation explicite de la promotion")


@router.post("/models/{model_id}/activate")
async def activate(model_id: uuid.UUID, body: ActivateIn, current: Manager, db: DB):
    if not body.confirm:
        raise AppError(422, "Confirmation requise", "Confirmez la promotion de ce modèle en modèle actif.", code="confirm")
    mv = await _model(db, model_id)
    previous = await scoring.active_model(db)
    await lab.set_active(db, mv)
    await audit.record(db, "model.activated", "model", mv.id, current=current, before={"active": previous.name if previous else None},
                       after={"active": mv.name}, ai_meta={"auc": mv.metrics.get("auc")})
    await enqueue("rescore_org", org_id=str(current.org_id))
    return lab.summary(mv)


@router.post("/train", response_model=JobOut, status_code=202)
async def train(current: Manager, activate_best: bool = Query(False, alias="activateBest")):
    """Réentraînement (données synthétiques tant qu'il n'y a pas assez d'issues réelles). À lancer en local ou
    via GitHub Actions sur l'hébergement gratuit (mémoire limitée)."""
    return await enqueue("train_models", track=("training", current), activate_best=activate_best)


@router.get("/drift")
async def drift(current: LabReader, db: DB, refresh: bool = False):
    mv = await scoring.active_model(db)
    if not mv:
        return {"active": None, "drift": None}
    if refresh and not current.is_evaluator:
        return {"active": mv.name, "drift": await lab.drift_check(db)}
    return {"active": mv.name, "drift": (mv.metrics or {}).get("drift")}


@router.get("/fairness")
async def fairness(current: LabReader, db: DB):
    mv = await scoring.active_model(db)
    return {"active": mv.name if mv else None, "fairness": mv.fairness if mv else None, "threshold": 0.1,
            "recommendations": [
                "Vérifier que le secteur ou la taille ne pénalisent pas un groupe sans raison commerciale.",
                "Si l'écart dépasse le seuil : rééquilibrer les données d'entraînement ou retirer la variable en cause, puis comparer.",
                "Ne jamais exclure automatiquement un prospect sur la base du score."]}


@router.get("/explain/{account_id}")
async def explain(account_id: uuid.UUID, current: LabReader, db: DB):
    account = await get_scoped(db, Account, account_id, current, "Compte")
    name = account.name  # lu avant l'annulation des simulations (objet expiré ensuite)
    res = (await scoring.score_accounts(db, [account], persist=False))[account.id]
    cf = await lab.counterfactuals(db, account)
    return {"accountId": account_id, "name": name if not current.is_evaluator else f"Prospect #{str(account_id)[:4].upper()}",
            "rules": res["rules"], "ml": res["ml"], "counterfactuals": cf,
            "howToRead": "La cascade part du score de base ; chaque barre ajoute ou retire des points ; la somme donne le score final."}


@router.get("/explain-compare")
async def explain_compare(current: LabReader, db: DB, a: uuid.UUID = Query(...), b: uuid.UUID = Query(...)):
    acc_a = await get_scoped(db, Account, a, current, "Compte")
    acc_b = await get_scoped(db, Account, b, current, "Compte")
    res = await scoring.score_accounts(db, [acc_a, acc_b], persist=False)
    method = "ml" if res[acc_a.id]["ml"] else "rules"
    ra, rb = res[a][method], res[b][method]
    return {"method": method, "a": {"id": a, "score": ra["value"]}, "b": {"id": b, "score": rb["value"]}, "differences": lab.compare(ra, rb),
            "summary": f"A est classé {'devant' if ra['value'] >= rb['value'] else 'derrière'} B de {abs(ra['value'] - rb['value'])} points."}


@router.get("/classifier-quality")
async def classifier_quality(current: LabReader, db: DB):
    return await replies.classifier_quality(db, current.org_id)


@router.get("/message-quality")
async def message_quality(current: LabReader, db: DB):
    return await lab.message_quality(db, current.org_id)


class HumanScoreIn(Schema):
    score: int = Field(ge=0, le=100)


@router.post("/message-quality/{message_id}/human-score")
async def human_score(message_id: uuid.UUID, body: HumanScoreIn, current: LabReader, db: DB):
    """Notation manuelle d'un message (y compris par l'Évaluateur) pour la comparer à l'IA juge."""
    m = await db.get(OutreachMessage, message_id)
    if not m or m.organization_id != current.org_id:
        raise NotFound("Message")
    m.quality = {**m.quality, "humanScore": body.score, "humanScoredBy": str(current.id)}
    await audit.record(db, "message.human_scored", "message", m.id, current=current, after={"score": body.score})
    return {"id": m.id, "humanScore": body.score, "judgeScore": (m.quality.get("judge") or {}).get("score")}


@router.get("/llm-usage")
async def llm_usage(current: LabReader, db: DB, days: int = Query(30, ge=1, le=365)):
    return await lab.llm_usage(db, days)

