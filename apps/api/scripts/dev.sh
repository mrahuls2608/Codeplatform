#!/usr/bin/env bash
# Runs the API and the scheduled tasks together; Ctrl+C stops both.
set -euo pipefail
cd "$(dirname "$0")/.."

[[ -f .env ]] || { echo "No .env yet. Run: pnpm bootstrap"; exit 1; }

trap 'kill 0' EXIT INT TERM
pnpm dev:api &
pnpm dev:tasks &
wait
