from __future__ import annotations

from datetime import date
from uuid import uuid4

import pytest

from tests.conftest import set_today, volunteer_headers


def _week_day(client, volunteer_id: str, day_date: str) -> dict:
    week = client.get("/api/admin/week?period_start=2026-11-24").json()
    row = next(row for row in week["volunteers"] if row["id"] == volunteer_id)
    return next(day for day in row["days"] if day["date"] == day_date)


def test_meal_is_included_by_default_and_can_be_toggled(client, volunteer) -> None:
    headers = volunteer_headers(volunteer["token"])
    response = client.put(
        "/api/volunteer/periods/2026-11-24",
        headers=headers,
        json={"days": [{"date": "2026-11-24", **FULL_DAY}]},
    )
    assert response.status_code == 200

    day = _week_day(client, volunteer["id"], "2026-11-24")
    assert day["status"] == "all_day"
    assert day["meal_excluded"] is False

    response = client.put(
        f"/api/admin/volunteers/{volunteer['id']}/meal-exclusions/2026-11-24"
    )
    assert response.status_code == 204

    day = _week_day(client, volunteer["id"], "2026-11-24")
    assert day["status"] == "all_day"
    assert day["meal_excluded"] is True

    # L'exclusion est idempotente.
    response = client.put(
        f"/api/admin/volunteers/{volunteer['id']}/meal-exclusions/2026-11-24"
    )
    assert response.status_code == 204
    assert _week_day(client, volunteer["id"], "2026-11-24")["meal_excluded"] is True

    response = client.delete(
        f"/api/admin/volunteers/{volunteer['id']}/meal-exclusions/2026-11-24"
    )
    assert response.status_code == 204
    assert _week_day(client, volunteer["id"], "2026-11-24")["meal_excluded"] is False


def test_meal_exclusion_requires_an_all_day_availability(client, volunteer) -> None:
    headers = volunteer_headers(volunteer["token"])
    response = client.put(
        "/api/volunteer/periods/2026-11-24",
        headers=headers,
        json={
            "days": [
                {
                    "date": "2026-11-25",
                    "matin": {"kind": "slot", "start": "09:00", "end": "12:00"},
                }
            ]
        },
    )
    assert response.status_code == 200

    response = client.put(
        f"/api/admin/volunteers/{volunteer['id']}/meal-exclusions/2026-11-25"
    )
    assert response.status_code == 409
    assert "avant et après la pause" in response.json()["detail"]

    # Aucune disponibilité du tout.
    response = client.put(
        f"/api/admin/volunteers/{volunteer['id']}/meal-exclusions/2026-11-26"
    )
    assert response.status_code == 409


def test_meal_endpoints_require_authentication(client) -> None:
    response = client.put(
        f"/api/admin/volunteers/{uuid4()}/meal-exclusions/2026-11-24"
    )
    assert response.status_code == 401
    response = client.delete(
        f"/api/admin/volunteers/{uuid4()}/meal-exclusions/2026-11-24"
    )
    assert response.status_code == 401


# « Toute la journée » = les deux demi-journées remplies sur le même site.
FULL_DAY = {
    "matin": {"kind": "all_day"},
    "apres_midi": {"kind": "all_day"},
}


def _save_day(client, token: str, **day) -> None:
    response = client.put(
        "/api/volunteer/periods/2026-11-24",
        headers=volunteer_headers(token),
        json={"days": [{"date": "2026-11-24", **day}]},
    )
    assert response.status_code == 200, response.text


def _exclude(client, volunteer_id: str) -> None:
    response = client.put(
        f"/api/admin/volunteers/{volunteer_id}/meal-exclusions/2026-11-24"
    )
    assert response.status_code == 204


def test_admin_can_change_meal_on_service_day(client, volunteer) -> None:
    _save_day(client, volunteer["token"], **FULL_DAY)
    set_today(client, date(2026, 11, 24))

    _exclude(client, volunteer["id"])
    url = f"/api/admin/volunteers/{volunteer['id']}/meal-exclusions/2026-11-24"
    assert client.delete(url).status_code == 204
    assert _week_day(client, volunteer["id"], "2026-11-24")["meal_excluded"] is False


