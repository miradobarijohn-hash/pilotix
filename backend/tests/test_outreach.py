import re
from datetime import UTC, datetime, timedelta

from sqlalchemy import update

from app.db.session import SessionLocal
from app.integrations import email as email_mod
from app.models import BuyingSignal, SequenceEnrollment

KB = ("# Migration cloud\n\nNexaTech accompagne la migration des serveurs vers le cloud en quatre semaines en moyenne. "
      "Notre équipe certifiée assure la sauvegarde quotidienne des données et un support local à Antananarivo.\n\n"
      "# Objection prix\n\nLorsque le budget est serré, nous proposons un démarrage par un audit de deux jours, facturé séparément.")


async def setup(client, h):
    doc = await client.post("/api/v1/knowledge/docs", headers=h, json={"title": "Offre migration cloud", "kind": "offre", "content": KB})
    assert doc.status_code == 201, doc.text
    acc = (await client.post("/api/v1/accounts", headers=h, json={
        "name": "AroTech Solutions", "sector": "Technologie", "city": "Antananarivo", "expectedOffer": "Migration cloud",
        "needSummary": "Migrer les serveurs vers le cloud", "contact": {"firstName": "Lova", "lastName": "Rakoto", "email": "lova@arotech.example",
                                                                        "jobTitle": "DSI", "consent": {"source": "Salon"}}})).json()
    async with SessionLocal() as db:
        db.add(BuyingSignal(account_id=acc["id"], type="recrutement", title="recrute un administrateur systèmes cloud", excerpt="Offre d'emploi publiée",
                            strength=0.8, confidence=0.9, verified=True, detected_at=datetime.now(UTC)))
        await db.commit()
    return doc.json(), acc


async def test_knowledge_search_and_ask(client, manager):
    _, h = manager
    doc, _ = await setup(client, h)
    detail = (await client.get(f"/api/v1/knowledge/docs/{doc['id']}", headers=h)).json()
    assert detail["indexStatus"] == "indexed" and detail["chunks"] == 2
    res = (await client.post("/api/v1/knowledge/search", headers=h, json={"query": "migration des serveurs cloud"})).json()["results"]
    assert res and res[0]["heading"] == "Migration cloud"
    ans = (await client.post("/api/v1/knowledge/ask", headers=h, json={"question": "Combien de temps dure une migration cloud ?"})).json()
    assert "quatre semaines" in ans["answer"] and ans["sources"]
    none = (await client.post("/api/v1/knowledge/ask", headers=h, json={"question": "Quel est le prix du café ?"})).json()
    assert none["answer"].startswith("Je ne sais pas")


async def test_generate_validate_send_r6(client, manager):
    _, h = manager
    _, acc = await setup(client, h)
    msgs = (await client.post("/api/v1/messages/generate", headers=h, json={"accountId": acc["id"], "variants": ["A", "B", "C"]})).json()
    assert len(msgs) == 3 and {m["variant"] for m in msgs} == {"A", "B", "C"}
    m = msgs[0]
    assert m["simulation"] is True  # pas de LLM en test : gabarits, signalés comme simulation
    assert "recrute" in m["body"] and "Lova" in m["body"]  # R6 : s'appuie sur le signal, variables remplies
    assert "[1]" in m["body"] and m["citations"] and all(c["verified"] for c in m["citations"])
    assert m["quality"]["globalScore"] > 0 and not m["quality"]["blocking"]
    blocked = await client.post(f"/api/v1/messages/{m['id']}/send", headers=h)
    assert blocked.status_code == 422 and "validé" in blocked.json()["detail"]
    v = await client.post(f"/api/v1/messages/{m['id']}/validate", headers=h)
    assert v.status_code == 200, v.text
    sent = (await client.post(f"/api/v1/messages/{m['id']}/send", headers=h)).json()
    assert sent["status"] == "envoyé"
    mail = email_mod.outbox[-1]
    assert "[1]" not in mail["text"]  # les marqueurs de citation restent internes
    assert "List-Unsubscribe" in mail["headers"] and "/api/v1/u/" in mail["text"]


