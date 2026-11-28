"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, LifeBuoy, LogOut } from "lucide-react";
import { roleProfiles } from "@/mocks/academics";
import { useAcademicState } from "@/services/academic-store";
import * as remote from "@/services/api-client";
import type { SchoolOption } from "@/services/api-client";
import { hasDemoWorkspace } from "@/services/api-session";
import type { Session } from "@/services/auth-model";
import { useAuthState } from "@/services/auth-store";
import type { DemoRole } from "@/types/demo";
import { errorText, enterWorkspace } from "../auth/api-entry";
import { EmptyState } from "./dashboard-widgets";
import { useNow } from "@/services/learning-store";
import { signOutTo } from "./session-guard";

/** The API session for this workspace's role, if any. */
export function useApiSession(role: DemoRole) {
  const { session } = useAuthState();
  return session?.api && session.role === role ? session : null;
}

/**
 * A school onboarded through the API has no browser demo records, and its
 * modules move to the server in Phase 3. Until then its workspace explains
 * that instead of showing another school's demo data.
 */
export function WorkspacePending({ session }: { session: Session }) {
  const router = useRouter();
  return (
    <main className="route-message">
      <EmptyState>
        You&apos;re signed in to {session.api?.schoolCode || "your school"} as{" "}
        {roleProfiles[session.role].label}. This school&apos;s workspace opens
        once its records are set up on the server.
      </EmptyState>
      <div className="card-actions">
        <SchoolSwitcher session={session} />
        <button
          type="button"
          className="button button-outline"
          onClick={() => signOutTo(router, session, "signedOut")}
        >
          <LogOut size={16} aria-hidden="true" />
          Sign out
        </button>
      </div>
    </main>
  );
}

export const needsServerWorkspace = (session: Session | null) =>
  !!session?.api &&
  session.school !== "platform" &&
  !hasDemoWorkspace(session.school);

/** Shown while a Super Admin supports a school. Ends it on request or time. */
export function SupportBanner({ session }: { session: Session }) {
  const router = useRouter();
  const academic = useAcademicState();
  const now = useNow(15_000);
  const [error, setError] = useState("");
  const support = session.api?.support;
  const ended = !!support && !!now && new Date(support.endsAt) <= now;

  const end = useCallback(() => {
    remote
      .endSupport()
      .then((profile) => enterWorkspace(router, academic, profile, "password"))
      .catch((failure: unknown) => setError(errorText(failure)));
  }, [router, academic]);

  useEffect(() => {
    if (ended) end();
  }, [ended, end]);

  if (!support) return null;
  return (
    <div className="support-banner" role="status">
      <LifeBuoy size={16} aria-hidden="true" />
      <span>
        Support session as School Admin until{" "}
        {new Date(support.endsAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        })}
        . Every change is recorded in this school&apos;s audit log. Reason:{" "}
        {support.reason}
      </span>
      {error && <span className="form-error">{error}</span>}
      <button type="button" className="button button-outline" onClick={end}>
        End support session
      </button>
    </div>
  );
}

/** Lets someone with several schools (or the platform) move between them. */
export function SchoolSwitcher({ session }: { session: Session }) {
  const router = useRouter();
  const academic = useAcademicState();
  const [options, setOptions] = useState<SchoolOption[]>([]);
  const [error, setError] = useState("");
  const current = session.school;

  useEffect(() => {
    if (!session.api || session.api.support) return;
    let live = true;
    remote
      .listMySchools()
      .then((result) => live && setOptions(result.options))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [session.api]);

  const others = options.filter(
    (option) => (option.school?.slug ?? "platform") !== current,
  );
  if (!others.length) return null;

  async function go(choice: string) {
    setError("");
    try {
      const profile = await remote.switchSchool(choice);
      enterWorkspace(router, academic, profile, session.method);
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  return (
    <div className="school-switcher">
      <p className="popover-title">
        <ArrowLeftRight size={14} aria-hidden="true" /> Switch to
      </p>
      {others.map((option) => (
        <button
          key={option.school?.id ?? "platform"}
          type="button"
          onClick={() => go(option.school?.id ?? "platform")}
        >
          {option.school?.displayName ?? "ACADMAXIS Platform"}
          <small>
            {" · "}
            {option.roles.map((role) => roleProfiles[role].label).join(", ")}
          </small>
        </button>
      ))}
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}
