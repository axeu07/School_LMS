-- Phase 4C alumni and community (approved 2026-12-05). Additive only.

-- AlterEnum
ALTER TYPE "CodePurpose" ADD VALUE IF NOT EXISTS 'CONTACT_EMAIL';
ALTER TYPE "CodePurpose" ADD VALUE IF NOT EXISTS 'CONTACT_PHONE';

-- AlterTable
ALTER TABLE "Class" ADD COLUMN     "graduating" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "MemberExit" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "capacity" VARCHAR(8) NOT NULL,
    "reason" VARCHAR(16) NOT NULL,
    "effectiveOn" DATE NOT NULL,
    "sectionId" UUID,
    "lastPosition" VARCHAR(200) NOT NULL DEFAULT '',
    "closedProfiles" JSONB NOT NULL DEFAULT '[]',
    "note" VARCHAR(500) NOT NULL DEFAULT '',
    "source" VARCHAR(8) NOT NULL DEFAULT 'exit',
    "recordedByMembershipId" UUID,
    "reversedAt" TIMESTAMPTZ(3),
    "reversedByMembershipId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MemberExit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlumniProfile" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "batch" VARCHAR(9) NOT NULL DEFAULT '',
    "dateOfBirth" DATE,
    "adultVerifiedAt" TIMESTAMPTZ(3),
    "adultVerifiedBy" UUID,
    "bio" VARCHAR(2000) NOT NULL DEFAULT '',
    "contactEmail" VARCHAR(254) NOT NULL DEFAULT '',
    "contactEmailVerified" TIMESTAMPTZ(3),
    "contactPhone" VARCHAR(20) NOT NULL DEFAULT '',
    "contactPhoneVerified" TIMESTAMPTZ(3),
    "city" VARCHAR(80) NOT NULL DEFAULT '',
    "state" VARCHAR(80) NOT NULL DEFAULT '',
    "country" VARCHAR(80) NOT NULL DEFAULT '',
    "employmentStatus" VARCHAR(24) NOT NULL DEFAULT '',
    "company" VARCHAR(120) NOT NULL DEFAULT '',
    "designation" VARCHAR(120) NOT NULL DEFAULT '',
    "industry" VARCHAR(60) NOT NULL DEFAULT '',
    "education" JSONB NOT NULL DEFAULT '[]',
    "career" JSONB NOT NULL DEFAULT '[]',
    "achievements" JSONB NOT NULL DEFAULT '[]',
    "linkedin" VARCHAR(300) NOT NULL DEFAULT '',
    "portfolio" VARCHAR(300) NOT NULL DEFAULT '',
    "website" VARCHAR(300) NOT NULL DEFAULT '',
    "offersMentoring" BOOLEAN NOT NULL DEFAULT false,
    "offersGuestLectures" BOOLEAN NOT NULL DEFAULT false,
    "offersInternships" BOOLEAN NOT NULL DEFAULT false,
    "offersJobs" BOOLEAN NOT NULL DEFAULT false,
    "offersSchoolSupport" BOOLEAN NOT NULL DEFAULT false,
    "visibility" VARCHAR(8) NOT NULL DEFAULT 'school',
    "schoolMayContact" BOOLEAN NOT NULL DEFAULT false,
    "notifyAnnouncements" BOOLEAN NOT NULL DEFAULT true,
    "notifyEvents" BOOLEAN NOT NULL DEFAULT true,
    "notifyOpportunities" BOOLEAN NOT NULL DEFAULT true,
    "consentAt" TIMESTAMPTZ(3),
    "consentWithdrawnAt" TIMESTAMPTZ(3),
    "accessDeactivatedAt" TIMESTAMPTZ(3),
    "suspendedAt" TIMESTAMPTZ(3),
    "erasedAt" TIMESTAMPTZ(3),
    "profileUpdatedAt" TIMESTAMPTZ(3),
    "reminderSentAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AlumniProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlumniPhoto" (
    "schoolId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "data" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AlumniPhoto_pkey" PRIMARY KEY ("schoolId","profileId")
);

