from __future__ import annotations

import re

import pytest

from app.deps import get_settings
from app.services.login_throttle import FAILED_LOGIN_LIMIT
from tests.conftest import login


def test_admin_endpoints_require_authentication(client) -> None:
    for path in ("/api/admin/volunteers", "/api/admin/week", "/api/admin/sites"):
        response = client.get(path)
        assert response.status_code == 401


def test_login_logout_flow(client, admin) -> None:
    response = client.get("/api/admin/auth/me")
    assert response.status_code == 200
    assert response.json()["email"] == admin["email"]

    response = client.post("/api/admin/auth/logout")
    assert response.status_code == 204

    response = client.get("/api/admin/auth/me")
    assert response.status_code == 401


def test_login_rejects_bad_password(client, admin_credentials) -> None:
    email, _ = admin_credentials
    response = login(client, email, "MauvaisMotDePasse-123!")
    assert response.status_code == 401
    assert "incorrect" in response.json()["detail"].lower()


def test_login_is_blocked_after_too_many_failures(client, app, admin_credentials) -> None:
    email, password = admin_credentials
    app.state.login_throttle.clear()
    for _ in range(FAILED_LOGIN_LIMIT):
        assert login(client, email, "MauvaisMotDePasse-123!").status_code == 401

    blocked = login(client, email, "MauvaisMotDePasse-123!")
    assert blocked.status_code == 429
    assert "trop de tentatives" in blocked.json()["detail"].lower()
    # Même le bon mot de passe est refusé pendant le blocage.
    assert login(client, email, password).status_code == 429


def test_successful_login_resets_failures(client, app, admin_credentials, admin) -> None:
    email, password = admin_credentials
    app.state.login_throttle.clear()
    for _ in range(FAILED_LOGIN_LIMIT - 1):
        assert login(client, email, "MauvaisMotDePasse-123!").status_code == 401

    assert login(client, email, password).status_code == 200
    # Le compteur a été remis à zéro : une nouvelle série d'échecs repart de zéro.
    assert login(client, email, "MauvaisMotDePasse-123!").status_code == 401


def test_forgot_password_is_generic_for_unknown_account(client, sent_emails) -> None:
    response = client.post(
        "/api/admin/auth/forgot-password", json={"email": "inconnu@example.com"}
    )
    assert response.status_code == 202
    assert sent_emails == []


@pytest.mark.parametrize(
    ("environment", "smtp_host", "show_mailhog"),
    [
        ("local", "mailhog", True),
        ("local", "smtp.example.com", False),
        ("staging", "mailhog", False),
        ("production", "mailhog", False),
    ],
)
def test_forgot_password_mailhog_hint_is_local(client, settings, environment, smtp_host, show_mailhog):
    client.app.dependency_overrides[get_settings] = lambda: settings.model_copy(
        update={"app_env": environment, "smtp_host": smtp_host}
    )
    response = client.post(
        "/api/admin/auth/forgot-password", json={"email": "inconnu@example.com"}
    )
    assert response.status_code == 202
    assert response.json()["show_mailhog"] is show_mailhog


def test_forgot_password_response_does_not_depend_on_email_delivery(
    client, admin, monkeypatch
) -> None:
    """Un SMTP en échec ne change pas la réponse : le temps et le statut ne révèlent
    pas l'existence du compte. L'envoi est différé en tâche d'arrière-plan."""
    from app.services.emails import EmailDeliveryError, EmailService

    attempts: list[str] = []

    def failing_send(self, *, to: str, subject: str, text: str) -> None:
        attempts.append(to)
        raise EmailDeliveryError("SMTP injoignable")

    monkeypatch.setattr(EmailService, "_send", failing_send)

    known = client.post(
        "/api/admin/auth/forgot-password", json={"email": admin["email"]}
    )
    unknown = client.post(
        "/api/admin/auth/forgot-password", json={"email": "inconnu@example.com"}
    )

    # Réponse strictement identique, quel que soit le résultat du SMTP.
    assert known.status_code == unknown.status_code == 202
    assert known.json() == unknown.json()
    # La tâche d'arrière-plan a tenté l'envoi et avalé son erreur, sans casser la réponse.
    assert attempts == [admin["email"]]


