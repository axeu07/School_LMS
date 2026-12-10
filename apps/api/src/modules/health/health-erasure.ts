import type { SchoolDb } from "../../common/tenant/tenant-scope";
import { eraseEmergencyRecords } from "../emergency/emergency-erasure";

/** As academics.service.ts: what remains of erased text. */
const ERASED_TEXT = "Removed after a deletion request.";

/**
 * A child's health records after an authorised deletion request (agreed
 * with the school, 4 Dec 2026):
 * - the health profile and its allergies, medicines and vaccinations are
 *   deleted;
 * - incident reports are kept as anonymised records (kind and date, so the
 *   school keeps a record that something happened): the child, the text,
 *   the time, the family's acknowledgement and note, and every correction
 *   are removed;
 * - notification text about them is replaced.
 * Retention periods follow the existing retention architecture; a
 * configurable retention schedule is a documented follow-up.
 */
export async function eraseHealthRecords(scoped: SchoolDb, studentId: string) {
  const profiles = await scoped.healthProfile.findMany({
    where: { studentMembershipId: studentId },
    select: { id: true },
  });
  const profileIds = profiles.map((item) => item.id);
  if (profileIds.length) {
    const where = { profileId: { in: profileIds } };
    await scoped.healthAllergy.deleteMany({ where });
    await scoped.healthMedicine.deleteMany({ where });
    await scoped.healthVaccination.deleteMany({ where });
    await scoped.healthProfile.deleteMany({
      where: { id: { in: profileIds } },
    });
  }
  const incidents = await scoped.healthIncident.findMany({
    where: { studentMembershipId: studentId },
    select: { id: true },
  });
  const incidentIds = incidents.map((item) => item.id);
  if (incidentIds.length) {
    await scoped.healthIncident.updateMany({
      where: { id: { in: incidentIds } },
      data: {
        studentMembershipId: null,
        time: "00:00",
        description: "",
        action: "",
        reportedByMembershipId: null,
        acknowledgedAt: null,
        acknowledgedByMembershipId: null,
        parentNote: null,
        anonymisedAt: new Date(),
      },
    });
    await scoped.healthIncidentCorrection.deleteMany({
      where: { incidentId: { in: incidentIds } },
    });
  }
  await scoped.inAppNotification.updateMany({
    where: {
      kind: "health",
      contextId: { in: [studentId, ...incidentIds] },
    },
    data: { body: ERASED_TEXT },
  });
}

/** 4B.3 and 4B.5: everything the care modules hold about an erased child. */
export async function eraseCareRecords(scoped: SchoolDb, studentId: string) {
  await eraseHealthRecords(scoped, studentId);
  await eraseEmergencyRecords(scoped, studentId);
}
