-- Attendance rules (Administration → Attendance Settings): the school's hours
-- and rules, teachers' own hours, and what the rules made of each day.
ALTER TABLE "CheckInSettings" ADD COLUMN "rules" JSONB NOT NULL DEFAULT '{}';
-- The teachers' start time becomes the start of the school hours.
UPDATE "CheckInSettings" SET "rules" = jsonb_build_object('start', "teacherStart")
  WHERE "teacherStart" <> '';
ALTER TABLE "CheckInSettings" DROP COLUMN "teacherStart";

ALTER TABLE "StaffAttendance"
  ADD COLUMN "lateCut" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "earlyCut" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "overtime" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "meals" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "reason" VARCHAR(200) NOT NULL DEFAULT '';
ALTER TABLE "StaffAttendance" ADD CONSTRAINT "StaffAttendance_amounts_check"
  CHECK ("lateCut" >= 0 AND "earlyCut" >= 0 AND "overtime" >= 0 AND "meals" >= 0);

ALTER TABLE "Payslip"
  ADD COLUMN "cuts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "extras" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "TeacherHours" (
    "schoolId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "start" VARCHAR(5) NOT NULL,
    "end" VARCHAR(5) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TeacherHours_pkey" PRIMARY KEY ("schoolId", "membershipId")
);
ALTER TABLE "TeacherHours" ADD CONSTRAINT "TeacherHours_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "TeacherHours" ADD CONSTRAINT "TeacherHours_schoolId_membershipId_fkey"
  FOREIGN KEY ("schoolId", "membershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