-- CreateTable
CREATE TABLE "AlumniPost" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" VARCHAR(4000) NOT NULL,
    "eventDate" DATE,
    "eventTime" VARCHAR(5) NOT NULL DEFAULT '',
    "location" VARCHAR(200) NOT NULL DEFAULT '',
    "batches" JSONB NOT NULL DEFAULT '[]',
    "status" VARCHAR(12) NOT NULL,
    "publishedAt" TIMESTAMPTZ(3),
    "createdByMembershipId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AlumniPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlumniPostResponse" (
    "schoolId" UUID NOT NULL,
    "postId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "response" VARCHAR(12) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AlumniPostResponse_pkey" PRIMARY KEY ("schoolId","postId","profileId")
);

-- CreateTable
CREATE TABLE "AlumniOpportunity" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "details" VARCHAR(4000) NOT NULL,
    "closesOn" DATE,
    "status" VARCHAR(8) NOT NULL,
    "createdByMembershipId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AlumniOpportunity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlumniOpportunityResponse" (
    "schoolId" UUID NOT NULL,
    "opportunityId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "message" VARCHAR(1000) NOT NULL DEFAULT '',
    "status" VARCHAR(10) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AlumniOpportunityResponse_pkey" PRIMARY KEY ("schoolId","opportunityId","profileId")
);

-- CreateIndex
CREATE INDEX "MemberExit_schoolId_membershipId_idx" ON "MemberExit"("schoolId", "membershipId");

