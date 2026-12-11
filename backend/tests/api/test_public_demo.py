from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import func, select

from app.models import AdminUser, PasswordResetToken, Volunteer
from app.services.demo import DEMO_VOLUNTEER_EMAILS
from scripts.seed_demo import seed_demo


@pytest.fixture
def public_demo(client, admin, settings):
    client.app.state.settings = settings.model_copy(update={"app_env": "demo"})
    return client


def test_volunteer_limit_includes_inactive_fixtures_and_serializes_creation(
    public_demo, db_session
):
    db_session.add_all(
        Volunteer(first_name="Fiche", last_name=str(index), is_active=False)
        for index in range(49)
    )
    db_session.commit()

    def create(index):
        return public_demo.post(
            "/api/admin/volunteers", json={"first_name": "Test", "last_name": str(index)}
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(create, range(2)))

    assert sorted(response.status_code for response in responses) == [201, 409]
    assert db_session.scalar(select(func.count()).select_from(Volunteer)) == 50


def test_administrator_limit(public_demo, db_session):
    password_hash = db_session.scalar(select(AdminUser.password_hash))
    db_session.add_all(
        AdminUser(email=f"admin{index}@example.com", password_hash=password_hash, role="admin")
        for index in range(6)
    )
    db_session.commit()

    def create(index):
        return public_demo.post(
            "/api/admin/auth/administrators",
            json={
                "email": f"essai{index}@example.com",
                "password": "UnMotDePasseDeTest",
                "gender": "femme",
                "role": "admin",
            },
        )

    assert create(1).status_code == 201
    assert create(2).status_code == 409
    assert db_session.scalar(select(func.count()).select_from(AdminUser)) == 8


def test_mail_is_simulated_and_fixtures_stay_accessible(
    public_demo, admin, settings, db_session, sent_emails
):
    seed_demo(settings)
    assert public_demo.get("/api/demo/status").json() == {"public_demo": True}
    assert len(public_demo.get("/api/demo/accounts").json()["volunteers"]) == 3
    volunteer_id = db_session.scalar(
        select(Volunteer.id).where(Volunteer.email == DEMO_VOLUNTEER_EMAILS[0])
    )
    path = f"/api/admin/volunteers/{volunteer_id}"

    assert public_demo.post(f"{path}/link/send").status_code == 204
    assert public_demo.patch(path, json={"is_active": False}).status_code == 409
    assert public_demo.delete(path).status_code == 409
    assert public_demo.post(f"{path}/link/revoke").status_code == 409
    assert public_demo.post(f"{path}/link/regenerate").status_code == 409
    response = public_demo.post("/api/admin/auth/forgot-password", json={"email": admin["email"]})
    assert response.status_code == 202
    assert "simulé" in response.json()["message"]
    assert db_session.scalar(select(func.count()).select_from(PasswordResetToken)) == 0
    assert sent_emails == []


def test_reset_rejects_non_demo_database(settings):
    demo_settings = settings.model_copy(update={"app_env": "demo"})
    with pytest.raises(SystemExit, match="base emmaus_demo"):
        seed_demo(demo_settings, reset_public_demo=True)
