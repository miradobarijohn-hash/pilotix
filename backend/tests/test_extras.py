"""Tests des compléments : TOTP (AUTH-09), recherche en langage naturel (PRO-05), Idempotency-Key (§4.11)."""

import time

from app.services import nl_search, totp
from tests.conftest import PASSWORD
from tests.test_commerce import make_account, setup_catalog


# ------------------------------------------------------------------ purs (sans base)
def test_totp_matches_rfc6238_vector():
    import base64

    secret = base64.b32encode(b"12345678901234567890").decode()
    assert totp.verify_code(secret, "287082", window=0, at=59)  # vecteur de test officiel (SHA-1, t = 59 s)
    assert not totp.verify_code(secret, "000000", window=0, at=59)
    assert not totp.verify_code(secret, "abc", at=59)


def test_nl_search_extracts_visible_filters():
    out = nl_search.parse("les leads chauds de Toamasina dans la logistique", ["Toamasina", "Antananarivo"])
    assert out["filters"] == {"tier": "chaud", "city": "Toamasina", "sector": "Logistique"}
    assert len(out["explanations"]) == 3 and out["freeText"] is None


def test_nl_search_size_and_signal():
    out = nl_search.parse("PME qualifiées à Antananarivo avec signal, plus de 50 salariés", ["Antananarivo"])
    assert out["filters"]["stage"] == "Qualifié" and out["filters"]["hasSignal"] is True
    assert out["filters"]["minEmployees"] == 50


# ------------------------------------------------------------------ avec base
async def test_totp_enable_login_and_disable(client, manager):
    user, h = manager
    setup = await client.post("/api/v1/auth/2fa/setup", headers=h)
    assert setup.status_code == 200
    secret = setup.json()["secret"]
    assert setup.json()["otpauthUri"].startswith("otpauth://totp/")
    bad = await client.post("/api/v1/auth/2fa/enable", headers=h, json={"code": "000000"})
    assert bad.status_code == 422
    code = totp._code_at(secret, int(time.time() // totp.PERIOD))
    assert (await client.post("/api/v1/auth/2fa/enable", headers=h, json={"code": code})).status_code == 200

    creds = {"email": user.email, "password": PASSWORD}
    missing = await client.post("/api/v1/auth/login", json=creds)
    assert missing.status_code == 401 and missing.json().get("code") == "totp_required"
    wrong = await client.post("/api/v1/auth/login", json={**creds, "totpCode": "000000"})
    assert wrong.status_code == 401
    ok = await client.post("/api/v1/auth/login", json={**creds, "totpCode": totp._code_at(secret, int(time.time() // totp.PERIOD))})
    assert ok.status_code == 200 and ok.json()["user"]["totpEnabled"] is True

    off = await client.post("/api/v1/auth/2fa/disable", headers=h,
                            json={"code": totp._code_at(secret, int(time.time() // totp.PERIOD)), "password": PASSWORD})
    assert off.status_code == 200
    assert (await client.post("/api/v1/auth/login", json=creds)).status_code == 200


async def test_nl_search_endpoint_uses_org_cities(client, manager):
    _, h = manager
    await client.post("/api/v1/accounts", headers=h, json={"name": "Logi Mada", "city": "Toamasina", "sector": "Logistique"})
    res = await client.post("/api/v1/accounts/nl-search", headers=h, json={"query": "prospects de Toamasina dans la logistique"})
    assert res.status_code == 200
    assert res.json()["filters"]["city"] == "Toamasina" and res.json()["filters"]["sector"] == "Logistique"


async def test_idempotency_key_prevents_duplicate_sale_and_invoice(client, manager):
    _, h = manager
    laptop, _, support = await setup_catalog(client, h)
    acc = await make_account(client, h)
    key = {**h, "Idempotency-Key": "double-clic-1"}
    body = {"accountId": acc["id"], "lines": [{"productId": support["id"], "quantity": 1}]}
    a = await client.post("/api/v1/invoices", headers=key, json=body)
    b = await client.post("/api/v1/invoices", headers=key, json=body)
    assert a.status_code == 201 and b.status_code == 201
    assert a.json()["id"] == b.json()["id"]  # même facture, pas de doublon
    listing = (await client.get("/api/v1/invoices", headers=h)).json()
    assert listing["total"] == 1