@pytest.mark.parametrize("excluded", [False, True])
def test_admin_cannot_change_past_meal(client, volunteer, excluded) -> None:
    _save_day(client, volunteer["token"], **FULL_DAY)
    if excluded:
        _exclude(client, volunteer["id"])
    set_today(client, date(2026, 11, 25))

    url = f"/api/admin/volunteers/{volunteer['id']}/meal-exclusions/2026-11-24"
    for method in ("PUT", "DELETE"):
        response = client.request(method, url)
        assert response.status_code == 409
        assert "journée passée" in response.json()["detail"]
        assert _week_day(client, volunteer["id"], "2026-11-24")["meal_excluded"] is excluded


def test_meal_exclusion_is_kept_when_all_day_is_saved_again(client, volunteer) -> None:
    _save_day(client, volunteer["token"], **FULL_DAY)
    _exclude(client, volunteer["id"])

    _save_day(client, volunteer["token"], **FULL_DAY)
    assert _week_day(client, volunteer["id"], "2026-11-24")["meal_excluded"] is True


def test_meal_exclusion_is_reset_when_the_day_type_changes(client, volunteer) -> None:
    for other in (
        {"matin": {"kind": "slot", "start": "09:00", "end": "12:00"}},
        {"matin": {"kind": "unavailable"}, "apres_midi": {"kind": "unavailable"}},
    ):
        _save_day(client, volunteer["token"], **FULL_DAY)
        _exclude(client, volunteer["id"])

        _save_day(client, volunteer["token"], **other)
        _save_day(client, volunteer["token"], **FULL_DAY)

        day = _week_day(client, volunteer["id"], "2026-11-24")
        assert day["status"] == "all_day"
        assert day["meal_excluded"] is False


def test_meal_exclusion_is_reset_when_the_site_changes(client, volunteer) -> None:
    _save_day(client, volunteer["token"], **FULL_DAY)
    _exclude(client, volunteer["id"])

    # Le matin change de site : la journée n'est plus tenue sur un seul site.
    _save_day(
        client,
        volunteer["token"],
        matin={"kind": "all_day", "site": "les-essarts"},
        apres_midi={"kind": "all_day", "site": "vaire"},
    )
    _save_day(client, volunteer["token"], **FULL_DAY)
    assert _week_day(client, volunteer["id"], "2026-11-24")["meal_excluded"] is False

@pytest.mark.parametrize(("morning_end", "afternoon_start"), [
    ("12:00", "14:00"),
    ("12:15", "14:30"),
])
def test_two_halves_that_do_not_reach_the_pause_do_not_include_lunch(
    client, volunteer, morning_end, afternoon_start
) -> None:
    _save_day(
        client, volunteer["token"],
        matin={"kind": "slot", "start": "09:00", "end": morning_end},
        apres_midi={"kind": "slot", "start": afternoon_start, "end": "16:00"},
    )
    day = _week_day(client, volunteer["id"], "2026-11-24")
    assert day["meal_eligible"] is False
    assert day["matin"]["end"] == morning_end
    assert day["apres_midi"]["start"] == afternoon_start
    url = f"/api/admin/volunteers/{volunteer['id']}/meal-exclusions/2026-11-24"
    assert client.put(url).status_code == 409
    assert client.delete(url).status_code == 409


def test_meal_uses_the_pause_configured_for_that_site_and_day(client, volunteer) -> None:
    site_url = "/api/admin/sites/vaire/opening-hours"
    hours = client.get(site_url).json()
    hours[0].update(morning_end="12:45", afternoon_start="14:15")
    assert client.put(site_url, json={"hours": hours}).status_code == 200

    _save_day(
        client, volunteer["token"],
        matin={"kind": "slot", "start": "08:00", "end": "12:45"},
        apres_midi={"kind": "slot", "start": "14:15", "end": "17:00"},
    )
    day = _week_day(client, volunteer["id"], "2026-11-24")
    assert day["meal_eligible"] is True
    assert day["matin"]["end"] == "12:45"
    assert day["apres_midi"]["start"] == "14:15"
    _exclude(client, volunteer["id"])
