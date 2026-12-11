#!/usr/bin/env bash
# Restores the database from backup storage into an empty Docker volume.
#
#   bash restore.sh <volume> [full-copy] [time]
#
#   volume     new or empty volume, such as codeplatform-server-api_postgres-data
#              after the old one was moved aside (README.md, "Restore")
#   full-copy  name of a full copy, such as 20261211T030000Z; default the newest
#   time       replay the log up to this moment, such as '2026-12-11 14:05:00+00';
#              default everything there is
#
# Reads OFFSITE and RCLONE_CONFIG_OFFSITE_* from ENV_FILE (default ./.env).
set -euo pipefail

VOLUME=${1:?Give the volume to restore into}
BASE=${2:-}
TARGET=${3:-}
ENV_FILE=${ENV_FILE:-.env}
RCLONE_IMAGE=${RCLONE_IMAGE:-rclone/rclone:1.75.2}
POSTGRES_IMAGE=${POSTGRES_IMAGE:-postgres:18.7-alpine}
PGDATA=/var/lib/postgresql/18/docker

[[ -f $ENV_FILE ]] || { echo "Missing $ENV_FILE" >&2; exit 1; }
OFFSITE=$(grep -E '^OFFSITE=' "$ENV_FILE" | tail -1 | cut -d= -f2-)
[[ -n $OFFSITE ]] || { echo "OFFSITE is empty in $ENV_FILE" >&2; exit 1; }

work=$(mktemp -d)
# Files the containers wrote belong to root, so a container removes them.
trap 'docker run --rm -v "$work:/w" "$POSTGRES_IMAGE" sh -c "rm -rf /w/*" >/dev/null 2>&1; rm -rf "$work" 2>/dev/null || true' EXIT
rclone() { docker run --rm --env-file "$ENV_FILE" ${RCLONE_MOUNTS:-} -v "$work:/restore" "$RCLONE_IMAGE" "$@"; }

if [[ -z $BASE ]]; then
  BASE=$(rclone lsf --dirs-only "$OFFSITE/base" | tr -d / | grep -E '^[0-9]{8}T' | sort | tail -1)
  [[ -n $BASE ]] || { echo "No full copy found in $OFFSITE/base" >&2; exit 1; }
fi
echo "▸ Fetching full copy $BASE and the log"
rclone copy "$OFFSITE/base/$BASE" /restore/base
rclone copy "$OFFSITE/wal" /restore/wal

if docker volume inspect "$VOLUME" >/dev/null 2>&1; then
  if [[ -n $(docker run --rm -v "$VOLUME:/v" "$POSTGRES_IMAGE" ls -A /v) ]]; then
    echo "Volume $VOLUME isn't empty. Move the old data aside first (README.md)." >&2
    exit 1
  fi
else
  docker volume create "$VOLUME" >/dev/null
fi

echo "▸ Unpacking into $VOLUME"
docker run --rm -e TARGET="$TARGET" -v "$VOLUME:/var/lib/postgresql" -v "$work:/restore" \
  "$POSTGRES_IMAGE" sh -euc "
    mkdir -p $PGDATA && tar xzf /restore/base/base.tar.gz -C $PGDATA
    mkdir -p $PGDATA/pg_wal /var/lib/postgresql/restore-wal
    cp /restore/wal/* /var/lib/postgresql/restore-wal/ 2>/dev/null || true
    {
      echo \"restore_command = 'cp /var/lib/postgresql/restore-wal/%f %p'\"
      echo \"recovery_target_action = 'promote'\"
      [ -n \"\$TARGET\" ] && echo \"recovery_target_time = '\$TARGET'\"
      true
    } >> $PGDATA/postgresql.auto.conf
    touch $PGDATA/recovery.signal
    chown -R postgres:postgres /var/lib/postgresql
    chmod 700 $PGDATA"

echo "✔ Restored. Start PostgreSQL on $VOLUME; it replays the log, then opens."
echo "  When it's open, remove /var/lib/postgresql/restore-wal and the restore"
echo "  lines at the end of postgresql.auto.conf (README.md, step 5)."
