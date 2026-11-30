import uuid
from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Query
from pydantic import Field
from sqlalchemy import delete, func, select, update

from app.ai import segmentation
from app.core.deps import DB, Current, Manager, Paging, Writer
from app.core.errors import BadRequest, NotFound
from app.models import (
    Account,
    BuyingSignal,
    OutreachMessage,
    Reply,
    Segment,
    SegmentRun,
    SignalAlertRule,
    WatchSource,
)
from app.repositories.base import get_scoped
from app.schemas.common import JobOut, Message, PageOut, Schema
from app.services import audit, scoring
from app.services import signals as svc
from app.services.workers_bridge import enqueue

router = APIRouter(tags=["Signaux d'achat et segments"])
SignalType = Literal["recrutement", "levée de fonds", "lancement produit", "ouverture site", "refonte site", "changement de poste", "appel d'offres", "actualité"]


def signal_out(s: BuyingSignal, name: str | None = None) -> dict:
    return {"id": s.id, "accountId": s.account_id, "accountName": name, "type": s.type, "title": s.title, "excerpt": s.excerpt,
            "sourceLabel": s.source_label, "sourceUrl": s.source_url, "strength": s.strength, "confidence": s.confidence, "verified": s.verified,
            "detectedAt": s.detected_at, "method": s.method}


@router.get("/signals", response_model=PageOut[dict])
async def list_signals(current: Current, db: DB, paging: Paging, type: str | None = None, verified: Literal["oui", "non", "à vérifier"] | None = None,
                       min_strength: float | None = Query(None, alias="minStrength"), account_id: uuid.UUID | None = Query(None, alias="accountId"),
                       days: int | None = Query(None, ge=1, le=365)):
    stmt = select(BuyingSignal, Account.name).join(Account, Account.id == BuyingSignal.account_id).where(Account.organization_id == current.org_id)
    if current.role == "commercial":
        stmt = stmt.where((Account.owner_id == current.id) | Account.owner_id.is_(None))
    if type:
        stmt = stmt.where(BuyingSignal.type == type)
    if verified:
        stmt = stmt.where({"oui": BuyingSignal.verified.is_(True), "non": BuyingSignal.verified.is_(False), "à vérifier": BuyingSignal.verified.is_(None)}[verified])
    if min_strength is not None:
        stmt = stmt.where(BuyingSignal.strength >= min_strength)
    if account_id:
        stmt = stmt.where(BuyingSignal.account_id == account_id)
    if days:
        stmt = stmt.where(BuyingSignal.detected_at >= datetime.now(UTC) - timedelta(days=days))
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(BuyingSignal.detected_at.desc()).limit(paging.page_size).offset(paging.offset))).all()
    return PageOut(items=[signal_out(s, n) for s, n in rows], total=total, page=paging.page, page_size=paging.page_size)


class SignalIn(Schema):
    account_id: uuid.UUID
    type: SignalType
    title: str = Field(min_length=3, max_length=300)
    excerpt: str | None = None
    source_url: str | None = None
    strength: float = Field(0.6, ge=0, le=1)


@router.post("/signals", status_code=201)
async def add_signal(body: SignalIn, current: Writer, db: DB):
    account = await get_scoped(db, Account, body.account_id, current, "Compte")
    s = BuyingSignal(account_id=account.id, type=body.type, title=body.title, excerpt=body.excerpt, source_url=body.source_url,
                     source_label="Saisie manuelle", strength=body.strength, confidence=1.0, verified=True, detected_at=datetime.now(UTC), method="manuel")
    db.add(s)
    await db.flush()
    await scoring.score_one(db, account)
    await svc.check_alerts(db, account, [s])
    return signal_out(s, account.name)


class VerifyIn(Schema):
    valid: bool


