#!/bin/sh
set -eu

# Chargé par l'entrypoint PostgreSQL lors de l'initialisation du volume.
psql --set=ON_ERROR_STOP=1 --single-transaction --file=- \
  --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" <<'SQL'
\getenv migrator_password POSTGRES_MIGRATOR_PASSWORD
\getenv app_password POSTGRES_APP_PASSWORD

CREATE ROLE emmaus_migrator LOGIN PASSWORD :'migrator_password';
CREATE ROLE emmaus_app LOGIN PASSWORD :'app_password';

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO emmaus_migrator;
GRANT USAGE ON SCHEMA public TO emmaus_app;
ALTER DEFAULT PRIVILEGES FOR ROLE emmaus_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO emmaus_app;
ALTER DEFAULT PRIVILEGES FOR ROLE emmaus_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO emmaus_app;
SQL
