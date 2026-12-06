from __future__ import annotations

from datetime import date

from tests.conftest import volunteer_headers


def _save(client, token: str, *days: dict):
    return client.put(
        "/api/volunteer/periods/2026-11-24",
        headers=volunteer_headers(token),
        json={"days": list(days)},
    )


def _day(client, token: str, day_date: str) -> dict:
    payload = client.get(
        "/api/volunteer", headers=volunteer_headers(token)
    ).json()
    period = next(p for p in payload["periods"] if p["start"] == "2026-11-24")
    return next(day for day in period["days"] if day["date"] == day_date)


def _week_status(
    client, volunteer_id: str, day_date: str, site: str, period_start: str = "2026-11-24"
) -> str:
    week = client.get(
        f"/api/admin/week?period_start={period_start}&site={site}"
    ).json()
    row = next(row for row in week["volunteers"] if row["id"] == volunteer_id)
    return next(day for day in row["days"] if day["date"] == day_date)["status"]


def test_two_slots_on_two_sites_on_the_same_day(client, volunteer) -> None:
    """Cas demandé : 10h–11h à Vairé le matin, 16h–17h aux Essarts l'après-midi."""
    response = _save(
        client,
        volunteer["token"],
        {
            "date": "2026-11-25",
            "matin": {
                "kind": "slot",
                "start": "10:00",
                "end": "11:00",
                "site": "vaire",
            },
            "apres_midi": {
                "kind": "slot",
                "start": "16:00",
                "end": "17:00",
                "site": "les-essarts",
            },
        },
    )
    assert response.status_code == 200, response.text

    day = _day(client, volunteer["token"], "2026-11-25")
    assert day["answer"]["matin"]["start"] == "10:00"
    assert day["answer"]["matin"]["site"] == "vaire"
    assert day["answer"]["apres_midi"]["start"] == "16:00"
    assert day["answer"]["apres_midi"]["site"] == "les-essarts"

    # Chaque site ne voit que ses propres demi-journées.
    assert _week_status(client, volunteer["id"], "2026-11-25", "vaire") == "slot"
    assert _week_status(client, volunteer["id"], "2026-11-25", "les-essarts") == "slot"


def test_a_slot_cannot_span_the_midday_break(client, volunteer) -> None:
    response = _save(
        client,
        volunteer["token"],
        {
            "date": "2026-11-25",
            "matin": {"kind": "slot", "start": "10:00", "end": "16:00"},
        },
    )
    assert response.status_code == 400
    assert "12:15" in response.json()["detail"]


def test_afternoon_slot_is_refused_in_the_morning(client, volunteer) -> None:
    response = _save(
        client,
        volunteer["token"],
        {
            "date": "2026-11-25",
            "matin": {"kind": "slot", "start": "14:00", "end": "16:00"},
        },
    )
    assert response.status_code == 400
    assert "08:00–12:15" in response.json()["detail"]


def test_morning_slot_is_refused_in_the_afternoon(client, volunteer) -> None:
    response = _save(
        client,
        volunteer["token"],
        {
            "date": "2026-11-25",
            "apres_midi": {"kind": "slot", "start": "10:00", "end": "12:00"},
        },
    )
    assert response.status_code == 400
    assert "14:00–18:00" in response.json()["detail"]


def test_a_morning_slot_can_end_at_the_exact_closing_time(client, volunteer) -> None:
    response = _save(
        client,
        volunteer["token"],
        {
            "date": "2026-11-25",
            "matin": {"kind": "slot", "start": "08:00", "end": "12:15"},
            "apres_midi": {"kind": "slot", "start": "14:00", "end": "18:00"},
        },
    )
    assert response.status_code == 200, response.text


def test_half_day_only_leaves_the_other_half_empty(client, volunteer) -> None:
    response = _save(
        client,
        volunteer["token"],
        {"date": "2026-11-25", "matin": {"kind": "all_day"}},
    )
    assert response.status_code == 200, response.text

    day = _day(client, volunteer["token"], "2026-11-25")
    assert day["answer"]["matin"]["kind"] == "all_day"
    assert day["answer"]["apres_midi"] is None


