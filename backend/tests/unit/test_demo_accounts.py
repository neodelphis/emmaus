from __future__ import annotations

import pytest

from app.config import Settings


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
