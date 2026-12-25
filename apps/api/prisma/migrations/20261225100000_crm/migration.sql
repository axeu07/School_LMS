-- CRM, phase 1: the back office of the school's public website. Contacts,
-- leads with an append-only timeline, newsletter subscribers with their
-- consent, scheduled emails, website keys and per-school settings.
-- Additive only.

-- CreateTable
CREATE TABLE "CrmSettings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "websiteUrl" VARCHAR(200) NOT NULL DEFAULT '',
    "releaseStage" VARCHAR(20) NOT NULL DEFAULT 'soft-launch',
    "intakeOpen" BOOLEAN NOT NULL DEFAULT false,
    "contactHours" VARCHAR(120) NOT NULL DEFAULT '',
    "brandName" VARCHAR(60) NOT NULL DEFAULT '',
    "senderName" VARCHAR(60) NOT NULL DEFAULT '',
    "senderEmail" VARCHAR(254) NOT NULL DEFAULT '',
    "replyTo" VARCHAR(254) NOT NULL DEFAULT '',
    "emails" JSONB NOT NULL DEFAULT '{}',
    "linkKey" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CrmSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmSiteKey" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "label" VARCHAR(60) NOT NULL,
    "prefix" VARCHAR(12) NOT NULL,
    "keyHash" VARCHAR(64) NOT NULL,
    "createdByMembershipId" UUID NOT NULL,
    "lastUsedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmSiteKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmContact" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL DEFAULT '',
    "email" VARCHAR(254),
    "phone" VARCHAR(20),
    "preferredChannel" VARCHAR(10) NOT NULL DEFAULT 'email',
    "ownerMembershipId" UUID,
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "reviewNote" VARCHAR(300) NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CrmContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmLead" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "contactId" UUID NOT NULL,
    "intent" VARCHAR(20) NOT NULL,
    "programme" VARCHAR(80) NOT NULL DEFAULT '',
    "ageBand" VARCHAR(30) NOT NULL DEFAULT '',
    "page" VARCHAR(200) NOT NULL DEFAULT '',
    "source" VARCHAR(20) NOT NULL,
    "campaign" VARCHAR(80) NOT NULL DEFAULT '',
    "stage" VARCHAR(30) NOT NULL DEFAULT 'New',
    "ownerMembershipId" UUID,
    "nextAction" VARCHAR(200) NOT NULL DEFAULT '',
    "nextActionDue" TIMESTAMPTZ(3),
    "createdByMembershipId" UUID,
    "lastActivityAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CrmLead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmActivity" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "seq" SERIAL NOT NULL,
    "schoolId" UUID NOT NULL,
    "contactId" UUID NOT NULL,
    "leadId" UUID,
    "kind" VARCHAR(20) NOT NULL,
    "body" VARCHAR(2000) NOT NULL DEFAULT '',
    "authorMembershipId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmConsent" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "contactId" UUID NOT NULL,
    "purpose" VARCHAR(20) NOT NULL,
    "channel" VARCHAR(10) NOT NULL DEFAULT 'email',
    "version" VARCHAR(40) NOT NULL,
    "source" VARCHAR(60) NOT NULL DEFAULT '',
    "requestedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "grantedAt" TIMESTAMPTZ(3),
    "withdrawnAt" TIMESTAMPTZ(3),
    "withdrawnVia" VARCHAR(20) NOT NULL DEFAULT '',

    CONSTRAINT "CrmConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmSubscriber" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "contactId" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "firstName" VARCHAR(60) NOT NULL DEFAULT '',
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "source" VARCHAR(60) NOT NULL DEFAULT '',
    "noticeVersion" VARCHAR(40) NOT NULL DEFAULT '',
    "confirmTokenHash" VARCHAR(64),
    "confirmExpiresAt" TIMESTAMPTZ(3),
    "confirmUsedAt" TIMESTAMPTZ(3),
    "confirmSentAt" TIMESTAMPTZ(3),
    "confirmSends" INTEGER NOT NULL DEFAULT 0,
    "confirmCountSince" TIMESTAMPTZ(3),
    "series" INTEGER NOT NULL DEFAULT 0,
    "confirmedAt" TIMESTAMPTZ(3),
    "unsubscribedAt" TIMESTAMPTZ(3),
    "bouncedAt" TIMESTAMPTZ(3),
    "bounceNote" VARCHAR(300) NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CrmSubscriber_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmJob" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "subscriberId" UUID,
    "template" VARCHAR(30) NOT NULL,
    "uniqueKey" VARCHAR(120) NOT NULL,
    "dueAt" TIMESTAMPTZ(3) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'queued',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "waitingFor" VARCHAR(120) NOT NULL DEFAULT '',
    "lastError" VARCHAR(300) NOT NULL DEFAULT '',
    "lockedUntil" TIMESTAMPTZ(3),
    "sentAt" TIMESTAMPTZ(3),
    "logged" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CrmJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CrmSettings_schoolId_key" ON "CrmSettings"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "CrmSiteKey_keyHash_key" ON "CrmSiteKey"("keyHash");

