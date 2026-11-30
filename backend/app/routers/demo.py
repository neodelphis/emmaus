from __future__ import annotations

import logging

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.deps import get_db, get_settings
from app.models import Volunteer
from app.schemas import DemoAccountOut, DemoAccountsOut, DemoVolunteerOut
from app.services.links import LinkService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/demo", tags=["démonstration"])

# Compte créé par `scripts/seed_demo.py`. Ces identifiants sont publics par
# construction : ils n'existent qu'en local et en staging.
DEMO_DOMAIN = "@demo.emmaus.fr"
DEMO_ADMIN_EMAIL = f"admin.test{DEMO_DOMAIN}"
DEMO_ADMIN_PASSWORD = "test-admin-123"
DEMO_SUPER_ADMIN_EMAIL = f"principal.test{DEMO_DOMAIN}"
DEMO_SUPER_ADMIN_PASSWORD = "test-principal-123"

# Environnements où les raccourcis sont autorisés. La production n'y figure
# jamais ; un nom inconnu ou vide désactive les raccourcis.
DEMO_ENVIRONMENTS = frozenset({"local", "test", "staging"})

# Nombre de bénévoles proposés en accès direct, pour ne pas saturer les boutons.
DEMO_VOLUNTEER_LIMIT = 3


def _is_demo_environment(settings: Settings) -> bool:
    """Un environnement explicite de test, et jamais la production.

    Le refus est volontairement strict : un nom d'environnement inconnu, vide ou
    mal orthographié désactive les raccourcis plutôt que de les ouvrir.
    """
    environment = settings.app_env.strip().lower()
    return environment in DEMO_ENVIRONMENTS


@router.get("/accounts", response_model=DemoAccountsOut)
def get_demo_accounts(
    settings: Settings = Depends(get_settings),
    session: Session = Depends(get_db),
) -> DemoAccountsOut:
    if not _is_demo_environment(settings):
        # Aucune information n'est divulguée hors des environnements de test.
        return DemoAccountsOut(enabled=False, admins=[], volunteers=[])

    admins = [
        DemoAccountOut(
            label="Administrateur principal",
            email=DEMO_SUPER_ADMIN_EMAIL,
            password=DEMO_SUPER_ADMIN_PASSWORD,
            role="super_admin",
        ),
        DemoAccountOut(
            label="Administrateur",
            email=DEMO_ADMIN_EMAIL,
            password=DEMO_ADMIN_PASSWORD,
            role="admin",
        ),
    ]

    # Les liens bénévoles ne sont proposés que si le jeu de démonstration existe :
    # ils sont lus dans la même base que les autres données.
    link_service = LinkService(settings)
    volunteers = []
    rows = session.scalars(
        select(Volunteer)
        .where(
            Volunteer.is_active.is_(True),
            Volunteer.email.like(f"%{DEMO_DOMAIN}"),
        )
        .order_by(Volunteer.last_name.asc(), Volunteer.first_name.asc())
        .limit(DEMO_VOLUNTEER_LIMIT)
    ).all()
    for volunteer in rows:
        link = link_service.volunteer_link(volunteer)
        if link is None:
            continue
        volunteers.append(
            DemoVolunteerOut(name=volunteer.name, link=link, site=volunteer.default_site)
        )

    return DemoAccountsOut(enabled=True, admins=admins, volunteers=volunteers)
