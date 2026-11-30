from __future__ import annotations

import secrets
import smtplib

import pytest

from app.config import Settings
from app.services.emails import EmailDeliveryError, EmailService


def test_from_header_is_well_formed(monkeypatch) -> None:
    settings = Settings(
        database_url="postgresql+psycopg://unused:unused@localhost:5433/unused",
        secret_key=secrets.token_hex(32),
        smtp_from="Emmaus <ne-pas-repondre@emmaus.local>",
    )
    captured: dict[str, object] = {}

    class FakeSMTP:
        def __init__(self, host: str, port: int, timeout: int) -> None:
            captured["host"] = host
            captured["port"] = port

        def __enter__(self):
            return self

        def __exit__(self, *args) -> None:
            return None

        def has_extn(self, name: str) -> bool:
            # MailHog n'annonce pas STARTTLS : l'envoi reste en clair, sans identifiants.
            return False

        def send_message(self, message) -> None:
            captured["from"] = message["From"]
            captured["to"] = message["To"]
            captured["body"] = message.get_content()

    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)
    EmailService(settings).send_volunteer_link(
        to="benevole@example.com",
        name="Marie",
        link="http://localhost:8080/b#jeton",
    )

    assert captured["from"] == "Emmaus <ne-pas-repondre@emmaus.local>"
    assert captured["to"] == "benevole@example.com"
    assert "http://localhost:8080/b#jeton" in str(captured["body"])


def test_smtp_ssl_and_authentication(monkeypatch) -> None:
    settings = Settings(
        database_url="postgresql+psycopg://unused:unused@localhost:5433/unused",
        secret_key=secrets.token_hex(32),
        smtp_host="ssl0.ovh.net",
        smtp_port=465,
        smtp_username="ne-pas-repondre@neodelphis.ovh",
        smtp_password="mot-de-passe-smtp",
        smtp_use_ssl=True,
        smtp_from="Emmaus <ne-pas-repondre@neodelphis.ovh>",
    )
    captured: dict[str, object] = {}

    class FakeSMTPSSL:
        def __init__(self, host: str, port: int, timeout: int, context) -> None:
            captured["host"] = host
            captured["port"] = port
            captured["timeout"] = timeout
            captured["context"] = context

        def __enter__(self):
            return self

        def __exit__(self, *args) -> None:
            return None

        def login(self, username: str, password: str) -> None:
            captured["username"] = username
            captured["password"] = password

        def send_message(self, message) -> None:
            captured["subject"] = message["Subject"]

    monkeypatch.setattr(smtplib, "SMTP_SSL", FakeSMTPSSL)
    EmailService(settings).send_password_reset(
        to="admin@example.com",
        link="https://emmaus-staging.neodelphis.ovh/admin/reinitialiser#jeton",
    )

    assert captured["host"] == "ssl0.ovh.net"
    assert captured["port"] == 465
    assert captured["username"] == "ne-pas-repondre@neodelphis.ovh"
    assert captured["password"] == "mot-de-passe-smtp"
    assert captured["subject"] == "Réinitialisation de votre mot de passe Emmaüs"
    assert captured["context"] is not None


def _plain_settings(**overrides) -> Settings:
    return Settings(
        database_url="postgresql+psycopg://unused:unused@localhost:5433/unused",
        secret_key=secrets.token_hex(32),
        smtp_host="mailhog",
        smtp_port=587,
        smtp_from="Emmaus <ne-pas-repondre@emmaus.local>",
        **overrides,
    )


def _fake_smtp(monkeypatch, captured: dict, *, starttls_available: bool) -> None:
    class FakeSMTP:
        def __init__(self, host: str, port: int, timeout: int) -> None:
            captured["port"] = port

        def __enter__(self):
            return self

        def __exit__(self, *args) -> None:
            return None

        def has_extn(self, name: str) -> bool:
            captured["probed"] = name
            return starttls_available and name == "starttls"

        def starttls(self, context) -> None:
            captured["starttls"] = True
            captured["tls_context"] = context

        def ehlo(self) -> None:
            captured["ehlo"] = captured.get("ehlo", 0) + 1

        def login(self, username: str, password: str) -> None:
            captured["login_after_starttls"] = captured.get("starttls", False)

        def send_message(self, message) -> None:
            captured["sent"] = True

    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)


def test_starttls_is_negotiated_before_authentication(monkeypatch) -> None:
    captured: dict = {}
    _fake_smtp(monkeypatch, captured, starttls_available=True)

    EmailService(
        _plain_settings(smtp_username="compte", smtp_password="mot-de-passe")
    ).send_volunteer_link(
        to="benevole@example.com", name="Marie", link="http://localhost:8080/b#jeton"
    )

    assert captured["starttls"] is True
    assert captured["tls_context"] is not None
    assert captured["login_after_starttls"] is True
    assert captured["sent"] is True


def test_authentication_without_tls_is_refused(monkeypatch) -> None:
    captured: dict = {}
    _fake_smtp(monkeypatch, captured, starttls_available=False)

    with pytest.raises(EmailDeliveryError):
        EmailService(
            _plain_settings(smtp_username="compte", smtp_password="mot-de-passe")
        ).send_volunteer_link(
            to="benevole@example.com", name="Marie", link="http://localhost:8080/b#jeton"
        )

    assert "starttls" not in captured
    assert "sent" not in captured


def test_mailhog_without_credentials_still_sends(monkeypatch) -> None:
    """MailHog n'annonce pas STARTTLS et ne demande pas d'authentification."""
    captured: dict = {}
    _fake_smtp(monkeypatch, captured, starttls_available=False)

    EmailService(_plain_settings()).send_password_reset(
        to="admin@example.com", link="http://localhost:8080/admin/reinitialiser#jeton"
    )

    assert "starttls" not in captured
    assert captured["sent"] is True
