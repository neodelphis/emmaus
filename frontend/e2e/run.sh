#!/usr/bin/env bash
set -euo pipefail

frontend_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$frontend_dir"

export EMMAUS_E2E_DB_PASSWORD="$(openssl rand -hex 24)"
export EMMAUS_E2E_SECRET_KEY="$(openssl rand -hex 32)"
export EMMAUS_E2E_ADMIN_EMAIL="administration@example.com"
export EMMAUS_E2E_ADMIN_PASSWORD="$(openssl rand -hex 24)"

compose=(
  docker compose --env-file /dev/null
  -f "$frontend_dir/../docker-compose.e2e.yml"
  --project-name "emmaus-e2e-$(openssl rand -hex 6)"
)
cleanup() {
  local status=$?
  if (( status != 0 )); then
    "${compose[@]}" ps >&2 || true
  fi
  "${compose[@]}" down --volumes --rmi local || return 1
}
trap cleanup EXIT

"${compose[@]}" up --build --wait --wait-timeout 90
# Le scénario des propositions utilise l'historique de démonstration de Marie.
"${compose[@]}" exec -T api python - < e2e/seed_history.py
export EMMAUS_E2E_URL="http://$("${compose[@]}" port web 80)"
./node_modules/.bin/playwright test "$@"
