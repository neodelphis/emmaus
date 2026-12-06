from __future__ import annotations

import pytest

from tests.conftest import volunteer_headers

DAY = "2026-11-18"
PERIOD = "/api/volunteer/periods/2026-11-17"
PRESENCES = f"/api/volunteer/days/{DAY}/presences"


def test_presences_show_only_first_names_by_site_and_half_day(client, volunteer):
    headers = volunteer_headers(volunteer["token"])
    submitted = client.put(
        PERIOD,
        headers=headers,
        json={"days": [
            {
                "date": DAY,
                "matin": {"kind": "all_day", "site": "vaire"},
                "apres_midi": {"kind": "slot", "site": "les-essarts", "start": "14:00",
                               "end": "16:00"},
            },
            {"date": "2026-11-19", "matin": {"kind": "all_day", "site": "vaire"}},
        ]},
    )
    assert submitted.status_code == 200

    def create_volunteer(last_name):
        created = client.post(
            "/api/admin/volunteers", json={"first_name": "Marie", "last_name": last_name},
        )
        assert created.status_code == 201
        data = created.json()
        return data["id"], volunteer_headers(data["link"].split("#", 1)[1])

    _, other_headers = create_volunteer("Autre")
    saved = client.put(
        PERIOD,
        headers=other_headers,
        json={"days": [{"date": DAY, "matin": {"kind": "all_day", "site": "vaire"}}]},
    )
    assert saved.status_code == 200

    inactive_id, inactive_headers = create_volunteer("Désactivée")
    saved = client.put(
        PERIOD,
        headers=inactive_headers,
        json={"days": [{"date": DAY, "matin": {"kind": "all_day", "site": "vaire"}}]},
    )
    assert saved.status_code == 200
    disabled = client.patch(f"/api/admin/volunteers/{inactive_id}", json={"is_active": False})
    assert disabled.status_code == 200
    _, viewer_headers = create_volunteer("Sans réponse")

    vaire = client.get(PRESENCES, params={"site": "vaire"}, headers=viewer_headers)
    assert vaire.status_code == 200
    assert vaire.headers["cache-control"] == "no-store"
    assert vaire.json() == {"matin": ["Marie", "Marie"], "apres_midi": []}
    essarts = client.get(PRESENCES, params={"site": "les-essarts"}, headers=viewer_headers)
    assert essarts.status_code == 200
    assert essarts.json() == {"matin": [], "apres_midi": ["Marie"]}
    empty = client.get(
        "/api/volunteer/days/2026-11-20/presences",
        params={"site": "vaire"},
        headers=viewer_headers,
    )
    assert empty.status_code == 200
    assert empty.json() == {"matin": [], "apres_midi": []}


@pytest.mark.parametrize("day", ["2026-11-17", "2026-11-22", "2026-12-22"])
def test_presences_are_limited_to_editable_days(client, volunteer, day):
    response = client.get(
        f"/api/volunteer/days/{day}/presences",
        params={"site": "vaire"},
        headers=volunteer_headers(volunteer["token"]),
    )
    assert response.status_code == 409


def test_presences_require_a_personal_link_and_known_site(client, volunteer):
    assert client.get(PRESENCES, params={"site": "vaire"}).status_code == 404
    assert client.get(
        PRESENCES, params={"site": "vaire"}, headers=volunteer_headers("incorrect"),
    ).status_code == 404
    assert client.get(
        PRESENCES, params={"site": "inconnu"}, headers=volunteer_headers(volunteer["token"]),
    ).status_code == 422
