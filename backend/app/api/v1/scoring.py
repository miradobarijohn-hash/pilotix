import uuid

from fastapi import APIRouter, Query
from sqlalchemy import delete, select

from app.core.deps import DB, Current, Manager, Writer
from app.core.errors import NotFound
from app.models import Account, IcpProfile, SavedView
from app.repositories.base import get_scoped, scoped
from app.schemas.common import Message
from app.schemas.crm import (
    EmailVerifyIn,
    IcpIn,
    IcpOut,
    SavedViewIn,
    SavedViewOut,
    ScoringConfigIn,
    SimulateIn,
)
from app.services import audit, normalize, scoring
from app.services.scoring_rules import icp_match, score_rules
from app.services.workers_bridge import enqueue

router = APIRouter(tags=["Scoring et profil idéal"])


# ------------------------------------------------------------------ ICP
@router.get("/icp-profiles", response_model=list[IcpOut])
async def list_icp(current: Current, db: DB):
    return (await db.execute(select(IcpProfile).where(IcpProfile.organization_id == current.org_id).order_by(IcpProfile.offer_type))).scalars().all()


@router.post("/icp-profiles", response_model=IcpOut, status_code=201)
async def create_icp(body: IcpIn, current: Manager, db: DB):
    icp = IcpProfile(organization_id=current.org_id, **body.model_dump())
    db.add(icp)
    await db.flush()
    await audit.record(db, "icp.created", "icp", icp.id, current=current, after=body.model_dump())
    await enqueue("rescore_org", org_id=str(current.org_id))
    return icp


@router.put("/icp-profiles/{icp_id}", response_model=IcpOut)
async def update_icp(icp_id: uuid.UUID, body: IcpIn, current: Manager, db: DB):
    icp = await db.get(IcpProfile, icp_id)
    if not icp or icp.organization_id != current.org_id:
        raise NotFound("Profil idéal")
    before = IcpOut.model_validate(icp).model_dump()
    for k, v in body.model_dump().items():
        setattr(icp, k, v)
    await audit.record(db, "icp.updated", "icp", icp.id, current=current, before=before, after=body.model_dump())
    await enqueue("rescore_org", org_id=str(current.org_id))
    return icp


@router.delete("/icp-profiles/{icp_id}", response_model=Message)
async def delete_icp(icp_id: uuid.UUID, current: Manager, db: DB):
    await db.execute(delete(IcpProfile).where(IcpProfile.id == icp_id, IcpProfile.organization_id == current.org_id))
    await audit.record(db, "icp.deleted", "icp", icp_id, current=current)
    return Message(message="Profil supprimé.")


@router.get("/icp-profiles/{icp_id}/matches")
async def icp_matches(icp_id: uuid.UUID, current: Current, db: DB, limit: int = Query(50, le=500)):
    icp = await db.get(IcpProfile, icp_id)
    if not icp or icp.organization_id != current.org_id:
        raise NotFound("Profil idéal")
    rows = (await db.execute(scoped(select(Account), Account, current).limit(2000))).scalars()
    out = []
    for a in rows:
        m = icp_match(a.sector, a.employees, a.estimated_budget, f"{a.expected_offer or ''} {a.need_summary or ''}", icp)
        out.append({"accountId": a.id, "name": a.name, "kind": a.kind, "sector": a.sector, **m})
    return sorted(out, key=lambda x: -x["total"])[:limit]


# ------------------------------------------------------------------ scoring
@router.get("/scoring/config")
async def get_config(current: Current, db: DB):
    return await scoring.get_config(db, current.org_id)


@router.put("/scoring/config")
async def put_config(body: ScoringConfigIn, current: Manager, db: DB):
    data = body.model_dump(exclude_none=True, by_alias=True)
    before = await scoring.get_config(db, current.org_id)
    cfg = await scoring.set_config(db, current.org_id, data)
    await audit.record(db, "scoring.config_updated", "scoring", None, current=current, before=before, after=cfg)
    await enqueue("rescore_org", org_id=str(current.org_id))
    return cfg


@router.get("/accounts/{account_id}/score")
async def account_score(account_id: uuid.UUID, current: Current, db: DB):
    a = await get_scoped(db, Account, account_id, current, "Compte")
    latest = await scoring.latest_scores(db, a.id)
    if not latest:
        await scoring.score_one(db, a)
        latest = await scoring.latest_scores(db, a.id)
    cfg = await scoring.get_config(db, current.org_id)
    return {"active": cfg.get("method", "rules"), "thresholds": {"hot": cfg["hotThreshold"], "warm": cfg["warmThreshold"]}, **latest}


