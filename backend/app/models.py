from __future__ import annotations

import uuid
from datetime import date, datetime, time

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    SmallInteger,
    String,
    Time,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import ARRAY, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base, utcnow
from app.domain.availability import HALF_DAY_MORNING

VOLUNTEER_NAME_MAX_LENGTH = 50


class AdminUser(Base):
    __tablename__ = "admin_users"
    __table_args__ = (
        CheckConstraint(
            "gender IS NULL OR gender IN ('homme', 'femme')",
            name="admin_gender_allowed",
        ),
        CheckConstraint(
            "last_site IS NULL OR last_site IN ('vaire', 'les-essarts')",
            name="admin_last_site_allowed",
        ),
        CheckConstraint(
            "role IN ('admin', 'super_admin')",
            name="admin_role_allowed",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    first_name: Mapped[str | None] = mapped_column(String(80))
    last_name: Mapped[str | None] = mapped_column(String(80))
    role: Mapped[str] = mapped_column(
        String(16), default="admin", server_default="admin", nullable=False
    )
    gender: Mapped[str | None] = mapped_column(String(8))
    last_site: Mapped[str | None] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    password_changed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    session_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    reset_tokens: Mapped[list[PasswordResetToken]] = relationship(
        back_populates="admin", cascade="all, delete-orphan"
    )


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    admin_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("admin_users.id", ondelete="CASCADE"), index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    admin: Mapped[AdminUser] = relationship(back_populates="reset_tokens")


class Volunteer(Base):
    __tablename__ = "volunteers"
    __table_args__ = (
        CheckConstraint(
            "gender IS NULL OR gender IN ('homme', 'femme')",
            name="volunteer_gender_allowed",
        ),
        CheckConstraint(
            "default_site IS NULL OR default_site IN ('vaire', 'les-essarts')",
            name="volunteer_default_site_allowed",
        ),
        CheckConstraint(
            "btrim(first_name) <> '' AND btrim(last_name) <> ''",
            name="volunteer_names_not_blank",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    first_name: Mapped[str] = mapped_column(String(VOLUNTEER_NAME_MAX_LENGTH), nullable=False)
    last_name: Mapped[str] = mapped_column(String(VOLUNTEER_NAME_MAX_LENGTH), nullable=False)
    email: Mapped[str | None] = mapped_column(String(255))
    gender: Mapped[str | None] = mapped_column(String(8))
    default_site: Mapped[str | None] = mapped_column(String(16))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Le jeton n'est jamais stocké en clair : empreinte pour la recherche,
    # copie chiffrée pour permettre à l'administration de renvoyer le lien.
    link_token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    link_token_encrypted: Mapped[str | None] = mapped_column(String(512))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    @property
    def name(self) -> str:
        """Nom complet affiché (« Prénom Nom »), calculé : il n'est pas stocké."""
        return f"{self.first_name} {self.last_name}"

    responses: Mapped[list[AvailabilityResponse]] = relationship(
        back_populates="volunteer", cascade="all, delete-orphan"
    )
    meal_exclusions: Mapped[list[MealExclusion]] = relationship(
        back_populates="volunteer", cascade="all, delete-orphan"
    )


class AvailabilityResponse(Base):
    """Réponse d'un bénévole pour une période (mardi → samedi)."""

    __tablename__ = "availability_responses"
    __table_args__ = (
        UniqueConstraint("volunteer_id", "period_start", name="uq_response_volunteer_period"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    volunteer_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("volunteers.id", ondelete="CASCADE"), index=True
    )
    period_start: Mapped[date] = mapped_column(Date, index=True)
    # NULL conserve la sémantique des anciennes réponses, valables pour toute la période.
    answered_dates: Mapped[list[date] | None] = mapped_column(ARRAY(Date))
    submitted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    volunteer: Mapped[Volunteer] = relationship(back_populates="responses")
    days: Mapped[list[DayAvailability]] = relationship(
        back_populates="response",
        cascade="all, delete-orphan",
        order_by="DayAvailability.day_date",
    )


class DayAvailability(Base):
    """Disponibilité d'une demi-journée.

    Un jour comporte au plus deux lignes, une par demi-journée (matin, après-midi).
    Une demi-journée sans ligne est indisponible si le jour a été répondu.
    """

    __tablename__ = "day_availabilities"
    __table_args__ = (
        UniqueConstraint(
            "response_id", "day_date", "half_day", name="uq_day_response_half"
        ),
        CheckConstraint(
            "half_day IN ('matin', 'apres_midi')", name="day_half_day_allowed"
        ),
        CheckConstraint(
            "kind IN ('all_day', 'slot')", name="day_kind_allowed"
        ),
        CheckConstraint(
            "(kind = 'all_day' AND start_time IS NULL AND end_time IS NULL) "
            "OR (start_time IS NOT NULL AND end_time IS NOT NULL)",
            name="day_times_match_kind",
        ),
        CheckConstraint(
            "start_time IS NULL OR end_time IS NULL OR start_time < end_time",
            name="day_slot_ordered",
        ),
        CheckConstraint(
            "site IS NULL OR site IN ('vaire', 'les-essarts')",
            name="day_site_allowed",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    response_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("availability_responses.id", ondelete="CASCADE"), index=True
    )
    day_date: Mapped[date] = mapped_column(Date)
    half_day: Mapped[str] = mapped_column(String(16), default=HALF_DAY_MORNING)
    kind: Mapped[str] = mapped_column(String(16))
    start_time: Mapped[time | None] = mapped_column(Time)
    end_time: Mapped[time | None] = mapped_column(Time)
    site: Mapped[str | None] = mapped_column(String(16))

    response: Mapped[AvailabilityResponse] = relationship(back_populates="days")

    @property
    def weekday(self) -> int:
        return self.day_date.weekday()


class MealExclusion(Base):
    """Bénévole retiré du repas de midi pour une journée donnée.

    L'absence de ligne signifie que le bénévole est inscrit au repas par défaut
    lorsqu'il est disponible toute la journée.
    """

    __tablename__ = "meal_exclusions"
    __table_args__ = (
        UniqueConstraint("volunteer_id", "day_date", name="uq_meal_volunteer_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    volunteer_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("volunteers.id", ondelete="CASCADE"), index=True
    )
    day_date: Mapped[date] = mapped_column(Date, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    volunteer: Mapped[Volunteer] = relationship(back_populates="meal_exclusions")


class SiteOpeningHours(Base):
    """Heures d'ouverture par site et par jour (1 = mardi, 5 = samedi)."""

    __tablename__ = "site_opening_hours"
    __table_args__ = (
        CheckConstraint(
            "site IN ('vaire', 'les-essarts')", name="site_opening_site_allowed"
        ),
        CheckConstraint("weekday BETWEEN 1 AND 5", name="site_opening_weekday_range"),
        CheckConstraint(
            "open_time < close_time", name="site_opening_times_ordered"
        ),
        CheckConstraint(
            "open_time <= morning_end_time AND morning_end_time <= afternoon_start_time "
            "AND afternoon_start_time <= close_time "
            "AND (open_time < morning_end_time OR afternoon_start_time < close_time)",
            name="site_opening_halves_ordered",
        ),
    )

    site: Mapped[str] = mapped_column(String(16), primary_key=True)
    weekday: Mapped[int] = mapped_column(SmallInteger, primary_key=True)
    open_time: Mapped[time] = mapped_column(Time, nullable=False)
    close_time: Mapped[time] = mapped_column(Time, nullable=False)
    morning_end_time: Mapped[time] = mapped_column(Time, nullable=False, default=time(12, 15))
    afternoon_start_time: Mapped[time] = mapped_column(Time, nullable=False, default=time(14))
