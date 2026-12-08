"use client";

import {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, LifeBuoy } from "lucide-react";
import { useAcademicState } from "@/services/academic-store";
import * as remote from "@/services/api-client";
import type { ProfileOption } from "@/services/api-client";
import { toSchoolBranding } from "@/services/api-session";
import { setClientBranding } from "@/services/branding-store";
import { getClientSchool, setClientSchool } from "@/services/local-store";
import {
  clearServerAcademics,
  loadServerAcademics,
  serverRecords,
  subscribeServerAcademics,
  syncErrorEvent,
} from "@/services/server-academics";
import type { Session } from "@/services/auth-model";
import { useAuthState } from "@/services/auth-store";
import type { DemoRole } from "@/types/demo";
import { errorText, enterWorkspace } from "../auth/api-entry";
import { useNow } from "@/services/learning-store";

/** The API session for this workspace's role, if any. */
export function useApiSession(role: DemoRole) {
  const { session } = useAuthState();
  return session?.api && session.role === role ? session : null;
}

const noSubscription = () => () => {};

/**
 * Opens a client school's workspace: binds the school (so browser stores
 * keep nothing for it), loads its branding and its records from the server,
 * and waits until they are ready. Demo schools and the browser demo pass
 * straight through.
 */
export function ClientSchoolGate({
  role,
  children,
}: {
  role: DemoRole;
  children: ReactNode;
}) {
  const router = useRouter();
  const { session: signedIn } = useAuthState();
  const session = signedIn?.api && signedIn.role === role ? signedIn : null;
  const client = session?.api?.client ? session.school : null;
  // Records belong to the profile: a switch (even to another profile with
  // the same workspace) loads them again.
  const profile = session?.account ?? "";
  // Signed in to another workspace (e.g. just switched profile): open that
  // one instead of showing this workspace's demo.
  const elsewhere =
    remote.apiEnabled && signedIn?.api && !session ? signedIn.role : null;
  // The first render can't see the browser's saved session; with the API on,
  // wait for it so a client school never flashes the demo workspace.
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  const loaded = useSyncExternalStore(
    subscribeServerAcademics,
    () => !!client && getClientSchool() === client && !!serverRecords(client),
    () => false,
  );
  useEffect(() => {
    if (elsewhere) {
      router.replace("/demo/" + elsewhere);
      return;
    }
    if (!client) {
      setClientSchool(null);
      clearServerAcademics();
      return;
    }
    setClientSchool(client);
    remote
      .schoolBranding()
      .then((branding) => setClientBranding(toSchoolBranding(branding)))
      .catch(() => {});
    void loadServerAcademics(client);
  }, [client, profile, elsewhere, router]);
  if (elsewhere)
    return <main className="route-message">Opening your workspace…</main>;
  if ((remote.apiEnabled && !hydrated) || (client && !loaded))
    return <main className="route-message">Loading your school…</main>;
  return <>{children}</>;
}

/** Announces a change the server refused (the change is undone). */
export function SyncErrorNotice() {
  const [message, setMessage] = useState("");
  useEffect(() => {
    const show = (event: Event) =>
      setMessage(String((event as CustomEvent).detail ?? ""));
    window.addEventListener(syncErrorEvent, show);
    return () => window.removeEventListener(syncErrorEvent, show);
  }, []);
  if (!message) return null;
  return (
    <div className="support-banner sync-error" role="alert">
      <span>Not saved: {message}</span>
      <button
        type="button"
        className="button button-outline"
        onClick={() => setMessage("")}
      >
        Dismiss
      </button>
    </div>
  );
}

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

/**
 * Lets someone with several profiles (roles in a school, other schools, or
 * the platform console) move between them without signing in again.
 */
const profilesChanged = "lessonbox-profiles-changed";

/**
 * Profiles other schools have linked to this account. They open only once
 * the owner accepts them here, signed in with their own credentials.
 */
export function ProfileInvitations({ session }: { session: Session }) {
  const [invitations, setInvitations] = useState<remote.Invitation[]>([]);
  const [error, setError] = useState("");
  const account = session.account;
  const support = !!session.api?.support;
  useEffect(() => {
    if (support) return;
    let live = true;
    remote
      .listInvitations()
      .then((rows) => live && setInvitations(rows))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [account, support]);
  if (!session.api || support || !invitations.length) return null;

  async function accept(id: string) {
    setError("");
    try {
      await remote.acceptInvitation(id);
      setInvitations((rows) => rows.filter((row) => row.id !== id));
      window.dispatchEvent(new Event(profilesChanged));
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  return (
    <div className="school-switcher">
      <p className="popover-title">Invitations</p>
      {invitations.map((item) => (
        <button key={item.id} type="button" onClick={() => void accept(item.id)}>
          Accept: {item.school}
          <small>
            {" · "}
            {item.roleName}
          </small>
        </button>
      ))}
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}

export function ProfileSwitcher({ session }: { session: Session }) {
  const router = useRouter();
  const academic = useAcademicState();
  const [listed, setListed] = useState<{
    account: string;
    options: ProfileOption[];
  }>({ account: "", options: [] });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const account = session.account;
  const support = !!session.api?.support;
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((value) => value + 1);
    window.addEventListener(profilesChanged, bump);
    return () => window.removeEventListener(profilesChanged, bump);
  }, []);

  useEffect(() => {
    if (support) return;
    let live = true;
    remote
      .listMyProfiles()
      .then((result) => {
        if (live) setListed({ account, options: result.options });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [account, support, version]);

  const current = session.api?.profileId ?? null;
  const others = (listed.account === account ? listed.options : []).filter(
    (option) =>
      option.profile
        ? option.profile !== current
        : session.school !== "platform",
  );
  if (!session.api || !others.length) return null;

  async function go(option: ProfileOption) {
    setError("");
    setBusy(true);
    try {
      const profile = await remote.switchProfile(option);
      enterWorkspace(router, academic, profile, session.method);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="school-switcher">
      <p className="popover-title">
        <ArrowLeftRight size={14} aria-hidden="true" /> Switch to
      </p>
      {others.map((option) => (
        <button
          key={option.profile ?? "platform"}
          type="button"
          disabled={busy}
          onClick={() => go(option)}
        >
          {option.school?.displayName ?? "LessonBox Platform"}
          <small>
            {" · "}
            {option.roleName}
          </small>
        </button>
      ))}
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}
