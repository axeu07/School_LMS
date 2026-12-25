"use client";

import { useState, type ReactNode } from "react";
import { useIsClientSchool } from "@/features/demo/school-modules";
import { useToast } from "@/features/demo/toast";
import { Empty, Note, type Tone } from "@/features/preschool/ui";
import { useAuthState } from "@/services/auth-store";

/* Shared by the CRM pages: sample or server records, saving, and labels. */

/** Client schools read the server; demo schools see read-only samples. */
export function useCrmSource<T>(
  useServer: (enabled: boolean) => { view: T | undefined; error?: string },
  sample: T,
) {
  const client = useIsClientSchool();
  const server = useServer(client);
  return {
    client,
    view: client ? server.view : sample,
    error: client ? server.error : undefined,
  };
}

/** Whether the signed-in profile holds a permission (true in the demo). */
export function useCan() {
  const { session } = useAuthState();
  return (code: string) =>
    !session?.api?.permissions || session.api.permissions.includes(code);
}

/** Runs a change and shows its outcome; resolves to false if it failed. */
export function useAct(client: boolean) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<unknown>, success: string) => {
    if (!client) {
      toast.show(
        "This is sample data. Sign in to a client school with the CRM switched on to save records.",
        "error",
      );
      return false;
    }
    setBusy(true);
    try {
      await work();
      if (success) toast.show(success);
      return true;
    } catch (failure) {
      toast.show((failure as Error).message, "error");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { toast, busy, act };
}

export function SampleNote({ client }: { client: boolean }) {
  if (client) return null;
  return (
    <Note>
      Sample data for the demo. Nothing here is saved. A client school&apos;s
      CRM records are kept on the server.
    </Note>
  );
}

export function Gate<T>({
  view,
  error,
  children,
}: {
  view: T | undefined;
  error?: string;
  children: (view: T) => ReactNode;
}) {
  if (error) return <Empty>{error}</Empty>;
  if (!view)
    return (
      <div className="pk-loading" aria-busy="true">
        <span />
        <span />
        <span />
      </div>
    );
  return <>{children(view)}</>;
}

/** "12 Dec, 4:05 pm" in the reader's own time. */
export const timeLabel = (stamp: string) =>
  stamp
    ? new Date(stamp).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";
export const dateLabel = (stamp: string) =>
  stamp
    ? new Date(stamp).toLocaleDateString("en-IN", { day: "numeric", month: "short" })
    : "—";

export const stageTone: Record<string, Tone> = {
  New: "info",
  Assigned: "info",
  Contacted: "accent",
  Qualified: "accent",
  "Visit requested": "warn",
  "Visit confirmed": "warn",
  Attended: "accent",
  "Registration started": "accent",
  Paid: "good",
  "School decision": "warn",
  Closed: "muted",
  Waitlisted: "muted",
};

export const intentLabel: Record<string, string> = {
  visit: "Visit",
  callback: "Call back",
  question: "Question",
  phone: "Phone call",
  "walk-in": "Walk-in",
  other: "Other",
};
export const sourceLabel: Record<string, string> = {
  website: "Website",
  phone: "Phone",
  "walk-in": "Walk-in",
  referral: "Referral",
  social: "Social media",
  event: "Event",
  other: "Other",
};
export const channelLabel: Record<string, string> = {
  email: "Email",
  phone: "Phone",
  whatsapp: "WhatsApp",
};
export const releaseLabel: Record<string, string> = {
  "soft-launch": "Soft launch",
  revealed: "Revealed",
  "registration-open": "Registration open",
};
export const subscriberStatus: Record<string, [string, Tone]> = {
  pending: ["Waiting for confirmation", "info"],
  confirmed: ["Subscribed", "good"],
  unsubscribed: ["Unsubscribed", "muted"],
  bounced: ["Bounced", "danger"],
};
export const jobStatus: Record<string, [string, Tone]> = {
  queued: ["Scheduled", "info"],
  sending: ["Sending", "info"],
  sent: ["Sent", "good"],
  failed: ["Failed", "danger"],
  cancelled: ["Cancelled", "muted"],
  unknown: ["Check needed", "warn"],
};
