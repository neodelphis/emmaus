import logging
import os

from alembic import context
from sqlalchemy import create_engine, pool

from app import models

target_metadata = models.Base.metadata


def migrate(connection):
    context.configure(
        connection=connection, target_metadata=target_metadata, compare_server_default=True
    )
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    context.configure(
        url=os.environ["DATABASE_URL"], target_metadata=target_metadata, literal_binds=True
    )
    with context.begin_transaction():
        context.run_migrations()
else:
    provided_connection = context.config.attributes.get("connection")
    if provided_connection is not None:
        migrate(provided_connection)
    else:
        logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s : %(message)s")
        engine = create_engine(os.environ["DATABASE_URL"], poolclass=pool.NullPool)
        try:
            with engine.connect() as connection:
                migrate(connection)
        finally:
            engine.dispose()