async def test_unsourced_claim_blocks_sending_r7(client, manager):
    _, h = manager
    _, acc = await setup(client, h)
    m = (await client.post("/api/v1/messages/generate", headers=h, json={"accountId": acc["id"]})).json()[0]
    edited = (await client.patch(f"/api/v1/messages/{m['id']}", headers=h, json={
        "body": "Bonjour Lova,\n\nNous garantissons une réduction de 40 % de vos coûts informatiques.\n\nCordialement"})).json()
    kinds = {f["kind"] for f in edited["quality"]["flags"]}
    assert "promesse chiffrée" in kinds and edited["quality"]["sendable"] is False
    v = await client.post(f"/api/v1/messages/{m['id']}/validate", headers=h)
    assert v.status_code == 422
    leftover = (await client.patch(f"/api/v1/messages/{m['id']}", headers=h, json={"body": "Bonjour {{prenom}}, une question rapide ?"})).json()
    assert any(f["kind"] == "donnée manquante" for f in leftover["quality"]["blocking"])


async def _send_one(client, h, acc):
    m = (await client.post("/api/v1/messages/generate", headers=h, json={"accountId": acc["id"]})).json()[0]
    await client.post(f"/api/v1/messages/{m['id']}/validate", headers=h)
    return (await client.post(f"/api/v1/messages/{m['id']}/send", headers=h)).json()


async def test_reply_unsubscribe_r8_and_rules_r10(client, manager):
    _, h = manager
    _, acc = await setup(client, h)
    sent = await _send_one(client, h, acc)
    contact_id = acc["primaryContact"]["id"]
    r = (await client.post("/api/v1/replies/manual", headers=h, json={"contactId": contact_id, "body": "Merci de ne plus me contacter."})).json()
    assert r["label"] == "désinscription" and r["method"] == "modèle local"  # R10 : repli sans LLM (modèle local), signalé
    assert r["confidence"] >= 0.7
    account = (await client.get(f"/api/v1/accounts/{acc['id']}", headers=h)).json()
    assert account["primaryContact"]["unsubscribed"] is True  # R8
    audit = (await client.get("/api/v1/audit?action=contact.unsubscribed", headers=h)).json()
    assert audit["total"] == 1
    again = await client.post(f"/api/v1/messages/{sent['id']}/send", headers=h)
    assert again.status_code in (409, 422)


async def test_reply_interested_and_correction(client, manager):
    _, h = manager
    _, acc = await setup(client, h)
    await _send_one(client, h, acc)
    cid = acc["primaryContact"]["id"]
    r = (await client.post("/api/v1/replies/manual", headers=h, json={"contactId": cid,
                                                                      "body": "Volontiers, je suis disponible jeudi 14 mars pour un appel.\n\nLe 12 mars, NexaTech a écrit :\n> Bonjour"})).json()
    assert r["label"] == "intéressé" and r["extracted"]["proposedDate"]
    assert "Le 12 mars" not in r["body"]  # historique cité retiré
    assert r["suggestedAction"]["kind"] == "proposer rdv" and r["suggestedAction"]["draftReply"]
    tasks = (await client.get(f"/api/v1/tasks?accountId={acc['id']}", headers=h)).json()
    assert tasks["total"] == 1
    corrected = (await client.patch(f"/api/v1/replies/{r['id']}", headers=h, json={"label": "pas maintenant"})).json()
    assert corrected["label"] == "pas maintenant" and corrected["predictedLabel"] == "intéressé"
    resp = await client.post(f"/api/v1/replies/{r['id']}/respond", headers=h, json={"body": "Merci, je reviens vers vous en avril."})
    assert resp.status_code == 200


async def test_unsubscribe_link_r9(client, manager):
    _, h = manager
    _, acc = await setup(client, h)
    await _send_one(client, h, acc)
    link = re.search(r"(/api/v1/u/[\w.-]+)", email_mod.outbox[-1]["text"]).group(1)
    page = await client.get(link)
    assert page.status_code == 200 and "Désinscription confirmée" in page.text
    account = (await client.get(f"/api/v1/accounts/{acc['id']}", headers=h)).json()
    assert account["primaryContact"]["unsubscribed"] is True
    bad = await client.get("/api/v1/u/faux.jeton")
    assert bad.status_code == 404


