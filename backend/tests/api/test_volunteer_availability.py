from __future__ import annotations

import threading
from datetime import UTC, date, datetime, time, timedelta
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AvailabilityResponse, DayAvailability, Volunteer
from tests.conftest import set_today, volunteer_headers


def _add_history(
    session,
    volunteer_id,
    period_start: date,
    *,
    day_offset: int,
    kind: str,
    start=None,
    end=None,
    submitted_at: datetime | None = None,
    half_day: str = "matin",
) -> None:
    response = AvailabilityResponse(
        volunteer_id=volunteer_id,
        period_start=period_start,
        submitted_at=submitted_at or datetime(2026, 11, 10, 12, tzinfo=UTC),
    )
    session.add(response)
    session.flush()
    if kind != "unavailable":
        session.add(
            DayAvailability(
                response_id=response.id,
                day_date=period_start + timedelta(days=day_offset),
                half_day=half_day,
                kind=kind,
                start_time=start,
                end_time=end,
            )
        )
    session.commit()


def test_current_period_days_and_closing(client, volunteer) -> None:
    response = client.get("/api/volunteer", headers=volunteer_headers(volunteer["token"]))
    assert response.status_code == 200
    payload = response.json()
    assert payload["today"] == "2026-11-17"
    assert [period["start"] for period in payload["periods"]] == [
        "2026-11-17",
        "2026-11-24",
        "2026-12-01",
        "2026-12-08",
        "2026-12-15",
    ]
    current = payload["periods"][0]
    assert current["submitted"] is False
    editable = {day["date"]: day["editable"] for day in current["days"]}
    assert editable["2026-11-17"] is False  # la veille à 23 h 59 est passée
    assert editable["2026-11-18"] is True
    assert all(day["suggestion"] is None for day in current["days"])


def test_admin_planning_opens_on_the_current_civil_week_on_monday(client, admin) -> None:
    set_today(client, date(2026, 12, 7))
    response = client.get("/api/admin/week")
    assert response.status_code == 200
    week = response.json()
    assert week["period_start"] == "2026-12-08"
    assert week["period_end"] == "2026-12-12"
    assert [option["start"] for option in week["options"] if option["is_current"]] == [
        "2026-12-08"
    ]

    previous_week = client.get("/api/admin/week?period_start=2026-12-01")
    assert previous_week.status_code == 200
    assert previous_week.json()["period_start"] == "2026-12-01"


