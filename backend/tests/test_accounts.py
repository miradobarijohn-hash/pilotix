import random

from tests.conftest import login, make_user  # noqa: F401

ACC = {
    "name": "AroTech Solutions", "sector": "informatique", "city": "Antananarivo", "employees": 85,
    "estimatedBudget": 24_000_000, "offerType": "Service", "expectedOffer": "Migration cloud",
    "needSummary": "Migration cloud et support des postes", "engagement": 70, "needIntensity": 80, "urgency": 60,
    "contact": {"firstName": "lova", "lastName": "RAKOTOMALALA", "jobTitle": "DSI", "email": "Lova@arotech.example",
                "phone": "034 12 345 67", "consent": {"basis": "intérêt légitime", "source": "Salon professionnel"}},
}
ICP = {"name": "Services IT", "offerType": "Service", "sectors": ["Technologie", "Finance"], "minEmployees": 10,
       "maxEmployees": 450, "minBudget": 8_000_000, "keywords": ["cloud", "migration", "support"]}


async def test_create_normalizes_and_scores(client, manager):
    _, h = manager
    assert (await client.post("/api/v1/icp-profiles", headers=h, json=ICP)).status_code == 201
    r = await client.post("/api/v1/accounts", headers=h, json=ACC)
    assert r.status_code == 201, r.text
    a = r.json()
    assert a["sector"] == "Technologie"
    c = a["primaryContact"]
    assert c["firstName"] == "Lova" and c["lastName"] == "Rakotomalala"
    assert c["email"] == "lova@arotech.example"
    assert c["phone"] == "+261 34 12 345 67"
    assert c["consents"][0]["source"] == "Salon professionnel"
    assert a["scoreValue"] is not None and a["dataQuality"] > 50
    # R5 : la somme des contributions égale le score affiché.
    score = (await client.get(f"/api/v1/accounts/{a['id']}/score", headers=h)).json()
    rules = score["rules"]
    assert round(sum(c["impact"] for c in rules["contributions"]), 2) == rules["value"]
    assert all(c["explanation"] for c in rules["contributions"])


async def test_commercial_scope_returns_404(client, manager, rep, rep2):
    _, h1 = rep
    _, h2 = rep2
    a = (await client.post("/api/v1/accounts", headers=h1, json={"name": "Groupe Vola"})).json()
    assert (await client.get(f"/api/v1/accounts/{a['id']}", headers=h1)).status_code == 200
    # R1 : un commercial ne voit pas la fiche d'un collègue (404, pas 403).
    assert (await client.get(f"/api/v1/accounts/{a['id']}", headers=h2)).status_code == 404
    assert (await client.patch(f"/api/v1/accounts/{a['id']}", headers=h2, json={"city": "X"})).status_code == 404
    listing = (await client.get("/api/v1/accounts", headers=h2)).json()
    assert listing["total"] == 0
    _, mh = manager
    assert (await client.get("/api/v1/accounts", headers=mh)).json()["total"] == 1


async def test_evaluator_sees_pseudonymized_and_cannot_write(client, manager, evaluator):
    _, mh = manager
    _, eh = evaluator
    a = (await client.post("/api/v1/accounts", headers=mh, json=ACC)).json()
    seen = (await client.get(f"/api/v1/accounts/{a['id']}", headers=eh)).json()
    assert seen["primaryContact"]["email"] is None
    assert seen["primaryContact"]["fullName"].startswith("Contact #")
    assert (await client.post("/api/v1/accounts", headers=eh, json={"name": "Test"})).status_code == 403


async def test_version_conflict(client, manager):
    _, h = manager
    a = (await client.post("/api/v1/accounts", headers=h, json={"name": "Banque Tsara"})).json()
    ok = await client.patch(f"/api/v1/accounts/{a['id']}", headers=h, json={"version": a["version"], "city": "Toamasina"})
    assert ok.status_code == 200
    stale = await client.patch(f"/api/v1/accounts/{a['id']}", headers=h, json={"version": a["version"], "city": "Mahajanga"})
    assert stale.status_code == 409


def make_csv() -> str:
    rnd = random.Random(7)
    lines = ["Entreprise;Prénom;Nom;Poste;E-mail;Téléphone;Secteur;Ville;Effectif"]
    for i in range(142):
        lines.append(f"Société {i:03d} Madagascar;Prénom{i};Nom{i};Directeur;contact{i}@societe{i}.example;"
                     f"034 {rnd.randint(10,99)} {rnd.randint(100,999)} {rnd.randint(10,99)};banque;Antananarivo;{rnd.randint(8,400)}")
    for i in range(5):  # doublons exacts de lignes existantes
        lines.append(f"Société {i:03d} Madagascar;Prénom{i};Nom{i};Directeur;contact{i}@societe{i}.example;;banque;Antananarivo;50")
    for i in range(3):  # e-mails invalides
        lines.append(f"Autre {i};A;B;DG;pas-un-email-{i};;Santé;Antsirabe;20")
    return "\n".join(lines)