-- CreateIndex
CREATE UNIQUE INDEX "AlumniProfile_schoolId_id_key" ON "AlumniProfile"("schoolId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AlumniProfile_schoolId_membershipId_key" ON "AlumniProfile"("schoolId", "membershipId");

-- CreateIndex
CREATE INDEX "AlumniPost_schoolId_status_idx" ON "AlumniPost"("schoolId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AlumniPost_schoolId_id_key" ON "AlumniPost"("schoolId", "id");

-- CreateIndex
CREATE INDEX "AlumniOpportunity_schoolId_status_idx" ON "AlumniOpportunity"("schoolId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AlumniOpportunity_schoolId_id_key" ON "AlumniOpportunity"("schoolId", "id");

-- AddForeignKey
ALTER TABLE "MemberExit" ADD CONSTRAINT "MemberExit_schoolId_membershipId_fkey" FOREIGN KEY ("schoolId", "membershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MemberExit" ADD CONSTRAINT "MemberExit_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AlumniProfile" ADD CONSTRAINT "AlumniProfile_schoolId_membershipId_fkey" FOREIGN KEY ("schoolId", "membershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AlumniProfile" ADD CONSTRAINT "AlumniProfile_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AlumniPhoto" ADD CONSTRAINT "AlumniPhoto_schoolId_profileId_fkey" FOREIGN KEY ("schoolId", "profileId") REFERENCES "AlumniProfile"("schoolId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AlumniPost" ADD CONSTRAINT "AlumniPost_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AlumniPostResponse" ADD CONSTRAINT "AlumniPostResponse_schoolId_postId_fkey" FOREIGN KEY ("schoolId", "postId") REFERENCES "AlumniPost"("schoolId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AlumniPostResponse" ADD CONSTRAINT "AlumniPostResponse_schoolId_profileId_fkey" FOREIGN KEY ("schoolId", "profileId") REFERENCES "AlumniProfile"("schoolId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AlumniOpportunity" ADD CONSTRAINT "AlumniOpportunity_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AlumniOpportunityResponse" ADD CONSTRAINT "AlumniOpportunityResponse_schoolId_opportunityId_fkey" FOREIGN KEY ("schoolId", "opportunityId") REFERENCES "AlumniOpportunity"("schoolId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AlumniOpportunityResponse" ADD CONSTRAINT "AlumniOpportunityResponse_schoolId_profileId_fkey" FOREIGN KEY ("schoolId", "profileId") REFERENCES "AlumniProfile"("schoolId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;


-- ---------- Phase 4C rules held by the database ----------

-- One open exit per member and capacity: a repeated graduation or exit
-- can't create a second record (idempotency backstop).
CREATE UNIQUE INDEX "MemberExit_open_key" ON "MemberExit"("schoolId", "membershipId", "capacity")
  WHERE "reversedAt" IS NULL;

ALTER TABLE "MemberExit" ADD CONSTRAINT "MemberExit_check"
  CHECK ("capacity" IN ('student', 'staff')
    AND "reason" IN ('Graduated', 'Withdrawn', 'Resigned', 'Retired', 'Exited')
    AND (("capacity" = 'student') = ("reason" IN ('Graduated', 'Withdrawn')))
    AND "source" IN ('exit', 'import'));
ALTER TABLE "AlumniProfile" ADD CONSTRAINT "AlumniProfile_check"
  CHECK ("visibility" IN ('school', 'alumni')
    AND "employmentStatus" IN ('', 'Employed', 'Self-employed', 'Studying', 'Seeking work', 'Not working', 'Retired')
    AND jsonb_typeof("education") = 'array' AND jsonb_typeof("career") = 'array'
    AND jsonb_typeof("achievements") = 'array');
ALTER TABLE "AlumniPost" ADD CONSTRAINT "AlumniPost_check"
  CHECK ("kind" IN ('announcement', 'event', 'reunion')
    AND "status" IN ('Draft', 'Published', 'Cancelled')
    AND (("kind" = 'announcement') OR "eventDate" IS NOT NULL)
    AND ("eventTime" = '' OR "eventTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
    AND jsonb_typeof("batches") = 'array');
ALTER TABLE "AlumniPostResponse" ADD CONSTRAINT "AlumniPostResponse_check"
  CHECK ("response" IN ('Going', 'Maybe', 'Not going'));
ALTER TABLE "AlumniOpportunity" ADD CONSTRAINT "AlumniOpportunity_check"
  CHECK ("kind" IN ('mentoring', 'guest-lecture', 'internship', 'job', 'school-support')
    AND "status" IN ('Open', 'Closed'));
ALTER TABLE "AlumniOpportunityResponse" ADD CONSTRAINT "AlumniOpportunityResponse_check"
  CHECK ("status" IN ('Offered', 'Withdrawn', 'Accepted', 'Declined'));

-- Row audit for the school's own content. Exits, profiles, photos and
-- replies are personal: the API audits them without their text instead.
CREATE TRIGGER audit_alumnipost AFTER INSERT OR UPDATE OR DELETE ON "AlumniPost"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_alumniopportunity AFTER INSERT OR UPDATE OR DELETE ON "AlumniOpportunity"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();

-- The bell accepts "alumni" notifications. Keeps every earlier kind
-- (20261212110000_preschool_care_notification_kinds).
ALTER TABLE "InAppNotification" DROP CONSTRAINT "InAppNotification_check";
ALTER TABLE "InAppNotification" ADD CONSTRAINT "InAppNotification_check"
  CHECK ("kind" IN ('event', 'approval', 'ptm', 'message', 'reminder', 'fee',
                    'diary', 'health', 'emergency', 'pickup', 'transport', 'alumni')
    AND ("recipientRole" = 'school-admin') = ("recipientMembershipId" IS NULL)
    AND "count" >= 1);

-- Alumni permissions, and the built-in Alumni role for every school
-- (approved 2026-12-05). Custom roles get nothing new.
INSERT INTO "Permission" ("code", "description", "updatedAt") VALUES
  ('alumni.read', 'View the alumni directory, profiles and statistics', CURRENT_TIMESTAMP),
  ('alumni.manage', 'Record exits and graduations, manage alumni, events and opportunities', CURRENT_TIMESTAMP),
  ('alumni.export', 'Export the alumni directory', CURRENT_TIMESTAMP),
  ('alumni.self', 'Keep your own alumni profile', CURRENT_TIMESTAMP)
  ON CONFLICT ("code") DO NOTHING;
ALTER TABLE "Role" DROP CONSTRAINT "Role_baseRole_check";
ALTER TABLE "Role" ADD CONSTRAINT "Role_baseRole_check"
  CHECK ("baseRole" IS NULL OR "baseRole" IN ('school-admin', 'teacher', 'student', 'parent', 'alumni'));
INSERT INTO "Role" ("schoolId", "code", "name", "baseRole", "updatedAt")
  SELECT s."id", 'alumni', 'Alumni', 'alumni', CURRENT_TIMESTAMP FROM "School" s
  ON CONFLICT ("schoolId", "code") DO NOTHING;
INSERT INTO "RolePermission" ("schoolId", "roleId", "permissionId", "updatedAt")
  SELECT r."schoolId", r."id", p."id", CURRENT_TIMESTAMP
  FROM "Role" r JOIN "Permission" p ON
    (r."code" = 'school-admin' AND p."code" IN ('alumni.read', 'alumni.manage', 'alumni.export'))
    OR (r."code" = 'alumni' AND p."code" = 'alumni.self')
  ON CONFLICT ("schoolId", "roleId", "permissionId") DO NOTHING;
