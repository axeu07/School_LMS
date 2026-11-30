-- Phase 3d: assignments and submissions (assignment-model.ts) as
-- school-scoped tables. One submission per assignment and student; the
-- statuses, marks and audit trail are enforced in the database too.
-- Additive only: two new tables, checks, audit triggers, and the audit
-- function extended so a submission's text and feedback are recorded as
-- changed, never copied (a student's deletion can't leave them behind).
-- CreateTable
CREATE TABLE "Assignment" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "teacherAssignmentId" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "instructions" VARCHAR(5000) NOT NULL,
    "dueOn" DATE NOT NULL,
    "maximum" INTEGER NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "savedByMembershipId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Submission" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "assignmentId" UUID NOT NULL,
    "studentMembershipId" UUID NOT NULL,
    "text" VARCHAR(20000) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "marks" DOUBLE PRECISION,
    "feedback" VARCHAR(2000),
    "submittedAt" TIMESTAMPTZ(3),
    "reviewedByMembershipId" UUID,
    "reviewedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Submission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Assignment_schoolId_teacherAssignmentId_idx" ON "Assignment"("schoolId", "teacherAssignmentId");

-- CreateIndex
CREATE UNIQUE INDEX "Assignment_schoolId_id_key" ON "Assignment"("schoolId", "id");

-- CreateIndex
CREATE INDEX "Submission_schoolId_studentMembershipId_idx" ON "Submission"("schoolId", "studentMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "Submission_schoolId_assignmentId_studentMembershipId_key" ON "Submission"("schoolId", "assignmentId", "studentMembershipId");

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_schoolId_teacherAssignmentId_fkey" FOREIGN KEY ("schoolId", "teacherAssignmentId") REFERENCES "TeacherAssignment"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_schoolId_savedByMembershipId_fkey" FOREIGN KEY ("schoolId", "savedByMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_schoolId_assignmentId_fkey" FOREIGN KEY ("schoolId", "assignmentId") REFERENCES "Assignment"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_schoolId_reviewedByMembershipId_fkey" FOREIGN KEY ("schoolId", "reviewedByMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Checks: the LMS rules the database can see on its own.
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_maximum_check"
  CHECK ("maximum" > 0);
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_text_check"
  CHECK (length(btrim("title")) > 0 AND length(btrim("instructions")) > 0);
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_status_check"
  CHECK ("status" IN ('Draft', 'Submitted', 'Graded', 'Revision required'));
-- Marks exactly when graded, never negative.
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_marks_check"
  CHECK (("status" = 'Graded') = ("marks" IS NOT NULL) AND ("marks" IS NULL OR "marks" >= 0));

-- Audit: who set what, and every status and mark change.
CREATE TRIGGER audit_assignment AFTER INSERT OR UPDATE OR DELETE ON "Assignment"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_submission AFTER INSERT OR UPDATE OR DELETE ON "Submission"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();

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
  private_work_keys text[] := ARRAY['text', 'feedback'];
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
  -- Leave free text and students' work are private; keep a marker only.
  IF TG_TABLE_NAME = 'LeaveRequest' THEN
    before_row := acadmaxis_mask_keys(before_row, private_leave_keys);
    after_row  := acadmaxis_mask_keys(after_row, private_leave_keys);
  ELSIF TG_TABLE_NAME = 'Submission' THEN
    before_row := acadmaxis_mask_keys(before_row, private_work_keys);
    after_row  := acadmaxis_mask_keys(after_row, private_work_keys);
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
