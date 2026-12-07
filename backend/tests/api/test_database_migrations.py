import pytest
from sqlalchemy import text

from app.schema import require_current_schema


def test_schema_revision_check_rejects_an_unversioned_database(engine) -> None:
    with engine.connect() as connection:
        require_current_schema(connection)
        connection.execute(text("DELETE FROM alembic_version"))
        with pytest.raises(RuntimeError, match="Le schéma PostgreSQL ne correspond pas"):
            require_current_schema(connection)
        connection.rollback()
