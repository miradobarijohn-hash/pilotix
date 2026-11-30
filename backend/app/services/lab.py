"""Laboratoire IA : registre des modèles, dérive, explications, contrefactuels, qualité des textes, usage du LLM."""

import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import numpy as np
from scipy import stats as sstats
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import features as feat
from app.ai import ml, training
from app.integrations import storage
from app.models import Account, LlmCall, ModelVersion, OutreachMessage, Reply, Score
from app.services import audit, scoring


async def register(db: AsyncSession, trained: training.Trained, activate: bool = False, actor_label: str = "entraînement") -> ModelVersion:
    if storage.using_cloudinary():
        stored = await storage.put(trained.payload, "models", f"{trained.name}.joblib", private=True)
        path = f"cloudinary:{stored.public_id}"
    else:
        target = ml.model_dir() / f"{trained.name}.joblib"
        target.write_bytes(trained.payload)
        path = f"local:{Path(target).resolve()}"
    mv = ModelVersion(name=trained.name, type=trained.kind, trained_at=datetime.now(UTC), dataset_label=training.DATASET_LABEL, synthetic=True,
                      train_rows=trained.train_rows, test_rows=trained.test_rows, features=feat.FEATURES, metrics=trained.metrics,
                      curves=trained.curves, fairness=trained.fairness, cv=trained.cv, artifact_path=path, artifact_sha256=trained.sha256,
                      card_md=trained.card_md, is_active=False)
    db.add(mv)
    await db.flush()
    if activate:
        await set_active(db, mv)
    await audit.record(db, "model.registered", "model", mv.id, actor_label=actor_label, after={"name": mv.name, "auc": trained.metrics["auc"]},
                       ai_meta={"type": mv.type})
    return mv


async def set_active(db: AsyncSession, mv: ModelVersion) -> None:
    await db.execute(update(ModelVersion).values(is_active=False))
    mv.is_active = True
    await db.flush()


def summary(mv: ModelVersion) -> dict:
    return {"id": mv.id, "name": mv.name, "type": mv.type, "trainedAt": mv.trained_at, "datasetLabel": mv.dataset_label, "synthetic": mv.synthetic,
            "trainRows": mv.train_rows, "testRows": mv.test_rows, "isActive": mv.is_active, "metrics": {k: v for k, v in mv.metrics.items() if k != "drift"},
            "cv": mv.cv, "drift": (mv.metrics or {}).get("drift")}


def rules_reference() -> dict:
    return {"id": None, "name": "règles-v2.0", "type": "règles", "isActive": None,
            "note": "Référence : scoring par règles pondérées (barème Pilotix). Son AUC est mesurée sur le même test dans « baselines »."}


async def drift_check(db: AsyncSession) -> dict | None:
    """PSI de chaque variable entre l'entraînement et les prospects actuels, et AUC sur les issues récentes."""
    mv = await scoring.active_model(db)
    if not mv:
        return None
    baseline = (mv.curves or {}).get("driftBaseline") or {}
    recent = (await db.execute(select(Score.features).where(Score.method == "ml", Score.computed_at >= datetime.now(UTC) - timedelta(days=30))
                               .order_by(Score.computed_at.desc()).limit(5000))).scalars().all()
    rows = [r for r in recent if r]
    psis = {}
    if len(rows) >= 30:
        for f in feat.NUMERIC:
            b = baseline.get(f)
            if not b or len(b["edges"]) < 2:
                continue
            vals = np.array([r.get(f, 0) for r in rows], dtype=float)
            counts, _ = np.histogram(np.clip(vals, b["edges"][0], b["edges"][-1]), bins=b["edges"])
            psis[f] = round(training.psi(b["dist"], list(counts / len(vals))), 4)
    # AUC sur les issues récentes : réponse positive dans les 30 jours après un envoi.
    outcomes = (await db.execute(select(Account.id, func.max(Reply.received_at).filter(Reply.label == "intéressé"))
                                 .join(OutreachMessage, OutreachMessage.account_id == Account.id)
                                 .outerjoin(Reply, Reply.account_id == Account.id)
                                 .where(OutreachMessage.status == "envoyé", OutreachMessage.sent_at >= datetime.now(UTC) - timedelta(days=120))
                                 .group_by(Account.id))).all()
    auc_recent = None
    if outcomes:
        probs = dict((await db.execute(select(Score.account_id, func.max(Score.probability)).where(
            Score.method == "ml", Score.account_id.in_([o[0] for o in outcomes])).group_by(Score.account_id))).all())
        y = [1 if o[1] else 0 for o in outcomes if o[0] in probs]
        p = [probs[o[0]] for o in outcomes if o[0] in probs]
        if len(set(y)) == 2 and len(y) >= 30:
            from sklearn.metrics import roc_auc_score

            auc_recent = round(float(roc_auc_score(y, p)), 4)
    alert = any(v > 0.2 for v in psis.values()) or (auc_recent is not None and auc_recent < mv.metrics.get("auc", 0) - 0.05)
    history = ((mv.metrics or {}).get("drift") or {}).get("history", [])
    entry = {"checkedAt": datetime.now(UTC).isoformat(), "maxPsi": max(psis.values(), default=None), "aucRecent": auc_recent, "samples": len(rows)}
    drift = {"psi": psis, "aucRecent": auc_recent, "aucTraining": mv.metrics.get("auc"), "alert": alert, "samples": len(rows),
             "checkedAt": entry["checkedAt"], "history": (history + [entry])[-52:],
             "rule": "Alerte si un PSI dépasse 0,2 ou si l'AUC récente perd plus de 0,05 point.",
             "note": None if len(rows) >= 30 else "Moins de 30 scores récents : dérive non calculable."}
    mv.metrics = {**mv.metrics, "drift": drift}
    return drift


