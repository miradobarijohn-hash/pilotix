"""Gestion des comptes par le Responsable : création avec mot de passe provisoire, changement obligatoire,
réinitialisation, modification de l'e-mail et suppression (anonymisation + transfert du portefeuille)."""

from tests.conftest import PASSWORD


async def _create(client, headers, email="nouveau@pilotix.example", role="commercial"):
    resp = await client.post("/api/v1/users", headers=headers, json={"email": email, "fullName": "Nouveau Compte", "role": role})
    assert resp.status_code == 201, resp.text
    return resp.json()


async def test_provisional_password_forces_change(client, manager):
    _, headers = manager
    created = await _create(client, headers)
    assert created["user"]["mustChangePassword"] is True and created["user"]["status"] == "active"
    temp = created["temporaryPassword"]
    login = await client.post("/api/v1/auth/login", json={"email": "nouveau@pilotix.example", "password": temp})
    assert login.status_code == 200 and login.json()["user"]["mustChangePassword"] is True
    h = {"Authorization": f"Bearer {login.json()['accessToken']}"}
    blocked = await client.get("/api/v1/accounts", headers=h)
    assert blocked.status_code == 403 and blocked.json()["code"] == "password_change_required"
    assert (await client.get("/api/v1/auth/me", headers=h)).status_code == 200
    same = await client.post("/api/v1/auth/password/change", headers=h, json={"currentPassword": temp, "newPassword": temp})
    assert same.status_code == 400
    ok = await client.post("/api/v1/auth/password/change", headers=h, json={"currentPassword": temp, "newPassword": "Mon-propre-secret-2026"})
    assert ok.status_code == 200
    assert (await client.get("/api/v1/accounts", headers=h)).status_code == 200


async def test_only_manager_creates_and_email_unique(client, manager, rep):
    _, mh = manager
    _, rh = rep
    assert (await client.post("/api/v1/users", headers=rh, json={"email": "x@pilotix.example", "fullName": "X X"})).status_code == 403
    await _create(client, mh)
    dup = await client.post("/api/v1/users", headers=mh, json={"email": "NOUVEAU@pilotix.example", "fullName": "Doublon"})
    assert dup.status_code == 409


async def test_reset_password_revokes_sessions(client, manager, rep):
    _, mh = manager
    user, rh = rep
    reset = await client.post(f"/api/v1/users/{user.id}/reset-password", headers=mh)
    assert reset.status_code == 200 and reset.json()["user"]["mustChangePassword"] is True
    assert (await client.get("/api/v1/auth/me", headers=rh)).status_code == 401
    old = await client.post("/api/v1/auth/login", json={"email": user.email, "password": PASSWORD})
    assert old.status_code == 401


async def test_update_email_and_self_protection(client, manager, rep):
    me, mh = manager
    user, _ = rep
    ok = await client.patch(f"/api/v1/users/{user.id}", headers=mh, json={"email": "Miora.Nouvelle@pilotix.example"})
    assert ok.status_code == 200 and ok.json()["email"] == "miora.nouvelle@pilotix.example"
    taken = await client.patch(f"/api/v1/users/{user.id}", headers=mh, json={"email": me.email})
    assert taken.status_code == 409
    self_role = await client.patch(f"/api/v1/users/{me.id}", headers=mh, json={"role": "commercial"})
    assert self_role.status_code == 409


async def test_delete_anonymizes_and_transfers_portfolio(client, manager, rep, rep2, evaluator):
    me, mh = manager
    user, rh = rep
    other, _ = rep2
    jury, _ = evaluator
    acc = await client.post("/api/v1/accounts", headers=rh, json={"name": "Compte de Miora", "kind": "prospect"})
    assert acc.status_code == 201, acc.text
    assert (await client.delete(f"/api/v1/users/{me.id}", headers=mh)).status_code == 409
    bad = await client.delete(f"/api/v1/users/{user.id}", headers=mh, params={"transferToId": str(jury.id)})
    assert bad.status_code == 400
    done = await client.delete(f"/api/v1/users/{user.id}", headers=mh, params={"transferToId": str(other.id)})
    assert done.status_code == 200 and done.json()["accounts"] == 1
    listed = [u["email"] for u in (await client.get("/api/v1/users", headers=mh)).json()]
    assert user.email not in listed
    moved = await client.get(f"/api/v1/accounts/{acc.json()['id']}", headers=mh)
    assert moved.json()["ownerId"] == str(other.id)
    assert (await client.post("/api/v1/auth/login", json={"email": user.email, "password": PASSWORD})).status_code == 401
    audit = await client.get("/api/v1/audit", headers=mh, params={"action": "user.deleted"})
    assert audit.json()["total"] == 1
