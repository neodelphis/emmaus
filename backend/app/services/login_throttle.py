from __future__ import annotations

import threading
import time
from collections import deque

# Limitation des tentatives de connexion échouées.
#
# L'application est petite et n'a qu'une poignée de comptes : un compteur en mémoire
# suffit. Il est volontairement simple (pas de Redis, pas de dépendance externe) et
# protège avant tout contre un mot de passe deviné par force brute, pas contre un
# déni de service distribué.
FAILED_LOGIN_LIMIT = 5
FAILED_LOGIN_WINDOW_SECONDS = 15 * 60


class LoginThrottle:
    """Compte les échecs de connexion par compte et par IP sur une fenêtre glissante.

    Les deux clés sont suivies séparément : un attaquant qui change d'adresse pour viser
    un même compte est ralenti par le compteur de compte, et une IP qui essaie plusieurs
    comptes est ralentie par le compteur d'IP.
    """

    def __init__(
        self,
        *,
        limit: int = FAILED_LOGIN_LIMIT,
        window_seconds: int = FAILED_LOGIN_WINDOW_SECONDS,
        clock=time.monotonic,
    ) -> None:
        self.limit = limit
        self.window_seconds = window_seconds
        self._clock = clock
        self._failures: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    @staticmethod
    def keys(*, account: str, client_ip: str | None) -> list[str]:
        keys = [f"account:{account}"]
        if client_ip:
            keys.append(f"ip:{client_ip}")
        return keys

    def _recent(self, key: str, now: float) -> deque[float]:
        entries = self._failures.setdefault(key, deque())
        threshold = now - self.window_seconds
        while entries and entries[0] <= threshold:
            entries.popleft()
        return entries

    def is_blocked(self, *, account: str, client_ip: str | None) -> bool:
        now = self._clock()
        keys = self.keys(account=account, client_ip=client_ip)
        with self._lock:
            return any(len(self._recent(key, now)) >= self.limit for key in keys)

    def register_failure(self, *, account: str, client_ip: str | None) -> None:
        now = self._clock()
        with self._lock:
            for key in self.keys(account=account, client_ip=client_ip):
                self._recent(key, now).append(now)

    def reset(self, *, account: str, client_ip: str | None) -> None:
        """Une connexion réussie efface les échecs du compte et de l'IP."""
        with self._lock:
            for key in self.keys(account=account, client_ip=client_ip):
                self._failures.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._failures.clear()