@router.post("/signals/{signal_id}/verify")
async def verify_signal(signal_id: uuid.UUID, body: VerifyIn, current: Writer, db: DB):
    s = await db.get(BuyingSignal, signal_id)
    if not s:
        raise NotFound("Signal")
    account = await get_scoped(db, Account, s.account_id, current, "Signal")
    s.verified = body.valid
    await scoring.score_one(db, account)
    await audit.record(db, "signal.verified" if body.valid else "signal.rejected", "signal", s.id, current=current,
                       ai_meta={"method": s.method, "confidence": s.confidence} if s.method in ("llm", "règles") else None)
    return signal_out(s, account.name)


class DetectIn(Schema):
    text: str = Field(min_length=10, max_length=50000)
    account_id: uuid.UUID | None = None
    save: bool = False
    source_url: str | None = None


@router.post("/signals/detect")
async def detect(body: DetectIn, current: Writer, db: DB):
    """Tester sur un texte : signaux et entités surlignés ; enregistrement facultatif sur un compte."""
    account = await get_scoped(db, Account, body.account_id, current, "Compte") if body.account_id else None
    res = await svc.detect(body.text, [account.name] if account else [], current.id)
    if body.save and account and res["signals"]:
        created = await svc.save_signals(db, account, res["signals"], "Texte analysé", body.source_url)
        await scoring.score_one(db, account)
        res["saved"] = [signal_out(s, account.name) for s in created]
    return res


@router.get("/signals/stats")
async def signal_stats(current: Current, db: DB):
    rows = (await db.execute(select(BuyingSignal.type, BuyingSignal.verified, func.count()).join(Account, Account.id == BuyingSignal.account_id)
                             .where(Account.organization_id == current.org_id).group_by(BuyingSignal.type, BuyingSignal.verified))).all()
    out: dict[str, dict] = {}
    for t, v, n in rows:
        d = out.setdefault(t, {"type": t, "total": 0, "verified": 0, "rejected": 0, "pending": 0})
        d["total"] += n
        d["verified" if v is True else "rejected" if v is False else "pending"] += n
    for d in out.values():
        reviewed = d["verified"] + d["rejected"]
        d["precision"] = round(d["verified"] / reviewed, 3) if reviewed else None
    return {"byType": list(out.values()), "note": "Précision de la détection = signaux validés / signaux relus par un humain."}


class AlertRuleIn(Schema):
    signal_type: SignalType | None = None
    min_tier: Literal["froid", "tiède", "chaud"] | None = None
    min_strength: float = Field(0, ge=0, le=1)
    active: bool = True


@router.get("/signals/rules")
async def list_rules(current: Writer, db: DB):
    rows = (await db.execute(select(SignalAlertRule).where(SignalAlertRule.user_id == current.id))).scalars()
    return [{"id": r.id, "signalType": r.signal_type, "minTier": r.min_tier, "minStrength": r.min_strength, "active": r.active} for r in rows]


@router.post("/signals/rules", status_code=201)
async def add_rule(body: AlertRuleIn, current: Writer, db: DB):
    r = SignalAlertRule(organization_id=current.org_id, user_id=current.id, **body.model_dump())
    db.add(r)
    await db.flush()
    return {"id": r.id}


@router.delete("/signals/rules/{rule_id}", response_model=Message)
async def delete_rule(rule_id: uuid.UUID, current: Writer, db: DB):
    await db.execute(delete(SignalAlertRule).where(SignalAlertRule.id == rule_id, SignalAlertRule.user_id == current.id))
    return Message(message="Règle supprimée.")


class WatchIn(Schema):
    account_id: uuid.UUID
    kind: Literal["rss", "page"]
    url: str = Field(min_length=8, max_length=600)


@router.get("/watch-sources")
async def list_watch(current: Writer, db: DB, account_id: uuid.UUID = Query(alias="accountId")):
    await get_scoped(db, Account, account_id, current, "Compte")
    rows = (await db.execute(select(WatchSource).where(WatchSource.account_id == account_id))).scalars()
    return [{"id": w.id, "kind": w.kind, "url": w.url, "lastCheckedAt": w.last_checked_at} for w in rows]


@router.post("/watch-sources", status_code=201)
async def add_watch(body: WatchIn, current: Writer, db: DB):
    await get_scoped(db, Account, body.account_id, current, "Compte")
    if not body.url.startswith(("http://", "https://")):
        raise BadRequest("Adresse invalide (http ou https).")
    w = WatchSource(**body.model_dump())
    db.add(w)
    await db.flush()
    return {"id": w.id}


