#!/usr/bin/env bash
# Deploys one API image on the app server. GitHub Actions copies this script
# and compose.yml next to .env and runs this over SSH:
#
#   bash deploy.sh <image-tag>
#
# Order (docs/architecture.md, section 11): pull, migrate, then restart.
set -euo pipefail

TAG=${1:?Give the image tag, for example sha-1a2b3c4}
DIR=${DEPLOY_DIR:-/srv/codeplatform/api}
export API_IMAGE=${API_IMAGE_REPO:-ghcr.io/mrahuls2608/codeplatform-api}:$TAG

cd "$DIR"
[[ -f .env ]] || { echo "Missing $DIR/.env. Run server-setup.sh first." >&2; exit 1; }

# Caddy and the API share this network. The fixed range is what TRUST_PROXY trusts.
docker network inspect codeplatform-edge >/dev/null 2>&1 \
  || docker network create --subnet 172.30.0.0/24 codeplatform-edge >/dev/null

echo "▸ Pulling $API_IMAGE"
docker compose pull --quiet postgres api tasks

echo "▸ Migrating"
docker compose up -d --wait postgres
# </dev/null: never let a container read this script's own input.
docker compose run --rm -T migrate </dev/null

echo "▸ Starting the API and scheduled tasks"
docker compose up -d --wait --remove-orphans postgres api tasks
# Backups run only when .env turns them on (backup/README.md).
if grep -Eq '^COMPOSE_PROFILES=.*backups' .env; then
  echo "▸ Starting backups"
  docker compose pull --quiet backup offsite
  docker compose up -d backup offsite
fi

docker image prune -f >/dev/null
echo "✔ API $TAG is running"