def test_full_day_appears_in_the_planning_for_the_selected_site(client, volunteer) -> None:
    date = "2026-12-08"
    half = {"kind": "all_day", "site": "les-essarts"}
    response = client.put(
        f"/api/volunteer/periods/{date}",
        headers=volunteer_headers(volunteer["token"]),
        json={"days": [{"date": date, "matin": half, "apres_midi": half}]},
    )
    assert response.status_code == 200, response.text
    answer = response.json()["days"][0]["answer"]
    assert answer == {
        "matin": {**half, "start": "08:00", "end": "12:15"},
        "apres_midi": {**half, "start": "14:00", "end": "18:00"},
    }

    assert _week_status(client, volunteer["id"], date, "les-essarts", date) == "all_day"
    assert _week_status(client, volunteer["id"], date, "vaire", date) == "unavailable"


def test_removing_one_half_day_keeps_the_other(client, volunteer) -> None:
    _save(
        client,
        volunteer["token"],
        {
            "date": "2026-11-25",
            "matin": {"kind": "all_day"},
            "apres_midi": {"kind": "all_day"},
        },
    )
    _save(
        client,
        volunteer["token"],
        {
            "date": "2026-11-25",
            "matin": {"kind": "all_day"},
            "apres_midi": {"kind": "unavailable"},
        },
    )

    day = _day(client, volunteer["token"], "2026-11-25")
    assert day["answer"]["matin"]["kind"] == "all_day"
    assert day["answer"]["apres_midi"] is None


def test_no_meal_when_the_two_half_days_are_on_different_sites(
    client, volunteer
) -> None:
    """Décision : pas de repas quand les deux demi-journées changent de site."""
    _save(
        client,
        volunteer["token"],
        {
            "date": "2026-11-25",
            "matin": {"kind": "all_day", "site": "vaire"},
            "apres_midi": {"kind": "all_day", "site": "les-essarts"},
        },
    )

    response = client.put(
        f"/api/admin/volunteers/{volunteer['id']}/meal-exclusions/2026-11-25"
    )
    assert response.status_code == 409
    assert "avant et après la pause" in response.json()["detail"]


def test_meal_is_available_for_a_full_day_on_a_single_site(client, volunteer) -> None:
    _save(
        client,
        volunteer["token"],
        {
            "date": "2026-11-25",
            "matin": {"kind": "slot", "start": "08:00", "end": "12:15"},
            "apres_midi": {"kind": "slot", "start": "14:00", "end": "17:00"},
        },
    )

    week = client.get("/api/admin/week?period_start=2026-11-24").json()
    row = next(row for row in week["volunteers"] if row["id"] == volunteer["id"])
    day = next(day for day in row["days"] if day["date"] == "2026-11-25")
    assert day["status"] == "all_day"
    assert (day["start"], day["end"]) == ("08:00", "17:00")
    assert day["matin"] == {"start": "08:00", "end": "12:15"}
    assert day["apres_midi"] == {"start": "14:00", "end": "17:00"}
    assert day["meal_eligible"] is True
    assert day["meal_excluded"] is False


def test_suggestions_are_computed_per_half_day(client, volunteer, db_session) -> None:
    """Le matin et l'après-midi proposent chacun leur réponse habituelle."""
    from datetime import UTC, datetime, time

    from app.models import AvailabilityResponse, DayAvailability

    for offset, period_start in enumerate((date(2026, 10, 27), date(2026, 11, 3))):
        response = AvailabilityResponse(
            volunteer_id=volunteer["id"],
            period_start=period_start,
            submitted_at=datetime(2026, 11, 1 + offset, 12, tzinfo=UTC),
        )
        db_session.add(response)
        db_session.flush()
        db_session.add_all(
            [
                DayAvailability(
                    response_id=response.id,
                    day_date=period_start,
                    half_day="matin",
                    kind="slot",
                    start_time=time(9, 0),
                    end_time=time(12, 0),
                ),
                DayAvailability(
                    response_id=response.id,
                    day_date=period_start,
                    half_day="apres_midi",
                    kind="slot",
                    start_time=time(14, 0),
                    end_time=time(17, 0),
                ),
            ]
        )
    db_session.commit()

    payload = client.get(
        "/api/volunteer", headers=volunteer_headers(volunteer["token"])
    ).json()
    period = next(p for p in payload["periods"] if p["start"] == "2026-11-24")
    tuesday = next(day for day in period["days"] if day["date"] == "2026-11-24")
    assert tuesday["suggestion"]["matin"]["start"] == "09:00"
    assert tuesday["suggestion"]["matin"]["end"] == "12:00"
    assert tuesday["suggestion"]["apres_midi"]["start"] == "14:00"
    assert tuesday["suggestion"]["apres_midi"]["end"] == "17:00"
