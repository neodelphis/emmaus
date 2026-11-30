from __future__ import annotations

from dataclasses import dataclass
from datetime import time

from app.domain.errors import DomainError

SLOT_STEP_MINUTES = 30

# Demi-journées d'un jour, dans l'ordre d'affichage.
HALF_DAY_MORNING = "matin"
HALF_DAY_AFTERNOON = "apres_midi"
HALF_DAYS = (HALF_DAY_MORNING, HALF_DAY_AFTERNOON)
HALF_DAY_LABELS = {HALF_DAY_MORNING: "matin", HALF_DAY_AFTERNOON: "après-midi"}

# Coupure entre matin et après-midi ; le planning d'administration coupe aussi à 13:00.
MIDDAY_CUTOFF = time(13, 0)


@dataclass(frozen=True)
class TimeWindow:
    open_time: time
    close_time: time


def minutes_since_midnight(value: time) -> int:
    return value.hour * 60 + value.minute


def is_on_step(value: time, step_minutes: int = SLOT_STEP_MINUTES) -> bool:
    return (
        value.second == 0
        and value.microsecond == 0
        and minutes_since_midnight(value) % step_minutes == 0
    )


def half_day_of(start: time) -> str:
    """Demi-journée d'un créneau : le matin s'il commence avant la coupure."""
    return HALF_DAY_MORNING if start < MIDDAY_CUTOFF else HALF_DAY_AFTERNOON


def half_day_window(window: TimeWindow, half_day: str) -> TimeWindow:
    """Partie de la fenêtre d'ouverture qui revient à la demi-journée."""
    if half_day == HALF_DAY_MORNING:
        return TimeWindow(window.open_time, min(window.close_time, MIDDAY_CUTOFF))
    return TimeWindow(max(window.open_time, MIDDAY_CUTOFF), window.close_time)


def validate_time_window(window: TimeWindow) -> None:
    if not is_on_step(window.open_time) or not is_on_step(window.close_time):
        raise DomainError("Les heures d'ouverture doivent suivre un pas de 30 minutes.")
    if window.open_time >= window.close_time:
        raise DomainError("L'heure de fermeture doit être postérieure à l'heure d'ouverture.")


def validate_day_answer(
    *,
    kind: str,
    start: time | None,
    end: time | None,
    window: TimeWindow | None,
) -> None:
    if kind == "unavailable":
        if start is not None or end is not None:
            raise DomainError("Un jour indisponible ne peut pas avoir d'horaires.")
        return

    if kind == "all_day":
        if start is not None or end is not None:
            raise DomainError("Une disponibilité toute la journée ne peut pas avoir d'horaires.")
        return

    if kind != "slot":
        raise DomainError("Type de disponibilité inconnu.")

    if start is None or end is None:
        raise DomainError("Un créneau doit avoir une heure de début et une heure de fin.")
    if window is None:
        raise DomainError("Les horaires d'ouverture ne sont pas configurés pour ce jour.")
    if not is_on_step(start) or not is_on_step(end):
        raise DomainError("Les horaires doivent suivre un pas de 30 minutes.")
    if start >= end:
        raise DomainError("L'heure de fin doit être postérieure à l'heure de début.")
    if start < window.open_time or end > window.close_time:
        raise DomainError(
            "Le créneau doit être compris dans les heures d'ouverture "
            f"({window.open_time.strftime('%H:%M')}–{window.close_time.strftime('%H:%M')})."
        )


def validate_half_day_answer(
    *,
    half_day: str,
    kind: str,
    start: time | None,
    end: time | None,
    window: TimeWindow | None,
) -> None:
    """Valide une demi-journée : type, horaires et appartenance à la bonne moitié.

    La validation générale d'un jour s'applique d'abord (pas de 30 minutes, bornes
    d'ouverture), puis on vérifie que le créneau ne traverse pas la coupure de 13:00.
    """
    validate_day_answer(kind=kind, start=start, end=end, window=window)
    if kind != "slot":
        return
    assert start is not None and end is not None  # garanti par validate_day_answer
    if half_day_of(start) != half_day:
        raise DomainError(
            "Le créneau ne correspond pas à la demi-journée : "
            f"un créneau du {HALF_DAY_LABELS[half_day]} doit "
            + (
                "commencer avant 13:00."
                if half_day == HALF_DAY_MORNING
                else "commencer à 13:00 ou après."
            )
        )
    if half_day == HALF_DAY_MORNING and end > MIDDAY_CUTOFF:
        raise DomainError("Un créneau du matin doit se terminer à 13:00 au plus tard.")


def meal_is_allowed(*, both_present: bool, same_site: bool) -> bool:
    """Le repas n'est servi qu'à une journée complète tenue sur un seul site.

    Décision métier : « les repas sont seulement pour ceux qui font la journée
    complète ». Une journée complète, c'est deux demi-journées remplies sur le même
    site. Un bénévole qui ne vient qu'une demi-journée, ou qui change de site entre le
    matin et l'après-midi, n'a pas de repas.
    """
    return both_present and same_site
