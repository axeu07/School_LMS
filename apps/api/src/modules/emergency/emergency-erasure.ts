import type { SchoolDb } from "../../common/tenant/tenant-scope";

/**
 * A child's emergency records after an authorised deletion request: their
 * emergency contacts (third parties' details) are deleted. Broadcasts are
 * school notices addressed to guardians, not about the child, and stay.
 */
export async function eraseEmergencyRecords(
  scoped: SchoolDb,
  studentId: string,
) {
  await scoped.emergencyContact.deleteMany({
    where: { studentMembershipId: studentId },
  });
}