@router.post("/scoring/simulate")
async def simulate(body: SimulateIn, current: Current, db: DB):
    """Simulateur « et si » : applique des changements en mémoire, sans rien enregistrer."""
    if body.account_id:
        a = await get_scoped(db, Account, body.account_id, current, "Compte")
    else:
        a = Account(organization_id=current.org_id, name="Simulation", contacts=[], engagement=0, need_intensity=0, urgency=0, data_quality=0)
    allowed = {"sector", "employees", "estimated_budget", "need_summary", "expected_offer", "engagement", "need_intensity",
               "urgency", "offer_type", "origin"}
    snake = {"estimatedBudget": "estimated_budget", "needSummary": "need_summary", "expectedOffer": "expected_offer",
             "needIntensity": "need_intensity", "offerType": "offer_type"}
    changes = {snake.get(k, k): v for k, v in body.changes.items()}
    original = {k: getattr(a, k) for k in allowed | {"data_quality"}}
    for k, v in changes.items():
        if k in allowed:
            setattr(a, k, v)
    try:
        result = await scoring.score_accounts(db, [a], persist=False) if body.account_id else None
        if result is None:
            cfg = await scoring.get_config(db, current.org_id)
            icps = list((await db.execute(select(IcpProfile).where(IcpProfile.organization_id == current.org_id))).scalars())
            res = {"rules": score_rules(scoring.account_dict(a), scoring.pick_icp(icps, a.offer_type), [], cfg), "ml": None}
        else:
            res = result[a.id]
    finally:
        if body.account_id:
            for k, v in original.items():
                setattr(a, k, v)  # restauration : rien n'est enregistré
    return res


@router.post("/scoring/recompute")
async def recompute(current: Manager):
    job = await enqueue("rescore_org", org_id=str(current.org_id), track=("rescore", current))
    return job


@router.get("/scoring/comparison")
async def comparison(current: Current, db: DB, disagreements: bool = False, limit: int = Query(200, le=1000)):
    rows = list((await db.execute(scoped(select(Account).where(Account.kind == "prospect"), Account, current).limit(limit))).scalars())
    names = [(a.id, a.name) for a in rows]  # lus avant l'annulation (objets expirés ensuite)
    results = await scoring.score_accounts(db, rows, persist=False)
    out = []
    for aid, aname in names:
        r = results[aid]
        ml = r["ml"]
        item = {"accountId": aid, "name": aname, "rules": r["rules"]["value"], "rulesTier": r["rules"]["tier"],
                "ml": ml["value"] if ml else None, "mlTier": ml["tier"] if ml else None,
                "gap": (ml["value"] - r["rules"]["value"]) if ml else None}
        item["disagreement"] = bool(ml and (item["rulesTier"] != item["mlTier"] or abs(item["gap"]) >= 20))
        out.append(item)
    if disagreements:
        out = [o for o in out if o["disagreement"]]
    return sorted(out, key=lambda o: -abs(o["gap"] or 0))


# ------------------------------------------------------------------ e-mails et vues
@router.post("/emails/verify")
async def verify_emails(body: EmailVerifyIn, current: Writer):
    return [await normalize.verify_email(e) for e in body.emails]


@router.get("/emails/guess")
async def guess(first_name: str = Query(alias="firstName"), last_name: str = Query(alias="lastName"), domain: str = Query(), current: Current = None):
    return normalize.guess_email_patterns(first_name, last_name, normalize.domain_of(domain) or domain)


@router.get("/saved-views", response_model=list[SavedViewOut])
async def list_views(current: Current, db: DB, module: str | None = None):
    stmt = select(SavedView).where(SavedView.user_id == current.id)
    if module:
        stmt = stmt.where(SavedView.module == module)
    return (await db.execute(stmt.order_by(SavedView.name))).scalars().all()


@router.post("/saved-views", response_model=SavedViewOut, status_code=201)
async def create_view(body: SavedViewIn, current: Current, db: DB):
    view = SavedView(user_id=current.id, **body.model_dump())
    db.add(view)
    await db.flush()
    return view


@router.delete("/saved-views/{view_id}", response_model=Message)
async def delete_view(view_id: uuid.UUID, current: Current, db: DB):
    await db.execute(delete(SavedView).where(SavedView.id == view_id, SavedView.user_id == current.id))
    return Message(message="Vue supprimée.")
