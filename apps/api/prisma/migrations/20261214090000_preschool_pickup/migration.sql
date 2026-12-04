-- CreateTable
CREATE TABLE "PickupSettings" (
    "schoolId" UUID NOT NULL,
    "passWindowMinutes" INTEGER NOT NULL DEFAULT 120,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PickupSettings_pkey" PRIMARY KEY ("schoolId")
);

-- CreateTable
CREATE TABLE "PickupPerson" (
    "schoolId" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "studentMembershipId" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "relation" VARCHAR(80) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "addedBy" VARCHAR(10) NOT NULL,
    "addedByMembershipId" UUID,
    "approvedByMembershipId" UUID,
    "approvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PickupPerson_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "PickupPersonPhoto" (
    "schoolId" UUID NOT NULL,
    "personId" UUID NOT NULL,
    "data" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PickupPersonPhoto_pkey" PRIMARY KEY ("schoolId","personId")
);

-- CreateTable
CREATE TABLE "PickupPass" (
    "schoolId" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "studentMembershipId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "time" VARCHAR(5) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "relation" VARCHAR(80) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "note" VARCHAR(200) NOT NULL DEFAULT '',
    "status" VARCHAR(10) NOT NULL,
    "issuedBy" VARCHAR(10) NOT NULL,
    "issuedByMembershipId" UUID,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedAt" TIMESTAMPTZ(3),
    "usedAt" TIMESTAMPTZ(3),
    "verifiedByMembershipId" UUID,
    "verifiedByName" VARCHAR(160),
    "cancelledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PickupPass_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "PickupPassSecret" (
    "schoolId" UUID NOT NULL,
    "passId" UUID NOT NULL,
    "otpHash" CHAR(64) NOT NULL,
    "codeHash" CHAR(64) NOT NULL,
    "version" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PickupPassSecret_pkey" PRIMARY KEY ("schoolId","passId")
);