async def test_import_150_rows(client, manager):
    _, h = manager
    content = make_csv()
    prev = await client.post("/api/v1/accounts/import/preview", headers=h, data={"content": content})
    assert prev.status_code == 200, prev.text
    p = prev.json()
    assert p["mapping"]["Entreprise"] == "name" and p["mapping"]["Nom"] == "last_name" and p["mapping"]["E-mail"] == "email"
    assert p["stats"]["total"] == 150
    assert p["stats"]["duplicates"] == 5
    assert p["stats"]["invalidEmails"] == 3
    job = await client.post("/api/v1/accounts/import", headers=h, json={"content": content, "source": "Salon professionnel"})
    assert job.status_code == 202, job.text
    status = (await client.get(f"/api/v1/jobs/{job.json()['id']}", headers=h)).json()
    assert status["status"] == "done", status
    assert status["result"]["created"] == 142  # R4
    listing = (await client.get("/api/v1/accounts?pageSize=1", headers=h)).json()
    assert listing["total"] == 142
    first = listing["items"][0]
    assert first["sector"] == "Banque" and first["scoreValue"] is not None


async def test_duplicates_merge_and_suppression(client, manager):
    _, h = manager
    a = (await client.post("/api/v1/accounts", headers=h, json={"name": "MadaLogistique SARL", "website": "madalog.example",
                                                                 "contact": {"email": "rina@madalog.example", "consent": {"source": "Site"}}})).json()
    b = (await client.post("/api/v1/accounts", headers=h, json={"name": "Mada Logistique", "city": "Toamasina", "website": "https://www.madalog.example"})).json()
    dups = (await client.get("/api/v1/accounts/duplicates", headers=h)).json()
    assert len(dups) == 1 and "même domaine" in dups[0]["reasons"]
    merged = (await client.post("/api/v1/accounts/merge", headers=h, json={"keepId": a["id"], "mergeId": b["id"]})).json()
    assert merged["city"] == "Toamasina"
    assert (await client.get(f"/api/v1/accounts/{b['id']}", headers=h)).status_code == 404
    # Suppression RGPD : l'e-mail passe en liste d'exclusion, un nouvel ajout est refusé.
    assert (await client.delete(f"/api/v1/accounts/{a['id']}", headers=h)).status_code == 200
    again = await client.post("/api/v1/accounts", headers=h, json={"name": "Nouvelle", "contact": {"email": "rina@madalog.example"}})
    assert again.status_code == 409


async def test_convert_requires_contact_need_and_basis(client, manager):
    _, h = manager
    bare = (await client.post("/api/v1/accounts", headers=h, json={"name": "DataPlus Mada"})).json()
    r = await client.post(f"/api/v1/accounts/{bare['id']}/convert", headers=h, json={})
    assert r.status_code == 422 and "aucun contact" in r.json()["detail"]
    full = (await client.post("/api/v1/accounts", headers=h, json=ACC)).json()
    r = await client.post(f"/api/v1/accounts/{full['id']}/convert", headers=h, json={"amount": 10_000_000})
    assert r.status_code == 201 and r.json()["stage"] == "Découverte"


async def test_enrich_from_text_and_accept(client, manager):
    _, h = manager
    a = (await client.post("/api/v1/accounts", headers=h, json={"name": "Clinique Santé Plus"})).json()
    text = ("Clinique Santé Plus, établissement de santé privé situé à Antsirabe, emploie 120 salariés. "
            "Contact : +261 34 11 222 33. https://www.linkedin.com/company/sante-plus")
    r = (await client.post(f"/api/v1/accounts/{a['id']}/enrich", headers=h, json={"text": text})).json()
    fields = {p["field"]: p for p in r["proposals"]}
    assert fields["city"]["value"] == "Antsirabe" and fields["employees"]["value"] == "120"
    assert all(p["source"] for p in r["proposals"])
    acc = (await client.post(f"/api/v1/enrichment/{fields['employees']['id']}/accept", headers=h)).json()
    assert acc["status"] == "accepted"
    assert (await client.get(f"/api/v1/accounts/{a['id']}", headers=h)).json()["employees"] == 120


async def test_simulate_and_summary_fallback(client, manager):
    _, h = manager
    await client.post("/api/v1/icp-profiles", headers=h, json=ICP)
    a = (await client.post("/api/v1/accounts", headers=h, json=ACC)).json()
    base = a["scoreValue"]
    sim = (await client.post("/api/v1/scoring/simulate", headers=h, json={"accountId": a["id"], "changes": {"engagement": 0}})).json()
    assert sim["rules"]["value"] < base
    after = (await client.get(f"/api/v1/accounts/{a['id']}", headers=h)).json()
    assert after["scoreValue"] == base and after["updatedAt"] == a["updatedAt"]  # rien n'est enregistré
    s = (await client.post(f"/api/v1/accounts/{a['id']}/summary", headers=h)).json()
    assert s["method"] == "template" and "AroTech" in s["summary"]


async def test_verify_email(client, manager):
    _, h = manager
    r = (await client.post("/api/v1/emails/verify", headers=h, json={"emails": ["pas-valide", "a@b.example", "x@yopmail.com"]})).json()
    assert [x["status"] for x in r] == ["invalid", "risky", "invalid"]
