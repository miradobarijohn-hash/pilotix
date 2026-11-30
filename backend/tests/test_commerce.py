from datetime import date

from app.integrations import email as email_mod


async def setup_catalog(client, h):
    laptop = (await client.post("/api/v1/products", headers=h, json={
        "reference": "PR-014", "name": "Lenovo ThinkPad E14", "category": "Ordinateurs", "kind": "Produit",
        "price": 5_700_000, "cost": 4_600_000, "minimum": 3, "initialQuantity": 10, "supplier": "Distri Mada"})).json()
    firewall = (await client.post("/api/v1/products", headers=h, json={
        "reference": "PR-013", "name": "Firewall FortiGate 60F", "category": "Cybersécurité", "kind": "Produit",
        "price": 8_750_000, "cost": 7_000_000, "minimum": 1, "initialQuantity": 4})).json()
    support = (await client.post("/api/v1/products", headers=h, json={
        "reference": "SV-002", "name": "Support annuel", "category": "Support", "kind": "Service", "price": 3_000_000})).json()
    return laptop, firewall, support


async def make_account(client, h, name="Banque Tsara"):
    return (await client.post("/api/v1/accounts", headers=h, json={
        "name": name, "contact": {"firstName": "Haja", "lastName": "Raveloson", "email": "haja@tsara.example",
                                  "consent": {"source": "Client existant", "basis": "contrat"}}})).json()


async def stock_of(client, h, product_id):
    items = (await client.get("/api/v1/stock", headers=h)).json()["items"]
    return next(i for i in items if i["productId"] == product_id)


async def test_quote_to_paid_invoice_r2(client, manager):
    _, h = manager
    laptop, firewall, support = await setup_catalog(client, h)
    acc = await make_account(client, h)
    q = await client.post("/api/v1/quotes", headers=h, json={"accountId": acc["id"], "taxRate": 20, "lines": [
        {"productId": laptop["id"], "quantity": 3, "discountPct": 5},
        {"productId": firewall["id"], "quantity": 1},
        {"productId": support["id"], "quantity": 1}]})
    assert q.status_code == 201, q.text
    q = q.json()
    net = round(3 * 5_700_000 * 0.95) + 8_750_000 + 3_000_000
    assert q["subtotal"] == 3 * 5_700_000 + 8_750_000 + 3_000_000
    assert q["taxAmount"] == round(net * 0.2) and q["total"] == net + round(net * 0.2)
    assert q["number"] == f"DEV-{date.today().year}-0001"
    q2 = (await client.post("/api/v1/quotes", headers=h, json={"accountId": acc["id"], "lines": [{"productId": support["id"], "quantity": 1}]})).json()
    assert q2["number"] == f"DEV-{date.today().year}-0002"

    sent = await client.post(f"/api/v1/quotes/{q['id']}/send", headers=h, json={})
    assert sent.status_code == 200, sent.text
    assert email_mod.outbox[-1]["attachments"] == [f"{q['number']}.pdf"]
    locked = await client.patch(f"/api/v1/quotes/{q['id']}", headers=h, json={"notes": "x"})
    assert locked.status_code == 409

    acc_q = (await client.post(f"/api/v1/quotes/{q['id']}/accept", headers=h)).json()
    assert acc_q["status"] == "Accepté"
    s = await stock_of(client, h, laptop["id"])
    assert (s["onHand"], s["reserved"], s["available"]) == (10, 3, 7)

    inv = (await client.post(f"/api/v1/invoices/from-quote/{q['id']}", headers=h)).json()
    assert inv["status"] == "Brouillon" and inv["total"] == q["total"] and inv["number"] is None
    issued = (await client.post(f"/api/v1/invoices/{inv['id']}/issue", headers=h)).json()
    assert issued["number"] == f"FAC-{date.today().year}-0001" and issued["status"] == "Impayée"
    s = await stock_of(client, h, laptop["id"])
    assert (s["onHand"], s["reserved"]) == (7, 0)  # réservé puis sorti

    # R3 : facture émise non modifiable
    r3 = await client.patch(f"/api/v1/invoices/{inv['id']}", headers=h, json={"terms": "x"})
    assert r3.status_code == 409 and "avoir" in r3.json()["detail"]

    half = issued["total"] // 2
    p1 = (await client.post(f"/api/v1/invoices/{inv['id']}/payments", headers=h, json={"amount": half, "method": "Virement"})).json()
    assert p1["status"] == "Partiellement payée" and p1["balance"] == issued["total"] - half
    too_much = await client.post(f"/api/v1/invoices/{inv['id']}/payments", headers=h, json={"amount": issued["total"], "method": "Virement"})
    assert too_much.status_code == 400
    p2 = (await client.post(f"/api/v1/invoices/{inv['id']}/payments", headers=h, json={"amount": issued["total"] - half, "method": "Mobile Money"})).json()
    assert p2["status"] == "Payée" and p2["balance"] == 0

    sales = (await client.get("/api/v1/sales", headers=h)).json()
    assert sales["total"] == 3 and all(s["status"] == "Confirmée" for s in sales["items"])
    account = (await client.get(f"/api/v1/accounts/{acc['id']}", headers=h)).json()
    assert account["kind"] == "client" and account["lifetimeRevenue"] == issued["total"]
    pdf = (await client.get(f"/api/v1/invoices/{inv['id']}/pdf", headers=h)).json()
    assert pdf["url"]


