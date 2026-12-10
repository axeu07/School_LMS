-- CreateTable
CREATE TABLE "AttendanceMark" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "sectionId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "studentMembershipId" UUID NOT NULL,
    "status" VARCHAR(8) NOT NULL,
    "markedByMembershipId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AttendanceMark_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveRequest" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "subjectMembershipId" UUID NOT NULL,
    "sectionId" UUID,
    "submittedByMembershipId" UUID NOT NULL,
    "submittedRole" VARCHAR(8) NOT NULL,
    "reviewerMembershipId" UUID,
    "leaveType" VARCHAR(40) NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "duration" VARCHAR(16) NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "contact" VARCHAR(200) NOT NULL DEFAULT '',
    "attachment" JSONB,
    "substituteMembershipId" UUID,
    "plan" JSONB NOT NULL DEFAULT '{}',
    "status" VARCHAR(16) NOT NULL,
    "remarks" VARCHAR(500) NOT NULL DEFAULT '',
    "createdStamp" VARCHAR(16) NOT NULL,
    "updatedStamp" VARCHAR(16) NOT NULL,
    "history" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveNotification" (
    "schoolId" UUID NOT NULL,
    "id" VARCHAR(200) NOT NULL,
    "recipientMembershipId" UUID,
    "recipientRole" VARCHAR(16) NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "message" VARCHAR(1000) NOT NULL,
    "createdStamp" VARCHAR(16) NOT NULL,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "studentMembershipId" UUID,
    "requestId" UUID,
    "key" VARCHAR(300),
    "sectionId" UUID,
    "date" DATE,
    "state" VARCHAR(10),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LeaveNotification_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateIndex
CREATE INDEX "AttendanceMark_schoolId_studentMembershipId_date_idx" ON "AttendanceMark"("schoolId", "studentMembershipId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceMark_schoolId_sectionId_date_studentMembershipId_key" ON "AttendanceMark"("schoolId", "sectionId", "date", "studentMembershipId");

-- CreateIndex
CREATE INDEX "LeaveRequest_schoolId_subjectMembershipId_startsOn_idx" ON "LeaveRequest"("schoolId", "subjectMembershipId", "startsOn");

-- CreateIndex
CREATE INDEX "LeaveRequest_schoolId_status_idx" ON "LeaveRequest"("schoolId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveRequest_schoolId_id_key" ON "LeaveRequest"("schoolId", "id");

-- CreateIndex
CREATE INDEX "LeaveNotification_schoolId_recipientMembershipId_idx" ON "LeaveNotification"("schoolId", "recipientMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveNotification_schoolId_key_key" ON "LeaveNotification"("schoolId", "key");

-- AddForeignKey
ALTER TABLE "AttendanceMark" ADD CONSTRAINT "AttendanceMark_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AttendanceMark" ADD CONSTRAINT "AttendanceMark_schoolId_sectionId_fkey" FOREIGN KEY ("schoolId", "sectionId") REFERENCES "Section"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AttendanceMark" ADD CONSTRAINT "AttendanceMark_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AttendanceMark" ADD CONSTRAINT "AttendanceMark_schoolId_markedByMembershipId_fkey" FOREIGN KEY ("schoolId", "markedByMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_schoolId_subjectMembershipId_fkey" FOREIGN KEY ("schoolId", "subjectMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_schoolId_submittedByMembershipId_fkey" FOREIGN KEY ("schoolId", "submittedByMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_schoolId_reviewerMembershipId_fkey" FOREIGN KEY ("schoolId", "reviewerMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_schoolId_sectionId_fkey" FOREIGN KEY ("schoolId", "sectionId") REFERENCES "Section"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeaveNotification" ADD CONSTRAINT "LeaveNotification_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeaveNotification" ADD CONSTRAINT "LeaveNotification_schoolId_recipientMembershipId_fkey" FOREIGN KEY ("schoolId", "recipientMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeaveNotification" ADD CONSTRAINT "LeaveNotification_schoolId_requestId_fkey" FOREIGN KEY ("schoolId", "requestId") REFERENCES "LeaveRequest"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- LMS rules held by the database (attendance-model.ts, leave-model.ts).
ALTER TABLE "AttendanceMark" ADD CONSTRAINT "AttendanceMark_status_check"
  CHECK ("status" IN ('Present', 'Absent', 'Late'));
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_kind_check"
  CHECK ("kind" IN ('student', 'teacher'));
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_role_check"
  CHECK ("submittedRole" IN ('student', 'parent', 'teacher'));
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_status_check"
  CHECK ("status" IN ('Draft', 'Pending Teacher', 'Pending Admin', 'Approved', 'Rejected', 'Cancelled'));
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_type_check"
  CHECK ("leaveType" IN ('Sick Leave', 'Personal Leave', 'Family Emergency', 'Medical Appointment', 'Other'));
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_duration_check"
  CHECK ("duration" IN ('Full day', 'First half', 'Second half')
    AND ("duration" = 'Full day' OR "startsOn" = "endsOn"));
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_dates_check"
  CHECK ("endsOn" >= "startsOn" AND "endsOn" - "startsOn" < 30);
-- Student leave always has a section; teacher leave never does.
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_section_check"
  CHECK (("kind" = 'student') = ("sectionId" IS NOT NULL));
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_shape_check"
  CHECK (jsonb_typeof("history") = 'array' AND jsonb_typeof("plan") = 'object');
ALTER TABLE "LeaveNotification" ADD CONSTRAINT "LeaveNotification_kind_check"
  CHECK ("kind" IN ('leave', 'absence')
    AND "recipientRole" IN ('student', 'parent', 'teacher', 'school-admin')
    AND ("recipientRole" = 'school-admin') = ("recipientMembershipId" IS NULL)
    AND ("state" IS NULL OR "state" IN ('Active', 'Resolved')));

-- Extend the audit trail to attendance and leave.
CREATE TRIGGER audit_attendancemark AFTER INSERT OR UPDATE OR DELETE ON "AttendanceMark"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_leaverequest AFTER INSERT OR UPDATE OR DELETE ON "LeaveRequest"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();

