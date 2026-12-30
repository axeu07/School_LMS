-- Geofenced check-in for support staff and teachers: campuses, the teachers'
-- start time, and each check-in's location and selfie.
-- CreateTable
CREATE TABLE "Campus" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "radius" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Campus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CheckInSettings" (
    "schoolId" UUID NOT NULL,
    "teacherStart" VARCHAR(5) NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CheckInSettings_pkey" PRIMARY KEY ("schoolId")
);

-- CreateTable
CREATE TABLE "StaffPunch" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "kind" VARCHAR(3) NOT NULL,
    "time" VARCHAR(5) NOT NULL,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "accuracy" INTEGER,
    "distance" INTEGER,
    "campusName" VARCHAR(80) NOT NULL DEFAULT '',
    "mocked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StaffPunch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffPunchPhoto" (
    "schoolId" UUID NOT NULL,
    "punchId" UUID NOT NULL,
    "data" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StaffPunchPhoto_pkey" PRIMARY KEY ("schoolId","punchId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Campus_schoolId_id_key" ON "Campus"("schoolId", "id");

-- CreateIndex
CREATE INDEX "StaffPunch_schoolId_date_idx" ON "StaffPunch"("schoolId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "StaffPunch_schoolId_id_key" ON "StaffPunch"("schoolId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "StaffPunch_schoolId_membershipId_date_kind_key" ON "StaffPunch"("schoolId", "membershipId", "date", "kind");

-- CreateIndex
CREATE INDEX "StaffPunchPhoto_schoolId_createdAt_idx" ON "StaffPunchPhoto"("schoolId", "createdAt");

-- AddForeignKey
ALTER TABLE "Campus" ADD CONSTRAINT "Campus_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CheckInSettings" ADD CONSTRAINT "CheckInSettings_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "StaffPunch" ADD CONSTRAINT "StaffPunch_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "StaffPunch" ADD CONSTRAINT "StaffPunch_schoolId_membershipId_fkey" FOREIGN KEY ("schoolId", "membershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "StaffPunchPhoto" ADD CONSTRAINT "StaffPunchPhoto_schoolId_punchId_fkey" FOREIGN KEY ("schoolId", "punchId") REFERENCES "StaffPunch"("schoolId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;


ALTER TABLE "Campus" ADD CONSTRAINT "Campus_circle_check"
  CHECK ("latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180
    AND "radius" BETWEEN 20 AND 5000);
ALTER TABLE "StaffPunch" ADD CONSTRAINT "StaffPunch_kind_check"
  CHECK ("kind" IN ('in', 'out')
    AND ("latitude" IS NULL) = ("longitude" IS NULL));
