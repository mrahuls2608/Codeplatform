#!/usr/bin/env bash
# Prepares the API's folder on the app server. Run once, after the web app's
# app-server-setup.sh has installed Docker:
#
#   sudo bash apps/api/deploy/server-setup.sh --app-url https://staging.example.com
#
# Writes /srv/codeplatform/api/.env with a new random database password.
# An existing .env is left as it is.
set -euo pipefail
cd "$(dirname "$0")"

DIR=/srv/codeplatform/api
APP_URL=

fail() { printf '\033[1;31m✖ %s\033[0m\n' "$1" >&2; exit 1; }

while [[ $# -gt 0 ]]; do
  case $1 in
    --app-url) APP_URL=${2:-}; shift 2 ;;
    *) fail "Unknown option: $1" ;;
  esac
done

[[ $EUID -eq 0 ]] || fail "Run as root: sudo bash $0 --app-url https://..."
[[ $APP_URL =~ ^https://[a-z0-9.-]+(:[0-9]+)?$ ]] || fail "Give --app-url as https://host, without a path."
command -v docker >/dev/null || fail "Docker is missing. Run apps/web/deploy/app-server-setup.sh first."
getent group deploy >/dev/null || fail "The deploy user is missing. Run apps/web/deploy/app-server-setup.sh first."

install -d -m 750 -o deploy -g deploy "$DIR"
if [[ -f $DIR/.env ]]; then
  echo "$DIR/.env already exists; leaving it as it is."
else
  password=$(openssl rand -hex 24)
  sed -e "s|^APP_URL=.*|APP_URL=$APP_URL|" \
    -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$password|" \
    -e "s|^DATABASE_URL=.*|DATABASE_URL=postgres://codeplatform:$password@postgres:5432/codeplatform|" \
    .env.example >"$DIR/.env"
  chown deploy:deploy "$DIR/.env"
  chmod 600 "$DIR/.env"
  echo "Wrote $DIR/.env with a new database password."
  echo "Next: set SMTP_URL and EMAIL_FROM in $DIR/.env (see the comments there)."
  echo "Optional: GOOGLE_* and GITHUB_* turn on those sign-in buttons."
fi
printf '\033[1;32m✔ API folder ready.\033[0m The next deploy from GitHub Actions starts it.\n'
