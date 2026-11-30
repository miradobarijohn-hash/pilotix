from datetime import UTC, datetime

from app.db.session import SessionLocal
from app.models import AuditEvent


async def test_audit_chain_detects_tampering(client, manager):
    _, h = manager
    await client.post("/api/v1/accounts", headers=h, json={"name": "Agrisud"})
    ok = (await client.get("/api/v1/audit/verify", headers=h)).json()
    assert ok["valid"] is True and ok["checked"] >= 2
    async with SessionLocal() as db:
        ev = (await db.get(AuditEvent, 2))
        ev.detail = "modifié après coup"
        await db.commit()
    broken = (await client.get("/api/v1/audit/verify", headers=h)).json()
    assert broken["valid"] is False and broken["brokenAt"] == 2


async def test_dsr_erasure_r11(client, manager):
    _, h = manager
    acc = (await client.post("/api/v1/accounts", headers=h, json={"name": "Hôtel Soa", "contact": {"firstName": "Fara", "email": "fara@soa.example",
                                                                                                 "consent": {"source": "Site web"}}})).json()
    cid = acc["primaryContact"]["id"]
    export = (await client.get(f"/api/v1/contacts/{cid}/export", headers=h)).json()
    assert export["person"]["email"] == "fara@soa.example" and export["legalBasis"][0]["source"] == "Site web"
    req = (await client.post("/api/v1/compliance/requests", headers=h, json={"requesterEmail": "fara@soa.example", "type": "effacement"})).json()
    assert req["contactId"] == cid and req["daysLeft"] == 30
    closed = (await client.post(f"/api/v1/compliance/requests/{req['id']}/close", headers=h, json={"response": "Données effacées."})).json()
    assert closed["status"] == "close"
    account = (await client.get(f"/api/v1/accounts/{acc['id']}", headers=h)).json()
    assert account["contacts"] == []
    again = await client.post("/api/v1/accounts", headers=h, json={"name": "Hôtel Soa 2", "contact": {"email": "fara@soa.example"}})
    assert again.status_code == 409  # réimport bloqué par la liste d'exclusion


async def test_dashboard_insights_copilot(client, manager, rep):
    _, mh = manager
    _, rh = rep
    acc = (await client.post("/api/v1/accounts", headers=rh, json={"name": "Groupe Vola", "kind": "client"})).json()
    await client.post("/api/v1/sales", headers=rh, json={"accountId": acc["id"], "item": "Support annuel", "kind": "Service", "amount": 9_600_000, "status": "Confirmée"})
    d = (await client.get("/api/v1/dashboard?period=30j", headers=mh)).json()
    revenue = next(k for k in d["kpis"] if k["key"] == "revenue")
    assert revenue["value"] == 9_600_000 and len(d["monthlyTrend"]) == 6 and d["funnel"][0]["step"] == "Importés"
    cp = (await client.post("/api/v1/copilot/ask", headers=rh, json={"question": "Quel commercial est le plus actif ?"})).json()
    assert cp["tool"] == "commercial_performance" and cp["method"] == "mots-clés" and "Miora" in cp["answer"]
    off = (await client.post("/api/v1/copilot/ask", headers=rh, json={"question": "Quelle est la météo ?"})).json()
    assert off["tool"] is None
    assert (await client.get("/api/v1/insights", headers=mh)).status_code == 200
    assert (await client.get("/api/v1/actions/next", headers=rh)).status_code == 200


async def test_settings_and_cron(client, manager, rep):
    _, mh = manager
    _, rh = rep
    r = await client.put("/api/v1/settings/ai", headers=mh, json={"minQuality": 70, "forbiddenWords": ["gratuit"], "aiDisclosure": True})
    assert r.status_code == 200 and r.json()["minQuality"] == 70
    assert (await client.put("/api/v1/settings/ai", headers=rh, json={"minQuality": 10})).status_code == 403
    assert (await client.post("/api/v1/internal/cron/tick")).status_code == 404
    tick = await client.post("/api/v1/internal/cron/tick", headers={"X-Cron-Secret": "test-cron-secret"})
    assert tick.status_code == 200 and "dispatch_sequences" in tick.json()["queued"]
    again = (await client.post("/api/v1/internal/cron/tick", headers={"X-Cron-Secret": "test-cron-secret"})).json()
    assert "dispatch_sequences" not in again["queued"]  # idempotent : intervalle respecté


async def test_ml_training_activation_and_explanation(client, manager, evaluator):
    """Entraînement réduit (régression logistique) : enregistrement, activation, score ML expliqué."""
    _, mh = manager
    _, eh = evaluator
    from app.ai import training
    from app.services import lab

    df = training.generate_synthetic(600)
    trained = training.train_one("régression logistique", df, "test")
    async with SessionLocal() as db:
        mv = await lab.register(db, trained)
        await db.commit()
    models = (await client.get("/api/v1/lab/models", headers=eh)).json()["models"]
    assert models[0]["metrics"]["baselines"]["hasard"] > 0
    assert (await client.post(f"/api/v1/lab/models/{mv.id}/activate", headers=eh, json={"confirm": True})).status_code == 403
    assert (await client.post(f"/api/v1/lab/models/{mv.id}/activate", headers=mh, json={"confirm": True})).status_code == 200
    await client.put("/api/v1/scoring/config", headers=mh, json={"method": "ml"})
    acc = (await client.post("/api/v1/accounts", headers=mh, json={"name": "MadaLogistique", "sector": "Logistique", "employees": 120,
                                                                  "engagement": 70, "offerType": "Service"})).json()
    score = (await client.get(f"/api/v1/accounts/{acc['id']}/score", headers=mh)).json()
    ml = score["ml"]
    assert ml and ml["ciLow"] <= ml["probability"] <= ml["ciHigh"]
    assert round(ml["baseValue"] + sum(c["impact"] for c in ml["contributions"])) == ml["value"]
    thr = (await client.get(f"/api/v1/lab/models/{mv.id}/threshold?value=0.2", headers=eh)).json()
    assert set(thr["confusion"]) == {"tp", "fp", "tn", "fn"}
    card = (await client.get(f"/api/v1/lab/models/{mv.id}/card.md", headers=eh)).text
    assert "Données d'exemple fictives" in card or "synthétiques" in card
    explain = (await client.get(f"/api/v1/lab/explain/{acc['id']}", headers=eh)).json()
    assert explain["name"].startswith("Prospect #") and explain["counterfactuals"]["suggestions"]
    assert datetime.now(UTC)
