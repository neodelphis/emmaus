from __future__ import annotations

from datetime import date, datetime, time
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    PlainSerializer,
    StringConstraints,
    field_validator,
)

from app.config import PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH
from app.models import VOLUNTEER_NAME_MAX_LENGTH

# Prénom ou nom de famille d'un bénévole : obligatoire, sans espaces superflus.
VolunteerName = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=VOLUNTEER_NAME_MAX_LENGTH),
]

TimeOfDay = Annotated[time, PlainSerializer(lambda value: value.strftime("%H:%M"))]

WeekdayNumber = Annotated[int, Field(ge=1, le=5)]
SiteCode = Literal["vaire", "les-essarts"]
AdminRole = Literal["admin", "super_admin"]


class SiteOut(BaseModel):
    code: SiteCode
    name: str


class AdminOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: EmailStr
    first_name: str | None = None
    last_name: str | None = None
    role: AdminRole
    gender: Literal["homme", "femme"] | None = None
    last_site: SiteCode | None = None


class UpdateLastSiteIn(BaseModel):
    site: SiteCode


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=256)


class ForgotPasswordIn(BaseModel):
    email: EmailStr


class ForgotPasswordOut(BaseModel):
    message: str
    show_mailhog: bool


class ResetPasswordIn(BaseModel):
    token: str = Field(min_length=10, max_length=256)
    password: str = Field(min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH)


class CreateAdminIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH)
    gender: Literal["homme", "femme"]
    role: AdminRole = "admin"
    first_name: str | None = Field(default=None, max_length=80)
    last_name: str | None = Field(default=None, max_length=80)


class UpdateMeIn(BaseModel):
    gender: Literal["homme", "femme"] | None = None
    first_name: str | None = Field(default=None, max_length=80)
    last_name: str | None = Field(default=None, max_length=80)


class OpeningHoursOut(BaseModel):
    weekday: int
    open: TimeOfDay
    close: TimeOfDay
    morning_end: TimeOfDay
    afternoon_start: TimeOfDay


class OpeningHoursIn(BaseModel):
    weekday: WeekdayNumber
    open: time
    close: time
    morning_end: time
    afternoon_start: time


class SiteWithHoursOut(SiteOut):
    opening_hours: list[OpeningHoursOut]


class OpeningHoursUpdateIn(BaseModel):
    hours: list[OpeningHoursIn]

    @field_validator("hours")
    @classmethod
    def _all_weekdays_once(cls, value: list[OpeningHoursIn]) -> list[OpeningHoursIn]:
        weekdays = [item.weekday for item in value]
        if sorted(weekdays) != [1, 2, 3, 4, 5]:
            raise ValueError("Les horaires des cinq jours (mardi à samedi) doivent être fournis.")
        return value


class HalfDayAnswerOut(BaseModel):
    kind: Literal["all_day", "slot"]
    start: TimeOfDay | None = None
    end: TimeOfDay | None = None
    site: SiteCode | None = None


class DayAnswerOut(BaseModel):
    """Réponses des deux demi-journées ; `None` signifie indisponible."""

    matin: HalfDayAnswerOut | None = None
    apres_midi: HalfDayAnswerOut | None = None


class DayViewOut(BaseModel):
    date: date
    weekday: int
    editable: bool
    answered: bool
    answer: DayAnswerOut | None = None
    suggestion: DayAnswerOut | None = None


class PeriodViewOut(BaseModel):
    start: date
    end: date
    submitted: bool
    submitted_at: datetime | None = None
    days: list[DayViewOut]


class VolunteerAccessOut(BaseModel):
    volunteer_name: str
    # Prénom seul : le nom complet ne permet pas d'isoler correctement un prénom composé.
    first_name: str
    today: date
    default_site: SiteCode
    sites: list[SiteWithHoursOut]
    periods: list[PeriodViewOut]


class DayPresencesOut(BaseModel):
    matin: list[str]
    apres_midi: list[str]


class HalfDaySaveIn(BaseModel):
    """Réponse d'une demi-journée. Absente du jour = demi-journée indisponible."""

    kind: Literal["unavailable", "all_day", "slot"]
    start: time | None = None
    end: time | None = None
    site: SiteCode | None = None


class DaySaveIn(BaseModel):
    date: date
    matin: HalfDaySaveIn | None = None
    apres_midi: HalfDaySaveIn | None = None


class PeriodSaveIn(BaseModel):
    days: list[DaySaveIn] = Field(max_length=5)


class VolunteerCreateIn(BaseModel):
    first_name: VolunteerName
    last_name: VolunteerName
    email: EmailStr | None = None
    gender: Literal["homme", "femme"] | None = None
    default_site: SiteCode | None = None


class VolunteerUpdateIn(BaseModel):
    first_name: VolunteerName | None = None
    last_name: VolunteerName | None = None
    email: EmailStr | None = None
    gender: Literal["homme", "femme"] | None = None
    default_site: SiteCode | None = None
    is_active: bool | None = None


class VolunteerOut(BaseModel):
    id: UUID
    name: str
    first_name: str
    last_name: str
    email: EmailStr | None
    gender: Literal["homme", "femme"] | None = None
    default_site: SiteCode | None = None
    is_active: bool
    has_link: bool
    created_at: datetime


class VolunteerCreatedOut(VolunteerOut):
    link: str


class LinkOut(BaseModel):
    link: str


class WeekPresenceOut(BaseModel):
    start: TimeOfDay
    end: TimeOfDay


class WeekDayOut(BaseModel):
    date: date
    weekday: int
    status: Literal["unanswered", "unavailable", "all_day", "slot"]
    start: TimeOfDay | None = None
    end: TimeOfDay | None = None
    matin: WeekPresenceOut | None = None
    apres_midi: WeekPresenceOut | None = None
    meal_eligible: bool = False
    meal_excluded: bool = False


class WeekVolunteerOut(BaseModel):
    id: UUID
    name: str
    first_name: str
    last_name: str
    email: EmailStr | None
    is_active: bool
    submitted: bool
    days: list[WeekDayOut]


class PeriodOptionOut(BaseModel):
    start: date
    end: date
    is_current: bool


class WeekViewOut(BaseModel):
    period_start: date
    period_end: date
    today: date
    site: SiteCode
    opening_hours: list[OpeningHoursOut]
    options: list[PeriodOptionOut]
    volunteers: list[WeekVolunteerOut]


class DemoAccountOut(BaseModel):
    """Compte de démonstration proposé sur la page de connexion (hors production)."""

    label: str
    email: str
    password: str
    role: str


class DemoVolunteerOut(BaseModel):
    """Bénévole de démonstration, avec son lien personnel direct."""

    name: str
    link: str
    site: str | None = None


class DemoAccountsOut(BaseModel):
    """Comptes et liens de démonstration, pour les environnements de test."""

    enabled: bool
    admins: list[DemoAccountOut]
    volunteers: list[DemoVolunteerOut]
