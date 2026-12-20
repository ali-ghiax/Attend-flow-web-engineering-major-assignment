# AttendFlow decisions

Recorded during implementation. Update when a choice changes.

## Repository start

The workspace `Web major` was empty. The attached course proposal is `AttendFlow_Project_Proposal.docx` (Muhammad Ali Ghias, 16682). That proposal defines the course MVP. This repository implements that MVP first, then the enterprise extensions from the master prompt, with both modes runnable.

## Versions

Mutually compatible pins chosen after checking npm and official docs:

- Next.js 16.5.3, React 19.3.1, TypeScript 7.x (strict)
- Prisma 6.19.3. `@auth/prisma-adapter` 2.11.3 peers `@prisma/client` through v6. Prisma 7/8 are not used.
- Auth.js via `next-auth@5.0.0-beta.32` with database sessions and the Nodemailer email provider. Magic links require an adapter.
- Zod 3.25.x rather than Zod 4, to stay compatible with current Auth.js and form libraries.
- ExcelJS, QRCode, Recharts, Vitest, Playwright as specified.

## Local services on this machine

PostgreSQL 17 is installed and running. Docker is not installed on the development machine. Docker Compose still defines PostgreSQL, MinIO and Mailpit for a standard local stack. When Docker is unavailable, AttendFlow uses:

- the local PostgreSQL instance
- a filesystem object store under `var/storage` that implements the same private-file interface as S3
- a built-in SMTP catcher on port 1025 plus `/dev/mailbox` (disabled unless `MAIL_MODE=catcher` and not production)

Verified local behaviour uses those substitutes. Live MinIO, Mailpit, Vercel, managed PostgreSQL, S3 and payment providers remain unverified until those services are actually running.

## Course mode vs enterprise mode

`ATTENDFLOW_MODE=course` is the default. Billing checkout, OIDC campus sign-in, roster import API, Urdu locale, branding, priority support and advanced oversight stay behind explicit flags. Plan limits, usage meters and feature gates still run in course mode without a payment account.

## Authentication

Sign-in is email magic link. Tokens are one-use and expire. Sessions are stored in PostgreSQL so revocation deletes the session row. Privileged production accounts require TOTP MFA with hashed recovery codes. Local seed accounts can enroll MFA; production enforcement is gated by `REQUIRE_PRIVILEGED_MFA`.

A local mailbox is not a production credential channel. Demo seeding is refused when `NODE_ENV=production` or `ALLOW_DEMO_SEED` is not `true`.

## Tenancy and RLS

Each tenant table carries `institutionId`. The application connects as `attendflow_app` (no superuser, no `BYPASSRLS`, not the table owner). Migrations run as `attendflow_migrator`. Tenant queries run in a transaction that sets `app.institution_id`, `app.user_id` and `app.actor_role` with `set_config(..., true)`. Platform operations use a separate, narrowly scoped path.

## Attendance meaning

A digital submission is a claim of attendance. QR codes and receipts do not prove physical presence.

## Time

Timestamps are stored in UTC. Display uses the institution IANA timezone, default `Asia/Karachi`. Collection windows are half-open: `[opensAt, closesAt)`.

## Registration numbers

Stored and compared as strings after trim. Leading zeros are preserved. Uniqueness is `(institutionId, registrationNumber)`.

## Payments

Live processing is disabled. Course mode has no checkout. Enterprise billing uses a local sandbox ledger plus manual institutional invoicing. Access is never granted from a browser success redirect. No commercial processor was selected because live merchant capability for PKR could not be verified on this machine.

## Plan changes in course mode

Institution administrators may upgrade immediately or schedule a downgrade without a payment account. Platform administrators can assign any plan. Downgrades apply at period end and keep existing records.

## Out of scope

Classroom grading, biometrics, facial recognition, location tracking, native apps, offline sync, full ERP integration.
