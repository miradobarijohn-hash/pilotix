"""CLI-07 : règles du risque de départ (fonctions pures, sans base de données)."""

from app.services import churn


def test_client_actif_sans_risque():
    r = churn.risk(days_since_order=30, days_since_contact=10, negative_messages=0, overdue_invoices=0)
    assert r["score"] == 0 and r["level"] == "Faible" and r["reasons"] == []


def test_inactivite_et_message_negatif_donnent_un_risque_moyen():
    r = churn.risk(days_since_order=200, days_since_contact=100, negative_messages=1, overdue_invoices=0)
    assert r["level"] == "Moyen" and len(r["reasons"]) == 3


def test_cumul_plafonne_a_100_avec_raisons():
    r = churn.risk(days_since_order=400, days_since_contact=None, negative_messages=3, overdue_invoices=3, overdue_amount=3_500_000)
    assert r["score"] == 100 and r["level"] == "Élevé"
    assert any("facture" in x for x in r["reasons"])


def test_sentiment_negatif_detecte():
    assert churn._is_negative({"sentiment": "À surveiller"})
    assert churn._is_negative({"sentiment": -0.6})
    assert churn._is_negative({"intent": "Risque relationnel"})
    assert not churn._is_negative({"sentiment": 0.4})
    assert not churn._is_negative(None)
