-- Offline use: each change a device sends is saved once, and records made
-- offline keep both when they were made and when they arrived.
-- CreateTable
CREATE TABLE "OfflineChange" (
    "schoolId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "route" VARCHAR(200) NOT NULL,
    "madeAt" TIMESTAMPTZ(3),
    "savedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OfflineChange_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateIndex
CREATE INDEX "OfflineChange_schoolId_createdAt_idx" ON "OfflineChange"("schoolId", "createdAt");

-- AddForeignKey
ALTER TABLE "OfflineChange" ADD CONSTRAINT "OfflineChange_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AlterTable
ALTER TABLE "Submission" ADD COLUMN "writtenAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "StaffPunch" ADD COLUMN "offline" BOOLEAN NOT NULL DEFAULT false;