def test_save_partial_period_and_admin_distinction(client, volunteer) -> None:
    headers = volunteer_headers(volunteer["token"])
    response = client.put(
        "/api/volunteer/periods/2026-11-17",
        headers=headers,
        json={
            "days": [
                {
                    "date": "2026-11-18",
                    "matin": {"kind": "all_day"},
                    "apres_midi": {"kind": "all_day"},
                },
                {
                    "date": "2026-11-19",
                    "matin": {"kind": "slot", "start": "09:00", "end": "12:00"},
                    "apres_midi": {
                        "kind": "slot",
                        "start": "14:00",
                        "end": "16:00",
                    },
                },
                {"date": "2026-11-20", "matin": {"kind": "unavailable"}},
                {"date": "2026-11-21", "matin": {"kind": "slot", "start": "08:00", "end": "09:00"}},
            ]
        },
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["submitted"] is True
    assert payload["submitted_at"] is not None
    days = {day["date"]: day for day in payload["days"]}
    assert days["2026-11-18"]["answer"] == {
        "matin": {"kind": "all_day", "start": "08:00", "end": "12:15", "site": "vaire"},
        "apres_midi": {"kind": "all_day", "start": "14:00", "end": "18:00", "site": "vaire"},
    }
    assert days["2026-11-19"]["answer"]["matin"]["start"] == "09:00"
    assert days["2026-11-19"]["answer"]["apres_midi"]["start"] == "14:00"
    assert days["2026-11-20"]["answer"] is None
    assert days["2026-11-21"]["answer"]["matin"]["start"] == "08:00"
    assert days["2026-11-21"]["answer"]["apres_midi"] is None
    assert days["2026-11-17"]["answer"] is None
    assert days["2026-11-17"]["answered"] is False

    response = client.get("/api/admin/week?period_start=2026-11-17")
    assert response.status_code == 200
    week = response.json()
    assert week["today"] == "2026-11-17"
    assert len(week["opening_hours"]) == 5
    row = next(r for r in week["volunteers"] if r["id"] == volunteer["id"])
    assert row["submitted"] is True
    statuses = {day["date"]: day["status"] for day in row["days"]}
    assert statuses["2026-11-17"] == "unanswered"
    assert statuses["2026-11-18"] == "all_day"
    assert statuses["2026-11-19"] == "slot"
    assert statuses["2026-11-20"] == "unavailable"


def test_closed_day_rejects_the_whole_save(client, volunteer) -> None:
    headers = volunteer_headers(volunteer["token"])
    response = client.put(
        "/api/volunteer/periods/2026-11-17",
        headers=headers,
        json={
            "days": [
                {"date": "2026-11-17", "matin": {"kind": "all_day"}},
                {"date": "2026-11-18", "matin": {"kind": "all_day"}},
            ]
        },
    )
    assert response.status_code == 409
    assert "23 h 59" in response.json()["detail"]

    access = client.get("/api/volunteer", headers=headers).json()
    assert access["periods"][0]["submitted"] is False


def test_slot_must_fit_opening_hours_and_step(client, volunteer) -> None:
    headers = volunteer_headers(volunteer["token"])
    base = {"date": "2026-11-18", "matin": {"kind": "slot"}}

    response = client.put(
        "/api/volunteer/periods/2026-11-17",
        headers=headers,
        json={"days": [{**base, "matin": {**base["matin"], "start": "07:30", "end": "09:00"}}]},
    )
    assert response.status_code == 400

    response = client.put(
        "/api/volunteer/periods/2026-11-17",
        headers=headers,
        json={
            "days": [{**base, "matin": {**base["matin"], "start": "09:15", "end": "10:00"}}]
        },
    )
    assert response.status_code == 400

    response = client.put(
        "/api/volunteer/periods/2026-11-17",
        headers=headers,
        json={
            "days": [{**base, "matin": {**base["matin"], "start": "12:00", "end": "09:00"}}]
        },
    )
    assert response.status_code == 400


def test_period_outside_the_visible_range_is_refused(client, volunteer) -> None:
    headers = volunteer_headers(volunteer["token"])
    response = client.put(
        "/api/volunteer/periods/2026-11-10",
        headers=headers,
        json={"days": []},
    )
    assert response.status_code == 409


def test_period_must_start_on_tuesday(client, volunteer) -> None:
    headers = volunteer_headers(volunteer["token"])
    response = client.put(
        "/api/volunteer/periods/2026-11-18",
        headers=headers,
        json={"days": []},
    )
    assert response.status_code == 400


def test_submitted_empty_period_differs_from_unanswered(client, volunteer) -> None:
    headers = volunteer_headers(volunteer["token"])
    response = client.put(
        "/api/volunteer/periods/2026-11-24",
        headers=headers,
        json={"days": []},
    )
    assert response.status_code == 200
    assert response.json()["submitted"] is True

    second = client.post(
        "/api/admin/volunteers", json={"first_name": "Sans", "last_name": "Réponse"}
    ).json()

    week = client.get("/api/admin/week?period_start=2026-11-24").json()
    rows = {row["id"]: row for row in week["volunteers"]}
    assert rows[volunteer["id"]]["submitted"] is True
    assert all(day["status"] == "unavailable" for day in rows[volunteer["id"]]["days"])

    assert rows[second["id"]]["submitted"] is False
    assert all(day["status"] == "unanswered" for day in rows[second["id"]]["days"])


def test_partial_save_preserves_other_suggestions(client, volunteer, db_session) -> None:
    for day_offset in range(3):
        _add_history(
            db_session,
            volunteer["id"],
            date(2026, 11, 10) - timedelta(weeks=day_offset),
            day_offset=day_offset,
            kind="all_day",
        )
    headers = volunteer_headers(volunteer["token"])
    period_start = "2026-11-24"
    url = f"/api/volunteer/periods/{period_start}"
    tuesday, wednesday, thursday = "2026-11-24", "2026-11-25", "2026-11-26"

    def reload_days():
        access = client.get("/api/volunteer", headers=headers).json()
        period = next(item for item in access["periods"] if item["start"] == period_start)
        return {day["date"]: day for day in period["days"]}

    original = reload_days()
    assert all(original[day]["suggestion"] for day in (tuesday, wednesday, thursday))
    saved = client.put(
        url,
        headers=headers,
        json={"days": [{"date": tuesday, "matin": {"kind": "all_day"}}]},
    )
    assert saved.status_code == 200
    days = {day["date"]: day for day in saved.json()["days"]}
    assert days[tuesday]["answered"] is True
    assert days[tuesday]["suggestion"] is None
    assert days[wednesday] == original[wednesday]
    assert days[thursday] == original[thursday]

    saved = client.put(url, headers=headers, json={"days": [{"date": wednesday}]})
    assert saved.status_code == 200
    reloaded = reload_days()
    assert reloaded[tuesday] == days[tuesday]
    assert reloaded[wednesday]["answered"] is True
    assert reloaded[wednesday]["answer"] is None
    assert reloaded[wednesday]["suggestion"] is None
    assert reloaded[thursday] == original[thursday]

    week = client.get(f"/api/admin/week?period_start={period_start}").json()
    row = next(item for item in week["volunteers"] if item["id"] == volunteer["id"])
    statuses = {day["date"]: day["status"] for day in row["days"]}
    assert statuses[tuesday] == "slot"
    assert statuses[wednesday] == "unavailable"
    assert statuses[thursday] == "unanswered"


def test_suggestions_use_four_most_recent_completed_periods(client, volunteer, db_session) -> None:
    _add_history(
        db_session,
        volunteer["id"],
        date(2026, 11, 10),
        day_offset=1,
        kind="all_day",
        submitted_at=datetime(2026, 11, 15, 12, tzinfo=UTC),
    )
    _add_history(
        db_session,
        volunteer["id"],
        date(2026, 11, 3),
        day_offset=1,
        kind="all_day",
        submitted_at=datetime(2026, 11, 8, 12, tzinfo=UTC),
    )
    _add_history(
        db_session,
        volunteer["id"],
        date(2026, 10, 27),
        day_offset=1,
        kind="slot",
        start=time(9, 0),
        end=time(12, 0),
        submitted_at=datetime(2026, 11, 1, 12, tzinfo=UTC),
    )
    _add_history(
        db_session,
        volunteer["id"],
        date(2026, 10, 20),
        day_offset=1,
        kind="slot",
        start=time(9, 0),
        end=time(12, 0),
        submitted_at=datetime(2026, 10, 25, 12, tzinfo=UTC),
    )
    # Cinquième période : elle ne doit pas entrer dans le calcul.
    _add_history(
        db_session,
        volunteer["id"],
        date(2026, 10, 13),
        day_offset=1,
        kind="slot",
        start=time(9, 0),
        end=time(12, 0),
        submitted_at=datetime(2026, 10, 18, 12, tzinfo=UTC),
    )
    # Période future : jamais utilisée.
    _add_history(
        db_session,
        volunteer["id"],
        date(2026, 12, 1),
        day_offset=1,
        kind="all_day",
        submitted_at=datetime(2026, 11, 16, 12, tzinfo=UTC),
    )

    response = client.get("/api/volunteer", headers=volunteer_headers(volunteer["token"]))
    assert response.status_code == 200
    period = next(p for p in response.json()["periods"] if p["start"] == "2026-11-17")
    wednesday = next(day for day in period["days"] if day["date"] == "2026-11-18")
    assert wednesday["suggestion"] == {
        "matin": {
            "kind": "all_day",
            "start": None,
            "end": None,
            "site": None,
        },
        "apres_midi": None,
    }


def test_changing_opening_hours_does_not_rewrite_existing_answers(client, volunteer) -> None:
    headers = volunteer_headers(volunteer["token"])
    response = client.put(
        "/api/volunteer/periods/2026-11-17",
        headers=headers,
        json={
            "days": [
                {
                    "date": "2026-11-19",
                    "matin": {"kind": "slot", "start": "08:00", "end": "12:15"},
                }
            ]
        },
    )
    assert response.status_code == 200

    hours = client.get("/api/admin/sites/vaire/opening-hours").json()
    for row in hours:
        if row["weekday"] == 3:  # jeudi
            row["open"] = "09:00"
            row["close"] = "16:00"
    response = client.put(
        "/api/admin/sites/vaire/opening-hours", json={"hours": hours}
    )
    assert response.status_code == 200

    access = client.get("/api/volunteer", headers=headers).json()
    thursday = next(
        day
        for day in access["periods"][0]["days"]
        if day["date"] == "2026-11-19"
    )
    assert thursday["answer"]["matin"]["start"] == "08:00"

    # Une demi-journée inchangée peut être conservée en retouchant l’autre.
    preserved = client.put(
        "/api/volunteer/periods/2026-11-17",
        headers=headers,
        json={"days": [{
            "date": "2026-11-19",
            "matin": {"kind": "slot", "start": "08:00", "end": "12:15"},
            "apres_midi": {"kind": "slot", "start": "14:00", "end": "15:30"},
        }]},
    )
    assert preserved.status_code == 200
    kept = next(day for day in preserved.json()["days"] if day["date"] == "2026-11-19")
    assert kept["answer"]["matin"] == thursday["answer"]["matin"]

    # Une nouvelle saisie doit respecter les nouvelles bornes.
    response = client.put(
        "/api/volunteer/periods/2026-11-17",
        headers=headers,
        json={
            "days": [
                {
                    "date": "2026-11-19",
                    "matin": {"kind": "slot", "start": "08:00", "end": "10:00"},
                }
            ]
        },
    )
    assert response.status_code == 400

    response = client.put(
        "/api/volunteer/periods/2026-11-17",
        headers=headers,
        json={
            "days": [
                {
                    "date": "2026-11-19",
                    "matin": {"kind": "slot", "start": "09:00", "end": "12:15"},
                    "apres_midi": {"kind": "slot", "start": "14:00", "end": "16:00"},
                }
            ]
        },
    )
    assert response.status_code == 200


def test_volunteer_cannot_access_another_volunteer_data(client, volunteer) -> None:
    second = client.post(
        "/api/admin/volunteers", json={"first_name": "Autre", "last_name": "Personne"}
    ).json()
    payload = client.get(
        "/api/volunteer", headers=volunteer_headers(second["link"].split("#", 1)[1])
    ).json()
    assert payload["volunteer_name"] == "Autre Personne"
    assert "Marie Dupont" not in str(payload)


def test_saturday_hides_current_period(client, volunteer) -> None:
    set_today(client, date(2026, 11, 21))
    payload = client.get(
        "/api/volunteer", headers=volunteer_headers(volunteer["token"])
    ).json()
    assert [period["start"] for period in payload["periods"]] == [
        "2026-11-24",
        "2026-12-01",
        "2026-12-08",
        "2026-12-15",
    ]


def test_period_save_waits_for_the_volunteer_lock(client, volunteer, engine) -> None:
    """Deux sauvegardes d'un même bénévole sont sérialisées, sans erreur d'unicité."""
    result: dict = {}

    def save() -> None:
        result["response"] = client.put(
            "/api/volunteer/periods/2026-11-24",
            headers=volunteer_headers(volunteer["token"]),
            json={"days": [{"date": "2026-11-24", "matin": {"kind": "all_day"}}]},
        )

    with Session(engine) as other_transaction:
        other_transaction.execute(
            select(Volunteer.id)
            .where(Volunteer.id == UUID(volunteer["id"]))
            .with_for_update()
        )
        thread = threading.Thread(target=save)
        thread.start()
        thread.join(timeout=1)
        assert thread.is_alive(), "La sauvegarde aurait dû attendre le verrou du bénévole."
        other_transaction.commit()

    thread.join(timeout=10)
    assert not thread.is_alive()
    assert result["response"].status_code == 200, result["response"].text