async def test_sequence_enroll_dispatch_and_stop_on_reply(client, manager):
    _, h = manager
    _, acc = await setup(client, h)
    seq = (await client.post("/api/v1/sequences", headers=h, json={
        "name": "Relance cloud", "sendDays": [1, 2, 3, 4, 5, 6, 7], "sendFrom": "00:00", "sendTo": "23:59",
        "steps": [{"channel": "email", "delayDays": 0, "subjectTemplate": "Migration cloud pour {{entreprise}}",
                   "bodyTemplate": "Bonjour {{prenom}},\n\nAvez-vous un projet de migration cloud cette année ?\n\nCordialement,\nRova"},
                  {"channel": "linkedin", "delayDays": 3, "condition": "sans réponse", "bodyTemplate": "Bonjour {{prenom}}, ravi d'échanger."}]})).json()
    early = await client.post(f"/api/v1/sequences/{seq['id']}/enroll", headers=h, json={"accountIds": [acc["id"]]})
    assert early.status_code == 200
    sim = (await client.post(f"/api/v1/sequences/{seq['id']}/simulate", headers=h, json={"accountIds": [acc["id"]]})).json()
    assert sim["excluded"] and sim["excluded"][0]["reason"] == "déjà inscrit dans une séquence"
    act = await client.post(f"/api/v1/sequences/{seq['id']}/activate", headers=h)
    assert act.status_code == 200
    from app.workers.tasks import dispatch_sequences

    result = await dispatch_sequences({})
    assert result.get("sent") == 1, result
    assert email_mod.outbox[-1]["subject"] == "Migration cloud pour AroTech Solutions"
    stats = (await client.get(f"/api/v1/sequences/{seq['id']}", headers=h)).json()["stats"]
    assert stats["sent"] == 1
    # Une réponse arrête la séquence.
    await client.post("/api/v1/replies/manual", headers=h, json={"contactId": acc["primaryContact"]["id"], "body": "Nous avons déjà un prestataire."})
    enr = (await client.get(f"/api/v1/sequences/{seq['id']}/enrollments", headers=h)).json()
    assert enr[0]["status"] == "stopped" and enr[0]["stopReason"] == "réponse reçue"


async def test_sequence_guardrails(client, manager):
    _, h = manager
    _, acc = await setup(client, h)
    seq = (await client.post("/api/v1/sequences", headers=h, json={"name": "Séquence test", "steps": [{"channel": "email", "useAi": True}]})).json()
    await client.post(f"/api/v1/contacts/{acc['primaryContact']['id']}/unsubscribe", headers=h)
    res = (await client.post(f"/api/v1/sequences/{seq['id']}/enroll", headers=h, json={"accountIds": [acc["id"]]})).json()
    assert res["enrolled"] == 0 and res["excluded"][0]["reason"] == "désinscrit"


async def test_ai_step_waits_for_validation(client, manager):
    _, h = manager
    _, acc = await setup(client, h)
    seq = (await client.post("/api/v1/sequences", headers=h, json={"name": "IA", "sendDays": [1, 2, 3, 4, 5, 6, 7], "sendFrom": "00:00",
                                                                  "sendTo": "23:59", "steps": [{"channel": "email", "useAi": True}]})).json()
    await client.post(f"/api/v1/sequences/{seq['id']}/activate", headers=h)
    await client.post(f"/api/v1/sequences/{seq['id']}/enroll", headers=h, json={"accountIds": [acc["id"]]})
    from app.workers.tasks import dispatch_sequences

    result = await dispatch_sequences({})
    assert result.get("awaiting_validation") == 1
    queue = (await client.get("/api/v1/messages/review-queue", headers=h)).json()
    assert queue and queue[0]["status"] == "à valider"
    assert len(email_mod.outbox) == 0  # rien n'est parti sans validation humaine
    await client.post(f"/api/v1/messages/{queue[0]['id']}/validate", headers=h)
    await client.post(f"/api/v1/messages/{queue[0]['id']}/send", headers=h)
    enr = (await client.get(f"/api/v1/sequences/{seq['id']}/enrollments", headers=h)).json()
    assert enr[0]["status"] == "completed"


