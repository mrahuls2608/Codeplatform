#!/usr/bin/env bash
# Prepares a fresh app server for web, API, PostgreSQL and Caddy. Run once:
#
#   sudo bash apps/web/deploy/app-server-setup.sh \
#     --domain staging.example.com --email you@example.com \
#     --ssh-key "ssh-ed25519 AAAA... github-actions"
#
# Then run apps/api/deploy/server-setup.sh. Supports Ubuntu 24.04, arm64 or
# amd64. Safe to run again.
set -euo pipefail
cd "$(dirname "$0")"

DOCKER_KEY_FINGERPRINT=9DC858229FC7DD38854AE2D88D81803C0EBFCD88
DIR=/srv/codeplatform/web
DOMAIN='' EMAIL='' SSH_KEY=''

step() { printf '\n\033[1;34m▸ %s\033[0m\n' "$1"; }
fail() { printf '\033[1;31m✖ %s\033[0m\n' "$1" >&2; exit 1; }

while [[ $# -gt 0 ]]; do
  case $1 in
    --domain) DOMAIN=${2:-}; shift 2 ;;
    --email) EMAIL=${2:-}; shift 2 ;;
    --ssh-key) SSH_KEY=${2:-}; shift 2 ;;
    *) fail "Unknown option: $1" ;;
  esac
done

step "Checking the server"
[[ $EUID -eq 0 ]] || fail "Run as root: sudo bash $0 ..."
[[ $DOMAIN =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || fail "Give --domain, for example staging.example.com."
[[ $EMAIL == *@*.* ]] || fail "Give --email for certificate warnings."
[[ $SSH_KEY == ssh-* ]] || fail "Give --ssh-key: the public key GitHub Actions deploys with."
# shellcheck source=/dev/null
. /etc/os-release
[[ ${ID:-} == ubuntu && ${VERSION_ID:-} == 24.04 ]] \
  || fail "Ubuntu 24.04 is required (found ${PRETTY_NAME:-unknown})."
export DEBIAN_FRONTEND=noninteractive

step "Security updates"
apt-get update -q
apt-get install -y -q --no-install-recommends ca-certificates curl gnupg openssl ufw unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades

step "Docker"
if ! command -v docker >/dev/null; then
  install -d -m 755 /etc/apt/keyrings
  tmp=$(mktemp)
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o "$tmp"
  grep -q "^fpr:::::::::$DOCKER_KEY_FINGERPRINT:" <<<"$(gpg --batch --show-keys --with-colons "$tmp")" \
    || { rm -f "$tmp"; fail "Docker's signing key does not match $DOCKER_KEY_FINGERPRINT."; }
  gpg --batch --dearmor <"$tmp" >/etc/apt/keyrings/docker.gpg
  rm -f "$tmp"
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable" \
    >/etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi
systemctl enable --now docker

step "Deploy user"
id deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash deploy
usermod -aG docker deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
touch /home/deploy/.ssh/authorized_keys
grep -qxF "$SSH_KEY" /home/deploy/.ssh/authorized_keys || echo "$SSH_KEY" >>/home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys

step "Firewall: SSH, HTTP and HTTPS only"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw allow 443/udp >/dev/null
ufw --force enable >/dev/null
ufw status | sed -n '1,12p'
echo "Note: Docker's published ports skip ufw. Only Caddy publishes public ports;"
echo "the API binds to API_PRIVATE_BIND (127.0.0.1 until the judge server exists)."

step "Web folder"
install -d -m 755 /srv/codeplatform
install -d -m 750 -o deploy -g deploy "$DIR"
if [[ -f $DIR/.env ]]; then
  echo "$DIR/.env already exists; leaving it as it is."
else
  sed -e "s|^SITE_ADDRESS=.*|SITE_ADDRESS=$DOMAIN|" -e "s|^ACME_EMAIL=.*|ACME_EMAIL=$EMAIL|" \
    server.env.example >"$DIR/.env"
  chown deploy:deploy "$DIR/.env"
  chmod 600 "$DIR/.env"
  echo "Wrote $DIR/.env."
fi

printf '\n\033[1;32m✔ App server ready.\033[0m Next: sudo bash apps/api/deploy/server-setup.sh --app-url https://%s\n' "$DOMAIN"
