"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  signOut,
  touchSession,
  type Session,
} from "@/services/auth-model";
import { updateAuthState, useAuthState } from "@/services/auth-store";
import { logAudit } from "@/services/audit-store";
import * as remote from "@/services/api-client";
import {
  endOffline,
  isUnreachable,
  offlineAllowed,
  unsentCount,
  watchConnection,
} from "@/services/offline-outbox";
import { refreshSessionModules } from "@/services/api-session";
import type { DemoRole, SchoolId } from "@/types/demo";

/** The signed-in session for this workspace, or null in demo mode. */
export function useWorkspaceSession(role: DemoRole, school: SchoolId) {
  const { session } = useAuthState();
  if (!session || session.role !== role) return null;
  const scope = role === "super-admin" ? "platform" : school;
  return session.school === scope ? session : null;
}

export function signOutTo(
  router: ReturnType<typeof useRouter>,
  session: Session,
  reason: "signedOut" | "expired",
) {
  const unsent = session.api && reason === "signedOut" ? unsentCount() : 0;
  if (
    unsent &&
    !window.confirm(
      (unsent === 1
        ? "1 change hasn't reached the school yet."
        : unsent + " changes haven't reached the school yet.") +
        " If you sign out now, " +
        (unsent === 1 ? "it" : "they") +
        " will be deleted. Sign out anyway?",
    )
  )
    return;
  // API sessions are audited by the server.
  // An expired one is already over there, and changes not sent yet stay for
  // when the same person signs in again.
  if (session.api) {
    if (reason === "signedOut") void remote.logout().catch(() => {});
    else void endOffline(false);
  } else
    logAudit(
      session.school,
      "Access",
      reason === "expired" ? "Session ended" : "Signed out",
      session.name,
      { role: session.role, name: session.name },
    );
  updateAuthState(signOut);
  router.replace("/login/" + session.school + "?" + reason + "=1");
}

/**
 * Keeps a signed-in session going: restores it after a reload and renews the
 * sign-in token while the user is active. There is no inactivity sign-out.
 */
export function SessionGuard({
  role,
  school,
}: {
  role: DemoRole;
  school: SchoolId;
}) {
  const session = useWorkspaceSession(role, school);
  const router = useRouter();
  const account = session?.account;
  const api = !!session?.api;

  // After a reload the access token is gone; the refresh cookie restores it.
  // If the server has ended the session (signed out, suspended), sign out.
  useEffect(() => {
    if (!api || !session || remote.hasAccessToken()) return;
    remote
      .refresh()
      .then(refreshSessionModules)
      .catch((error: unknown) => {
        // No internet isn't signed out: they carry on for up to a week.
        if (isUnreachable(error) && (offlineAllowed() || !session.api?.client))
          return;
        const status = (error as { status?: number }).status ?? 0;
        if (status >= 500 || status === 429) return;
        signOutTo(router, session, "expired");
      });
  }, [api, session, router]);

  useEffect(() => (api ? watchConnection() : undefined), [api]);

  useEffect(() => {
    if (!account) return;
    let last = 0;
    const activity = () => {
      const time = Date.now();
      if (time - last < 20_000) return;
      last = time;
      updateAuthState((state) => touchSession(state, new Date(time)));
      // Activity in the browser keeps the server session from going idle.
      if (api && remote.tokenAge() > 4 * 60_000)
        void remote
          .refresh()
          .then(refreshSessionModules)
          .catch(() => {});
    };
    const events = ["pointerdown", "keydown", "scroll", "touchstart"];
    events.forEach((name) =>
      window.addEventListener(name, activity, { passive: true }),
    );
    return () =>
      events.forEach((name) => window.removeEventListener(name, activity));
  }, [account, api]);

  return null;
}
