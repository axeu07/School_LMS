-- Phase 3e/3f: school calendar, PTM booking, teacher-parent messaging,
-- in-app notifications (calendar-model.ts, messaging-model.ts,
-- notification-model.ts) and the anonymous doubt board (doubt-model.ts)
-- as school-scoped tables. Additive only: new tables, checks, one partial
-- unique index, audit triggers, and the audit function extended so message
-- text, conversation titles and a teacher's private meeting notes are
-- recorded as changed, never copied. Doubts get no row trigger: it would
-- copy the author into the audit log and break their anonymity.
-- CreateTable
CREATE TABLE "CalendarEvent" (
    "schoolId" UUID NOT NULL,
    "id" VARCHAR(120) NOT NULL,
    "academicYearId" UUID,
    "title" VARCHAR(200) NOT NULL,
    "description" VARCHAR(5000) NOT NULL,
    "category" VARCHAR(20) NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "startTime" VARCHAR(5) NOT NULL,
    "endTime" VARCHAR(5) NOT NULL,
    "allDay" BOOLEAN NOT NULL,
    "location" VARCHAR(200) NOT NULL,
    "meetingUrl" VARCHAR(500) NOT NULL,
    "audience" JSONB NOT NULL,
    "sectionIds" JSONB NOT NULL,
    "organizerMembershipId" UUID,
    "organizerRole" VARCHAR(16) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "created" TIMESTAMPTZ(3) NOT NULL,
    "updated" TIMESTAMPTZ(3) NOT NULL,
    "publishedAt" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "cancelReason" VARCHAR(500) NOT NULL,
    "ptm" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CalendarEvent_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "PtmSlot" (
    "schoolId" UUID NOT NULL,
    "id" VARCHAR(300) NOT NULL,
    "eventId" VARCHAR(120) NOT NULL,
    "teacherMembershipId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "start" VARCHAR(5) NOT NULL,
    "end" VARCHAR(5) NOT NULL,
    "blocked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PtmSlot_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "PtmBooking" (
    "schoolId" UUID NOT NULL,
    "id" VARCHAR(120) NOT NULL,
    "eventId" VARCHAR(120) NOT NULL,
    "slotId" VARCHAR(300) NOT NULL,
    "teacherMembershipId" UUID NOT NULL,
    "parentMembershipId" UUID NOT NULL,
    "studentMembershipId" UUID NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "created" TIMESTAMPTZ(3) NOT NULL,
    "updated" TIMESTAMPTZ(3) NOT NULL,
    "notes" VARCHAR(2000) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PtmBooking_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "Conversation" (
    "schoolId" UUID NOT NULL,
    "id" VARCHAR(120) NOT NULL,
    "studentMembershipId" UUID NOT NULL,
    "parentMembershipId" UUID NOT NULL,
    "teacherMembershipId" UUID NOT NULL,
    "sectionId" UUID NOT NULL,
    "subjects" JSONB NOT NULL,
    "topic" VARCHAR(40) NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "startedBy" VARCHAR(10) NOT NULL,
    "created" TIMESTAMPTZ(3) NOT NULL,
    "updated" TIMESTAMPTZ(3) NOT NULL,
    "lastMessageAt" TIMESTAMPTZ(3) NOT NULL,
    "resolvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "Message" (
    "schoolId" UUID NOT NULL,
    "id" VARCHAR(120) NOT NULL,
    "conversationId" VARCHAR(120) NOT NULL,
    "senderMembershipId" UUID NOT NULL,
    "senderRole" VARCHAR(10) NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "created" TIMESTAMPTZ(3) NOT NULL,
    "readAt" TIMESTAMPTZ(3),
    "editedAt" TIMESTAMPTZ(3),
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "InAppNotification" (
    "schoolId" UUID NOT NULL,
    "id" VARCHAR(400) NOT NULL,
    "recipientMembershipId" UUID,
    "recipientRole" VARCHAR(16) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "href" VARCHAR(300) NOT NULL,
    "contextId" VARCHAR(300) NOT NULL,
    "dedupeKey" VARCHAR(300) NOT NULL,
    "created" TIMESTAMPTZ(3) NOT NULL,
    "readAt" TIMESTAMPTZ(3),
    "count" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "InAppNotification_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "Doubt" (
    "schoolId" UUID NOT NULL,
    "id" VARCHAR(120) NOT NULL,
    "sectionId" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "text" VARCHAR(500) NOT NULL,
    "authorMembershipId" UUID NOT NULL,
    "votes" JSONB NOT NULL,
    "created" TIMESTAMPTZ(3) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "reply" VARCHAR(2000) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Doubt_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateIndex
CREATE INDEX "PtmSlot_schoolId_eventId_idx" ON "PtmSlot"("schoolId", "eventId");

-- CreateIndex
CREATE INDEX "PtmBooking_schoolId_slotId_idx" ON "PtmBooking"("schoolId", "slotId");

-- CreateIndex
CREATE INDEX "Conversation_schoolId_parentMembershipId_idx" ON "Conversation"("schoolId", "parentMembershipId");

-- CreateIndex
CREATE INDEX "Conversation_schoolId_teacherMembershipId_idx" ON "Conversation"("schoolId", "teacherMembershipId");

-- CreateIndex
CREATE INDEX "Message_schoolId_conversationId_idx" ON "Message"("schoolId", "conversationId");

-- CreateIndex
CREATE INDEX "InAppNotification_schoolId_recipientMembershipId_idx" ON "InAppNotification"("schoolId", "recipientMembershipId");

-- CreateIndex
CREATE INDEX "Doubt_schoolId_sectionId_idx" ON "Doubt"("schoolId", "sectionId");

-- AddForeignKey
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PtmSlot" ADD CONSTRAINT "PtmSlot_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PtmSlot" ADD CONSTRAINT "PtmSlot_schoolId_eventId_fkey" FOREIGN KEY ("schoolId", "eventId") REFERENCES "CalendarEvent"("schoolId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PtmBooking" ADD CONSTRAINT "PtmBooking_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PtmBooking" ADD CONSTRAINT "PtmBooking_schoolId_eventId_fkey" FOREIGN KEY ("schoolId", "eventId") REFERENCES "CalendarEvent"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PtmBooking" ADD CONSTRAINT "PtmBooking_schoolId_slotId_fkey" FOREIGN KEY ("schoolId", "slotId") REFERENCES "PtmSlot"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PtmBooking" ADD CONSTRAINT "PtmBooking_schoolId_teacherMembershipId_fkey" FOREIGN KEY ("schoolId", "teacherMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PtmBooking" ADD CONSTRAINT "PtmBooking_schoolId_parentMembershipId_fkey" FOREIGN KEY ("schoolId", "parentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PtmBooking" ADD CONSTRAINT "PtmBooking_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_schoolId_parentMembershipId_fkey" FOREIGN KEY ("schoolId", "parentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_schoolId_teacherMembershipId_fkey" FOREIGN KEY ("schoolId", "teacherMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_schoolId_conversationId_fkey" FOREIGN KEY ("schoolId", "conversationId") REFERENCES "Conversation"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "InAppNotification" ADD CONSTRAINT "InAppNotification_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Doubt" ADD CONSTRAINT "Doubt_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Doubt" ADD CONSTRAINT "Doubt_schoolId_authorMembershipId_fkey" FOREIGN KEY ("schoolId", "authorMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Checks: the LMS rules the database can see on its own.
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_check"
  CHECK ("category" IN ('holiday', 'exam', 'ptm', 'school-event', 'deadline', 'teacher-meeting', 'class-activity')
    AND "status" IN ('Draft', 'Proposed', 'Published', 'Cancelled', 'Declined')
    AND "endDate" >= "startDate"
    AND jsonb_typeof("audience") = 'array' AND jsonb_typeof("sectionIds") = 'array');
ALTER TABLE "PtmBooking" ADD CONSTRAINT "PtmBooking_status_check"
  CHECK ("status" IN ('Confirmed', 'Cancelled', 'Completed'));
-- One active booking per slot, even under concurrent requests.
CREATE UNIQUE INDEX "PtmBooking_one_active_per_slot"
  ON "PtmBooking" ("schoolId", "slotId") WHERE "status" IN ('Confirmed', 'Completed');
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_check"
  CHECK ("status" IN ('Open', 'Resolved') AND "startedBy" IN ('parent', 'teacher')
    AND jsonb_typeof("subjects") = 'array');
ALTER TABLE "Message" ADD CONSTRAINT "Message_check"
  CHECK ("senderRole" IN ('parent', 'teacher') AND length("body") > 0);
ALTER TABLE "InAppNotification" ADD CONSTRAINT "InAppNotification_check"
  CHECK ("kind" IN ('event', 'approval', 'ptm', 'message', 'reminder')
    AND ("recipientRole" = 'school-admin') = ("recipientMembershipId" IS NULL)
    AND "count" >= 1);
ALTER TABLE "Doubt" ADD CONSTRAINT "Doubt_check"
  CHECK ("status" IN ('Open', 'Answered', 'Answered in class')
    AND jsonb_typeof("votes") = 'array');

CREATE TRIGGER audit_calendarevent AFTER INSERT OR UPDATE OR DELETE ON "CalendarEvent"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_ptmbooking AFTER INSERT OR UPDATE OR DELETE ON "PtmBooking"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_conversation AFTER INSERT OR UPDATE OR DELETE ON "Conversation"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_message AFTER INSERT OR UPDATE OR DELETE ON "Message"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();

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