-- CreateTable
CREATE TABLE "GateEvent" (
    "schoolId" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "studentMembershipId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "kind" VARCHAR(3) NOT NULL,
    "time" VARCHAR(5) NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "person" VARCHAR(200) NOT NULL,
    "method" VARCHAR(20) NOT NULL,
    "collectorId" UUID,
    "idChecked" BOOLEAN NOT NULL DEFAULT false,
    "recordedByMembershipId" UUID,
    "recordedByName" VARCHAR(160) NOT NULL,
    "correctsId" UUID,
    "voided" BOOLEAN NOT NULL DEFAULT false,
    "reason" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GateEvent_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateIndex
CREATE INDEX "PickupPerson_schoolId_studentMembershipId_idx" ON "PickupPerson"("schoolId", "studentMembershipId");

-- CreateIndex
CREATE INDEX "PickupPass_schoolId_studentMembershipId_date_idx" ON "PickupPass"("schoolId", "studentMembershipId", "date");

-- CreateIndex
CREATE INDEX "GateEvent_schoolId_date_idx" ON "GateEvent"("schoolId", "date");

-- CreateIndex
CREATE INDEX "GateEvent_schoolId_studentMembershipId_date_idx" ON "GateEvent"("schoolId", "studentMembershipId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "GateEvent_schoolId_correctsId_key" ON "GateEvent"("schoolId", "correctsId");

-- AddForeignKey
ALTER TABLE "PickupSettings" ADD CONSTRAINT "PickupSettings_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PickupPerson" ADD CONSTRAINT "PickupPerson_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PickupPerson" ADD CONSTRAINT "PickupPerson_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PickupPersonPhoto" ADD CONSTRAINT "PickupPersonPhoto_schoolId_personId_fkey" FOREIGN KEY ("schoolId", "personId") REFERENCES "PickupPerson"("schoolId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PickupPass" ADD CONSTRAINT "PickupPass_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PickupPass" ADD CONSTRAINT "PickupPass_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PickupPassSecret" ADD CONSTRAINT "PickupPassSecret_schoolId_passId_fkey" FOREIGN KEY ("schoolId", "passId") REFERENCES "PickupPass"("schoolId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "GateEvent" ADD CONSTRAINT "GateEvent_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "GateEvent" ADD CONSTRAINT "GateEvent_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "GateEvent" ADD CONSTRAINT "GateEvent_schoolId_recordedByMembershipId_fkey" FOREIGN KEY ("schoolId", "recordedByMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "GateEvent" ADD CONSTRAINT "GateEvent_schoolId_correctsId_fkey" FOREIGN KEY ("schoolId", "correctsId") REFERENCES "GateEvent"("schoolId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;


-- Phase 4B.4 pickup rules held by the database.
ALTER TABLE "PickupSettings" ADD CONSTRAINT "PickupSettings_check"
  CHECK ("passWindowMinutes" BETWEEN 15 AND 360);
ALTER TABLE "PickupPerson" ADD CONSTRAINT "PickupPerson_check"
  CHECK ("status" IN ('Approved', 'Pending approval')
    AND "addedBy" IN ('parent', 'school')
    AND char_length(btrim("name")) >= 2 AND char_length(btrim("relation")) >= 2
    AND ("status" = 'Pending approval' OR "addedBy" = 'school' OR "approvedAt" IS NOT NULL));
ALTER TABLE "PickupPersonPhoto" ADD CONSTRAINT "PickupPersonPhoto_check"
  CHECK ("bytes" BETWEEN 12 AND 204800 AND char_length("data") <= 280000
    AND "data" ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$');
ALTER TABLE "PickupPass" ADD CONSTRAINT "PickupPass_check"
  CHECK ("status" IN ('Active', 'Used', 'Cancelled', 'Locked', 'Expired')
    AND "issuedBy" IN ('parent', 'school')
    AND "time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    AND "failedAttempts" BETWEEN 0 AND 5
    AND ("status" <> 'Used' OR ("usedAt" IS NOT NULL AND "verifiedByName" IS NOT NULL))
    AND ("status" <> 'Locked' OR "lockedAt" IS NOT NULL)
    AND ("status" <> 'Cancelled' OR "cancelledAt" IS NOT NULL));
ALTER TABLE "PickupPassSecret" ADD CONSTRAINT "PickupPassSecret_check"
  CHECK ("otpHash" ~ '^[0-9a-f]{64}$' AND "codeHash" ~ '^[0-9a-f]{64}$' AND "version" >= 1);
ALTER TABLE "GateEvent" ADD CONSTRAINT "GateEvent_check"
  CHECK ("kind" IN ('in', 'out')
    AND "method" IN ('Parent', 'Authorised person', 'OTP', 'QR pass', 'School bus')
    AND "time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    AND ("correctsId" IS NULL) = ("reason" IS NULL)
    AND (NOT "voided" OR "correctsId" IS NOT NULL));

-- One live pass (active or locked) per child per day.
CREATE UNIQUE INDEX "PickupPass_one_live_per_day" ON "PickupPass"
  ("schoolId", "studentMembershipId", "date") WHERE "status" IN ('Active', 'Locked');

-- The gate log is append-only: a mistake is fixed by a correction record
-- that replaces or voids the original, so the original stays as it was.
-- Only the retention and erasure services may delete or anonymise records,
-- and they say so for their own transaction (acadmaxis.care_retention).
CREATE OR REPLACE FUNCTION acadmaxis_gate_event_retention() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('acadmaxis.care_retention', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  RAISE EXCEPTION 'Gate records can''t be changed or deleted; record a correction instead';
END;
$$;
CREATE TRIGGER retain_gateevent BEFORE UPDATE OR DELETE ON "GateEvent"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_gate_event_retention();

-- Row audit. PickupPersonPhoto (photos) and PickupPassSecret (hashes) are
-- audited by the API instead, so neither reaches the audit table.
CREATE TRIGGER audit_pickupsettings AFTER INSERT OR UPDATE OR DELETE ON "PickupSettings"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_pickupperson AFTER INSERT OR UPDATE OR DELETE ON "PickupPerson"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_pickuppass AFTER INSERT OR UPDATE OR DELETE ON "PickupPass"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_gateevent AFTER INSERT OR UPDATE OR DELETE ON "GateEvent"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();

-- Notification kinds "pickup" and "transport" are allowed by the shared
-- care-module notification constraint, which the Phase 4B.2 (diary)
-- session owns (see PARALLEL_CONTRACT.md section 6). Not changed here.

-- Pickup permissions. Built-in roles get their defaults (agreed with the
-- school owner, 4 Dec 2026); custom roles get nothing new.
INSERT INTO "Permission" ("code", "description", "updatedAt") VALUES
  ('pickup.read', 'View pickup lists, passes and the gate log', CURRENT_TIMESTAMP),
  ('pickup.manage', 'Approve pickup people, issue and unlock passes, correct the gate log', CURRENT_TIMESTAMP),
  ('pickup.verify', 'Check children in and out at the gate', CURRENT_TIMESTAMP)
  ON CONFLICT ("code") DO NOTHING;
INSERT INTO "RolePermission" ("schoolId", "roleId", "permissionId", "updatedAt")
  SELECT r."schoolId", r."id", p."id", CURRENT_TIMESTAMP
  FROM "Role" r JOIN "Permission" p ON
    (r."code" = 'school-admin' AND p."code" IN ('pickup.read', 'pickup.manage', 'pickup.verify'))
    OR (r."code" = 'teacher' AND p."code" IN ('pickup.read', 'pickup.verify'))
    OR (r."code" = 'parent' AND p."code" = 'pickup.read')
  ON CONFLICT ("schoolId", "roleId", "permissionId") DO NOTHING;
