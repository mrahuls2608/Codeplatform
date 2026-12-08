#!/usr/bin/env bash
# Prepares a fresh clone of the judge worker: settings and dependencies.
set -euo pipefail
cd "$(dirname "$0")/.."

step() { printf '\n\033[1;34m▸ %s\033[0m\n' "$1"; }

step "Checking tools"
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

printf '\n\033[1;32m✔ Ready.\033[0m Start the API, then run \033[1mpnpm dev\033[0m here.\n'
