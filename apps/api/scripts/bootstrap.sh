#!/usr/bin/env bash
# Prepares a fresh clone: settings, local services, migrations and sample data.
set -euo pipefail
cd "$(dirname "$0")/.."

step() { printf '\n\033[1;34m▸ %s\033[0m\n' "$1"; }

step "Checking tools"
command -v docker >/dev/null || { echo "Docker is required: https://docs.docker.com/get-docker/"; exit 1; }
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' \
  || { echo "Node.js 24 or newer is required (found $(node -v))."; exit 1; }

step "Settings"
if [[ -f .env ]]; then
  echo ".env already exists; leaving it as it is."
else
  cp .env.example .env
  echo "Created .env from .env.example."
fi

step "Dependencies"
pnpm install --frozen-lockfile

step "Local PostgreSQL and mail catcher"
docker compose up -d --wait

step "Migrations"
pnpm db:migrate

step "Sample data"
pnpm db:seed

printf '\n\033[1;32m✔ Ready.\033[0m Run \033[1mpnpm dev\033[0m, then open http://localhost:4000/healthz\n'
