# API contracts

All authenticated browser operations also exist as server actions. JSON APIs return `{ error: { code, message, requestId } }` on failure. Sensitive values are omitted.

| Status | Meaning |
| --- | --- |
| 401 | Unauthenticated |
| 403 | Authenticated but not allowed |
| 404 | Missing or inaccessible object |
| 409 | State conflict |
| 422 | Invalid input |
| 429 | Throttled |

## `GET /api/health`

No authentication. Checks database connectivity.

```json
{ "ok": true, "service": "attendflow" }
```

## `GET /api/roster/example`

Downloads a CSV example. Registration numbers remain strings.

## `GET /api/events/:eventId/qr?token=&format=png|svg`

Requires an organiser session and society access. The token must match the current active link.

## `GET /api/files/:fileId`

Requires an organiser session. Re-checks society access for export files. Expired files return 404.

## `POST /api/v1/roster`

Enabled only when `FEATURE_ROSTER_API=true`.

Headers: `Authorization: Bearer <token>`

```json
{
  "societyId": "society_cuid",
  "csv": "registrationNumber,fullName,verifiedEmail,department,status\n001700,Example Student,student@example.org,CS,ACTIVE\n",
  "idempotencyKey": "import-2026-12-20-1"
}
```

 Repeating the same key returns the original result. Invalid rows return 422 with row details.

## `POST /api/billing/webhook`

Enabled only when `FEATURE_BILLING=true`. Header `x-attendflow-signature` is HMAC-SHA256 of the raw body. Duplicate event IDs are ignored. A browser success redirect never grants access.

```json
{
  "id": "evt_123",
  "type": "invoice.paid",
  "invoiceId": "invoice_cuid",
  "institutionId": "institution_cuid",
  "created": 1797770000
}
```
