from __future__ import annotations

from app.services.login_throttle import (
    FAILED_LOGIN_LIMIT,
    FAILED_LOGIN_WINDOW_SECONDS,
    LoginThrottle,
)


def _clock():
    now = [1000.0]

    def advance(seconds: float) -> None:
        now[0] += seconds

    return now, advance


def test_blocks_after_limit_failures() -> None:
    throttle = LoginThrottle(limit=3, window_seconds=60)
    for _ in range(2):
        throttle.register_failure(account="admin@emmaus.fr", client_ip="10.0.0.1")
        assert not throttle.is_blocked(account="admin@emmaus.fr", client_ip="10.0.0.1")

    throttle.register_failure(account="admin@emmaus.fr", client_ip="10.0.0.1")
    assert throttle.is_blocked(account="admin@emmaus.fr", client_ip="10.0.0.1")


def test_block_expires_after_window() -> None:
    now, advance = _clock()
    throttle = LoginThrottle(limit=2, window_seconds=60, clock=lambda: now[0])
    for _ in range(2):
        throttle.register_failure(account="admin@emmaus.fr", client_ip="10.0.0.1")
    assert throttle.is_blocked(account="admin@emmaus.fr", client_ip="10.0.0.1")

    advance(61)
    assert not throttle.is_blocked(account="admin@emmaus.fr", client_ip="10.0.0.1")


def test_success_resets_the_counters() -> None:
    throttle = LoginThrottle(limit=2, window_seconds=60)
    throttle.register_failure(account="admin@emmaus.fr", client_ip="10.0.0.1")
    throttle.reset(account="admin@emmaus.fr", client_ip="10.0.0.1")

    assert not throttle.is_blocked(account="admin@emmaus.fr", client_ip="10.0.0.1")


def test_account_is_throttled_even_when_ip_changes() -> None:
    """Un attaquant changeant d'adresse ne contourne pas le compteur du compte."""
    throttle = LoginThrottle(limit=2, window_seconds=60)
    throttle.register_failure(account="admin@emmaus.fr", client_ip="10.0.0.1")
    throttle.register_failure(account="admin@emmaus.fr", client_ip="10.0.0.2")

    assert throttle.is_blocked(account="admin@emmaus.fr", client_ip="10.0.0.3")


def test_ip_is_throttled_when_targeting_several_accounts() -> None:
    throttle = LoginThrottle(limit=2, window_seconds=60)
    throttle.register_failure(account="admin@emmaus.fr", client_ip="10.0.0.1")
    throttle.register_failure(account="autre@emmaus.fr", client_ip="10.0.0.1")

    assert throttle.is_blocked(account="inconnu@emmaus.fr", client_ip="10.0.0.1")


def test_other_accounts_are_unaffected() -> None:
    throttle = LoginThrottle(limit=1, window_seconds=60)
    throttle.register_failure(account="admin@emmaus.fr", client_ip="10.0.0.1")

    assert not throttle.is_blocked(account="autre@emmaus.fr", client_ip="10.0.0.2")


def test_missing_client_ip_still_counts_per_account() -> None:
    throttle = LoginThrottle(limit=2, window_seconds=60)
    throttle.register_failure(account="admin@emmaus.fr", client_ip=None)
    throttle.register_failure(account="admin@emmaus.fr", client_ip=None)

    assert throttle.is_blocked(account="admin@emmaus.fr", client_ip=None)


def test_defaults_are_deliberately_small() -> None:
    assert FAILED_LOGIN_LIMIT == 5
    assert FAILED_LOGIN_WINDOW_SECONDS == 15 * 60
