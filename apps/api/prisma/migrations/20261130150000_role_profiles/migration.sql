-- Profiles: one person can hold several roles in a school (e.g. Teacher and
-- Parent). Each role assignment is a separate profile with its own status,
-- and every school session is bound to exactly one profile. Additive only.

-- AlterTable
ALTER TABLE "MembershipRole" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "AuthSession" ADD COLUMN     "membershipRoleId" UUID;

-- CreateIndex
CREATE INDEX "AuthSession_membershipRoleId_idx" ON "AuthSession"("membershipRoleId");

-- AddForeignKey: removing a role assignment ends the sessions using it.
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_membershipRoleId_fkey" FOREIGN KEY ("membershipRoleId") REFERENCES "MembershipRole"("id") ON DELETE SET NULL ON UPDATE RESTRICT;

-- Platform sessions have no school profile.
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_profile_school_only"
  CHECK ("membershipRoleId" IS NULL OR "schoolId" IS NOT NULL);

-- A teacher's "Inactive" status used to switch off their whole membership,
-- which also locked them out as a parent. It now belongs to the teacher
-- role alone: move it there and keep the person's other roles open.
UPDATE "MembershipRole" AS mr
SET "isActive" = false
FROM "SchoolMembership" AS m, "Role" AS r
WHERE mr."membershipId" = m."id"
  AND mr."roleId" = r."id"
  AND r."code" = 'teacher'
  AND m."isActive" = false;

UPDATE "SchoolMembership" AS m
SET "isActive" = true
WHERE m."isActive" = false
  AND EXISTS (
    SELECT 1
    FROM "MembershipRole" AS mr
    JOIN "Role" AS r ON r."id" = mr."roleId"
    WHERE mr."membershipId" = m."id" AND r."code" = 'teacher'
  );
