-- CreateTable
CREATE TABLE "TransportRoute" (
    "schoolId" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(120) NOT NULL,
    "minutes" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TransportRoute_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "TransportStop" (
    "schoolId" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "routeId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "position" INTEGER NOT NULL,
    "am" VARCHAR(5) NOT NULL,
    "pm" VARCHAR(5) NOT NULL,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TransportStop_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "TransportVehicle" (
    "schoolId" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" VARCHAR(20) NOT NULL,
    "numberKey" VARCHAR(20) NOT NULL,
    "label" VARCHAR(60) NOT NULL,
    "kind" VARCHAR(5) NOT NULL,
    "capacity" INTEGER NOT NULL,
    "driverName" VARCHAR(160) NOT NULL,
    "driverPhone" VARCHAR(20) NOT NULL,
    "attendantName" VARCHAR(160) NOT NULL DEFAULT '',
    "attendantPhone" VARCHAR(20) NOT NULL DEFAULT '',
    "routeId" UUID,
    "status" VARCHAR(12) NOT NULL DEFAULT 'Active',
    "trackerProvider" VARCHAR(12) NOT NULL DEFAULT 'none',
    "trackerId" VARCHAR(80),
    "lastLatitude" DECIMAL(9,6),
    "lastLongitude" DECIMAL(9,6),
    "lastSpeedKmh" DOUBLE PRECISION,
    "lastHeading" DOUBLE PRECISION,
    "lastAccuracyM" DOUBLE PRECISION,
    "lastRecordedAt" TIMESTAMPTZ(3),
    "lastReceivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TransportVehicle_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "TransportRider" (
    "schoolId" UUID NOT NULL,
    "studentMembershipId" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "stopId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TransportRider_pkey" PRIMARY KEY ("schoolId","studentMembershipId")
);

-- CreateTable
CREATE TABLE "TransportTripEvent" (
    "schoolId" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vehicleId" UUID NOT NULL,
    "studentMembershipId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "time" VARCHAR(5) NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" VARCHAR(16) NOT NULL,
    "stopName" VARCHAR(120) NOT NULL,
    "recordedByMembershipId" UUID,
    "recordedByName" VARCHAR(160) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TransportTripEvent_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "TransportAlertPreference" (
    "schoolId" UUID NOT NULL,
    "parentMembershipId" UUID NOT NULL,
    "boardDrop" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TransportAlertPreference_pkey" PRIMARY KEY ("schoolId","parentMembershipId")
);

-- CreateIndex
CREATE INDEX "TransportStop_schoolId_routeId_idx" ON "TransportStop"("schoolId", "routeId");

-- CreateIndex
CREATE UNIQUE INDEX "TransportVehicle_schoolId_numberKey_key" ON "TransportVehicle"("schoolId", "numberKey");

-- CreateIndex
CREATE UNIQUE INDEX "TransportVehicle_trackerProvider_trackerId_key" ON "TransportVehicle"("trackerProvider", "trackerId");

-- CreateIndex
CREATE INDEX "TransportRider_schoolId_vehicleId_idx" ON "TransportRider"("schoolId", "vehicleId");

-- CreateIndex
CREATE INDEX "TransportTripEvent_schoolId_date_idx" ON "TransportTripEvent"("schoolId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "TransportTripEvent_schoolId_studentMembershipId_date_kind_key" ON "TransportTripEvent"("schoolId", "studentMembershipId", "date", "kind");

-- AddForeignKey
ALTER TABLE "TransportRoute" ADD CONSTRAINT "TransportRoute_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TransportStop" ADD CONSTRAINT "TransportStop_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TransportStop" ADD CONSTRAINT "TransportStop_schoolId_routeId_fkey" FOREIGN KEY ("schoolId", "routeId") REFERENCES "TransportRoute"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TransportVehicle" ADD CONSTRAINT "TransportVehicle_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TransportVehicle" ADD CONSTRAINT "TransportVehicle_schoolId_routeId_fkey" FOREIGN KEY ("schoolId", "routeId") REFERENCES "TransportRoute"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TransportRider" ADD CONSTRAINT "TransportRider_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TransportRider" ADD CONSTRAINT "TransportRider_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TransportRider" ADD CONSTRAINT "TransportRider_schoolId_vehicleId_fkey" FOREIGN KEY ("schoolId", "vehicleId") REFERENCES "TransportVehicle"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TransportRider" ADD CONSTRAINT "TransportRider_schoolId_stopId_fkey" FOREIGN KEY ("schoolId", "stopId") REFERENCES "TransportStop"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TransportTripEvent" ADD CONSTRAINT "TransportTripEvent_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TransportTripEvent" ADD CONSTRAINT "TransportTripEvent_schoolId_vehicleId_fkey" FOREIGN KEY ("schoolId", "vehicleId") REFERENCES "TransportVehicle"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TransportTripEvent" ADD CONSTRAINT "TransportTripEvent_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TransportTripEvent" ADD CONSTRAINT "TransportTripEvent_schoolId_recordedByMembershipId_fkey" FOREIGN KEY ("schoolId", "recordedByMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TransportAlertPreference" ADD CONSTRAINT "TransportAlertPreference_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TransportAlertPreference" ADD CONSTRAINT "TransportAlertPreference_schoolId_parentMembershipId_fkey" FOREIGN KEY ("schoolId", "parentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Phase 4B.6 transport rules held by the database.
ALTER TABLE "TransportRoute" ADD CONSTRAINT "TransportRoute_check"
  CHECK (char_length(btrim("name")) >= 2 AND "minutes" BETWEEN 1 AND 240);
ALTER TABLE "TransportStop" ADD CONSTRAINT "TransportStop_check"
  CHECK (char_length(btrim("name")) >= 2 AND "position" >= 0
    AND "am" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "pm" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    AND ("latitude" IS NULL) = ("longitude" IS NULL)
    AND ("latitude" IS NULL OR ("latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180)));
ALTER TABLE "TransportVehicle" ADD CONSTRAINT "TransportVehicle_check"
  CHECK ("kind" IN ('Bus', 'Van') AND "status" IN ('Active', 'Maintenance')
    AND "capacity" BETWEEN 1 AND 80 AND "numberKey" ~ '^[a-z0-9]{4,20}$'
    AND "trackerProvider" IN ('none', 'device', 'vendor-api', 'traccar')
    AND ("trackerProvider" = 'none') = ("trackerId" IS NULL)
    AND ("lastLatitude" IS NULL) = ("lastLongitude" IS NULL)
    AND ("lastLatitude" IS NULL OR ("lastLatitude" BETWEEN -90 AND 90 AND "lastLongitude" BETWEEN -180 AND 180))
    AND ("lastRecordedAt" IS NULL OR "trackerProvider" <> 'none'));
ALTER TABLE "TransportTripEvent" ADD CONSTRAINT "TransportTripEvent_check"
  CHECK ("kind" IN ('Boarded', 'Reached school', 'Left school', 'Dropped at stop')
    AND "time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

-- Row audit. Live positions (lastLatitude and the rest) are bookkeeping for
-- the audit trail only when a tracker is connected; none is today.
CREATE TRIGGER audit_transportroute AFTER INSERT OR UPDATE OR DELETE ON "TransportRoute"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_transportstop AFTER INSERT OR UPDATE OR DELETE ON "TransportStop"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_transportvehicle AFTER INSERT OR UPDATE OR DELETE ON "TransportVehicle"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_transportrider AFTER INSERT OR UPDATE OR DELETE ON "TransportRider"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_transporttripevent AFTER INSERT OR UPDATE OR DELETE ON "TransportTripEvent"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_transportalertpreference AFTER INSERT OR UPDATE OR DELETE ON "TransportAlertPreference"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();

-- Transport permissions (the notification kind "transport" is added by
-- 20261214090000_preschool_pickup with every care kind). Built-in roles get
-- their defaults; custom roles get nothing new.
INSERT INTO "Permission" ("code", "description", "updatedAt") VALUES
  ('transport.read', 'View transport routes, vehicles and trips', CURRENT_TIMESTAMP),
  ('transport.manage', 'Manage vehicles, routes, stops and transport assignments', CURRENT_TIMESTAMP),
  ('transport.events.record', 'Record boarding and drop-off on school transport', CURRENT_TIMESTAMP)
  ON CONFLICT ("code") DO NOTHING;
INSERT INTO "RolePermission" ("schoolId", "roleId", "permissionId", "updatedAt")
  SELECT r."schoolId", r."id", p."id", CURRENT_TIMESTAMP
  FROM "Role" r JOIN "Permission" p ON
    (r."code" = 'school-admin' AND p."code" IN ('transport.read', 'transport.manage', 'transport.events.record'))
    OR (r."code" = 'teacher' AND p."code" IN ('transport.read', 'transport.events.record'))
    OR (r."code" = 'parent' AND p."code" = 'transport.read')
  ON CONFLICT ("schoolId", "roleId", "permissionId") DO NOTHING;
