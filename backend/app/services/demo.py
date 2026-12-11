from fastapi import HTTPException, status
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.models import AdminUser, Volunteer

DEMO_DOMAIN = "@demo.emmaus.fr"
DEMO_ADMIN_EMAIL = f"admin.test{DEMO_DOMAIN}"
DEMO_ADMIN_PASSWORD = "test-admin-123"
DEMO_SUPER_ADMIN_EMAIL = f"principal.test{DEMO_DOMAIN}"
DEMO_SUPER_ADMIN_PASSWORD = "test-principal-123"
DEMO_ADMIN_EMAILS = {DEMO_ADMIN_EMAIL, DEMO_SUPER_ADMIN_EMAIL}
DEMO_VOLUNTEER_EMAILS = (
    f"marie.dupont{DEMO_DOMAIN}",
    f"paul.durand{DEMO_DOMAIN}",
    f"fatima.benali{DEMO_DOMAIN}",
)


def check_demo_capacity(session: Session, model: type[AdminUser] | type[Volunteer]) -> None:
    limit = 8 if model is AdminUser else 50
    # Sérialise le comptage et l'insertion jusqu'au commit de la requête.
    session.execute(text(f"LOCK TABLE {model.__tablename__} IN SHARE ROW EXCLUSIVE MODE"))
    if session.scalar(select(func.count()).select_from(model)) >= limit:
        label = "comptes administrateurs" if model is AdminUser else "fiches bénévoles"
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"La démo a atteint sa limite de {limit} {label}. Elle est réinitialisée à 4 h.",
        )


def protect_demo_volunteer(volunteer: Volunteer) -> None:
    if volunteer.email in DEMO_VOLUNTEER_EMAILS:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Cette fiche sert d’accès à la démo. Créez une fiche pour essayer cette action.",
        )