def threshold_view(mv: ModelVersion, t: float) -> dict:
    sample = (mv.curves or {}).get("testSample") or {}
    y, p = np.array(sample.get("y", [])), np.array(sample.get("p", []))
    if not len(y):
        return {}
    return training.threshold_metrics(y, p, t)


async def counterfactuals(db: AsyncSession, account: Account) -> dict:
    """Ce qu'il faudrait changer, de façon réaliste, pour que le prospect devienne « chaud »."""
    cfg = await scoring.get_config(db, account.organization_id)
    base = (await scoring.score_accounts(db, [account], persist=False))[account.id]
    method = "ml" if base["ml"] and cfg.get("method") == "ml" else "rules"
    current_value = (base["ml"] if method == "ml" else base["rules"])["value"]
    options = {
        "engagement": ("Obtenir une réponse ou un échange (engagement +30)", lambda a: setattr(a, "engagement", min(100, (a.engagement or 0) + 30))),
        "need": ("Confirmer le besoin (intensité +30)", lambda a: setattr(a, "need_intensity", min(100, (a.need_intensity or 0) + 30))),
        "urgency": ("Identifier une échéance ou un signal (urgence +40)", lambda a: setattr(a, "urgency", min(100, (a.urgency or 0) + 40))),
        "budget": ("Confirmer un budget au niveau du profil idéal", lambda a: setattr(a, "estimated_budget", max(a.estimated_budget or 0, 10_000_000))),
    }
    original = {k: getattr(account, k) for k in ("engagement", "need_intensity", "urgency", "estimated_budget", "data_quality")}
    results = []
    combos = [[k] for k in options] + [[a, b] for i, a in enumerate(options) for b in list(options)[i + 1:]]
    try:
        for combo in combos:
            for k in combo:
                options[k][1](account)
            res = (await scoring.score_accounts(db, [account], persist=False))[account.id]
            value = (res["ml"] if method == "ml" and res["ml"] else res["rules"])["value"]
            results.append({"changes": [options[k][0] for k in combo], "newScore": value, "gain": value - current_value,
                            "becomesHot": value >= cfg["hotThreshold"]})
            for k, v in original.items():
                setattr(account, k, v)
    finally:
        for k, v in original.items():
            setattr(account, k, v)  # restauration : rien n'est enregistré
    hot = sorted([r for r in results if r["becomesHot"]], key=lambda r: (len(r["changes"]), -r["gain"]))
    best = hot[:3] or sorted(results, key=lambda r: -r["gain"])[:3]
    return {"method": method, "currentScore": current_value, "hotThreshold": cfg["hotThreshold"], "suggestions": best,
            "note": "Suggestions réalistes à vérifier : elles décrivent des actions commerciales, pas des données à modifier."}


def compare(a: dict, b: dict) -> list[dict]:
    ca = {c["feature"]: c["impact"] for c in a["contributions"]}
    cb = {c["feature"]: c["impact"] for c in b["contributions"]}
    labels = {c["feature"]: c["label"] for c in a["contributions"] + b["contributions"]}
    diffs = [{"feature": f, "label": labels[f], "a": ca.get(f, 0), "b": cb.get(f, 0), "difference": round(ca.get(f, 0) - cb.get(f, 0), 2)}
             for f in set(ca) | set(cb)]
    return sorted(diffs, key=lambda d: -abs(d["difference"]))


