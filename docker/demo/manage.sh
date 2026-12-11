#!/bin/sh
set -eu

cd "$(dirname "$0")/../.."
exec 9>.operation.lock
flock -w 120 9

compose() {
    docker compose --env-file .env.demo -f docker-compose.demo.yml "$@"
}

reset_demo() {
    compose exec -T api python -m scripts.seed_demo --reset-public-demo
}

case "${1:-}" in
    deploy)
        IMAGE_TAG=${2:?Indiquer le tag de l’image à déployer}
        case "$IMAGE_TAG" in
            *[!0-9A-Za-z._-]*|[.-]*) echo "Tag d’image invalide." >&2; exit 1 ;;
        esac
        export IMAGE_TAG
        compose config --quiet
        compose pull
        compose up -d --wait --wait-timeout 120 --no-build
        if [ ! -f .deployed-image-tag ]; then
            reset_demo
        fi
        printf '%s\n' "$IMAGE_TAG" > .deployed-image-tag.tmp
        mv .deployed-image-tag.tmp .deployed-image-tag
        ;;
    reset)
        IMAGE_TAG=$(cat .deployed-image-tag)
        export IMAGE_TAG
        reset_demo
        ;;
    *)
        echo "Usage : sh docker/demo/manage.sh deploy TAG | reset" >&2
        exit 2
        ;;
esac
