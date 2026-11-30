-- Phase 3a: academic structure and people (statuses, capacity, coordinator,
-- guardian relationship), timetable sessions, announcements, custom roles
-- (Role.baseRole) and the demo-school flag. Additive; no data is removed except
-- the teacher grant of announcements.manage, which the LMS never allowed.

-- AlterTable
ALTER TABLE "AcademicYear" ADD COLUMN     "status" VARCHAR(16) NOT NULL DEFAULT 'Draft';

-- AlterTable
ALTER TABLE "Enrollment" ADD COLUMN     "status" VARCHAR(16) NOT NULL DEFAULT 'Enrolled';

-- AlterTable
ALTER TABLE "ParentStudentRelationship" ADD COLUMN     "isPrimary" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "relationship" VARCHAR(40) NOT NULL DEFAULT 'Guardian';

-- AlterTable
ALTER TABLE "Role" ADD COLUMN     "baseRole" VARCHAR(32);

-- AlterTable
ALTER TABLE "School" ADD COLUMN     "isDemo" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "SchoolMembership" ADD COLUMN     "availability" VARCHAR(160);

-- AlterTable
ALTER TABLE "Section" ADD COLUMN     "capacity" INTEGER NOT NULL DEFAULT 40,
ADD COLUMN     "coordinatorMembershipId" UUID,
ADD COLUMN     "status" VARCHAR(16) NOT NULL DEFAULT 'Active';

-- CreateTable
CREATE TABLE "TimetableSession" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "teacherAssignmentId" UUID NOT NULL,
    "day" VARCHAR(10) NOT NULL,
    "startsAt" VARCHAR(5) NOT NULL,
    "endsAt" VARCHAR(5) NOT NULL,
    "room" VARCHAR(80) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TimetableSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Announcement" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "message" TEXT NOT NULL,
    "audience" VARCHAR(16) NOT NULL,
    "sectionId" UUID,
    "status" VARCHAR(16) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Announcement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TimetableSession_schoolId_teacherAssignmentId_idx" ON "TimetableSession"("schoolId", "teacherAssignmentId");

-- CreateIndex
CREATE INDEX "Announcement_schoolId_createdAt_idx" ON "Announcement"("schoolId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TeacherAssignment_schoolId_id_key" ON "TeacherAssignment"("schoolId", "id");

-- AddForeignKey
ALTER TABLE "Section" ADD CONSTRAINT "Section_schoolId_coordinatorMembershipId_fkey" FOREIGN KEY ("schoolId", "coordinatorMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TimetableSession" ADD CONSTRAINT "TimetableSession_schoolId_teacherAssignmentId_fkey" FOREIGN KEY ("schoolId", "teacherAssignmentId") REFERENCES "TeacherAssignment"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_schoolId_sectionId_fkey" FOREIGN KEY ("schoolId", "sectionId") REFERENCES "Section"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- LMS rules as database invariants.
CREATE UNIQUE INDEX "AcademicYear_one_active_per_school"
  ON "AcademicYear" ("schoolId") WHERE "status" = 'Active';
CREATE UNIQUE INDEX "ParentStudentRelationship_one_primary_per_student"
  ON "ParentStudentRelationship" ("schoolId", "studentMembershipId") WHERE "isPrimary";
ALTER TABLE "AcademicYear" ADD CONSTRAINT "AcademicYear_status_check"
  CHECK ("status" IN ('Draft', 'Active', 'Archived'));
ALTER TABLE "Section" ADD CONSTRAINT "Section_status_check"
  CHECK ("status" IN ('Active', 'Archived'));
ALTER TABLE "Section" ADD CONSTRAINT "Section_capacity_check" CHECK ("capacity" > 0);
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_status_check"
  CHECK ("status" IN ('Enrolled', 'Withdrawn'));
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_values_check"
  CHECK ("status" IN ('Draft', 'Published')
     AND "audience" IN ('All', 'teacher', 'student', 'parent'));
ALTER TABLE "TimetableSession" ADD CONSTRAINT "TimetableSession_values_check"
  CHECK ("day" IN ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday')
     AND "startsAt" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     AND "endsAt" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     AND "startsAt" < "endsAt");
ALTER TABLE "Role" ADD CONSTRAINT "Role_baseRole_check"
  CHECK ("baseRole" IS NULL OR "baseRole" IN ('school-admin', 'teacher', 'student', 'parent'));

-- Built-in roles are their own base.
UPDATE "Role" SET "baseRole" = "code"
  WHERE "code" IN ('school-admin', 'teacher', 'student', 'parent') AND "baseRole" IS NULL;

-- Role administration permission, granted to every School Admin role.
INSERT INTO "Permission" ("code", "description", "updatedAt")
  VALUES ('roles.manage', 'Create custom roles and assign roles to people', CURRENT_TIMESTAMP)
  ON CONFLICT ("code") DO NOTHING;
INSERT INTO "RolePermission" ("schoolId", "roleId", "permissionId", "updatedAt")
  SELECT r."schoolId", r."id", p."id", CURRENT_TIMESTAMP
  FROM "Role" r CROSS JOIN "Permission" p
  WHERE r."code" = 'school-admin' AND p."code" = 'roles.manage'
  ON CONFLICT DO NOTHING;

-- Only School Admins post school announcements in the LMS.
DELETE FROM "RolePermission" rp USING "Role" r, "Permission" p
  WHERE rp."roleId" = r."id" AND rp."permissionId" = p."id"
    AND r."code" = 'teacher' AND p."code" = 'announcements.manage';

-- Extend the audit trail to the academic tables.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['AcademicYear', 'Class', 'Section', 'Subject',
    'TimetableSession', 'Announcement']
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I
         FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row()',
      'audit_' || lower(t), t);
  END LOOP;
END;
$$;
