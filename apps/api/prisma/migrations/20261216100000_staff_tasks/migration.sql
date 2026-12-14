-- Tasks for support staff: assigned by School Admins and teachers, or by
-- one staff member to another with a School Admin or teacher approving first.
-- CreateTable
CREATE TABLE "StaffTask" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "details" VARCHAR(1000) NOT NULL DEFAULT '',
    "priority" VARCHAR(8) NOT NULL DEFAULT 'Normal',
    "dueOn" DATE,
    "status" VARCHAR(20) NOT NULL,
    "assigneeMembershipId" UUID NOT NULL,
    "createdByMembershipId" UUID NOT NULL,
    "approverMembershipId" UUID,
    "decidedAt" TIMESTAMPTZ(3),
    "decisionNote" VARCHAR(300) NOT NULL DEFAULT '',
    "progressNote" VARCHAR(300) NOT NULL DEFAULT '',
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StaffTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StaffTask_schoolId_assigneeMembershipId_status_idx" ON "StaffTask"("schoolId", "assigneeMembershipId", "status");

-- CreateIndex
CREATE INDEX "StaffTask_schoolId_createdByMembershipId_idx" ON "StaffTask"("schoolId", "createdByMembershipId");

-- CreateIndex
CREATE INDEX "StaffTask_schoolId_approverMembershipId_status_idx" ON "StaffTask"("schoolId", "approverMembershipId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "StaffTask_schoolId_id_key" ON "StaffTask"("schoolId", "id");

-- AddForeignKey
ALTER TABLE "StaffTask" ADD CONSTRAINT "StaffTask_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "StaffTask" ADD CONSTRAINT "StaffTask_schoolId_assigneeMembershipId_fkey" FOREIGN KEY ("schoolId", "assigneeMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "StaffTask" ADD CONSTRAINT "StaffTask_schoolId_createdByMembershipId_fkey" FOREIGN KEY ("schoolId", "createdByMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "StaffTask" ADD CONSTRAINT "StaffTask_schoolId_approverMembershipId_fkey" FOREIGN KEY ("schoolId", "approverMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE "StaffTask" ADD CONSTRAINT "StaffTask_status_check"
  CHECK ("status" IN ('Awaiting approval', 'Declined', 'To do', 'In progress', 'Done', 'Cancelled')
    AND "priority" IN ('Low', 'Normal', 'High')
    AND ("status" <> 'Awaiting approval' OR "approverMembershipId" IS NOT NULL)
    AND ("status" = 'Done') = ("completedAt" IS NOT NULL));
