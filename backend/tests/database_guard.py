from __future__ import annotations

from sqlalchemy.engine import make_url

TEST_DATABASE_SUFFIX = "_test"


def ensure_test_database(url: str) -> None:
    """Refuse toute base dont le nom ne se termine pas par « _test ».

    La suite de tests supprime puis recrée les tables de la base visée : elle ne doit
    jamais pouvoir s'exécuter contre la base de développement ou une base réelle.
    """
    database = make_url(url).database or ""
    if not database.endswith(TEST_DATABASE_SUFFIX):
        raise ValueError(
            f"TEST_DATABASE_URL vise la base « {database} » : les tests supprimeraient "
            f"ses tables. Utilisez une base dont le nom se termine par "
            f"« {TEST_DATABASE_SUFFIX} » (par exemple emmaus_test)."
        )
