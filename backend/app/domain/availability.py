from __future__ import annotations

from dataclasses import dataclass
from datetime import time

from app.domain.errors import DomainError

SLOT_STEP_MINUTES = 30
OPENING_STEP_MINUTES = 15
HALF_DAY_MORNING = "matin"
HALF_DAY_AFTERNOON = "apres_midi"
HALF_DAYS = (HALF_DAY_MORNING, HALF_DAY_AFTERNOON)


@dataclass(frozen=True)
class TimeWindow:
    open_time: time
    close_time: time


@dataclass(frozen=True)
class OpeningSchedule:
    morning: TimeWindow
    afternoon: TimeWindow

    def for_half(self, half_day: str) -> TimeWindow:
        return self.morning if half_day == HALF_DAY_MORNING else self.afternoon


DEFAULT_OPENING = OpeningSchedule(
    morning=TimeWindow(time(8), time(12, 15)),
    afternoon=TimeWindow(time(14), time(18)),
)


def minutes_since_midnight(value: time) -> int:
    return value.hour * 60 + value.minute


def is_on_step(value: time, step_minutes: int = SLOT_STEP_MINUTES) -> bool:
    return (
        value.tzinfo is None
        and value.second == 0
        and value.microsecond == 0
        and minutes_since_midnight(value) % step_minutes == 0
    )


def validate_opening_schedule(schedule: OpeningSchedule) -> None:
    start, morning_end = schedule.morning.open_time, schedule.morning.close_time
    afternoon_start, end = schedule.afternoon.open_time, schedule.afternoon.close_time
    if not all(
        is_on_step(value, OPENING_STEP_MINUTES)
        for value in (start, morning_end, afternoon_start, end)
    ):
        raise DomainError("Les heures d’ouverture doivent suivre un pas de 15 minutes.")
    if not start <= morning_end <= afternoon_start <= end:
        raise DomainError("Les horaires du matin doivent précéder ceux de l’après-midi.")
    if start == morning_end and afternoon_start == end:
        raise DomainError("Au moins une demi-journée doit être ouverte.")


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
    elif kind == "slot":
        if start is None or end is None:
            raise DomainError("Un créneau doit avoir une heure de début et une heure de fin.")
    else:
        raise DomainError("Type de disponibilité inconnu.")

    if window is None or window.open_time >= window.close_time:
        raise DomainError("Ce site est fermé pendant cette demi-journée.")
    if start is None or end is None:
        return

    if not (
        (start == window.open_time or is_on_step(start))
        and (end == window.close_time or is_on_step(end))
    ):
        raise DomainError(
            "Choisissez un horaire à la demi-heure ou une borne d’ouverture."
        )
    if start >= end:
        raise DomainError("L'heure de fin doit être postérieure à l'heure de début.")
    if start < window.open_time or end > window.close_time:
        raise DomainError(
            "Le créneau doit être compris dans les heures d'ouverture de la demi-journée "
            f"({window.open_time:%H:%M}–{window.close_time:%H:%M})."
        )


def meal_is_allowed(
    morning: TimeWindow | None,
    afternoon: TimeWindow | None,
    schedule: OpeningSchedule,
) -> bool:
    """Les deux présences du même site doivent rejoindre les bornes de la pause."""
    pause_start = schedule.morning.close_time
    pause_end = schedule.afternoon.open_time
    return (
        schedule.morning.open_time < pause_start < pause_end < schedule.afternoon.close_time
        and morning is not None
        and afternoon is not None
        and morning.open_time < pause_start <= morning.close_time
        and afternoon.open_time <= pause_end < afternoon.close_time
    )
