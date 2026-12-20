# Data dictionary

Timestamps are UTC. Registration numbers are strings.

| Table | Purpose |
| --- | --- |
| User / Account / Session / VerificationToken | Authentication identities and revocable sessions |
| Institution | Tenant workspace, slug, timezone, lifecycle |
| InstitutionMembership | Institution administrator role |
| Society / SocietyAssignment | Societies and coordinator assignments |
| StudentProfile / SocietyMembership | Verified students and society eligibility |
| Invitation | One-use hashed invitation tokens |
| Event / EventLink / EventRosterSnapshot | Events, rotatable opaque links, published roster snapshot |
| WorkbookTemplate / TemplateVersion / TemplateColumn | Immutable original workbook and approved mapping |
| FormDefinition / FormVersion / FormField | Versioned attendance forms with stable field keys |
| AttendanceRecord / AttendanceReceipt / ReviewHistory | Unique student-event claims, receipts, review history |
| ExportJob / StoredFile | Private generated workbooks |
| Plan / Subscription / UsagePeriod / UsageLedger | SaaS limits and monthly usage |
| AuditEntry | Append-only scoped history |
| NotificationOutbox | Durable notification jobs |

```mermaid
erDiagram
  Institution ||--o{ Society : contains
  Institution ||--o{ StudentProfile : enrolls
  Society ||--o{ SocietyMembership : lists
  StudentProfile ||--o{ SocietyMembership : joins
  Society ||--o{ Event : hosts
  Event ||--o{ AttendanceRecord : collects
  StudentProfile ||--o{ AttendanceRecord : submits
  Event ||--o| FormVersion : pins
  TemplateVersion ||--o{ Event : formats
```
