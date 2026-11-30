"""Calcul et enregistrement des scores (règles et ML), pour un compte ou en masse."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import features as feat
from app.ai import ml
from app.models import Account, BuyingSignal, IcpProfile, ModelVersion, Organization, Score
from app.services import data_quality
from app.services.scoring_rules import DEFAULT_SCORING, score_rules, tier_of


async def get_config(db: AsyncSession, org_id: uuid.UUID) -> dict:
    org = await db.get(Organization, org_id)
    return {**DEFAULT_SCORING, **((org.settings or {}).get("scoring") or {})} if org else dict(DEFAULT_SCORING)


async def set_config(db: AsyncSession, org_id: uuid.UUID, cfg: dict) -> dict:
    org = await db.get(Organization, org_id)
    merged = {**await get_config(db, org_id), **cfg}
    org.settings = {**(org.settings or {}), "scoring": merged}
    return merged


async def active_model(db: AsyncSession) -> ModelVersion | None:
    return (await db.execute(select(ModelVersion).where(ModelVersion.is_active.is_(True)))).scalar_one_or_none()


def account_dict(a: Account) -> dict:
    return {
        "sector": a.sector, "employees": a.employees, "estimated_budget": a.estimated_budget,
        "need_summary": a.need_summary, "expected_offer": a.expected_offer, "engagement": a.engagement,
        "need_intensity": a.need_intensity, "urgency": a.urgency, "offer_type": a.offer_type, "origin": a.origin,
        "data_quality": a.data_quality, "last_contact_at": a.last_contact_at,
    }


def signal_dicts(signals: list[BuyingSignal]) -> list[dict]:
    return [{"title": s.title, "strength": s.strength, "verified": s.verified, "detected_at": s.detected_at, "type": s.type} for s in signals]


def pick_icp(icps: list[IcpProfile], offer_type: str | None) -> IcpProfile | None:
    return next((i for i in icps if i.offer_type == offer_type), icps[0] if icps else None)


async def score_accounts(db: AsyncSession, accounts: list[Account], persist: bool = True) -> dict[uuid.UUID, dict]:
    if not accounts:
        return {}
    if not persist:
        # Simulation : aucune écriture en base (les modifications en mémoire ne sont pas envoyées).
        with db.no_autoflush:
            return await _score(db, accounts, persist)
    return await _score(db, accounts, persist)


async def _score(db: AsyncSession, accounts: list[Account], persist: bool) -> dict[uuid.UUID, dict]:
    org_id = accounts[0].organization_id
    cfg = await get_config(db, org_id)
    icps = list((await db.execute(select(IcpProfile).where(IcpProfile.organization_id == org_id))).scalars())
    ids = [a.id for a in accounts]
    sigs = list((await db.execute(select(BuyingSignal).where(BuyingSignal.account_id.in_(ids)))).scalars())
    by_acc: dict[uuid.UUID, list] = {}
    for s in sigs:
        by_acc.setdefault(s.account_id, []).append(s)

    version = await active_model(db)
    model = None
    try:
        model = await ml.load_active(version)
    except Exception:
        model = None  # modèle illisible : on reste sur les règles

    now = datetime.now(UTC)
    results: dict[uuid.UUID, dict] = {}
    rule_rows, feature_rows = [], []
    for a in accounts:
        dq = data_quality.compute(a, a.contacts)
        a.data_quality = dq["score"]
        icp = pick_icp(icps, a.offer_type)
        sdicts = signal_dicts(by_acc.get(a.id, []))
        rules = score_rules(account_dict(a), icp, sdicts, cfg)
        rule_rows.append((a, rules))
        feature_rows.append(feat.build(account_dict(a), rules["icpMatch"], sdicts, now))

    ml_results = ml.predict(model, feature_rows) if model else [None] * len(accounts)
    for (a, rules), fr, mlr in zip(rule_rows, feature_rows, ml_results, strict=True):
        entry = {"rules": rules, "ml": None}
        if mlr:
            entry["ml"] = {**mlr, "tier": tier_of(mlr["value"], cfg), "method": "ml", "modelVersion": version.name}
        active = entry["ml"] if (cfg.get("method") == "ml" and entry["ml"]) else rules
        entry["active"] = active["method"]
        results[a.id] = entry
        if persist:
            a.score_value, a.score_tier = active["value"], active["tier"]
            for res in filter(None, (rules, entry["ml"])):
                db.add(Score(
                    account_id=a.id, method=res["method"], model_version=res["modelVersion"], value=res["value"],
                    tier=res["tier"], probability=res.get("probability"), ci_low=res.get("ciLow"), ci_high=res.get("ciHigh"),
                    base_value=res.get("baseValue", 0), contributions=res["contributions"],
                    features=fr if res["method"] == "ml" else {"icpMatch": rules["icpMatch"]}, computed_at=now,
                ))
    if persist:
        await db.flush()
    return results


async def score_one(db: AsyncSession, account: Account, persist: bool = True) -> dict:
    return (await score_accounts(db, [account], persist))[account.id]


async def latest_scores(db: AsyncSession, account_id: uuid.UUID) -> dict:
    out = {}
    for method in ("rules", "ml"):
        s = (await db.execute(select(Score).where(Score.account_id == account_id, Score.method == method)
                              .order_by(Score.computed_at.desc()).limit(1))).scalar_one_or_none()
        if s:
            out[method] = {
                "value": s.value, "tier": s.tier, "method": s.method, "modelVersion": s.model_version,
                "probability": s.probability, "ciLow": s.ci_low, "ciHigh": s.ci_high, "baseValue": s.base_value,
                "contributions": s.contributions, "computedAt": s.computed_at,
            }
    return out


async def rescore_all(db: AsyncSession, org_id: uuid.UUID, batch: int = 200) -> int:
    count, offset = 0, 0
    while True:
        rows = list((await db.execute(select(Account).where(Account.organization_id == org_id, Account.kind == "prospect")
                                      .order_by(Account.id).limit(batch).offset(offset))).scalars())
        if not rows:
            break
        await score_accounts(db, rows)
        await db.commit()
        count += len(rows)
        offset += batch
    return count