async def test_brevo_webhooks(client, manager):
    _, h = manager
    _, acc = await setup(client, h)
    sent = await _send_one(client, h, acc)
    async with SessionLocal() as db:
        from app.models import OutreachMessage

        provider_id = (await db.get(OutreachMessage, sent["id"])).provider_message_id
    url = "/api/v1/webhooks/brevo/test-webhook-secret"
    assert (await client.post("/api/v1/webhooks/brevo/mauvais", json={})).status_code == 404
    ev = {"event": "hard_bounce", "email": "lova@arotech.example", "message-id": provider_id, "ts_event": 1763560000, "id": 991}
    assert (await client.post(url, json=ev)).json()["processed"] == 1
    assert (await client.post(url, json=ev)).json()["processed"] == 0  # idempotent
    account = (await client.get(f"/api/v1/accounts/{acc['id']}", headers=h)).json()
    assert account["primaryContact"]["emailStatus"] == "invalid"
    inbound = {"items": [{"From": {"Address": "lova@arotech.example"}, "To": [{"Address": "prospection@pilotix.example"}],
                          "Subject": "Re: votre message", "RawTextBody": "Je suis absent jusqu'au 02/12, de retour le 02/12.",
                          "InReplyTo": provider_id, "Headers": {}}]}
    assert (await client.post("/api/v1/webhooks/brevo-inbound/test-webhook-secret", json=inbound)).json()["created"] == 1
    replies = (await client.get("/api/v1/replies", headers=h)).json()
    assert replies["items"][0]["label"] == "absence"


async def test_experiment_results_and_sample_size(client, manager):
    _, h = manager
    exp = (await client.post("/api/v1/experiments", headers=h, json={
        "name": "Objet court vs long", "hypothesis": "Un objet court augmente les réponses", "algorithm": "bandit Thompson",
        "targetSample": 50, "variants": [{"label": "A", "body": "Version A du message"}, {"label": "B", "body": "Version B du message"}]})).json()
    assert exp["conclusive"] is False and exp["warning"]
    async with SessionLocal() as db:
        from app.models import ExperimentVariant

        await db.execute(update(ExperimentVariant).where(ExperimentVariant.label == "A").values(sent=400, replies=12))
        await db.execute(update(ExperimentVariant).where(ExperimentVariant.label == "B").values(sent=400, replies=44))
        await db.commit()
    res = (await client.post(f"/api/v1/experiments/{exp['id']}/refresh-allocation", headers=h)).json()
    b = next(v for v in res["variants"] if v["label"] == "B")
    assert res["leader"] == "B" and b["probabilityToBeBest"] > 0.99 and res["conclusive"] is True
    assert b["allocation"] > 0.8 and len(res["allocationHistory"]) == 1
    win = (await client.post(f"/api/v1/experiments/{exp['id']}/declare-winner?label=B", headers=h)).json()
    assert win["winner"] == "B" and win["status"] == "terminée"
    ss = (await client.get("/api/v1/experiments/sample-size?baseline=0.08&mde=0.04", headers=h)).json()
    assert 800 < ss["perVariant"] < 1000


async def test_conversation_intent(client, manager):
    _, h = manager
    acc = (await client.post("/api/v1/accounts", headers=h, json={"name": "Banque Tsara", "kind": "client"})).json()
    conv = (await client.post("/api/v1/conversations", headers=h, json={"accountId": acc["id"], "channel": "WhatsApp"})).json()
    out = (await client.post(f"/api/v1/conversations/{conv['id']}/messages", headers=h,
                             json={"direction": "Entrant", "body": "Notre serveur ne fonctionne plus, pouvez-vous nous aider rapidement ?"})).json()
    a = out["messages"][0]["analysis"]
    assert a["intent"] == "Demande de support" and a["urgency"] == "Élevée" and a["method"] == "règles"


async def test_frequency_cap(client, manager):
    _, h = manager
    _, acc = await setup(client, h)
    for _ in range(3):
        assert (await _send_one(client, h, acc))["status"] == "envoyé"
    m = (await client.post("/api/v1/messages/generate", headers=h, json={"accountId": acc["id"]})).json()[0]
    await client.post(f"/api/v1/messages/{m['id']}/validate", headers=h)
    blocked = await client.post(f"/api/v1/messages/{m['id']}/send", headers=h)
    assert blocked.status_code == 422 and "pression commerciale" in blocked.json()["detail"]
    async with SessionLocal() as db:
        await db.execute(update(SequenceEnrollment).values(next_run_at=datetime.now(UTC) - timedelta(minutes=1)))
        await db.commit()
