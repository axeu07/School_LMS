-- AlterTable
ALTER TABLE "MembershipRole" ADD COLUMN     "invitedAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "phoneVerifiedAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "ConsentRecord" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "studentMembershipId" UUID NOT NULL,
    "guardianMembershipId" UUID NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "purposes" JSONB NOT NULL,
    "version" VARCHAR(20) NOT NULL,
    "requestedOn" DATE NOT NULL,
    "respondedOn" DATE,
    "history" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ConsentRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataRequest" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "studentMembershipId" UUID NOT NULL,
    "guardianMembershipId" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "requestedOn" DATE NOT NULL,
    "resolvedOn" DATE,
    "note" VARCHAR(1000) NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DataRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ConsentRecord_schoolId_studentMembershipId_createdAt_idx" ON "ConsentRecord"("schoolId", "studentMembershipId", "createdAt");

-- CreateIndex
CREATE INDEX "DataRequest_schoolId_studentMembershipId_createdAt_idx" ON "DataRequest"("schoolId", "studentMembershipId", "createdAt");

-- AddForeignKey
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_schoolId_guardianMembershipId_fkey" FOREIGN KEY ("schoolId", "guardianMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_schoolId_guardianMembershipId_fkey" FOREIGN KEY ("schoolId", "guardianMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- LMS rules held by the database (privacy-model.ts).
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_status_check"
  CHECK ("status" IN ('Pending', 'Granted', 'Declined', 'Withdrawn'));
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_shape_check"
  CHECK (jsonb_typeof("purposes") = 'object' AND jsonb_typeof("history") = 'array');
-- A new request is sent only when the latest one isn't Pending or Granted.
CREATE UNIQUE INDEX "ConsentRecord_one_open_per_student"
  ON "ConsentRecord" ("schoolId", "studentMembershipId")
  WHERE "status" IN ('Pending', 'Granted');

ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_kind_check"
  CHECK ("kind" IN ('Export', 'Deletion'));
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_status_check"
  CHECK ("status" IN ('Pending', 'Completed', 'Rejected'));
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_resolved_check"
  CHECK ("status" = 'Pending' OR "resolvedOn" IS NOT NULL);
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_rejection_note_check"
  CHECK ("status" <> 'Rejected' OR length(btrim("note")) > 0);
-- One pending request of each kind per child.
CREATE UNIQUE INDEX "DataRequest_one_pending_per_kind"
  ON "DataRequest" ("schoolId", "studentMembershipId", "kind")
  WHERE "status" = 'Pending';

-- Parents who already signed in with a phone code have a verified number.
UPDATE "User" u SET "phoneVerifiedAt" = s.first
  FROM (SELECT "userId", min("createdAt") AS first FROM "AuthSession"
         WHERE "method" = 'OTP' GROUP BY "userId") s
  WHERE s."userId" = u."id" AND u."phoneVerifiedAt" IS NULL;

-- A client school's Parent profile is open only while a child is linked.
UPDATE "MembershipRole" mr SET "isActive" = false
  FROM "SchoolMembership" m, "Role" r, "School" sc
  WHERE mr."membershipId" = m."id" AND mr."roleId" = r."id"
    AND mr."schoolId" = sc."id" AND NOT sc."isDemo"
    AND (r."code" = 'parent' OR r."baseRole" = 'parent')
    AND mr."isActive"
    AND NOT EXISTS (SELECT 1 FROM "ParentStudentRelationship" l
                     WHERE l."schoolId" = m."schoolId" AND l."parentMembershipId" = m."id");

-- Extend the audit trail to the privacy tables.
CREATE TRIGGER audit_consentrecord AFTER INSERT OR UPDATE OR DELETE ON "ConsentRecord"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_datarequest AFTER INSERT OR UPDATE OR DELETE ON "DataRequest"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
