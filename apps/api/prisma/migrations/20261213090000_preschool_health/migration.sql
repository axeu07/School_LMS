-- Phase 4B.3: health and medical records (services/care/health-model.ts).
-- Additive: new tables only, their checks and triggers, and the new
-- permissions for the built-in roles of existing schools.

-- CreateTable
CREATE TABLE "HealthProfile" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "studentMembershipId" UUID NOT NULL,
    "bloodGroup" VARCHAR(12) NOT NULL DEFAULT 'Not known',
    "conditions" VARCHAR(1000) NOT NULL DEFAULT '',
    "doctorName" VARCHAR(120) NOT NULL DEFAULT '',
    "doctorClinic" VARCHAR(160) NOT NULL DEFAULT '',
    "doctorPhone" VARCHAR(24) NOT NULL DEFAULT '',
    "updatedByMembershipId" UUID,
    "updated" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "HealthProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthAllergy" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "severity" VARCHAR(10) NOT NULL,
    "reaction" VARCHAR(300) NOT NULL DEFAULT '',
    "action" VARCHAR(500) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "HealthAllergy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthMedicine" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "dose" VARCHAR(80) NOT NULL,
    "time" VARCHAR(5) NOT NULL,
    "until" DATE NOT NULL,
    "notes" VARCHAR(300) NOT NULL DEFAULT '',
    "authorisedAt" TIMESTAMPTZ(3),
    "authorisedByMembershipId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "HealthMedicine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthVaccination" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "dueOn" DATE NOT NULL,
    "givenOn" DATE,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "HealthVaccination_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthIncident" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "studentMembershipId" UUID,
    "occurredOn" DATE NOT NULL,
    "time" VARCHAR(5) NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "description" VARCHAR(2000) NOT NULL,
    "action" VARCHAR(2000) NOT NULL,
    "reportedByMembershipId" UUID,
    "status" VARCHAR(30) NOT NULL,
    "acknowledgedAt" TIMESTAMPTZ(3),
    "acknowledgedByMembershipId" UUID,
    "parentNote" VARCHAR(300),
    "anonymisedAt" TIMESTAMPTZ(3),
    "reported" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "HealthIncident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthIncidentCorrection" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "incidentId" UUID NOT NULL,
    "note" VARCHAR(500) NOT NULL,
    "addedByMembershipId" UUID,
    "added" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HealthIncidentCorrection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HealthProfile_schoolId_id_key" ON "HealthProfile"("schoolId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "HealthProfile_schoolId_studentMembershipId_key" ON "HealthProfile"("schoolId", "studentMembershipId");

-- CreateIndex
CREATE INDEX "HealthAllergy_schoolId_profileId_idx" ON "HealthAllergy"("schoolId", "profileId");

-- CreateIndex
CREATE UNIQUE INDEX "HealthAllergy_schoolId_id_key" ON "HealthAllergy"("schoolId", "id");

-- CreateIndex
CREATE INDEX "HealthMedicine_schoolId_profileId_idx" ON "HealthMedicine"("schoolId", "profileId");

-- CreateIndex
CREATE UNIQUE INDEX "HealthMedicine_schoolId_id_key" ON "HealthMedicine"("schoolId", "id");

-- CreateIndex
CREATE INDEX "HealthVaccination_schoolId_profileId_idx" ON "HealthVaccination"("schoolId", "profileId");

-- CreateIndex
CREATE UNIQUE INDEX "HealthVaccination_schoolId_id_key" ON "HealthVaccination"("schoolId", "id");

