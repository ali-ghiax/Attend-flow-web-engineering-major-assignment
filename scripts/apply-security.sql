-- Applied after Prisma migrations as attendflow_migrator.

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO attendflow_app, attendflow_migrator;
GRANT CREATE ON SCHEMA public TO attendflow_migrator;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO attendflow_app', r.tablename);
    EXECUTE format('ALTER TABLE %I OWNER TO attendflow_migrator', r.tablename);
  END LOOP;
END
$$;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO attendflow_app;

-- Auth and platform catalog tables are not tenant-row isolated; access is still
-- limited to the application role and server-side policy checks.
ALTER TABLE "User" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Account" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Session" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "VerificationToken" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "RecoveryCode" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "RateLimitBucket" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Plan" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformSetting" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "JobLock" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "BillingWebhookEvent" DISABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION attendflow_current_institution() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.institution_id', true), '')
$$;

CREATE OR REPLACE FUNCTION attendflow_current_user() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')
$$;

CREATE OR REPLACE FUNCTION attendflow_is_platform() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT current_setting('app.platform_admin', true) = 'on'
$$;

-- Tenant tables: deny by default unless the transaction-local institution matches.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'InstitutionMembership','Society','SocietyAssignment','Invitation','StudentProfile',
    'SocietyMembership','RosterImport','WorkbookTemplate','TemplateVersion','TemplateColumn',
    'FormDefinition','FormVersion','FormField','Event','EventLink','EventRosterSnapshot',
    'AttendanceRecord','AttendanceReceipt','ReviewHistory','IdempotencyRecord','ExportJob',
    'StoredFile','Subscription','UsagePeriod','UsageLedger','NotificationOutbox',
    'BillingInvoice','BillingPayment','OidcConnection','ApiCredential','SupportTicket',
    'SavedFilter','ScheduledReport'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I TO attendflow_app
         USING ("institutionId" = attendflow_current_institution())
         WITH CHECK ("institutionId" = attendflow_current_institution())',
      t
    );
  END LOOP;
END
$$;

ALTER TABLE "Institution" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Institution" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS institution_access ON "Institution";
CREATE POLICY institution_access ON "Institution" TO attendflow_app
  USING (
    attendflow_is_platform()
    OR id = attendflow_current_institution()
    OR EXISTS (
      SELECT 1 FROM "InstitutionMembership" m
      WHERE m."institutionId" = "Institution".id
        AND m."userId" = attendflow_current_user()
        AND m.status = 'ACTIVE'
    )
    OR EXISTS (
      SELECT 1 FROM "SocietyAssignment" a
      WHERE a."institutionId" = "Institution".id
        AND a."userId" = attendflow_current_user()
        AND a.status = 'ACTIVE'
    )
    OR EXISTS (
      SELECT 1 FROM "StudentProfile" s
      WHERE s."institutionId" = "Institution".id
        AND s."userId" = attendflow_current_user()
    )
  )
  WITH CHECK (
    attendflow_is_platform()
    OR id = attendflow_current_institution()
  );

-- Membership lookup after login happens with user scope before a workspace is chosen.
DROP POLICY IF EXISTS membership_self ON "InstitutionMembership";
CREATE POLICY membership_self ON "InstitutionMembership" TO attendflow_app
  USING (
    "userId" = attendflow_current_user()
    OR "institutionId" = attendflow_current_institution()
  )
  WITH CHECK ("institutionId" = attendflow_current_institution() OR attendflow_is_platform());

DROP POLICY IF EXISTS assignment_self ON "SocietyAssignment";
CREATE POLICY assignment_self ON "SocietyAssignment" TO attendflow_app
  USING (
    "userId" = attendflow_current_user()
    OR "institutionId" = attendflow_current_institution()
  )
  WITH CHECK ("institutionId" = attendflow_current_institution());

DROP POLICY IF EXISTS student_self ON "StudentProfile";
CREATE POLICY student_self ON "StudentProfile" TO attendflow_app
  USING (
    "userId" = attendflow_current_user()
    OR "institutionId" = attendflow_current_institution()
  )
  WITH CHECK ("institutionId" = attendflow_current_institution());

