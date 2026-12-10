-- Product types: one platform sells the School LMS, the Preschool LMS and
-- custom LMS builds. A product sets a school's defaults (modules, who signs
-- in, which dashboard); the school's own choices are stored beside it.
-- Additive: existing schools become "school" with no stored choices, so
-- their modules, sign-in and dashboards are unchanged.
ALTER TABLE "School"
  ADD COLUMN "productType" VARCHAR(16) NOT NULL DEFAULT 'school',
  ADD COLUMN "experience" JSONB;

ALTER TABLE "School" ADD CONSTRAINT "School_productType_check"
  CHECK ("productType" IN ('school', 'preschool', 'custom'));
ALTER TABLE "School" ADD CONSTRAINT "School_experience_check"
  CHECK ("experience" IS NULL OR jsonb_typeof("experience") = 'object');

-- Fee reminders reach parents' notification bells (kind "fee").
ALTER TABLE "InAppNotification" DROP CONSTRAINT "InAppNotification_check";
ALTER TABLE "InAppNotification" ADD CONSTRAINT "InAppNotification_check"
  CHECK ("kind" IN ('event', 'approval', 'ptm', 'message', 'reminder', 'fee')
    AND ("recipientRole" = 'school-admin') = ("recipientMembershipId" IS NULL)
    AND "count" >= 1);
