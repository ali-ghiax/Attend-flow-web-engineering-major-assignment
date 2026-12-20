# Operations

## Health

`GET /api/health` checks database connectivity.

## Worker

Slow export and outbox delivery run in `npm run worker`. Do not rely on work continuing after an HTTP response ends.

## Backups

Take PostgreSQL dumps of the application database. Because tenant tables use `FORCE ROW LEVEL SECURITY`, dump and restore as a superuser or another role that can read every row. Restore into a disposable database first with `scripts/restore-drill.ps1`, then run `GET /api/health` plus a seeded login. Private files live in object storage or `var/storage`.

## Rollback

Revert the application release, then restore the matching database dump if a migration already ran. Prisma migrations in this repository are forward-only.

## Incident response

Revoke sessions from `/account/sessions` or by deleting session rows. Rotate event links. Disable demo seed and mailbox routes. Keep secrets out of logs.

## Data removal

Archive or delete tenant rows through administrator workflows, then expire export files. Registration numbers remain strings.

## Vercel

Set the application `DATABASE_URL` to the restricted `attendflow_app` role through the pooler. Run migrations with `MIGRATE_DATABASE_URL`. Host the worker separately. Use private object storage. This deployment path is documented and not yet verified on a live Vercel project.
