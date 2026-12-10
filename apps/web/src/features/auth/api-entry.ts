"use client";

import { useEffect, useState } from "react";
import type { useRouter } from "next/navigation";
import {
  ApiError,
  lookupSchool,
  type ApiProfile,
  type ChooseSchool,
} from "@/services/api-client";
import type { AcademicState } from "@/services/academic-model";
import {
  enterSession,
  hasDemoWorkspace,
  syncBranding,
  toSchoolBranding,
} from "@/services/api-session";
import type { SignInMethod } from "@/services/auth-model";
import type { SchoolBranding } from "@/services/branding-model";
import {
  childPreferenceKey,
  schoolPreferenceKey,
  setPreference,
} from "../demo/preferences";

/** An email sign-in waiting for the user to choose a school. */
let pendingChoice: ChooseSchool | null = null;
export const setPendingChoice = (choice: ChooseSchool | null) => {
  pendingChoice = choice;
};
/** Read without clearing: React may run state initialisers twice. */
export const peekPendingChoice = () => pendingChoice;

export function errorText(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : "Something went wrong. Please try again.";
}

/** Opens the workspace for an API sign-in. */
export function enterWorkspace(
  router: ReturnType<typeof useRouter>,
  academic: AcademicState,
  profile: ApiProfile,
  method: SignInMethod,
) {
  const session = enterSession(academic, profile, method);
  if (session.school !== "platform") {
    setPreference(schoolPreferenceKey, session.school);
    if (session.role === "parent")
      setPreference(childPreferenceKey(session.school), "");
  }
  router.push("/demo/" + session.role);
}

/**
 * A school's sign-in branding from the API. Demo schools show their browser
 * copy straight away and are refreshed from the API.
 */
export function useApiBranding(
  slug: string,
  local: SchoolBranding | undefined,
  enabled: boolean,
) {
  const [state, setState] = useState<{
    slug: string;
    branding?: SchoolBranding;
    missing?: boolean;
  }>({ slug });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    lookupSchool(slug)
      .then((found) => {
        if (!live) return;
        syncBranding(found);
        setState({ slug, branding: toSchoolBranding(found) });
      })
      .catch((error: unknown) => {
        if (live && error instanceof ApiError && error.status === 404)
          setState({ slug, missing: true });
      });
    return () => {
      live = false;
    };
  }, [slug, enabled]);
  const current = state.slug === slug ? state : { slug };
  return {
    branding: !enabled || hasDemoWorkspace(slug) ? local : current.branding,
    missing: enabled && (current.missing ?? false),
  };
}
