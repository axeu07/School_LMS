-- Support staff (guards, wardens, caretakers…): the built-in Staff role, their
-- job details, daily attendance and monthly payslips.

-- CreateTable
CREATE TABLE "StaffProfile" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "designation" VARCHAR(60) NOT NULL,
    "employeeCode" VARCHAR(30) NOT NULL DEFAULT '',
    "shiftStart" VARCHAR(5) NOT NULL DEFAULT '',
    "shiftEnd" VARCHAR(5) NOT NULL DEFAULT '',
    "joinedOn" DATE,
    "monthlySalary" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StaffProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffAttendance" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "checkIn" VARCHAR(5) NOT NULL DEFAULT '',
    "checkOut" VARCHAR(5) NOT NULL DEFAULT '',
    "note" VARCHAR(200) NOT NULL DEFAULT '',
    "markedByMembershipId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StaffAttendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payslip" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "basic" INTEGER NOT NULL,
    "allowances" INTEGER NOT NULL DEFAULT 0,
    "deductions" INTEGER NOT NULL DEFAULT 0,
    "net" INTEGER NOT NULL,
    "workingDays" INTEGER NOT NULL,
    "presentDays" INTEGER NOT NULL DEFAULT 0,
    "halfDays" INTEGER NOT NULL DEFAULT 0,
    "absentDays" INTEGER NOT NULL DEFAULT 0,
    "status" VARCHAR(8) NOT NULL DEFAULT 'Draft',
    "paidOn" DATE,
    "note" VARCHAR(200) NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Payslip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StaffProfile_schoolId_id_key" ON "StaffProfile"("schoolId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "StaffProfile_schoolId_membershipId_key" ON "StaffProfile"("schoolId", "membershipId");

-- CreateIndex
CREATE INDEX "StaffAttendance_schoolId_date_idx" ON "StaffAttendance"("schoolId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "StaffAttendance_schoolId_membershipId_date_key" ON "StaffAttendance"("schoolId", "membershipId", "date");

-- CreateIndex
CREATE INDEX "Payslip_schoolId_month_idx" ON "Payslip"("schoolId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "Payslip_schoolId_membershipId_month_key" ON "Payslip"("schoolId", "membershipId", "month");

-- AddForeignKey
ALTER TABLE "StaffProfile" ADD CONSTRAINT "StaffProfile_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "StaffProfile" ADD CONSTRAINT "StaffProfile_schoolId_membershipId_fkey" FOREIGN KEY ("schoolId", "membershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "StaffAttendance" ADD CONSTRAINT "StaffAttendance_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "StaffAttendance" ADD CONSTRAINT "StaffAttendance_schoolId_membershipId_fkey" FOREIGN KEY ("schoolId", "membershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "StaffAttendance" ADD CONSTRAINT "StaffAttendance_schoolId_markedByMembershipId_fkey" FOREIGN KEY ("schoolId", "markedByMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_schoolId_membershipId_fkey" FOREIGN KEY ("schoolId", "membershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE "StaffAttendance" ADD CONSTRAINT "StaffAttendance_status_check"
  CHECK ("status" IN ('Present', 'Late', 'Half day', 'Absent', 'On leave'));
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_status_check"
  CHECK ("status" IN ('Draft', 'Paid')
    AND "basic" >= 0 AND "allowances" >= 0 AND "deductions" >= 0
    AND ("status" = 'Paid') = ("paidOn" IS NOT NULL));
ALTER TABLE "StaffProfile" ADD CONSTRAINT "StaffProfile_salary_check"
  CHECK ("monthlySalary" >= 0);

-- Staff permissions, and the built-in Staff role for every school. School
-- Admins manage staff and payroll; teachers see who the staff are; the
-- Staff role sees its own attendance and payslips. Custom roles get nothing new.
INSERT INTO "Permission" ("code", "description", "updatedAt") VALUES
  ('staff.read', 'View the support staff list', CURRENT_TIMESTAMP),
  ('staff.manage', 'Add and edit support staff and mark their attendance', CURRENT_TIMESTAMP),
  ('payroll.manage', 'Set staff salaries and run monthly payroll', CURRENT_TIMESTAMP),
  ('staff.self', 'See your own staff attendance and payslips, and check in', CURRENT_TIMESTAMP)
  ON CONFLICT ("code") DO NOTHING;
ALTER TABLE "Role" DROP CONSTRAINT "Role_baseRole_check";
ALTER TABLE "Role" ADD CONSTRAINT "Role_baseRole_check"
  CHECK ("baseRole" IS NULL OR "baseRole" IN ('school-admin', 'teacher', 'staff', 'student', 'parent', 'alumni'));
INSERT INTO "Role" ("schoolId", "code", "name", "baseRole", "updatedAt")
  SELECT s."id", 'staff', 'Staff', 'staff', CURRENT_TIMESTAMP FROM "School" s
  ON CONFLICT ("schoolId", "code") DO NOTHING;
INSERT INTO "RolePermission" ("schoolId", "roleId", "permissionId", "updatedAt")
  SELECT r."schoolId", r."id", p."id", CURRENT_TIMESTAMP
  FROM "Role" r JOIN "Permission" p ON
    (r."code" = 'school-admin' AND p."code" IN ('staff.read', 'staff.manage', 'payroll.manage'))
    OR (r."code" = 'teacher' AND p."code" = 'staff.read')
    OR (r."code" = 'staff' AND p."code" = 'staff.self')
  ON CONFLICT ("schoolId", "roleId", "permissionId") DO NOTHING;