-- Platform administrators may manage tenant lifecycle rows without reading attendance.
DROP POLICY IF EXISTS institution_platform ON "InstitutionMembership";
CREATE POLICY institution_platform ON "InstitutionMembership" TO attendflow_app
  USING (attendflow_is_platform())
  WITH CHECK (attendflow_is_platform());

DROP POLICY IF EXISTS subscription_platform ON "Subscription";
CREATE POLICY subscription_platform ON "Subscription" TO attendflow_app
  USING (attendflow_is_platform() OR "institutionId" = attendflow_current_institution())
  WITH CHECK (attendflow_is_platform() OR "institutionId" = attendflow_current_institution());

-- Audit history is append-only for the application role.
REVOKE UPDATE, DELETE ON TABLE "AuditEntry" FROM attendflow_app;
ALTER TABLE "AuditEntry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuditEntry" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_read ON "AuditEntry";
CREATE POLICY audit_read ON "AuditEntry" TO attendflow_app
  USING (
    (attendflow_is_platform() AND "institutionId" IS NULL)
    OR "institutionId" = attendflow_current_institution()
  )
  WITH CHECK (
    (attendflow_is_platform() AND "institutionId" IS NULL)
    OR "institutionId" = attendflow_current_institution()
    OR ("institutionId" IS NULL AND attendflow_current_user() IS NOT NULL)
  );

-- Roster import rows inherit isolation through the parent import in application queries.
ALTER TABLE "RosterImportRow" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RosterImportRow" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS import_row_via_parent ON "RosterImportRow";
CREATE POLICY import_row_via_parent ON "RosterImportRow" TO attendflow_app
  USING (
    EXISTS (
      SELECT 1 FROM "RosterImport" i
      WHERE i.id = "RosterImportRow"."importId"
        AND i."institutionId" = attendflow_current_institution()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM "RosterImport" i
      WHERE i.id = "RosterImportRow"."importId"
        AND i."institutionId" = attendflow_current_institution()
    )
  );

ALTER TABLE "SupportTicketReply" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SupportTicketReply" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ticket_reply_via_parent ON "SupportTicketReply";
CREATE POLICY ticket_reply_via_parent ON "SupportTicketReply" TO attendflow_app
  USING (
    EXISTS (
      SELECT 1 FROM "SupportTicket" t
      WHERE t.id = "SupportTicketReply"."ticketId"
        AND t."institutionId" = attendflow_current_institution()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM "SupportTicket" t
      WHERE t.id = "SupportTicketReply"."ticketId"
        AND t."institutionId" = attendflow_current_institution()
    )
  );

ALTER TABLE "NotificationPreference" DISABLE ROW LEVEL SECURITY;

-- Maintenance role owns the tables. FORCE RLS still applies, so migrator
-- receives explicit full-table policies. The application role never uses these.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS migrator_all ON %I', r.tablename);
    EXECUTE format(
      'CREATE POLICY migrator_all ON %I TO attendflow_migrator USING (true) WITH CHECK (true)',
      r.tablename
    );
  END LOOP;
END
$$;

CREATE OR REPLACE FUNCTION attendflow_resolve_link(p_hash text)
RETURNS TABLE(institution_id text, event_id text, link_active boolean)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT l."institutionId", l."eventId", l.active
  FROM "EventLink" l
  WHERE l."tokenHash" = p_hash
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION attendflow_resolve_invitation(p_hash text)
RETURNS TABLE(invitation_id text, institution_id text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i.id, i."institutionId"
  FROM "Invitation" i
  WHERE i."tokenHash" = p_hash
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION attendflow_resolve_link(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION attendflow_resolve_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION attendflow_resolve_link(text) TO attendflow_app;
GRANT EXECUTE ON FUNCTION attendflow_resolve_invitation(text) TO attendflow_app;
ALTER FUNCTION attendflow_resolve_link(text) OWNER TO attendflow_migrator;
ALTER FUNCTION attendflow_resolve_invitation(text) OWNER TO attendflow_migrator;