async def test_approval_threshold_and_credit_note(client, manager, rep):
    _, mh = manager
    _, rh = rep
    laptop, _, _ = await setup_catalog(client, mh)
    acc = await make_account(client, rh, "Groupe Vola")
    q = (await client.post("/api/v1/quotes", headers=rh, json={"accountId": acc["id"], "lines": [{"productId": laptop["id"], "quantity": 2, "discountPct": 25}]})).json()
    assert q["needsApproval"] is True
    blocked = await client.post(f"/api/v1/quotes/{q['id']}/send", headers=rh, json={})
    assert blocked.status_code == 409
    assert (await client.post(f"/api/v1/quotes/{q['id']}/approve", headers=rh)).status_code == 403
    assert (await client.post(f"/api/v1/quotes/{q['id']}/approve", headers=mh)).status_code == 200
    await client.post(f"/api/v1/quotes/{q['id']}/accept", headers=rh)
    inv = (await client.post(f"/api/v1/invoices/from-quote/{q['id']}", headers=rh)).json()
    await client.post(f"/api/v1/invoices/{inv['id']}/issue", headers=rh)
    credit = await client.post(f"/api/v1/invoices/{inv['id']}/credit-note", headers=rh, json={"reason": "Erreur de remise", "restock": True})
    assert credit.status_code == 201
    c = credit.json()
    assert c["kind"] == "avoir" and c["total"] < 0 and c["number"].startswith("AV-")
    original = (await client.get(f"/api/v1/invoices/{inv['id']}", headers=rh)).json()
    assert original["status"] == "Annulée par avoir"
    s = await stock_of(client, mh, laptop["id"])
    assert s["onHand"] == 10  # retour en stock


async def test_stock_rules(client, manager):
    _, h = manager
    laptop, _, _ = await setup_catalog(client, h)
    item = await stock_of(client, h, laptop["id"])
    neg = await client.post("/api/v1/stock/movements", headers=h, json={"stockItemId": item["id"], "kind": "Sortie", "quantity": 50, "reason": "Test"})
    assert neg.status_code == 409
    entry = (await client.post("/api/v1/stock/movements", headers=h, json={"stockItemId": item["id"], "kind": "Entrée", "quantity": 10,
                                                                        "reason": "Réception", "unitCost": 4_800_000})).json()
    assert entry["item"]["onHand"] == 20 and entry["item"]["avgCost"] == 4_700_000  # coût moyen pondéré
    inv = (await client.post("/api/v1/stock/inventory", headers=h, json={"counts": {item["id"]: 2}})).json()
    assert inv["adjustments"][0]["delta"] == -18
    s = await stock_of(client, h, laptop["id"])
    assert s["level"] == "faible"
    rep = (await client.get("/api/v1/stock/replenishment", headers=h)).json()
    assert any(r["productId"] == laptop["id"] for r in rep)
    moves = (await client.get(f"/api/v1/stock/movements?itemId={item['id']}", headers=h)).json()
    assert moves["total"] == 3  # stock initial, entrée, ajustement (la sortie refusée n'est pas enregistrée)


