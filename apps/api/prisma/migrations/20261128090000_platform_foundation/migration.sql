-- Phase 1 (Core SaaS): plans, status, subdomain, feature overrides, support sessions,
-- account-setup codes. Additive only: no columns or rows are dropped.

-- CreateEnum
CREATE TYPE "SchoolStatus" AS ENUM ('ACTIVE', 'TRIAL');

-- CreateEnum
CREATE TYPE "SchoolPlan" AS ENUM ('STARTER', 'PROFESSIONAL', 'ENTERPRISE');

-- AlterEnum
ALTER TYPE "CodePurpose" ADD VALUE 'ACCOUNT_SETUP';

-- AlterTable
ALTER TABLE "AuthSession" ADD COLUMN     "supportEndsAt" TIMESTAMPTZ(3),
ADD COLUMN     "supportReason" VARCHAR(300),
ADD COLUMN     "supportSchoolId" UUID;

-- AlterTable
ALTER TABLE "School" ADD COLUMN     "featureOverrides" JSONB,
ADD COLUMN     "location" VARCHAR(120),
ADD COLUMN     "plan" "SchoolPlan" NOT NULL DEFAULT 'PROFESSIONAL',
ADD COLUMN     "status" "SchoolStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "subdomain" VARCHAR(32);

-- Backfill: existing schools keep the subdomain they already show in branding.
UPDATE "School" SET "subdomain" = LEFT(LOWER(COALESCE(NULLIF("theme"->>'subdomain', ''), "slug")), 32) WHERE "subdomain" IS NULL;

-- CreateIndex
CREATE UNIQUE INDEX "School_subdomain_key" ON "School"("subdomain");

-- AddForeignKey
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_supportSchoolId_fkey" FOREIGN KEY ("supportSchoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE RESTRICT;


-- Support mode belongs to platform (Super Admin) sessions only, and needs a reason and an end.
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_support_platform_only" CHECK (
  "supportSchoolId" IS NULL
  OR ("schoolId" IS NULL AND "supportReason" IS NOT NULL AND "supportEndsAt" IS NOT NULL)
);
