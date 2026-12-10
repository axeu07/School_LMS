-- Phase 4B.5: emergency contacts and urgent broadcasts
-- (services/care/emergency-model.ts). Additive: new tables only, their
-- checks and triggers, and the new permissions for the built-in roles of
-- existing schools. Uses acadmaxis_audit_care_row() from
-- 20261213090000_preschool_health.

-- CreateTable
CREATE TABLE "EmergencyContact" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "studentMembershipId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "relation" VARCHAR(40) NOT NULL,
    "phone" VARCHAR(24) NOT NULL,
    "priority" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "EmergencyContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmergencyBroadcast" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "title" VARCHAR(80) NOT NULL,
    "message" VARCHAR(500) NOT NULL,
    "category" VARCHAR(30) NOT NULL,
    "audience" VARCHAR(40) NOT NULL,
    "channels" JSONB NOT NULL,
    "senderMembershipId" UUID,
    "senderRole" VARCHAR(16) NOT NULL,
    "sentAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "closedAt" TIMESTAMPTZ(3),
    "closedByMembershipId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "EmergencyBroadcast_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmergencyBroadcastRecipient" (
    "schoolId" UUID NOT NULL,
    "broadcastId" UUID NOT NULL,
    "guardianMembershipId" UUID NOT NULL,
    "acknowledgedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "EmergencyBroadcastRecipient_pkey" PRIMARY KEY ("schoolId","broadcastId","guardianMembershipId")
);

-- CreateTable
CREATE TABLE "EmergencySettings" (
    "schoolId" UUID NOT NULL,
    "broadcastExpiryHours" INTEGER NOT NULL DEFAULT 24,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "EmergencySettings_pkey" PRIMARY KEY ("schoolId")
);

-- CreateIndex
CREATE INDEX "EmergencyContact_schoolId_studentMembershipId_idx" ON "EmergencyContact"("schoolId", "studentMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "EmergencyContact_schoolId_id_key" ON "EmergencyContact"("schoolId", "id");

-- CreateIndex
CREATE INDEX "EmergencyBroadcast_schoolId_sentAt_idx" ON "EmergencyBroadcast"("schoolId", "sentAt");

-- CreateIndex
CREATE UNIQUE INDEX "EmergencyBroadcast_schoolId_id_key" ON "EmergencyBroadcast"("schoolId", "id");

-- CreateIndex
CREATE INDEX "EmergencyBroadcastRecipient_schoolId_guardianMembershipId_idx" ON "EmergencyBroadcastRecipient"("schoolId", "guardianMembershipId");

-- AddForeignKey
ALTER TABLE "EmergencyContact" ADD CONSTRAINT "EmergencyContact_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EmergencyContact" ADD CONSTRAINT "EmergencyContact_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EmergencyBroadcast" ADD CONSTRAINT "EmergencyBroadcast_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EmergencyBroadcast" ADD CONSTRAINT "EmergencyBroadcast_schoolId_senderMembershipId_fkey" FOREIGN KEY ("schoolId", "senderMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EmergencyBroadcastRecipient" ADD CONSTRAINT "EmergencyBroadcastRecipient_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EmergencyBroadcastRecipient" ADD CONSTRAINT "EmergencyBroadcastRecipient_schoolId_broadcastId_fkey" FOREIGN KEY ("schoolId", "broadcastId") REFERENCES "EmergencyBroadcast"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EmergencyBroadcastRecipient" ADD CONSTRAINT "EmergencyBroadcastRecipient_schoolId_guardianMembershipId_fkey" FOREIGN KEY ("schoolId", "guardianMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EmergencySettings" ADD CONSTRAINT "EmergencySettings_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Checks
ALTER TABLE "EmergencyContact" ADD CONSTRAINT "EmergencyContact_priority_check"
  CHECK ("priority" BETWEEN 1 AND 5);
ALTER TABLE "EmergencyBroadcast" ADD CONSTRAINT "EmergencyBroadcast_expiry_check"
  CHECK ("expiresAt" > "sentAt");
ALTER TABLE "EmergencySettings" ADD CONSTRAINT "EmergencySettings_expiry_check"
  CHECK ("broadcastExpiryHours" BETWEEN 1 AND 168);

-- Row audit: contacts are third parties' details, kept as "[private]".
CREATE TRIGGER audit_emergencycontact AFTER INSERT OR UPDATE OR DELETE ON "EmergencyContact"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_care_row('name', 'relation', 'phone');
CREATE TRIGGER audit_emergencybroadcast AFTER INSERT OR UPDATE OR DELETE ON "EmergencyBroadcast"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_emergencybroadcastrecipient AFTER INSERT OR UPDATE OR DELETE ON "EmergencyBroadcastRecipient"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_emergencysettings AFTER INSERT OR UPDATE OR DELETE ON "EmergencySettings"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();

-- Permissions (agreed with the school, 4 Dec 2026).
INSERT INTO "Permission" ("code", "description", "updatedAt") VALUES
  ('emergency.read', 'View emergency contacts and alerts', CURRENT_TIMESTAMP),
  ('emergency.broadcast', 'Send and close urgent alerts', CURRENT_TIMESTAMP),
  ('emergency.contacts', 'Edit children''s emergency contacts', CURRENT_TIMESTAMP)
  ON CONFLICT ("code") DO NOTHING;
INSERT INTO "RolePermission" ("schoolId", "roleId", "permissionId", "updatedAt")
  SELECT r."schoolId", r."id", p."id", CURRENT_TIMESTAMP
  FROM "Role" r JOIN "Permission" p ON
       (r."code" = 'school-admin' AND p."code" IN ('emergency.read', 'emergency.broadcast', 'emergency.contacts'))
    OR (r."code" = 'teacher' AND p."code" IN ('emergency.read', 'emergency.broadcast'))
    OR (r."code" = 'parent' AND p."code" IN ('emergency.read', 'emergency.contacts'))
  ON CONFLICT ("schoolId", "roleId", "permissionId") DO NOTHING;