async def test_manual_sale_performance_and_export(client, manager, rep, rep2):
    _, mh = manager
    _, h1 = rep
    _, h2 = rep2
    laptop, firewall, _ = await setup_catalog(client, mh)
    a1 = await make_account(client, h1, "AroTech")
    a2 = await make_account(client, h2, "Agrisud")
    for pid in (laptop["id"], laptop["id"], firewall["id"]):
        r = await client.post("/api/v1/sales", headers=h1, json={"accountId": a1["id"], "productId": pid, "amount": 5_000_000, "status": "Confirmée"})
        assert r.status_code == 201, r.text
    await client.post("/api/v1/sales", headers=h2, json={"accountId": a2["id"], "productId": firewall["id"], "amount": 9_000_000, "status": "Confirmée"})
    perf = (await client.get("/api/v1/sales/performance", headers=mh)).json()["commercials"]
    assert perf[0]["owner"] == "Miora Randria" and perf[0]["transactions"] == 3 and perf[0]["rank"] == 1
    assert [p["item"] for p in perf[0]["topProducts"]] == ["Lenovo ThinkPad E14"]
    assert [p["item"] for p in perf[0]["leastProducts"]] == ["Firewall FortiGate 60F"]
    # Un commercial ne voit que ses ventes.
    assert (await client.get("/api/v1/sales", headers=h2)).json()["total"] == 1
    csv = await client.get("/api/v1/sales/export.csv", headers=mh)
    assert csv.text.startswith("﻿Référence;Client") and csv.text.count("\n") == 5
    sale_id = (await client.get("/api/v1/sales", headers=h2)).json()["items"][0]["id"]
    no_reason = await client.post(f"/api/v1/sales/{sale_id}/cancel", headers=h2, json={"reason": ""})
    assert no_reason.status_code == 422
    ok = await client.post(f"/api/v1/sales/{sale_id}/cancel", headers=h2, json={"reason": "Commande annulée par le client"})
    assert ok.json()["status"] == "Annulée"


async def test_pipeline_and_tasks(client, manager):
    _, h = manager
    acc = await make_account(client, h, "MadaLogistique")
    o = (await client.post("/api/v1/opportunities", headers=h, json={"accountId": acc["id"], "name": "Équipement 3 agences", "amount": 31_600_000, "stage": "Proposition"})).json()
    assert o["probability"] == 55 and o["weightedAmount"] == round(31_600_000 * 0.55)
    lost = await client.post(f"/api/v1/opportunities/{o['id']}/move", headers=h, json={"stage": "Perdue"})
    assert lost.status_code == 422
    won = (await client.post(f"/api/v1/opportunities/{o['id']}/move", headers=h, json={"stage": "Gagnée"})).json()
    assert won["probability"] == 100 and "suggestion" in won
    board = (await client.get("/api/v1/opportunities?includeClosed=true", headers=h)).json()
    assert next(c for c in board["columns"] if c["stage"] == "Gagnée")["count"] == 1
    t = (await client.post("/api/v1/tasks", headers=h, json={"title": "Rendez-vous de cadrage", "type": "Rendez-vous",
                                                            "accountId": acc["id"], "dueAt": "2030-01-15T07:30:00Z"})).json()
    assert (await client.get("/api/v1/tasks?view=upcoming", headers=h)).json()["total"] == 1
    ics = await client.get("/api/v1/tasks/calendar.ics", headers=h)
    assert "BEGIN:VEVENT" in ics.text and "DTSTART:20300115T073000Z" in ics.text
    done = (await client.patch(f"/api/v1/tasks/{t['id']}", headers=h, json={"done": True})).json()
    assert done["done"] is True


async def test_catalog_price_history_and_knowledge_sync(client, manager, rep):
    _, h = manager
    _, rh = rep
    laptop, _, _ = await setup_catalog(client, h)
    assert (await client.post("/api/v1/products", headers=rh, json={"reference": "X", "name": "Xx", "category": "Cc", "kind": "Service", "price": 1})).status_code == 403
    await client.patch(f"/api/v1/products/{laptop['id']}", headers=h, json={"price": 5_900_000})
    hist = (await client.get(f"/api/v1/products/{laptop['id']}/price-history", headers=h)).json()
    assert hist[0]["oldPrice"] == 5_700_000 and hist[0]["newPrice"] == 5_900_000
    products = (await client.get("/api/v1/products", headers=h)).json()
    assert products["total"] == 3 and products["items"][0]["margin"] > 0
