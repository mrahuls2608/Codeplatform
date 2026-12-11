# Backups

PostgreSQL on the app server is copied **outside the server** all the time, so
the database survives losing the whole machine (docs/architecture.md,
section 11).

```mermaid
flowchart LR
  PG[(PostgreSQL)] -- "each finished log file<br/>(at least every 15 min)" --> WAL[/wal volume/]
  B[backup container] -- "daily full copy<br/>pg_basebackup" --> BK[/backups volume/]
  WAL --> O[offsite container<br/>rclone, every 5 min]
  BK --> O
  O --> S[(Backup storage<br/>R2, Oracle, any S3)]
  B -- "ages + disk use" --> T[(backup_reports)]
  T --> A[check-alerts task<br/>emails ALERT_EMAIL]
```

| What               | How often                 | Kept                                                    |
| ------------------ | ------------------------- | ------------------------------------------------------- |
| Full copy          | Daily                     | 7 days outside the server (`BACKUP_KEEP_DAYS`), 2 on it |
| Log (WAL)          | At least every 15 minutes | Until older than every full copy kept                   |
| Reports to the API | Every 5 minutes           | Newest only                                             |

**You can lose at most about 15 minutes of data**, and you can restore to any
moment in the last 7 days.

## Turn it on

1. Make a bucket. Free choices: **Cloudflare R2** (10 GB) or **Oracle Object
   Storage** (20 GB, S3-compatible). Create an access key that can read and
   write only that bucket.
2. Add to `/srv/codeplatform/api/.env` (the example file lists them):

   ```bash
   COMPOSE_PROFILES=backups
   BACKUPS_ENABLED=true
   OFFSITE=offsite:codeplatform-backups
   RCLONE_CONFIG_OFFSITE_TYPE=s3
   RCLONE_CONFIG_OFFSITE_PROVIDER=Cloudflare
   RCLONE_CONFIG_OFFSITE_ACCESS_KEY_ID=...
   RCLONE_CONFIG_OFFSITE_SECRET_ACCESS_KEY=...
   RCLONE_CONFIG_OFFSITE_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
   ALERT_EMAIL=you@example.com
   ```

3. Deploy again (or run `bash deploy.sh <tag>`). Within 5 minutes the admin
   **System** page shows the newest full copy, when the log was last sent and
   how full the disk is.

## Alerts

The `check-alerts` task runs every minute and emails `ALERT_EMAIL` when
something needs a person, again every hour while it lasts, and once when it's
resolved. Open alerts also show at the top of the admin System page.

| Alert            | When                                                 |
| ---------------- | ---------------------------------------------------- |
| A job is waiting | The oldest waiting submission has waited over 60 s   |
| No judge         | No turned-on judge has asked for work for 2 minutes  |
| Old log          | The log hasn't reached backup storage for 30 minutes |
| Old full copy    | The newest full copy is over 26 hours old            |
| Disk             | The app server's disk is over 80% full               |

Judge errors during an event and failed payment webhooks join this list with
contests (Phase 5) and payments (Phase 8).

## Restore

Practise this before you need it: the security checklist asks for one real
restore before launch. CI runs the same steps on every change
(`restore-test.sh`).

1. Stop the API: `docker compose stop api tasks backup offsite postgres`.
2. Move the old data aside, so nothing is lost if you change your mind:

   ```bash
   docker volume create codeplatform-old
   docker run --rm -v codeplatform-server-api_postgres-data:/from -v codeplatform-old:/to \
     alpine sh -c 'cp -a /from/. /to/ && rm -rf /from/*'
   ```

3. Restore the newest full copy and all the log since (or name a copy and a
   time, as in `bash backup/restore.sh <volume> 20261211T030000Z '2026-12-11 14:05:00+00'`):

   ```bash
   bash backup/restore.sh codeplatform-server-api_postgres-data
   ```

4. `docker compose up -d postgres` and watch `docker compose logs -f postgres`
   until it says the database is ready to accept connections.
5. Remove the restore settings so later restarts don't replay again:

   ```bash
   docker compose exec postgres sh -c \
     "sed -i '/restore_command\|recovery_target/d' \$PGDATA/postgresql.auto.conf && rm -rf /var/lib/postgresql/restore-wal"
   ```

6. Start everything: `bash deploy.sh <tag>`. Check the site, then delete the
   old volume with `docker volume rm codeplatform-old`.

## Files

| File              | Runs in                   | Does                                                       |
| ----------------- | ------------------------- | ---------------------------------------------------------- |
| `backup.sh`       | `backup` (postgres image) | Daily full copy, local clean-up, reports                   |
| `offsite.sh`      | `offsite` (rclone image)  | Copies to backup storage, deletes old copies there         |
| `restore.sh`      | The server's shell        | Fetches a copy and the log into an empty volume            |
| `restore-test.sh` | CI and your machine       | Backup, add data, restore, check every row                 |
| `pg_hba.conf`     | `postgres`                | The image's own rules plus replication for `pg_basebackup` |
