from __future__ import annotations


def test_volunteer_first_and_last_names_can_be_created_and_updated(client, admin) -> None:
    response = client.post(
        "/api/admin/volunteers",
        json={
            "first_name": "Camille",
            "last_name": "Martin",
        },
    )
    assert response.status_code == 201, response.text
    created = response.json()
    assert created["first_name"] == "Camille"
    assert created["last_name"] == "Martin"

    response = client.patch(
        f"/api/admin/volunteers/{created['id']}",
        json={"first_name": "Jean", "last_name": "Dupont"},
    )
    assert response.status_code == 200, response.text
    assert response.json()["first_name"] == "Jean"
    assert response.json()["last_name"] == "Dupont"
    assert response.json()["name"] == "Jean Dupont"


def test_volunteer_names_are_required_and_trimmed(client, admin) -> None:
    for payload in (
        {"first_name": "Seul"},
        {"last_name": "Seul"},
        {"first_name": "   ", "last_name": "Dupont"},
        {"first_name": "Marie", "last_name": ""},
    ):
        response = client.post("/api/admin/volunteers", json=payload)
        assert response.status_code == 422, payload

    response = client.post(
        "/api/admin/volunteers",
        json={"first_name": "  Marie ", "last_name": " Dupont  "},
    )
    assert response.status_code == 201, response.text
    assert response.json()["name"] == "Marie Dupont"


def test_volunteer_names_are_limited_to_fifty_characters(client, admin) -> None:
    response = client.post(
        "/api/admin/volunteers",
        json={"first_name": "P" * 50, "last_name": "D" * 50},
    )
    assert response.status_code == 201, response.text
    volunteer_id = response.json()["id"]

    too_long = "x" * 51
    response = client.post(
        "/api/admin/volunteers",
        json={"first_name": too_long, "last_name": "Dupont"},
    )
    assert response.status_code == 422
    response = client.patch(
        f"/api/admin/volunteers/{volunteer_id}", json={"last_name": too_long}
    )
    assert response.status_code == 422


def test_volunteers_are_sorted_by_last_name_then_first_name(client, admin) -> None:
    for first_name, last_name in (
        ("Zoé", "Martin"),
        ("Anne", "Martin"),
        ("Paul", "Durand"),
    ):
        response = client.post(
            "/api/admin/volunteers",
            json={"first_name": first_name, "last_name": last_name},
        )
        assert response.status_code == 201, response.text

    names = [item["name"] for item in client.get("/api/admin/volunteers").json()]
    assert names == ["Paul Durand", "Anne Martin", "Zoé Martin"]