async def message_quality(db: AsyncSession, org_id: uuid.UUID) -> dict:
    msgs = (await db.execute(select(OutreachMessage).where(OutreachMessage.organization_id == org_id,
                                                           OutreachMessage.generation_method.in_(("llm", "template"))))).scalars().all()
    scores = [m.quality.get("globalScore") for m in msgs if m.quality.get("globalScore") is not None]
    hist = np.histogram(scores, bins=10, range=(0, 100))[0].tolist() if scores else [0] * 10
    flags: dict[str, int] = {}
    for m in msgs:
        for f in m.quality.get("flags", []):
            flags[f["kind"]] = flags.get(f["kind"], 0) + 1
    sent = [m for m in msgs if m.status == "envoyé"]
    pairs = [(m.quality["judge"]["score"], m.quality["humanScore"]) for m in msgs if m.quality.get("judge") and m.quality.get("humanScore") is not None]
    corr = None
    if len(pairs) >= 5:
        rho, pval = sstats.spearmanr([p[0] for p in pairs], [p[1] for p in pairs])
        corr = {"spearman": round(float(rho), 3), "pValue": round(float(pval), 4), "n": len(pairs)}
    criteria = {}
    for key in ("personalization", "accuracy", "tone", "length", "spamRisk", "readability"):
        vals = [m.quality.get(key) for m in msgs if m.quality.get(key) is not None]
        criteria[key] = round(float(np.mean(vals)), 1) if vals else None
    return {"count": len(msgs), "histogram": [{"from": i * 10, "to": i * 10 + 10, "count": c} for i, c in enumerate(hist)],
            "averages": criteria, "flags": flags,
            "outcomes": {"sentAsIs": sum(1 for m in sent if not m.edited_by_human), "sentEdited": sum(1 for m in sent if m.edited_by_human),
                         "rejected": sum(1 for m in msgs if m.status == "rejeté"), "pending": sum(1 for m in msgs if m.status in ("brouillon", "à valider"))},
            "judgeVsHuman": {"pairs": [{"judge": p[0], "human": p[1]} for p in pairs], "correlation": corr},
            "byMethod": {k: sum(1 for m in msgs if m.generation_method == k) for k in ("llm", "template")}}


async def llm_usage(db: AsyncSession, days: int = 30) -> dict:
    since = datetime.now(UTC) - timedelta(days=days)
    rows = (await db.execute(select(LlmCall.task, LlmCall.status, func.count(), func.sum(LlmCall.tokens_in), func.sum(LlmCall.tokens_out),
                                    func.avg(LlmCall.latency_ms), func.sum(LlmCall.cost_estimate))
                             .where(LlmCall.at >= since).group_by(LlmCall.task, LlmCall.status))).all()
    by_task: dict[str, dict] = {}
    for task, status, n, tin, tout, lat, cost in rows:
        t = by_task.setdefault(task, {"task": task, "calls": 0, "errors": 0, "cached": 0, "fallback": 0, "tokensIn": 0, "tokensOut": 0, "latencies": [], "cost": 0.0})
        t["calls"] += n
        t["errors"] += n if status == "error" else 0
        t["cached"] += n if status == "cached" else 0
        t["fallback"] += n if status == "fallback" else 0
        t["tokensIn"] += int(tin or 0)
        t["tokensOut"] += int(tout or 0)
        if status in ("ok", "fallback") and lat:
            t["latencies"].append(float(lat))
        t["cost"] += float(cost or 0)
    tasks = [{**{k: v for k, v in t.items() if k != "latencies"}, "avgLatencyMs": round(float(np.mean(t["latencies"]))) if t["latencies"] else None,
              "cost": round(t["cost"], 4)} for t in by_task.values()]
    day = func.date(LlmCall.at)
    daily = (await db.execute(select(day, func.count()).where(LlmCall.at >= since).group_by(day).order_by(day))).all()
    from app.ai import gateway

    return {"periodDays": days, "providerConfigured": gateway.is_available(), "tasks": sorted(tasks, key=lambda t: -t["calls"]),
            "daily": [{"day": d.isoformat(), "calls": n} for d, n in daily],
            "totals": {"calls": sum(t["calls"] for t in tasks), "errors": sum(t["errors"] for t in tasks), "costEstimate": round(sum(t["cost"] for t in tasks), 4)},
            "note": "Coût indicatif si l'offre devenait payante ; l'offre gratuite est limitée en requêtes par minute et par jour."}
