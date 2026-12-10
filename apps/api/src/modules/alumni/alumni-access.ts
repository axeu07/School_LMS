import type { SchoolDb } from "../../common/tenant/tenant-scope";
import { rule } from "./alumni-rules";

/**
 * Phase 4C: the Alumni profile (a MembershipRole of the built-in "alumni"
 * role) is open only when the person has an open exit, is a verified adult,
 * and neither they nor the school switched their access off, and their
 * profile isn't erased. Closing it ends that profile's sessions at once;
 * the person's other profiles (e.g. Parent) are never touched.
 */
export async function syncAlumniAccess(
  scoped: SchoolDb,
  schoolId: string,
  membershipId: string,
  options: { confirmFirst?: boolean } = {},
) {
  const [profile, open, role] = await Promise.all([
    scoped.alumniProfile.findUnique({
      where: { schoolId_membershipId: { schoolId, membershipId } },
      select: {
        adultVerifiedAt: true,
        accessDeactivatedAt: true,
        suspendedAt: true,
        erasedAt: true,
      },
    }),
    scoped.memberExit.count({ where: { membershipId, reversedAt: null } }),
    scoped.role.findUnique({
      where: { schoolId_code: { schoolId, code: "alumni" } },
      select: { id: true },
    }),
  ]);
  rule(role, "This school is missing its Alumni role.");
  const shouldOpen =
    !!profile &&
    open > 0 &&
    !!profile.adultVerifiedAt &&
    !profile.accessDeactivatedAt &&
    !profile.suspendedAt &&
    !profile.erasedAt;
  const key = { schoolId, membershipId, roleId: role.id };
  const current = await scoped.membershipRole.findUnique({
    where: { schoolId_membershipId_roleId: key },
    select: { id: true, isActive: true },
  });
  if (!current) {
    if (!profile || !open) return { open: false, opened: false };
    await scoped.membershipRole.create({
      data: {
        ...key,
        isActive: shouldOpen,
        // An existing account from elsewhere opens this profile only once
        // its owner accepts it (as any link to an existing account).
        ...(options.confirmFirst ? { confirmationRequestedAt: new Date() } : {}),
      },
    });
    return { open: shouldOpen, opened: shouldOpen };
  }
  if (current.isActive !== shouldOpen) {
    await scoped.membershipRole.update({
      where: { schoolId_membershipId_roleId: key },
      data: { isActive: shouldOpen },
    });
    if (!shouldOpen)
      await scoped.authSession.updateMany({
        where: { membershipRoleId: current.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
  }
  return { open: shouldOpen, opened: shouldOpen && !current.isActive };
}

/** Ends the sessions of the given profiles only (an exit, a suspension). */
export const endProfileSessions = (scoped: SchoolDb, profileIds: string[]) =>
  profileIds.length
    ? scoped.authSession.updateMany({
        where: { membershipRoleId: { in: profileIds }, revokedAt: null },
        data: { revokedAt: new Date() },
      })
    : Promise.resolve({ count: 0 });

/**
 * One bell notification (kind "alumni"), at most once per event and
 * recipient. A null recipient is the School Admin's shared inbox.
 */
export async function notify(
  scoped: SchoolDb,
  schoolId: string,
  input: {
    recipient: string | null;
    role: "alumni" | "school-admin" | "parent";
    event: string;
    title: string;
    body: string;
    href: string;
    context: string;
  },
) {
  const dedupeKey = "alumni:" + input.event;
  const id = dedupeKey + ":" + (input.recipient ?? "office");
  await scoped.inAppNotification.upsert({
    where: { schoolId_id: { schoolId, id } },
    create: {
      schoolId,
      id,
      recipientMembershipId: input.recipient,
      recipientRole: input.role,
      kind: "alumni",
      title: input.title.slice(0, 200),
      body: input.body.slice(0, 1000),
      href: input.href,
      contextId: input.context,
      dedupeKey,
      created: new Date(),
      count: 1,
    },
    update: {},
  });
}

/**
 * Erases an alumnus's self-reported profile: text, links, photo and
 * replies. The exit history (school record) stays. Used by the alumnus,
 * a guardian for a minor, and the student erasure (privacy deletion).
 */
export async function eraseAlumniProfile(
  scoped: SchoolDb,
  schoolId: string,
  membershipId: string,
) {
  const profile = await scoped.alumniProfile.findUnique({
    where: { schoolId_membershipId: { schoolId, membershipId } },
    select: { id: true },
  });
  if (!profile) return false;
  await scoped.alumniPhoto.deleteMany({ where: { profileId: profile.id } });
  await scoped.alumniPostResponse.deleteMany({
    where: { profileId: profile.id },
  });
  await scoped.alumniOpportunityResponse.deleteMany({
    where: { profileId: profile.id },
  });
  await scoped.alumniProfile.update({
    where: { schoolId_membershipId: { schoolId, membershipId } },
    data: {
      bio: "",
      contactEmail: "",
      contactEmailVerified: null,
      contactPhone: "",
      contactPhoneVerified: null,
      city: "",
      state: "",
      country: "",
      employmentStatus: "",
      company: "",
      designation: "",
      industry: "",
      education: [],
      career: [],
      achievements: [],
      linkedin: "",
      portfolio: "",
      website: "",
      offersMentoring: false,
      offersGuestLectures: false,
      offersInternships: false,
      offersJobs: false,
      offersSchoolSupport: false,
      visibility: "school",
      schoolMayContact: false,
      consentAt: null,
      erasedAt: new Date(),
      profileUpdatedAt: null,
    },
  });
  await scoped.inAppNotification.updateMany({
    where: { kind: "alumni", contextId: profile.id },
    data: { title: "Notification", body: "[Erased]" },
  });
  await syncAlumniAccess(scoped, schoolId, membershipId);
  return true;
}
