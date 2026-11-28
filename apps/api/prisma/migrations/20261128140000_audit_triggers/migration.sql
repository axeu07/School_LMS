-- Phase 2 (Security): a database-level audit trail for sensitive tables,
-- adapted from StudioDeck's audit triggers. Every insert, update and delete
-- writes an AuditEvent with a redacted before/after snapshot, so changes are
-- recorded even when made outside the API (scripts, SQL consoles).
-- Additive only: one function and triggers; no data changes.
--
-- The acting user isn't known inside the database; the API's own audit
-- events (auth.*, platform.*, school.*) record who acted.

CREATE OR REPLACE FUNCTION acadmaxis_audit_row() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  before_row jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  after_row  jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  secret_keys text[] := ARRAY['passwordHash', 'refreshTokenHash', 'codeHash'];
  noise_keys  text[] := ARRAY['updatedAt', 'lastSignInAt', 'failedLoginCount',
                              'lockedUntil', 'passwordChangedAt'];
  school uuid;
  row_id text;
BEGIN
  -- Ignore updates that only touch bookkeeping columns.
  IF TG_OP = 'UPDATE' AND (before_row - noise_keys) = (after_row - noise_keys) THEN
    RETURN NULL;
  END IF;

  -- Never copy secrets; record only that a password changed.
  IF TG_TABLE_NAME = 'User' AND TG_OP = 'UPDATE'
     AND before_row->>'passwordHash' IS DISTINCT FROM after_row->>'passwordHash' THEN
    after_row := after_row || '{"passwordChanged": true}'::jsonb;
  END IF;
  before_row := before_row - secret_keys - noise_keys;
  after_row  := after_row - secret_keys - noise_keys;
  -- Logos are large data URLs; keep a marker only.
  IF before_row ? 'logoUrl' AND before_row->>'logoUrl' IS NOT NULL THEN
    before_row := jsonb_set(before_row, '{logoUrl}', '"[logo]"');
  END IF;
  IF after_row ? 'logoUrl' AND after_row->>'logoUrl' IS NOT NULL THEN
    after_row := jsonb_set(after_row, '{logoUrl}', '"[logo]"');
  END IF;

  row_id := COALESCE(after_row->>'id', before_row->>'id');
  IF TG_TABLE_NAME = 'School' THEN
    -- A deleted school can't own its own event.
    school := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE (after_row->>'id')::uuid END;
  ELSIF TG_TABLE_NAME = 'User' THEN
    school := NULL; -- identities are platform-wide: Super Admins only
  ELSE
    school := COALESCE(after_row->>'schoolId', before_row->>'schoolId')::uuid;
  END IF;

  INSERT INTO "AuditEvent" ("schoolId", "action", "detail")
  VALUES (
    school,
    'data.' || TG_TABLE_NAME || '.' || lower(TG_OP),
    jsonb_strip_nulls(jsonb_build_object(
      'table', TG_TABLE_NAME,
      'id', row_id,
      'before', before_row,
      'after', after_row
    ))
  );
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['School', 'User', 'SchoolMembership', 'Role',
    'RolePermission', 'MembershipRole', 'ParentStudentRelationship',
    'Enrollment', 'TeacherAssignment']
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I
         FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row()',
      'audit_' || lower(t), t);
  END LOOP;
END;
$$;
