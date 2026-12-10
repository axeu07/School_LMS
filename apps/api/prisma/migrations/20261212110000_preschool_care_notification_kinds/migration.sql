-- Phase 4B.2 (approved by the school owner, 2026-12-04): the bell accepts
-- the notification kinds reserved for every preschool care module in
-- PARALLEL_CONTRACT.md section 3: diary (4B.2), health (4B.3), emergency
-- (4B.5), pickup (4B.4) and transport (4B.6), so no other care module
-- needs to change this constraint. Same check as 20261211090000_product_types
-- otherwise. A later migration that redefines it must keep these kinds.
ALTER TABLE "InAppNotification" DROP CONSTRAINT "InAppNotification_check";
ALTER TABLE "InAppNotification" ADD CONSTRAINT "InAppNotification_check"
  CHECK ("kind" IN ('event', 'approval', 'ptm', 'message', 'reminder', 'fee',
                    'diary', 'health', 'emergency', 'pickup', 'transport')
    AND ("recipientRole" = 'school-admin') = ("recipientMembershipId" IS NULL)
    AND "count" >= 1);
