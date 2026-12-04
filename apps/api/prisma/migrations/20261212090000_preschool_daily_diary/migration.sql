-- Phase 4B.2: daily diary (care/diary-model.ts). Additive: two new
-- school-scoped tables, their checks and row audit. The audit function
-- is redefined only to mask the diary's care content (see the end).

-- CreateTable
CREATE TABLE "DiaryEntry" (
    "schoolId" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "studentMembershipId" UUID NOT NULL,
    "academicYearId" UUID NOT NULL,
    "sectionId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "status" VARCHAR(8) NOT NULL DEFAULT 'Draft',
    "meals" JSONB NOT NULL,
    "napStart" VARCHAR(5) NOT NULL DEFAULT '',
    "napEnd" VARCHAR(5) NOT NULL DEFAULT '',
    "mood" VARCHAR(16) NOT NULL,
    "potty" INTEGER NOT NULL DEFAULT 0,
    "diaper" INTEGER NOT NULL DEFAULT 0,
    "activities" JSONB NOT NULL,
    "note" VARCHAR(600) NOT NULL DEFAULT '',
    "authorMembershipId" UUID,
    "authorRole" VARCHAR(16) NOT NULL,
    "sentVersion" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DiaryEntry_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "DiaryReceipt" (
    "schoolId" UUID NOT NULL,
    "diaryId" UUID NOT NULL,
    "guardianMembershipId" UUID NOT NULL,
    "readAt" TIMESTAMPTZ(3),
    "reply" VARCHAR(300),
    "repliedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DiaryReceipt_pkey" PRIMARY KEY ("schoolId","diaryId","guardianMembershipId")
);

-- CreateIndex
CREATE INDEX "DiaryEntry_schoolId_date_idx" ON "DiaryEntry"("schoolId", "date");

-- CreateIndex
CREATE INDEX "DiaryEntry_schoolId_sectionId_date_idx" ON "DiaryEntry"("schoolId", "sectionId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "DiaryEntry_schoolId_studentMembershipId_date_key" ON "DiaryEntry"("schoolId", "studentMembershipId", "date");

-- CreateIndex
CREATE INDEX "DiaryReceipt_schoolId_guardianMembershipId_idx" ON "DiaryReceipt"("schoolId", "guardianMembershipId");

-- AddForeignKey
ALTER TABLE "DiaryEntry" ADD CONSTRAINT "DiaryEntry_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DiaryEntry" ADD CONSTRAINT "DiaryEntry_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DiaryEntry" ADD CONSTRAINT "DiaryEntry_schoolId_authorMembershipId_fkey" FOREIGN KEY ("schoolId", "authorMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DiaryEntry" ADD CONSTRAINT "DiaryEntry_schoolId_academicYearId_sectionId_fkey" FOREIGN KEY ("schoolId", "academicYearId", "sectionId") REFERENCES "Section"("schoolId", "academicYearId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DiaryReceipt" ADD CONSTRAINT "DiaryReceipt_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DiaryReceipt" ADD CONSTRAINT "DiaryReceipt_schoolId_diaryId_fkey" FOREIGN KEY ("schoolId", "diaryId") REFERENCES "DiaryEntry"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DiaryReceipt" ADD CONSTRAINT "DiaryReceipt_schoolId_guardianMembershipId_fkey" FOREIGN KEY ("schoolId", "guardianMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- The rules the API applies (care/diary-model.ts), kept by the database too.
ALTER TABLE "DiaryEntry"
  ADD CONSTRAINT "DiaryEntry_status_check" CHECK ("status" IN ('Draft', 'Sent')),
  ADD CONSTRAINT "DiaryEntry_sent_check" CHECK (("status" = 'Sent') = ("sentAt" IS NOT NULL AND "sentVersion" > 0)),
  ADD CONSTRAINT "DiaryEntry_mood_check" CHECK ("mood" IN ('happy', 'calm', 'sleepy', 'fussy', 'unwell')),
  ADD CONSTRAINT "DiaryEntry_counts_check" CHECK ("potty" BETWEEN 0 AND 15 AND "diaper" BETWEEN 0 AND 15),
  ADD CONSTRAINT "DiaryEntry_nap_check" CHECK (
    ("napStart" = '' AND "napEnd" = '')
    OR ("napStart" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "napEnd" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "napEnd" > "napStart")),
  ADD CONSTRAINT "DiaryEntry_author_check" CHECK ("authorRole" IN ('teacher', 'school-admin')),
  ADD CONSTRAINT "DiaryEntry_json_check" CHECK (jsonb_typeof("meals") = 'object' AND jsonb_typeof("activities") = 'array');

ALTER TABLE "DiaryReceipt"
  ADD CONSTRAINT "DiaryReceipt_reply_check" CHECK (
    ("reply" IS NULL AND "repliedAt" IS NULL)
    OR (char_length("reply") BETWEEN 2 AND 300 AND "repliedAt" IS NOT NULL));

-- Row audit. The diary's care content and a guardian's reply are private:
-- the trail keeps a marker only, so erasing a child leaves none of it
-- behind. Who wrote, read or replied, when, and every status change stay
-- audited.
--
-- SHARED OBJECT: acadmaxis_audit_row() is redefined here from its latest
-- version (20261205090000_communication_doubts) with one change: the two
-- 'Diary…' lines in private_keys. A later migration that redefines it must
-- keep them (PARALLEL_CONTRACT.md section 6, 2026-12-04, preschool-diary).
CREATE OR REPLACE FUNCTION acadmaxis_audit_row() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  before_row jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  after_row  jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  secret_keys text[] := ARRAY['passwordHash', 'refreshTokenHash', 'codeHash'];
  noise_keys  text[] := ARRAY['updatedAt', 'lastSignInAt', 'failedLoginCount',
                              'lockedUntil', 'passwordChangedAt'];
  private_keys text[];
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
  -- Private free text: keep a marker only.
  private_keys := CASE TG_TABLE_NAME
    WHEN 'LeaveRequest' THEN ARRAY['reason', 'contact', 'attachment', 'remarks', 'history']
    WHEN 'Submission' THEN ARRAY['text', 'feedback']
    WHEN 'Message' THEN ARRAY['body']
    WHEN 'Conversation' THEN ARRAY['title']
    WHEN 'PtmBooking' THEN ARRAY['notes']
    -- 4B.2 daily diary
    WHEN 'DiaryEntry' THEN ARRAY['meals', 'napStart', 'napEnd', 'mood', 'potty', 'diaper', 'activities', 'note']
    WHEN 'DiaryReceipt' THEN ARRAY['reply']
    ELSE NULL
  END;
  IF private_keys IS NOT NULL THEN
    before_row := acadmaxis_mask_keys(before_row, private_keys);
    after_row  := acadmaxis_mask_keys(after_row, private_keys);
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

CREATE TRIGGER audit_diaryentry AFTER INSERT OR UPDATE OR DELETE ON "DiaryEntry"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_diaryreceipt AFTER INSERT OR UPDATE OR DELETE ON "DiaryReceipt"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
