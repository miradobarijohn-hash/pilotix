"""Test de charge Locust (exigence §3 « Performance » : listes et fiches < 500 ms au 95e centile).

Usage (base de démonstration grossie : 10 000 comptes, 50 000 messages) :
    pip install locust
    PILOTIX_EMAIL=responsable@nexatech.example PILOTIX_PASSWORD='...' \
        locust -f backend/tests/load/locustfile.py --host http://localhost:8001 \
        --users 20 --spawn-rate 2 --run-time 3m --headless --csv /tmp/pilotix-load
Le critère est vérifié en fin d'exécution : 95e centile > 500 ms sur une route de liste ou de fiche => code de sortie 1.
"""

import os
import random

from locust import HttpUser, between, events, task

EMAIL = os.environ.get("PILOTIX_EMAIL", "responsable@nexatech.example")
PASSWORD = os.environ.get("PILOTIX_PASSWORD", "")
LIMIT_MS = 500
CHECKED = ("/accounts", "/sales", "/quotes", "/invoices", "/opportunities", "/messages", "/replies", "/dashboard")


class Commercial(HttpUser):
    wait_time = between(0.5, 2)

    def on_start(self):
        r = self.client.post("/api/v1/auth/login", json={"email": EMAIL, "password": PASSWORD}, name="/auth/login")
        r.raise_for_status()
        self.headers = {"Authorization": f"Bearer {r.json()['accessToken']}"}
        self.account_ids: list[str] = []

    def _get(self, path: str, name: str | None = None, **params):
        return self.client.get(f"/api/v1{path}", headers=self.headers, params=params or None, name=name or path)

    @task(5)
    def list_prospects(self):
        r = self._get("/accounts", kind="prospect", sort="-score", page=random.randint(1, 20), pageSize=50)
        if r.ok and not self.account_ids:
            self.account_ids = [a["id"] for a in r.json().get("items", [])]

    @task(4)
    def open_account(self):
        if self.account_ids:
            self._get(f"/accounts/{random.choice(self.account_ids)}", name="/accounts/{id}")

    @task(2)
    def search(self):
        self._get("/accounts", q=random.choice(["tech", "banque", "logistique", "hotel"]), pageSize=50, name="/accounts?q")

    @task(2)
    def lists(self):
        self._get(random.choice(["/sales", "/quotes", "/invoices", "/opportunities", "/messages", "/replies"]), pageSize=50)

    @task(1)
    def dashboard(self):
        self._get("/dashboard", period="90j")


@events.quitting.add_listener
def _check_p95(environment, **_):
    bad = []
    for key, stats in environment.stats.entries.items():
        name = key[0]
        if name.startswith(CHECKED) and stats.num_requests >= 20 and stats.get_response_time_percentile(0.95) > LIMIT_MS:
            bad.append(f"{name}: p95 = {stats.get_response_time_percentile(0.95):.0f} ms")
    if bad:
        print("Critère de performance NON atteint (p95 > 500 ms) :\n  " + "\n  ".join(bad))
        environment.process_exit_code = 1
    else:
        print("Critère de performance atteint : p95 ≤ 500 ms sur toutes les routes de liste et de fiche.")
