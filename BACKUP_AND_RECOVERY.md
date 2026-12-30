# OPTIVISION Backup & Recovery Procedures

## Automated Verified Backups (Workflow 10)

OPTIVISION verifies every backup before marking it `VERIFIED`:
- **SQLite**: Uses Python `sqlite3.Connection.backup()` for hot consistent snapshots, runs `PRAGMA integrity_check`, and stores the SHA-256 checksum in `backup_runs`.
- **PostgreSQL**: Runs `pg_dump`, verifies non-empty output, and computes the SHA-256 checksum. If `pg_dump` fails or is unavailable, `BackupRun.status` is marked `FAILED` and the Store Owner receives a `CRITICAL` notification.

## Triggering Backups

- From UI: **Automations & Backups → Run Verified Backup**
- Via Cron / n8n:
  ```bash
  curl -X POST https://your-domain/api/automations/jobs/run-backup \
    -H "X-Cron-Secret: $CRON_SECRET"
  ```

## Restoring a Backup

### PostgreSQL
```bash
psql "$DATABASE_URL" -f backups/optivision_backup_YYYYMMDD_HHMMSS.sql
```

### SQLite
1. Stop the backend service.
2. Verify checksum: `sha256sum backups/optivision_backup_YYYYMMDD_HHMMSS.db`
3. Replace `optivision.db` with the verified backup file and restart the backend.
