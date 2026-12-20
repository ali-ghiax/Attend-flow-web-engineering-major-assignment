# AttendFlow

Multi-tenant university event attendance for Pakistan. Institutions upload a supported Excel template, publish a mobile form, collect authenticated attendance claims, review them, and export a copy of the approved workbook.

A digital submission is a claim of attendance. Scanning a QR code or receiving a receipt does not prove physical presence.

## Requirements

- Node.js 24
- PostgreSQL 17
- Optional: Docker Compose for PostgreSQL, MinIO and Mailpit

Docker is not required on a machine that already runs PostgreSQL. Local substitutes:

- PostgreSQL on `localhost:5432`
- private files under `var/storage`
- mail catcher on port 1025 and `/dev/mailbox`

## Fresh installation

```powershell
copy .env.example .env
npm install
npm run db:provision
$env:DATABASE_URL = "postgresql://attendflow_migrator:attendflow_migrator_local@localhost:5432/attendflow?schema=public"
npx prisma migrate deploy
# Apply RLS and grants as attendflow_migrator using scripts/apply-security.sql
npm run db:seed
```

Then start the three local processes:

```powershell
npm run mail
npm run worker
npm run dev
```

Open http://localhost:3000. Local login instructions are in `docs/local-login.md`.

## Checks

```powershell
npm test
npm run typecheck
npm run lint
npm run build
npx playwright test
```

API contracts are in `docs/api.md`. Permission rules are in `docs/permissions.md`.

## Modes

`ATTENDFLOW_MODE=course` is the default. Billing, campus OIDC, roster API, Urdu branding and advanced oversight stay disabled until their `FEATURE_*` flags are enabled. Plan limits still apply in course mode. Students never pay.

## Production notes

See `docs/operations.md`. Demo seeding is refused when `NODE_ENV=production`. Live billing stays off.
