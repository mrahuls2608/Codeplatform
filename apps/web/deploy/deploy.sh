#!/usr/bin/env bash
# Deploys one web image on the app server. GitHub Actions copies this script
# and compose.yml next to .env, the Caddyfile into caddy/, and runs this over SSH:
#
#   bash deploy.sh <image-tag>
set -euo pipefail

TAG=${1:?Give the image tag, for example sha-1a2b3c4}
DIR=${DEPLOY_DIR:-/srv/codeplatform/web}
export WEB_IMAGE=${WEB_IMAGE_REPO:-ghcr.io/mrahuls2608/codeplatform-web}:$TAG

cd "$DIR"
[[ -f .env ]] || { echo "Missing $DIR/.env. Run app-server-setup.sh first." >&2; exit 1; }
[[ -f caddy/Caddyfile ]] || { echo "Missing $DIR/caddy/Caddyfile." >&2; exit 1; }

docker network inspect codeplatform-edge >/dev/null 2>&1 \
  || docker network create --subnet 172.30.0.0/24 codeplatform-edge >/dev/null

echo "▸ Pulling $WEB_IMAGE"
docker compose pull --quiet

echo "▸ Starting the web app and Caddy"
docker compose up -d --wait --remove-orphans
# Picks up a changed Caddyfile without dropping connections.
docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile </dev/null

docker image prune -f >/dev/null
echo "✔ Web $TAG is running"
