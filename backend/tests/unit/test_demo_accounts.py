from __future__ import annotations

from datetime import date, timedelta

import pytest

from app.config import Settings
from scripts.seed_demo import build_demo_plan, seed_demo
from tests.conftest import set_today, volunteer_headers


def _with_env(app, app_env: str) -> None:
    """Force l'environnement de l'application déjà construite par la fixture."""
    base = app.state.settings
    app.state.settings = Settings(
        app_env=app_env,
        database_url=base.database_url,
        secret_key=base.secret_key,
        frontend_url=base.frontend_url,
        seed_admin=False,
        smtp_host=base.smtp_host,
        smtp_port=base.smtp_port,
        cookie_secure=False,
    )


@pytest.mark.parametrize("app_env", ["production", "prod", "PRODUCTION", "Production"])
def test_shortcuts_are_disabled_in_production(client, app, app_env: str) -> None:
    _with_env(app, app_env)
    response = client.get("/api/demo/accounts")
    assert response.status_code == 200
    payload = response.json()
    assert payload["enabled"] is False
    assert payload["admins"] == []
    assert payload["volunteers"] == []


@pytest.mark.parametrize("app_env", ["", "  ", "inconnu", "prodution", "prd"])
def test_unknown_environment_fails_closed(client, app, app_env: str) -> None:
    """Un nom d'environnement douteux ferme les raccourcis au lieu de les ouvrir."""
    _with_env(app, app_env)
    payload = client.get("/api/demo/accounts").json()
    assert payload["enabled"] is False
    assert payload["admins"] == []


@pytest.mark.parametrize("app_env", ["local", "test", "staging", " STAGING "])
def test_shortcuts_are_available_outside_production(client, app, app_env: str) -> None:
    _with_env(app, app_env)
    payload = client.get("/api/demo/accounts").json()
    assert payload["enabled"] is True
    labels = [account["label"] for account in payload["admins"]]
    assert "Administrateur principal" in labels
    assert "Administrateur" in labels
    assert {account["role"] for account in payload["admins"]} == {"admin", "super_admin"}


def test_production_response_contains_no_credentials(client, app) -> None:
    """En production, la réponse ne doit divulguer ni adresse ni mot de passe."""
    _with_env(app, "production")
    body = client.get("/api/demo/accounts").text
    assert "test-admin-123" not in body
    assert "test-principal-123" not in body
    assert "demo.emmaus.fr" not in body


def test_shortcut_lists_marie_paul_and_fatima(client, admin) -> None:
    """Le raccourci pointe sur les trois profils choisis, dans cet ordre."""
    today = date(2026, 11, 17)
    set_today(client, today)
    seed_demo(client.app.state.settings, build_demo_plan(today))

    payload = client.get("/api/demo/accounts").json()
    assert [volunteer["name"] for volunteer in payload["volunteers"]] == [
        "Marie Dupont",
        "Paul Durand",
        "Fatima Benali",
    ]


def test_shortcut_volunteers_show_suggestions(client, admin) -> None:
    """Les liens du raccourci mènent à des espaces où le préremplissage est visible.

    Marie et Paul ont un historique ; Fatima n'en a aucun et reste le témoin
    « sans réponse ». Chacun des deux premiers est contrôlé sur une période
    encore sans réponse : Paul a déjà répondu à la semaine suivante, ce qui ne
    doit pas masquer ses propositions une semaine plus tard.
    """
    today = date(2026, 11, 17)  # mardi de la période courante
    set_today(client, today)
    seed_demo(client.app.state.settings, build_demo_plan(today))

    targets = {
        "Marie Dupont": today + timedelta(days=7),
        "Paul Durand": today + timedelta(days=14),
    }
    payload = client.get("/api/demo/accounts").json()
    with_suggestions: dict[str, list[str]] = {}
    for volunteer in payload["volunteers"]:
        token = volunteer["link"].split("#", 1)[1]
        access = client.get("/api/volunteer", headers=volunteer_headers(token)).json()
        target = targets.get(volunteer["name"])
        if target is None:
            # Fatima : sur toutes les périodes, aucune proposition n'est attendue.
            with_suggestions[volunteer["name"]] = [
                day["date"]
                for period in access["periods"]
                for day in period["days"]
                if day["suggestion"]
            ]
            continue
        period = next(
            item for item in access["periods"] if item["start"] == target.isoformat()
        )
        assert period["submitted"] is False
        with_suggestions[volunteer["name"]] = [
            day["date"] for day in period["days"] if day["suggestion"]
        ]

    assert with_suggestions["Marie Dupont"]
    assert with_suggestions["Paul Durand"]
    assert with_suggestions["Fatima Benali"] == []