-- CreateIndex
CREATE INDEX "HealthIncident_schoolId_studentMembershipId_idx" ON "HealthIncident"("schoolId", "studentMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "HealthIncident_schoolId_id_key" ON "HealthIncident"("schoolId", "id");

-- CreateIndex
CREATE INDEX "HealthIncidentCorrection_schoolId_incidentId_idx" ON "HealthIncidentCorrection"("schoolId", "incidentId");

-- CreateIndex
CREATE UNIQUE INDEX "HealthIncidentCorrection_schoolId_id_key" ON "HealthIncidentCorrection"("schoolId", "id");

-- AddForeignKey
ALTER TABLE "HealthProfile" ADD CONSTRAINT "HealthProfile_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "HealthProfile" ADD CONSTRAINT "HealthProfile_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "HealthAllergy" ADD CONSTRAINT "HealthAllergy_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "HealthAllergy" ADD CONSTRAINT "HealthAllergy_schoolId_profileId_fkey" FOREIGN KEY ("schoolId", "profileId") REFERENCES "HealthProfile"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "HealthMedicine" ADD CONSTRAINT "HealthMedicine_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "HealthMedicine" ADD CONSTRAINT "HealthMedicine_schoolId_profileId_fkey" FOREIGN KEY ("schoolId", "profileId") REFERENCES "HealthProfile"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "HealthVaccination" ADD CONSTRAINT "HealthVaccination_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "HealthVaccination" ADD CONSTRAINT "HealthVaccination_schoolId_profileId_fkey" FOREIGN KEY ("schoolId", "profileId") REFERENCES "HealthProfile"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "HealthIncident" ADD CONSTRAINT "HealthIncident_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "HealthIncident" ADD CONSTRAINT "HealthIncident_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "HealthIncident" ADD CONSTRAINT "HealthIncident_schoolId_reportedByMembershipId_fkey" FOREIGN KEY ("schoolId", "reportedByMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "HealthIncidentCorrection" ADD CONSTRAINT "HealthIncidentCorrection_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "HealthIncidentCorrection" ADD CONSTRAINT "HealthIncidentCorrection_schoolId_incidentId_fkey" FOREIGN KEY ("schoolId", "incidentId") REFERENCES "HealthIncident"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Checks
ALTER TABLE "HealthAllergy" ADD CONSTRAINT "HealthAllergy_severity_check"
  CHECK ("severity" IN ('Mild', 'Moderate', 'Severe'));
ALTER TABLE "HealthIncident" ADD CONSTRAINT "HealthIncident_status_check"
  CHECK ("status" IN ('Awaiting acknowledgement', 'Acknowledged'));
-- An incident names its child until it is anonymised after an erasure.
ALTER TABLE "HealthIncident" ADD CONSTRAINT "HealthIncident_student_check"
  CHECK ("anonymisedAt" IS NOT NULL OR "studentMembershipId" IS NOT NULL);

-- Incident reports are never deleted and the report itself never changes:
-- only the family's acknowledgement is added, and an erasure anonymises it.
-- Corrections are added as notes, removed only from an anonymised report.
CREATE OR REPLACE FUNCTION acadmaxis_health_incident_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Incident reports are kept: they cannot be deleted.';
  END IF;
  IF OLD."anonymisedAt" IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'An anonymised incident report cannot change.';
  END IF;
  IF NEW."anonymisedAt" IS NULL AND (
       NEW."studentMembershipId" IS DISTINCT FROM OLD."studentMembershipId"
    OR NEW."occurredOn" IS DISTINCT FROM OLD."occurredOn"
    OR NEW."time" IS DISTINCT FROM OLD."time"
    OR NEW."kind" IS DISTINCT FROM OLD."kind"
    OR NEW."description" IS DISTINCT FROM OLD."description"
    OR NEW."action" IS DISTINCT FROM OLD."action"
    OR NEW."reportedByMembershipId" IS DISTINCT FROM OLD."reportedByMembershipId"
    OR NEW."reported" IS DISTINCT FROM OLD."reported") THEN
    RAISE EXCEPTION 'An incident report cannot change; add a correction instead.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_healthincident BEFORE UPDATE OR DELETE ON "HealthIncident"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_health_incident_guard();

CREATE OR REPLACE FUNCTION acadmaxis_health_correction_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A correction cannot change; add another one.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "HealthIncident" i
    WHERE i."schoolId" = OLD."schoolId" AND i."id" = OLD."incidentId"
      AND i."anonymisedAt" IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Corrections are kept with their report.';
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER guard_healthincidentcorrection BEFORE UPDATE OR DELETE ON "HealthIncidentCorrection"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_health_correction_guard();

-- Row audit for the care tables. Like acadmaxis_audit_row(), but the
-- columns named in the trigger's arguments are kept as "[private]", so no
-- medical value or personal contact detail is ever copied into the audit
-- trail. A separate function, so the shared acadmaxis_audit_row() is not
-- redefined here (the parallel sessions each add their own tables).
CREATE OR REPLACE FUNCTION acadmaxis_audit_care_row() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  before_row jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  after_row  jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  noise_keys text[] := ARRAY['updatedAt'];
  private_keys text[] := TG_ARGV;
BEGIN
  IF TG_OP = 'UPDATE' AND (before_row - noise_keys) = (after_row - noise_keys) THEN
    RETURN NULL;
  END IF;
  before_row := acadmaxis_mask_keys(before_row - noise_keys, private_keys);
  after_row  := acadmaxis_mask_keys(after_row - noise_keys, private_keys);
  INSERT INTO "AuditEvent" ("schoolId", "action", "detail")
  VALUES (
    COALESCE(after_row->>'schoolId', before_row->>'schoolId')::uuid,
    'data.' || TG_TABLE_NAME || '.' || lower(TG_OP),
    jsonb_strip_nulls(jsonb_build_object(
      'table', TG_TABLE_NAME,
      'id', COALESCE(after_row->>'id', before_row->>'id'),
      'before', before_row,
      'after', after_row
    ))
  );
  RETURN NULL;
END;
$$;

CREATE TRIGGER audit_healthprofile AFTER INSERT OR UPDATE OR DELETE ON "HealthProfile"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_care_row('bloodGroup', 'conditions', 'doctorName', 'doctorClinic', 'doctorPhone');
CREATE TRIGGER audit_healthallergy AFTER INSERT OR UPDATE OR DELETE ON "HealthAllergy"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_care_row('name', 'severity', 'reaction', 'action');
CREATE TRIGGER audit_healthmedicine AFTER INSERT OR UPDATE OR DELETE ON "HealthMedicine"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_care_row('name', 'dose', 'time', 'until', 'notes');
CREATE TRIGGER audit_healthvaccination AFTER INSERT OR UPDATE OR DELETE ON "HealthVaccination"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_care_row('name', 'dueOn', 'givenOn');
CREATE TRIGGER audit_healthincident AFTER INSERT OR UPDATE OR DELETE ON "HealthIncident"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_care_row('kind', 'time', 'description', 'action', 'parentNote');
CREATE TRIGGER audit_healthincidentcorrection AFTER INSERT OR UPDATE OR DELETE ON "HealthIncidentCorrection"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_care_row('note');

-- Permissions (agreed with the school, 4 Dec 2026). Built-in roles of
-- existing schools get their defaults; custom roles get nothing new.
INSERT INTO "Permission" ("code", "description", "updatedAt") VALUES
  ('health.read', 'View health records and incident reports', CURRENT_TIMESTAMP),
  ('health.manage', 'Edit children''s health profiles', CURRENT_TIMESTAMP),
  ('incidents.report', 'Report incidents and add corrections', CURRENT_TIMESTAMP)
  ON CONFLICT ("code") DO NOTHING;
INSERT INTO "RolePermission" ("schoolId", "roleId", "permissionId", "updatedAt")
  SELECT r."schoolId", r."id", p."id", CURRENT_TIMESTAMP
  FROM "Role" r JOIN "Permission" p ON
       (r."code" = 'school-admin' AND p."code" IN ('health.read', 'health.manage', 'incidents.report'))
    OR (r."code" = 'teacher' AND p."code" IN ('health.read', 'incidents.report'))
    OR (r."code" = 'parent' AND p."code" IN ('health.read', 'health.manage'))
  ON CONFLICT ("schoolId", "roleId", "permissionId") DO NOTHING;
