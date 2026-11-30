import re

from app.integrations import email as email_mod
from tests.conftest import PASSWORD


async def test_login_me_and_wrong_password(client, manager):
    _, headers = manager
    me = await client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["role"] == "responsable"
    bad = await client.post("/api/v1/auth/login", json={"email": "responsable@pilotix.example", "password": "faux-mot-de-passe"})
    assert bad.status_code == 401
    assert bad.json()["detail"] == "Identifiants incorrects."
    unknown = await client.post("/api/v1/auth/login", json={"email": "inconnu@pilotix.example", "password": "x"})
    assert unknown.json()["detail"] == bad.json()["detail"]  # ne révèle pas si l'e-mail existe


async def test_login_lockout_after_5_failures(client, manager):
    codes = [
        (await client.post("/api/v1/auth/login", json={"email": "responsable@pilotix.example", "password": "mauvais"})).status_code
        for _ in range(6)
    ]
    assert codes[:5] == [401] * 5
    assert codes[5] == 429


async def test_refresh_rotation_and_reuse_detection(client, manager):
    await client.post("/api/v1/auth/login", json={"email": "responsable@pilotix.example", "password": PASSWORD})
    first = client.cookies.get("pilotix_refresh")
    assert first
    no_header = await client.post("/api/v1/auth/refresh")
    assert no_header.status_code == 403
    ok = await client.post("/api/v1/auth/refresh", headers={"X-Requested-With": "pilotix"})
    assert ok.status_code == 200
    second = client.cookies.get("pilotix_refresh")
    assert second != first
    # Réutilisation de l'ancien jeton : toute la famille est révoquée.
    client.cookies.set("pilotix_refresh", first, path="/api/v1/auth")
    reuse = await client.post("/api/v1/auth/refresh", headers={"X-Requested-With": "pilotix"})
    assert reuse.status_code == 401
    client.cookies.set("pilotix_refresh", second, path="/api/v1/auth")
    after = await client.post("/api/v1/auth/refresh", headers={"X-Requested-With": "pilotix"})
    assert after.status_code == 401


async def test_invitation_flow(client, manager):
    _, headers = manager
    resp = await client.post("/api/v1/users/invitations", headers=headers,
                             json={"email": "hery@pilotix.example", "fullName": "Hery Andrianina", "role": "commercial"})
    assert resp.status_code == 201, resp.text
    assert resp.json()["status"] == "invited"
    mail = email_mod.outbox[-1]
    token = re.search(r"token=([\w-]+)", mail["text"]).group(1)
    info = await client.get(f"/api/v1/auth/invitations/{token}")
    assert info.json()["email"] == "hery@pilotix.example"
    weak = await client.post(f"/api/v1/auth/invitations/{token}/accept", json={"password": "123456789012"})
    assert weak.status_code == 422
    ok = await client.post(f"/api/v1/auth/invitations/{token}/accept", json={"password": "Un-Bon-Mot-De-Passe-42"})
    assert ok.status_code == 200
    assert ok.json()["user"]["status"] == "active"
    again = await client.post(f"/api/v1/auth/invitations/{token}/accept", json={"password": "Un-Bon-Mot-De-Passe-42"})
    assert again.status_code == 400  # usage unique


async def test_commercial_cannot_invite_and_last_manager_protected(client, manager, rep):
    mgr, mheaders = manager
    _, rheaders = rep
    forbidden = await client.post("/api/v1/users/invitations", headers=rheaders,
                                  json={"email": "x@pilotix.example", "fullName": "X Y", "role": "commercial"})
    assert forbidden.status_code == 403
    last = await client.patch(f"/api/v1/users/{mgr.id}", headers=mheaders, json={"status": "disabled"})
    assert last.status_code == 409


async def test_disable_revokes_sessions(client, manager, rep):
    _, mheaders = manager
    user, rheaders = rep
    assert (await client.get("/api/v1/auth/me", headers=rheaders)).status_code == 200
    await client.patch(f"/api/v1/users/{user.id}", headers=mheaders, json={"status": "disabled"})
    assert (await client.get("/api/v1/auth/me", headers=rheaders)).status_code == 401


async def test_password_reset(client, manager):
    resp = await client.post("/api/v1/auth/password/forgot", json={"email": "responsable@pilotix.example"})
    assert resp.status_code == 200
    token = re.search(r"token=([\w-]+)", email_mod.outbox[-1]["text"]).group(1)
    ok = await client.post("/api/v1/auth/password/reset", json={"token": token, "password": "Nouveau-Secret-2026"})
    assert ok.status_code == 200
    login = await client.post("/api/v1/auth/login", json={"email": "responsable@pilotix.example", "password": "Nouveau-Secret-2026"})
    assert login.status_code == 200
    unknown = await client.post("/api/v1/auth/password/forgot", json={"email": "personne@pilotix.example"})
    assert unknown.json()["message"] == resp.json()["message"]