-- CreateIndex
CREATE UNIQUE INDEX "CrmSiteKey_schoolId_id_key" ON "CrmSiteKey"("schoolId", "id");

-- CreateIndex
CREATE INDEX "CrmContact_schoolId_phone_idx" ON "CrmContact"("schoolId", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "CrmContact_schoolId_id_key" ON "CrmContact"("schoolId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CrmContact_schoolId_email_key" ON "CrmContact"("schoolId", "email");

-- CreateIndex
CREATE INDEX "CrmLead_schoolId_stage_nextActionDue_idx" ON "CrmLead"("schoolId", "stage", "nextActionDue");

-- CreateIndex
CREATE INDEX "CrmLead_schoolId_contactId_idx" ON "CrmLead"("schoolId", "contactId");

-- CreateIndex
CREATE UNIQUE INDEX "CrmLead_schoolId_id_key" ON "CrmLead"("schoolId", "id");

-- CreateIndex
CREATE INDEX "CrmActivity_schoolId_contactId_seq_idx" ON "CrmActivity"("schoolId", "contactId", "seq");

-- CreateIndex
CREATE INDEX "CrmActivity_schoolId_leadId_seq_idx" ON "CrmActivity"("schoolId", "leadId", "seq");

-- CreateIndex
CREATE INDEX "CrmConsent_schoolId_contactId_requestedAt_idx" ON "CrmConsent"("schoolId", "contactId", "requestedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CrmSubscriber_confirmTokenHash_key" ON "CrmSubscriber"("confirmTokenHash");

-- CreateIndex
CREATE INDEX "CrmSubscriber_schoolId_status_idx" ON "CrmSubscriber"("schoolId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CrmSubscriber_schoolId_id_key" ON "CrmSubscriber"("schoolId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CrmSubscriber_schoolId_email_key" ON "CrmSubscriber"("schoolId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "CrmSubscriber_schoolId_contactId_key" ON "CrmSubscriber"("schoolId", "contactId");

-- CreateIndex
CREATE INDEX "CrmJob_status_dueAt_idx" ON "CrmJob"("status", "dueAt");

-- CreateIndex
CREATE INDEX "CrmJob_schoolId_subscriberId_idx" ON "CrmJob"("schoolId", "subscriberId");

-- CreateIndex
CREATE UNIQUE INDEX "CrmJob_schoolId_uniqueKey_key" ON "CrmJob"("schoolId", "uniqueKey");

-- AddForeignKey
ALTER TABLE "CrmSettings" ADD CONSTRAINT "CrmSettings_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmSiteKey" ADD CONSTRAINT "CrmSiteKey_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmSiteKey" ADD CONSTRAINT "CrmSiteKey_schoolId_createdByMembershipId_fkey" FOREIGN KEY ("schoolId", "createdByMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmContact" ADD CONSTRAINT "CrmContact_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmContact" ADD CONSTRAINT "CrmContact_schoolId_ownerMembershipId_fkey" FOREIGN KEY ("schoolId", "ownerMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmLead" ADD CONSTRAINT "CrmLead_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmLead" ADD CONSTRAINT "CrmLead_schoolId_contactId_fkey" FOREIGN KEY ("schoolId", "contactId") REFERENCES "CrmContact"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmLead" ADD CONSTRAINT "CrmLead_schoolId_ownerMembershipId_fkey" FOREIGN KEY ("schoolId", "ownerMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmLead" ADD CONSTRAINT "CrmLead_schoolId_createdByMembershipId_fkey" FOREIGN KEY ("schoolId", "createdByMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmActivity" ADD CONSTRAINT "CrmActivity_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmActivity" ADD CONSTRAINT "CrmActivity_schoolId_contactId_fkey" FOREIGN KEY ("schoolId", "contactId") REFERENCES "CrmContact"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmActivity" ADD CONSTRAINT "CrmActivity_schoolId_leadId_fkey" FOREIGN KEY ("schoolId", "leadId") REFERENCES "CrmLead"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmActivity" ADD CONSTRAINT "CrmActivity_schoolId_authorMembershipId_fkey" FOREIGN KEY ("schoolId", "authorMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmConsent" ADD CONSTRAINT "CrmConsent_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmConsent" ADD CONSTRAINT "CrmConsent_schoolId_contactId_fkey" FOREIGN KEY ("schoolId", "contactId") REFERENCES "CrmContact"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmSubscriber" ADD CONSTRAINT "CrmSubscriber_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmSubscriber" ADD CONSTRAINT "CrmSubscriber_schoolId_contactId_fkey" FOREIGN KEY ("schoolId", "contactId") REFERENCES "CrmContact"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmJob" ADD CONSTRAINT "CrmJob_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CrmJob" ADD CONSTRAINT "CrmJob_schoolId_subscriberId_fkey" FOREIGN KEY ("schoolId", "subscriberId") REFERENCES "CrmSubscriber"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Allowed values.
ALTER TABLE "CrmSettings" ADD CONSTRAINT "CrmSettings_stage_check"
  CHECK ("releaseStage" IN ('soft-launch', 'revealed', 'registration-open'));
ALTER TABLE "CrmContact" ADD CONSTRAINT "CrmContact_values_check"
  CHECK ("preferredChannel" IN ('email', 'phone', 'whatsapp')
    AND ("email" IS NULL OR "email" = lower(btrim("email")))
    AND ("phone" IS NULL OR "phone" ~ '^[0-9]{6,15}$'));
ALTER TABLE "CrmLead" ADD CONSTRAINT "CrmLead_values_check"
  CHECK ("intent" IN ('visit', 'callback', 'question', 'phone', 'walk-in', 'other')
    AND "source" IN ('website', 'phone', 'walk-in', 'referral', 'social', 'event', 'other')
    AND "stage" IN ('New', 'Assigned', 'Contacted', 'Qualified', 'Visit requested',
                    'Visit confirmed', 'Attended', 'Registration started', 'Paid',
                    'School decision', 'Closed', 'Waitlisted'));
ALTER TABLE "CrmSubscriber" ADD CONSTRAINT "CrmSubscriber_values_check"
  CHECK ("status" IN ('pending', 'confirmed', 'unsubscribed', 'bounced')
    AND "email" = lower(btrim("email")) AND "confirmSends" >= 0 AND "series" >= 0);
ALTER TABLE "CrmJob" ADD CONSTRAINT "CrmJob_values_check"
  CHECK ("status" IN ('queued', 'sending', 'sent', 'failed', 'cancelled', 'unknown')
    AND "attempts" >= 0);
ALTER TABLE "CrmConsent" ADD CONSTRAINT "CrmConsent_values_check"
  CHECK ("purpose" IN ('newsletter') AND "channel" IN ('email')
    AND "withdrawnVia" IN ('', 'link', 'one-click', 'staff', 'bounce'));

-- The timeline is added to, never edited. Rows may be deleted only when a
-- contact's data is erased.
CREATE OR REPLACE FUNCTION acadmaxis_crm_activity_append_only() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'CrmActivity is append-only';
END $$;
CREATE TRIGGER append_only_crmactivity BEFORE UPDATE ON "CrmActivity"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_crm_activity_append_only();

-- CRM permissions. School Admins get them; anyone else through a custom role.
INSERT INTO "Permission" ("code", "description", "updatedAt") VALUES
  ('crm.read', 'View website enquiries, leads and newsletter subscribers', CURRENT_TIMESTAMP),
  ('crm.manage', 'Add, assign and follow up leads; manage subscribers', CURRENT_TIMESTAMP),
  ('crm.settings', 'Change website settings and create or revoke site keys', CURRENT_TIMESTAMP)
  ON CONFLICT ("code") DO NOTHING;
INSERT INTO "RolePermission" ("schoolId", "roleId", "permissionId", "updatedAt")
  SELECT r."schoolId", r."id", p."id", CURRENT_TIMESTAMP
  FROM "Role" r JOIN "Permission" p ON p."code" IN ('crm.read', 'crm.manage', 'crm.settings')
  WHERE r."code" = 'school-admin'
  ON CONFLICT ("schoolId", "roleId", "permissionId") DO NOTHING;