def test_password_reset_flow_invalidates_old_sessions(
    client, admin, sent_emails
) -> None:
    response = client.post(
        "/api/admin/auth/forgot-password", json={"email": admin["email"]}
    )
    assert response.status_code == 202
    assert len(sent_emails) == 1

    match = re.search(r"/admin/reinitialiser#([A-Za-z0-9_-]+)", sent_emails[0]["text"])
    assert match is not None
    token = match.group(1)

    new_password = "NouveauMotDePasse-123!"
    response = client.post(
        "/api/admin/auth/reset-password",
        json={"token": token, "password": new_password},
    )
    assert response.status_code == 204

    # La session ouverte avant la réinitialisation n'est plus acceptée.
    assert client.get("/api/admin/auth/me").status_code == 401
    assert login(client, admin["email"], admin["password"]).status_code == 401
    assert login(client, admin["email"], new_password).status_code == 200

    # Un jeton de réinitialisation est à usage unique.
    response = client.post(
        "/api/admin/auth/reset-password",
        json={"token": token, "password": "EncoreUnAutre-123!"},
    )
    assert response.status_code == 400


def test_password_reset_rejects_unknown_token(client) -> None:
    response = client.post(
        "/api/admin/auth/reset-password",
        json={"token": "jeton-invalide-mais-suffisamment-long", "password": "MotDePasseTest-123!"},
    )
    assert response.status_code == 400


def test_create_administrator_and_duplicate(client, admin) -> None:
    response = client.post(
        "/api/admin/auth/administrators",
        json={
            "email": "seconde@emmaus.fr",
            "password": "SecondCompte-123!",
            "gender": "femme",
            "first_name": "Camille",
            "last_name": "Martin",
        },
    )
    assert response.status_code == 201
    assert response.json()["email"] == "seconde@emmaus.fr"
    assert response.json()["gender"] == "femme"
    assert response.json()["first_name"] == "Camille"
    assert response.json()["last_name"] == "Martin"

    response = client.post(
        "/api/admin/auth/administrators",
        json={
            "email": "SECONDE@emmaus.fr",
            "password": "SecondCompte-123!",
            "gender": "homme",
        },
    )
    assert response.status_code == 409

    response = client.get("/api/admin/auth/administrators")
    assert response.status_code == 200
    assert len(response.json()) == 2

    assert login(client, "seconde@emmaus.fr", "SecondCompte-123!").status_code == 200
    assert client.get("/api/admin/auth/me").json()["gender"] == "femme"
    assert client.get("/api/admin/auth/me").json()["first_name"] == "Camille"
    assert client.get("/api/admin/auth/me").json()["last_name"] == "Martin"


def test_create_administrator_requires_strong_password(client, admin) -> None:
    def create(password: str):
        return client.post(
            "/api/admin/auth/administrators",
            json={"email": "faible@emmaus.fr", "password": password, "gender": "homme"},
        )

    assert create("court").status_code == 422
    assert create("a" * 11).status_code == 422
    assert create("a" * 12).status_code == 201


def test_password_reset_requires_twelve_characters(
    client, admin, sent_emails
) -> None:
    client.post("/api/admin/auth/forgot-password", json={"email": admin["email"]})
    match = re.search(r"/admin/reinitialiser#([A-Za-z0-9_-]+)", sent_emails[-1]["text"])
    assert match is not None
    token = match.group(1)

    too_short = client.post(
        "/api/admin/auth/reset-password",
        json={"token": token, "password": "a" * 11},
    )
    assert too_short.status_code == 422

    accepted = client.post(
        "/api/admin/auth/reset-password",
        json={"token": token, "password": "a" * 12},
    )
    assert accepted.status_code == 204


def test_create_administrator_requires_gender(client, admin) -> None:
    response = client.post(
        "/api/admin/auth/administrators",
        json={"email": "sans-genre@emmaus.fr", "password": "MotDePasseTest-123!"},
    )
    assert response.status_code == 422


def test_administrator_gender_and_names_can_be_updated(client, admin) -> None:
    response = client.patch(
        "/api/admin/auth/me",
        json={"first_name": "Pierre", "last_name": "Jaumier"},
    )
    assert response.status_code == 200
    assert response.json()["first_name"] == "Pierre"
    assert response.json()["last_name"] == "Jaumier"

    response = client.patch("/api/admin/auth/me", json={"gender": "femme"})
    assert response.status_code == 200
    assert response.json()["gender"] == "femme"
    assert client.get("/api/admin/auth/me").json()["gender"] == "femme"
    assert client.get("/api/admin/auth/me").json()["first_name"] == "Pierre"

    response = client.patch("/api/admin/auth/me", json={"gender": "autre"})
    assert response.status_code == 422
