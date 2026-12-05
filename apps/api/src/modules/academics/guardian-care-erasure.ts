import type { SchoolDb } from "../../common/tenant/tenant-scope";

/**
 * 4B.7 guardian erasure for the care modules. A completed deletion request
 * removes the child's links; a guardian left with no linked child in this
 * school (their Parent profile closes) has their own care records erased:
 * - daily diary read receipts and replies;
 * - urgent-alert acknowledgements (they drop out of the alert's recipient
 *   count);
 * - their transport alert choice;
 * - their name and note on health incident acknowledgements (the incident
 *   stays acknowledged, as the incident record itself is kept);
 * - their urgent-alert notifications.
 * Records about the child, and notifications about the child, follow each
 * module's own child erasure (deleted, or kept with their text erased). The
 * guardian's account is not erased here: it may be linked again, and the
 * platform has no guardian-account deletion flow yet.
 */
export async function eraseGuardianCareRecords(
  scoped: SchoolDb,
  guardianId: string,
) {
  await scoped.diaryReceipt.deleteMany({
    where: { guardianMembershipId: guardianId },
  });
  await scoped.emergencyBroadcastRecipient.deleteMany({
    where: { guardianMembershipId: guardianId },
  });
  await scoped.transportAlertPreference.deleteMany({
    where: { parentMembershipId: guardianId },
  });
  await scoped.healthIncident.updateMany({
    where: { acknowledgedByMembershipId: guardianId, anonymisedAt: null },
    data: { acknowledgedByMembershipId: null, parentNote: null },
  });
  await scoped.inAppNotification.deleteMany({
    where: { recipientMembershipId: guardianId, kind: "emergency" },
  });
}
