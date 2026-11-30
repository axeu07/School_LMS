-- Phase 3c safeguard: the audit trail records that a leave request's
-- free text changed, never the text itself (reasons, contact notes,
-- attachments, reviewer notes), so a student's deletion can't leave it
-- behind in the audit history. Who did what, when, and every status
-- change stay audited.
-- Additive: one helper function, the audit function redefined with the
-- masking step, and the existing leave audit events masked the same way.

CREATE OR REPLACE FUNCTION acadmaxis_mask_keys(value jsonb, keys text[]) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  k text;
BEGIN
  IF value IS NULL OR jsonb_typeof(value) <> 'object' THEN
    RETURN value;
  END IF;
  FOREACH k IN ARRAY keys LOOP
    IF value ? k AND value->k <> 'null'::jsonb AND value->k <> '""'::jsonb THEN
      value := jsonb_set(value, ARRAY[k], '"[private]"');
    END IF;
  END LOOP;
  RETURN value;
END;
$$;

CREATE OR REPLACE FUNCTION acadmaxis_audit_row() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  before_row jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  after_row  jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  secret_keys text[] := ARRAY['passwordHash', 'refreshTokenHash', 'codeHash'];
  noise_keys  text[] := ARRAY['updatedAt', 'lastSignInAt', 'failedLoginCount',
                              'lockedUntil', 'passwordChangedAt'];
  private_leave_keys text[] := ARRAY['reason', 'contact', 'attachment',
                                     'remarks', 'history'];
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
  -- Leave free text is private; keep a marker only.
  IF TG_TABLE_NAME = 'LeaveRequest' THEN
    before_row := acadmaxis_mask_keys(before_row, private_leave_keys);
    after_row  := acadmaxis_mask_keys(after_row, private_leave_keys);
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

-- Mask the leave events recorded before this migration.
UPDATE "AuditEvent"
SET "detail" = jsonb_strip_nulls(jsonb_build_object(
  'table', "detail"->'table',
  'id', "detail"->'id',
  'before', acadmaxis_mask_keys("detail"->'before',
    ARRAY['reason', 'contact', 'attachment', 'remarks', 'history']),
  'after', acadmaxis_mask_keys("detail"->'after',
    ARRAY['reason', 'contact', 'attachment', 'remarks', 'history'])
))
WHERE "action" LIKE 'data.LeaveRequest.%';
