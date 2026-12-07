"""Schéma initial PostgreSQL.
Révision : 0001
"""

from datetime import time

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "admin_users",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("first_name", sa.String(length=80), nullable=True),
        sa.Column("last_name", sa.String(length=80), nullable=True),
        sa.Column("role", sa.String(length=16), server_default="admin", nullable=False),
        sa.Column("gender", sa.String(length=8), nullable=True),
        sa.Column("last_site", sa.String(length=16), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("password_changed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("session_version", sa.Integer(), nullable=False),
        sa.CheckConstraint(
            "gender IS NULL OR gender IN ('homme', 'femme')",
            name=op.f("ck_admin_users_admin_gender_allowed"),
        ),
        sa.CheckConstraint(
            "last_site IS NULL OR last_site IN ('vaire', 'les-essarts')",
            name=op.f("ck_admin_users_admin_last_site_allowed"),
        ),
        sa.CheckConstraint(
            "role IN ('admin', 'super_admin')", name=op.f("ck_admin_users_admin_role_allowed")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_admin_users")),
    )
    op.create_index(op.f("ix_admin_users_email"), "admin_users", ["email"], unique=True)
    opening_hours = op.create_table(
        "site_opening_hours",
        sa.Column("site", sa.String(length=16), nullable=False),
        sa.Column("weekday", sa.SmallInteger(), nullable=False),
        sa.Column("open_time", sa.Time(), nullable=False),
        sa.Column("close_time", sa.Time(), nullable=False),
        sa.Column("morning_end_time", sa.Time(), nullable=False),
        sa.Column("afternoon_start_time", sa.Time(), nullable=False),
        sa.CheckConstraint(
            "site IN ('vaire', 'les-essarts')",
            name=op.f("ck_site_opening_hours_site_opening_site_allowed"),
        ),
        sa.CheckConstraint(
            "open_time < close_time", name=op.f("ck_site_opening_hours_site_opening_times_ordered")
        ),
        sa.CheckConstraint(
            "open_time <= morning_end_time AND morning_end_time <= afternoon_start_time "
            "AND afternoon_start_time <= close_time "
            "AND (open_time < morning_end_time OR afternoon_start_time < close_time)",
            name=op.f("ck_site_opening_hours_site_opening_halves_ordered"),
        ),
        sa.CheckConstraint(
            "weekday BETWEEN 1 AND 5", name=op.f("ck_site_opening_hours_site_opening_weekday_range")
        ),
        sa.PrimaryKeyConstraint("site", "weekday", name=op.f("pk_site_opening_hours")),
    )
    op.bulk_insert(
        opening_hours,
        [
            {
                "site": site,
                "weekday": weekday,
                "open_time": time(8),
                "morning_end_time": time(12, 15),
                "afternoon_start_time": time(14),
                "close_time": time(18),
            }
            for site in ("vaire", "les-essarts")
            for weekday in range(1, 6)
        ],
    )
    op.create_table(
        "volunteers",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("first_name", sa.String(length=50), nullable=False),
        sa.Column("last_name", sa.String(length=50), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=True),
        sa.Column("gender", sa.String(length=8), nullable=True),
        sa.Column("default_site", sa.String(length=16), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("link_token_hash", sa.String(length=64), nullable=True),
        sa.Column("link_token_encrypted", sa.String(length=512), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "btrim(first_name) <> '' AND btrim(last_name) <> ''",
            name=op.f("ck_volunteers_volunteer_names_not_blank"),
        ),
        sa.CheckConstraint(
            "default_site IS NULL OR default_site IN ('vaire', 'les-essarts')",
            name=op.f("ck_volunteers_volunteer_default_site_allowed"),
        ),
        sa.CheckConstraint(
            "gender IS NULL OR gender IN ('homme', 'femme')",
            name=op.f("ck_volunteers_volunteer_gender_allowed"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_volunteers")),
        sa.UniqueConstraint("link_token_hash", name=op.f("uq_volunteers_link_token_hash")),
    )
    op.create_table(
        "availability_responses",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("volunteer_id", sa.UUID(), nullable=False),
        sa.Column("period_start", sa.Date(), nullable=False),
        sa.Column("answered_dates", postgresql.ARRAY(sa.Date()), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["volunteer_id"],
            ["volunteers.id"],
            name=op.f("fk_availability_responses_volunteer_id_volunteers"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_availability_responses")),
        sa.UniqueConstraint("volunteer_id", "period_start", name="uq_response_volunteer_period"),
    )
    op.create_index(
        op.f("ix_availability_responses_period_start"),
        "availability_responses",
        ["period_start"],
        unique=False,
    )
    op.create_index(
        op.f("ix_availability_responses_volunteer_id"),
        "availability_responses",
        ["volunteer_id"],
        unique=False,
    )
    op.create_table(
        "meal_exclusions",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("volunteer_id", sa.UUID(), nullable=False),
        sa.Column("day_date", sa.Date(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["volunteer_id"],
            ["volunteers.id"],
            name=op.f("fk_meal_exclusions_volunteer_id_volunteers"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_meal_exclusions")),
        sa.UniqueConstraint("volunteer_id", "day_date", name="uq_meal_volunteer_date"),
    )
    op.create_index(
        op.f("ix_meal_exclusions_day_date"), "meal_exclusions", ["day_date"], unique=False
    )
    op.create_index(
        op.f("ix_meal_exclusions_volunteer_id"), "meal_exclusions", ["volunteer_id"], unique=False
    )
    op.create_table(
        "password_reset_tokens",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("admin_id", sa.UUID(), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["admin_id"],
            ["admin_users.id"],
            name=op.f("fk_password_reset_tokens_admin_id_admin_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_password_reset_tokens")),
    )
    op.create_index(
        op.f("ix_password_reset_tokens_admin_id"),
        "password_reset_tokens",
        ["admin_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_password_reset_tokens_token_hash"),
        "password_reset_tokens",
        ["token_hash"],
        unique=True,
    )
    op.create_table(
        "day_availabilities",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("response_id", sa.UUID(), nullable=False),
        sa.Column("day_date", sa.Date(), nullable=False),
        sa.Column("half_day", sa.String(length=16), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("start_time", sa.Time(), nullable=True),
        sa.Column("end_time", sa.Time(), nullable=True),
        sa.Column("site", sa.String(length=16), nullable=True),
        sa.CheckConstraint(
            "(kind = 'all_day' AND start_time IS NULL AND end_time IS NULL) "
            "OR (start_time IS NOT NULL AND end_time IS NOT NULL)",
            name=op.f("ck_day_availabilities_day_times_match_kind"),
        ),
        sa.CheckConstraint(
            "half_day IN ('matin', 'apres_midi')",
            name=op.f("ck_day_availabilities_day_half_day_allowed"),
        ),
        sa.CheckConstraint(
            "kind IN ('all_day', 'slot')", name=op.f("ck_day_availabilities_day_kind_allowed")
        ),
        sa.CheckConstraint(
            "site IS NULL OR site IN ('vaire', 'les-essarts')",
            name=op.f("ck_day_availabilities_day_site_allowed"),
        ),
        sa.CheckConstraint(
            "start_time IS NULL OR end_time IS NULL OR start_time < end_time",
            name=op.f("ck_day_availabilities_day_slot_ordered"),
        ),
        sa.ForeignKeyConstraint(
            ["response_id"],
            ["availability_responses.id"],
            name=op.f("fk_day_availabilities_response_id_availability_responses"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_day_availabilities")),
        sa.UniqueConstraint("response_id", "day_date", "half_day", name="uq_day_response_half"),
    )
    op.create_index(
        op.f("ix_day_availabilities_response_id"),
        "day_availabilities",
        ["response_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_table("day_availabilities")
    op.drop_table("password_reset_tokens")
    op.drop_table("meal_exclusions")
    op.drop_table("availability_responses")
    op.drop_table("volunteers")
    op.drop_table("site_opening_hours")
    op.drop_table("admin_users")
