from __future__ import annotations

import pytest

from tests.database_guard import ensure_test_database


@pytest.mark.parametrize(
    "url",
    [
        "postgresql+psycopg://emmaus:secret@db:5432/emmaus_test",
        "postgresql+psycopg://emmaus:secret@localhost:5433/autre_test",
    ],
)
def test_test_databases_are_accepted(url: str) -> None:
    ensure_test_database(url)


@pytest.mark.parametrize(
    "url",
    [
        "postgresql+psycopg://emmaus:secret@db:5432/emmaus",
        "postgresql+psycopg://emmaus:secret@db:5432/emmaus_test_prod",
        "postgresql+psycopg://emmaus:secret@db:5432/",
    ],
)
def test_other_databases_are_refused_without_leaking_the_password(url: str) -> None:
    with pytest.raises(ValueError) as error:
        ensure_test_database(url)
    assert "secret" not in str(error.value)
