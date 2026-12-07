from __future__ import annotations

import logging

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import Settings
from app.domain.availability import DEFAULT_OPENING
from app.domain.sites import DEFAULT_SITE, SITES
from app.models import AdminUser, SiteOpeningHours
from app.security import hash_password

logger = logging.getLogger(__name__)

OPENING_WEEKDAYS = (1, 2, 3, 4, 5)


def ensure_site_opening_hours(session: Session) -> None:
    """Initialise les horaires de chaque site et jour de service."""
    existing = {
        (row.site, row.weekday)
        for row in session.scalars(select(SiteOpeningHours)).all()
    }

    for site in SITES:
        for weekday in OPENING_WEEKDAYS:
            if (site.code, weekday) not in existing:
                session.add(
                    SiteOpeningHours(
                        site=site.code,
                        weekday=weekday,
                        open_time=DEFAULT_OPENING.morning.open_time,
                        close_time=DEFAULT_OPENING.afternoon.close_time,
                        morning_end_time=DEFAULT_OPENING.morning.close_time,
                        afternoon_start_time=DEFAULT_OPENING.afternoon.open_time,
                    )
                )
    session.commit()


def ensure_first_admin(session: Session, settings: Settings) -> None:
    """Crée le premier administrateur uniquement si aucun compte n'existe."""
    admin_count = session.scalar(select(func.count()).select_from(AdminUser)) or 0
    if admin_count > 0 or not settings.seed_admin:
        return
    if settings.admin_email is None or settings.admin_password is None:
        logger.warning(
            "Aucun administrateur n'existe. Renseignez ADMIN_EMAIL et ADMIN_PASSWORD "
            "pour créer le premier compte."
        )
        return

    settings.validate_bootstrap_credentials()
    session.add(
        AdminUser(
            email=str(settings.admin_email).lower(),
            password_hash=hash_password(settings.admin_password.get_secret_value()),
            role="super_admin",
            gender=settings.admin_gender,
            last_site=DEFAULT_SITE,
        )
    )
    session.commit()
    logger.info("Compte administrateur initial créé.")
