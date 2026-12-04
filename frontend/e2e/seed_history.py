"""Charge les historiques de Marie et Paul dans la base temporaire."""

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.config import get_settings
from app.domain.periods import today_paris
from app.models import Volunteer
from app.services.links import LinkService
from scripts.seed_demo import _add_response, build_demo_plan

settings = get_settings()
if settings.app_env != "e2e":
    raise SystemExit("Ce scénario nécessite une base de test de bout en bout.")

plan = build_demo_plan(today_paris())
with Session(create_engine(settings.database_url)) as session:
    links = LinkService(settings)
    for key in ("marie", "paul"):
        spec = plan.volunteer(key)
        volunteer = Volunteer(
            first_name=spec.first_name,
            last_name=spec.last_name,
            email=spec.email,
            gender=spec.gender,
            default_site=spec.default_site,
        )
        links.issue_link(volunteer)
        session.add(volunteer)
        session.flush()
        for response in plan.responses:
            if response.volunteer_key == key and response.period_start in plan.history_starts:
                _add_response(session, volunteer, response)
    session.commit()
