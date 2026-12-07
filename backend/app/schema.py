from pathlib import Path

from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy.engine import Connection


def migration_config() -> Config:
    return Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))


def require_current_schema(connection: Connection) -> None:
    expected = ScriptDirectory.from_config(migration_config()).get_heads()
    current = MigrationContext.configure(connection).get_current_heads()
    if set(current) != set(expected):
        raise RuntimeError(
            "Le schéma PostgreSQL ne correspond pas à cette version. "
            "Vérifiez la base ciblée et exécutez les migrations avant de démarrer l’API."
        )
