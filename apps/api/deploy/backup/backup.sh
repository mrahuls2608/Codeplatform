#!/bin/sh
# Runs in the `backup` container (the postgres image). Every 5 minutes it:
#   1. makes a full copy once a day (pg_basebackup into /backups/base),
#   2. removes local copies the `offsite` container has already sent away,
#   3. tells the API how old the newest copies are and how full the disk is.
# PostgreSQL itself puts each finished log file in /wal (archive_command), at
# least every 15 minutes (archive_timeout). Restore steps: README.md.
set -eu

BASE_DIR=/backups/base
MARK=/backups/.offsite-ok
EVERY=${BACKUP_LOOP_SECONDS:-300}
mkdir -p "$BASE_DIR"

log() { printf '%s backup: %s\n' "$(date -u +%FT%TZ)" "$*"; }

report() { # kind, unix time, value, detail
  psql -q -v ON_ERROR_STOP=1 -c "
    INSERT INTO backup_reports (kind, reported_at, value, detail)
    VALUES ('$1', to_timestamp($2), ${3:-NULL}, '$4')
    ON CONFLICT (kind) DO UPDATE SET reported_at = EXCLUDED.reported_at,
      value = EXCLUDED.value, detail = EXCLUDED.detail" \
    || log "could not report $1 (is the database migrated?)"
}

newest_base() { ls -1 "$BASE_DIR" 2>/dev/null | grep -E '^[0-9]{8}T[0-9]{6}Z$' | sort | tail -1; }

make_base() {
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  log "full copy $stamp"
  rm -rf "$BASE_DIR/.partial"
  # -X none: the log comes from /wal; pg_basebackup waits until the files it
  # needs are archived, so the copy plus /wal is always enough to restore.
  pg_basebackup -D "$BASE_DIR/.partial" -Ft -z -X none -c fast -l "codeplatform $stamp"
  mv "$BASE_DIR/.partial" "$BASE_DIR/$stamp"
}

prune() {
  [ -f "$MARK" ] || return 0
  # Keep the two newest copies here; older ones are outside the server.
  for old in $(ls -1 "$BASE_DIR" | grep -E '^[0-9]{8}T' | sort | sed '$d' | sed '$d'); do
    log "removing local copy $old"
    rm -rf "${BASE_DIR:?}/$old"
  done
  # Log files already sent and older than the oldest local copy aren't needed here.
  oldest=$(ls -1 "$BASE_DIR" | grep -E '^[0-9]{8}T' | sort | head -1)
  [ -n "$oldest" ] || return 0
  # The mark's time is when the last successful round started, so anything
  # older than it was in that round.
  find /wal -type f ! -newer "$BASE_DIR/$oldest" ! -newer "$MARK" -delete 2>/dev/null || true
}

once() {
  today=$(date -u +%Y%m%d)
  case "$(newest_base)" in
    "$today"*) ;;
    *) make_base ;;
  esac
  prune

  disk=$(df -P /var/lib/postgresql | awk 'NR==2 { sub("%", "", $5); print $5 }')
  report DISK "$(date +%s)" "$disk" 'database disk'
  if [ -f "$MARK" ]; then
    sent=$(cat "$MARK")
    report WAL "$sent" NULL 'log copied off the server'
    base=$(newest_base)
    if [ -n "$base" ] && [ "$(stat -c %Y "$BASE_DIR/$base")" -le "$sent" ]; then
      report BASE "$(stat -c %Y "$BASE_DIR/$base")" NULL "$base"
    fi
  fi
}

[ "${1:-}" = once ] && { once; exit 0; }
log "started; every ${EVERY}s"
while :; do
  once || log "this round failed; trying again in ${EVERY}s"
  sleep "$EVERY"
done
