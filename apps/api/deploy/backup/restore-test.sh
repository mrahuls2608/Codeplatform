#!/usr/bin/env bash
# Proves a backup can be restored, with Docker only (CI runs this):
#   1. PostgreSQL with log archiving, as in compose.yml, and a row "before".
#   2. backup.sh makes a full copy; offsite.sh sends it to a folder standing in
#      for backup storage; backup.sh reports.
#   3. A row "after" is added, the log is closed and sent.
#   4. restore.sh restores into a new volume; PostgreSQL replays the log.
#   5. Both rows and the backup reports must be there.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
api=$(cd "$here/../.." && pwd)
PG=${POSTGRES_IMAGE:-postgres:18.7-alpine}
RC=${RCLONE_IMAGE:-rclone/rclone:1.75.2}
tag=cp-restore-$$
net=$tag-net
remote=$(mktemp -d)
envfile=$(mktemp)
chmod 777 "$remote"

cleanup() {
  docker rm -f "$tag-db" "$tag-restored" >/dev/null 2>&1 || true
  docker volume rm -f "$tag-data" "$tag-wal" "$tag-backups" "$tag-restored" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  docker run --rm -v "$remote:/w" "$PG" sh -c 'rm -rf /w/*' >/dev/null 2>&1 || true
  rm -rf "$remote" "$envfile" 2>/dev/null || true
}
trap cleanup EXIT
step() { printf '\n▸ %s\n' "$*"; }

cat > "$envfile" <<ENV
RCLONE_CONFIG_OFFSITE_TYPE=local
OFFSITE=offsite:/remote
BACKUP_KEEP_DAYS=7
ENV

docker network create "$net" >/dev/null
for v in data wal backups; do docker volume create "$tag-$v" >/dev/null; done

step 'Start PostgreSQL with log archiving'
docker run -d --name "$tag-db" --network "$net" --network-alias postgres \
  -e POSTGRES_USER=codeplatform -e POSTGRES_DB=codeplatform -e POSTGRES_PASSWORD=secret \
  -v "$tag-data:/var/lib/postgresql" -v "$tag-wal:/wal" -v "$here/pg_hba.conf:/etc/codeplatform/pg_hba.conf:ro" \
  --entrypoint sh "$PG" -c 'mkdir -p /wal && chown postgres:postgres /wal && exec docker-entrypoint.sh "$@"' postgres \
  postgres -c wal_level=replica -c archive_mode=on -c archive_timeout=900 \
  -c 'archive_command=test ! -f /wal/%f && cp %p /wal/%f' -c hba_file=/etc/codeplatform/pg_hba.conf >/dev/null
until docker exec "$tag-db" pg_isready -U codeplatform -d codeplatform -q 2>/dev/null; do sleep 1; done
sleep 2 # the entrypoint restarts the server once after creating the database
until docker exec "$tag-db" pg_isready -U codeplatform -d codeplatform -q 2>/dev/null; do sleep 1; done

psql() { docker exec -i -e PGPASSWORD=secret "$1" psql -qtA -v ON_ERROR_STOP=1 -U codeplatform -d codeplatform "${@:2}"; }
psql "$tag-db" < "$api/src/db/migrations/0009_create_backup_reports_and_alerts.sql"
psql "$tag-db" -c "CREATE TABLE proof (label text); INSERT INTO proof VALUES ('before')"

backup() {
  docker run --rm --network "$net" -e PGHOST=postgres -e PGUSER=codeplatform \
    -e PGDATABASE=codeplatform -e PGPASSWORD=secret \
    -v "$here:/scripts:ro" -v "$tag-wal:/wal" -v "$tag-backups:/backups" \
    -v "$tag-data:/var/lib/postgresql:ro" --entrypoint sh "$PG" /scripts/backup.sh once
}
offsite() {
  docker run --rm --env-file "$envfile" -v "$here:/scripts:ro" -v "$tag-wal:/wal:ro" \
    -v "$tag-backups:/backups" -v "$remote:/remote" --entrypoint sh "$RC" /scripts/offsite.sh once
}

step 'Full copy, send it, report'
backup
offsite
backup

step 'Add a row after the full copy and send the log'
psql "$tag-db" -c "INSERT INTO proof VALUES ('after')"
psql "$tag-db" -c "SELECT pg_switch_wal()" >/dev/null
for _ in $(seq 30); do
  [[ $(psql "$tag-db" -c "SELECT archived_count > 0 AND last_archived_time > now() - interval '1 minute' FROM pg_stat_archiver") == t ]] && break
  sleep 1
done
sleep 1
offsite
reports=$(psql "$tag-db" -c "SELECT string_agg(kind, ',' ORDER BY kind) FROM backup_reports")
echo "reports: $reports"
[[ $reports == BASE,DISK,WAL ]] || { echo "✘ expected BASE,DISK,WAL reports" >&2; exit 1; }

step 'Restore into a new volume'
docker rm -f "$tag-db" >/dev/null
ENV_FILE=$envfile RCLONE_MOUNTS="-v $remote:/remote" POSTGRES_IMAGE=$PG RCLONE_IMAGE=$RC \
  bash "$here/restore.sh" "$tag-restored"

docker run -d --name "$tag-restored" -e POSTGRES_PASSWORD=unused \
  -v "$tag-restored:/var/lib/postgresql" "$PG" >/dev/null
for _ in $(seq 60); do
  [[ $(psql "$tag-restored" -c "SELECT NOT pg_is_in_recovery()" 2>/dev/null) == t ]] && break
  sleep 1
done
rows=$(psql "$tag-restored" -c "SELECT string_agg(label, ',' ORDER BY label) FROM proof")
echo "rows after restore: $rows"
[[ $rows == after,before ]] || { echo "✘ expected rows after,before" >&2; docker logs "$tag-restored" | tail -20; exit 1; }
echo
echo "✔ Restore test passed: the full copy and the log since brought back every row."
