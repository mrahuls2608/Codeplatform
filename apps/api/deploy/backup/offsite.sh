#!/bin/sh
# Runs in the `offsite` container (the rclone image). Every 5 minutes it copies
# the log (/wal) and full copies (/backups/base) to $OFFSITE, an rclone remote
# set up with RCLONE_CONFIG_OFFSITE_* settings, then writes the time to
# /backups/.offsite-ok so `backup` can report it. Copies older than
# BACKUP_KEEP_DAYS are deleted from the remote.
set -eu

: "${OFFSITE:?Set OFFSITE in .env, such as offsite:codeplatform-backups}"
EVERY=${BACKUP_LOOP_SECONDS:-300}
KEEP=${BACKUP_KEEP_DAYS:-7}

log() { printf '%s offsite: %s\n' "$(date -u +%FT%TZ)" "$*"; }

once() {
  # Written first, so its time is when this round started.
  date +%s > /backups/.round
  rclone copy --no-traverse /wal "$OFFSITE/wal"
  rclone copy --exclude '.partial/**' /backups/base "$OFFSITE/base"
  mv /backups/.round /backups/.offsite-ok
  # Old copies go first; log files go only once they're older than every copy kept.
  rclone delete --min-age "${KEEP}d" "$OFFSITE/base"
  rclone rmdirs --leave-root "$OFFSITE/base"
  rclone delete --min-age "$((KEEP + 1))d" "$OFFSITE/wal"
}

[ "${1:-}" = once ] && { once; exit 0; }
log "started; copying to $OFFSITE every ${EVERY}s"
while :; do
  once && log 'copied' || log "copy failed; trying again in ${EVERY}s"
  sleep "$EVERY"
done