@router.post("/signals/watch", response_model=JobOut, status_code=202)
async def run_watch(current: Manager):
    return await enqueue("watch_signals", track=("veille", current), org_id=str(current.org_id))


# ------------------------------------------------------------------ segments
class SegmentRunIn(Schema):
    k: int | None = Field(None, ge=3, le=8)
    features: list[str] = segmentation.DEFAULT_FEATURES


@router.get("/segments/features")
async def segment_features(current: Current):
    return [{"key": k, "label": v[0]} for k, v in segmentation.FEATURES.items()]


@router.post("/segments/run")
async def run_segments(body: SegmentRunIn, current: Manager, db: DB):
    accounts = (await db.execute(select(Account).where(Account.organization_id == current.org_id, Account.kind == "prospect").limit(5000))).scalars().all()
    try:
        result = segmentation.run(list(accounts), body.features, body.k)
    except ValueError as exc:
        raise BadRequest(str(exc)) from exc
    run = SegmentRun(organization_id=current.org_id, k=result["k"], features=result["features"], silhouette=result["silhouette"],
                     elbow=result["elbow"], points=result["points"])
    db.add(run)
    await db.flush()
    await db.execute(update(Segment).where(Segment.organization_id == current.org_id).values(active=False))
    for c in result["clusters"]:
        ids = [a.id for a in c["members"]]
        sent = (await db.execute(select(func.count()).where(OutreachMessage.account_id.in_(ids), OutreachMessage.status == "envoyé"))).scalar_one()
        resp = (await db.execute(select(func.count(func.distinct(Reply.account_id))).where(Reply.account_id.in_(ids), Reply.label != "absence"))).scalar_one()
        name, angle = await segmentation.name_cluster(c, current.id)
        seg = Segment(organization_id=current.org_id, run_id=run.id, label=c["label"], name=name, description=", ".join(c["traits"]), size=c["size"],
                      centroid=c["centroid"], top_traits=c["traits"], response_rate=round(resp / sent, 4) if sent else 0.0, recommended_message=angle)
        db.add(seg)
        await db.flush()
        await db.execute(update(Account).where(Account.id.in_(ids)).values(segment_id=seg.id))
    await audit.record(db, "segments.computed", "segment", run.id, current=current, after={"k": run.k, "silhouette": run.silhouette},
                       ai_meta={"algorithm": "k-means"})
    return await latest_segments(current, db)


@router.get("/segments")
async def latest_segments(current: Current, db: DB):
    run = (await db.execute(select(SegmentRun).where(SegmentRun.organization_id == current.org_id).order_by(SegmentRun.created_at.desc()).limit(1))).scalar_one_or_none()
    if not run:
        return {"run": None, "segments": []}
    segs = (await db.execute(select(Segment).where(Segment.run_id == run.id).order_by(Segment.label))).scalars().all()
    return {"run": {"id": run.id, "k": run.k, "features": run.features, "silhouette": run.silhouette, "elbow": run.elbow, "points": run.points,
                    "createdAt": run.created_at},
            "segments": [{"id": s.id, "label": s.label, "name": s.name, "description": s.description, "size": s.size, "centroid": s.centroid,
                          "topTraits": s.top_traits, "responseRate": s.response_rate, "recommendedMessage": s.recommended_message} for s in segs],
            "howToRead": "Chaque point est un prospect projeté en 2D (ACP) ; la silhouette (de −1 à 1) mesure la séparation des segments."}


class SegmentPatch(Schema):
    name: str = Field(min_length=2, max_length=120)


@router.patch("/segments/{segment_id}")
async def rename_segment(segment_id: uuid.UUID, body: SegmentPatch, current: Writer, db: DB):
    s = await db.get(Segment, segment_id)
    if not s or s.organization_id != current.org_id:
        raise NotFound("Segment")
    s.name = body.name
    return {"id": s.id, "name": s.name}
