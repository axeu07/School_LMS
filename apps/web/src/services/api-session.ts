"use client";

import { academicRecords } from "@/mocks/academics";
import { listDemoSchools } from "@/services/demo-service";
import type { SchoolId } from "@/types/demo";
import type { AcademicState } from "./academic-model";
import { onRefresh, type ApiBranding, type ApiProfile } from "./api-client";
import {
  accountsFor,
  findAccount,
  signOut,
  type AccountScope,
  type Session,
  type SignInMethod,
} from "./auth-model";
import { getAuthSnapshot, updateAuthState } from "./auth-store";
import { brandingSeed, type SchoolBranding } from "./branding-model";
import { setClientBranding, updateBrandingState } from "./branding-store";
import { getClientSchool } from "./local-store";
import { getAcademicSnapshot } from "./academic-store";

/**
 * Bridges an API sign-in to the workspace. Until each module's data moves
 * to the API (Phase 3), the workspace still reads the browser's demo
 * records, so the signed-in person is matched to their demo record by email
 * or student number. A school without demo records has no workspace yet.
 */

const demoSchoolIds = new Set<string>(listDemoSchools().map(({ id }) => id));
export const hasDemoWorkspace = (slug: string) => demoSchoolIds.has(slug);

/** The demo record id for this person, or their API user id. */
function personFor(academic: AcademicState, profile: ApiProfile) {
  const slug = profile.school?.slug;
  // Client schools: people are identified by their server record.
  if (profile.school && !profile.school.isDemo)
    return profile.membershipId ?? profile.user.id;
  if (!slug || !hasDemoWorkspace(slug)) return profile.user.id;
  if (profile.support)
    return (
      academicRecords.find((item) => item.schoolId === slug)?.admin.id ??
      profile.user.id
    );
  const account = findAccount(
    accountsFor(academic, slug as SchoolId),
    profile.user.email ?? profile.user.studentNumber ?? "",
  );
  return account && account.role === profile.role
    ? account.person
    : profile.user.id;
}

export function sessionFromProfile(
  academic: AcademicState,
  profile: ApiProfile,
  method: SignInMethod,
): Session {
  const now = new Date().toISOString();
  return {
    account: [
      profile.user.id,
      profile.school?.id ?? "platform",
      profile.profileId ?? profile.role,
    ].join(":"),
    school: (profile.school?.slug ?? "platform") as AccountScope,
    role: profile.role,
    person: personFor(academic, profile),
    name: profile.user.name,
    method,
    signedInAt: now,
    lastActive: now,
    api: {
      userId: profile.user.id,
      schoolCode: profile.school?.code ?? "",
      canUsePlatform: profile.canUsePlatform,
      isPlatformOwner: profile.isPlatformOwner,
      modules: profile.modules,
      product: profile.product ?? null,
      experience: profile.experience ?? null,
      client: !!profile.school && !profile.school.isDemo,
      membershipId: profile.membershipId,
      profileId: profile.profileId,
      roleName: profile.roleName,
      permissions: profile.permissions,
      customRole: !!profile.customRole,
      ...(profile.support ? { support: profile.support } : {}),
    },
  };
}

/** Stores the signed-in session for the workspace. */
export function enterSession(
  academic: AcademicState,
  profile: ApiProfile,
  method: SignInMethod,
) {
  const session = sessionFromProfile(academic, profile, method);
  updateAuthState((state) => ({ ...state, session }));
  return session;
}

/**
 * Applies a refreshed profile's modules and permissions, e.g. after the
 * Super Admin changes them. The server's profile wins: if the session moved
 * to another profile (say, in another tab), this browser follows it.
 */
export function refreshSessionModules(profile: ApiProfile) {
  updateAuthState((state) => {
    const session = state.session;
    if (!session?.api) return state;
    const moved =
      (profile.school?.slug ?? "platform") !== session.school ||
      profile.role !== session.role ||
      (profile.profileId ?? null) !== (session.api.profileId ?? null);
    if (moved)
      return {
        ...state,
        session: sessionFromProfile(
          getAcademicSnapshot(),
          profile,
          session.method,
        ),
      };
    const next = {
      modules: profile.modules,
      permissions: profile.permissions,
      // The Super Admin may also change the school's product or experience.
      product: profile.product ?? null,
      experience: profile.experience ?? null,
    };
    const now = {
      modules: session.api.modules,
      permissions: session.api.permissions,
      product: session.api.product ?? null,
      experience: session.api.experience ?? null,
    };
    if (JSON.stringify(now) === JSON.stringify(next)) return state;
    return {
      ...state,
      session: { ...session, api: { ...session.api, ...next } },
    };
  });
}

// Every refresh, whichever request triggered it (a page loading its records
// often refreshes first), brings the session up to date with the server.
onRefresh(refreshSessionModules);

export function clearSession() {
  if (getAuthSnapshot().session) updateAuthState(signOut);
}

export function toSchoolBranding(branding: ApiBranding): SchoolBranding {
  return {
    displayName: branding.displayName,
    tagline: branding.tagline,
    primary: branding.primary,
    logo: branding.logo,
    code: branding.code,
    subdomain: branding.subdomain,
    welcome: branding.welcome,
  };
}

/** Keeps the browser copy of a demo school's branding in step with the API. */
export function syncBranding(branding: ApiBranding) {
  const slug = branding.slug;
  if (!hasDemoWorkspace(slug)) {
    if (slug === getClientSchool())
      setClientBranding(toSchoolBranding(branding));
    return;
  }
  const next = toSchoolBranding(branding);
  updateBrandingState((state) =>
    JSON.stringify(state.schools[slug as SchoolId]) === JSON.stringify(next)
      ? state
      : { ...state, schools: { ...state.schools, [slug]: next } },
  );
}

export const fallbackBranding: SchoolBranding = {
  ...brandingSeed.schools.westfield,
  displayName: "Your school",
  tagline: "",
  welcome: "",
  logo: "",
};
