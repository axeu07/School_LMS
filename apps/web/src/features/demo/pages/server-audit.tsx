"use client";

import { useEffect, useState } from "react";
import * as remote from "@/services/api-client";
import { errorText } from "../../auth/api-entry";
import { EmptyState } from "../dashboard-widgets";
import { SectionCard } from "../page-header";

type ServerEvent = {
  id: string;
  action: string;
  createdAt: string;
  ipAddress: string | null;
  detail: Record<string, unknown> | null;
  user: { id: string; displayName: string } | null;
};

const labels: Record<string, string> = {
  "auth.signed_in": "Signed in",
  "auth.signed_out": "Signed out",
  "auth.sign_in_failed": "Sign-in failed",
  "auth.account_locked": "Account locked",
  "auth.otp_sent": "Sign-in code sent",
  "auth.code_failed": "Wrong code entered",
  "auth.password_reset_requested": "Password reset requested",
  "auth.password_reset": "Password reset",
  "auth.password_changed": "Password changed",
  "auth.account_setup": "Account set up from invite",
  "auth.switched_school": "Switched school",
  "auth.reauth_failed": "Password re-check failed",
  "school.branding_updated": "Branding updated",
  "platform.school_created": "School onboarded",
  "platform.school_updated": "School settings changed",
  "platform.school_suspended": "School suspended",
  "platform.school_reactivated": "School reactivated",
  "platform.invite_sent": "Invite sent",
  "platform.support_started": "Support session started",
  "platform.support_ended": "Support session ended",
  "platform.admin_added": "Super Admin added",
  "platform.admin_removed": "Super Admin removed",
};

/** "data.SchoolMembership.update" → "Record changed: SchoolMembership". */
function describe(event: ServerEvent) {
  if (labels[event.action]) return labels[event.action];
  const data = /^data\.(\w+)\.(insert|update|delete)$/.exec(event.action);
  if (data)
    return (
      {
        insert: "Record added",
        update: "Record changed",
        delete: "Record removed",
      }[data[2] as "insert" | "update" | "delete"] +
      ": " +
      data[1]
    );
  return event.action;
}

function summary(detail: ServerEvent["detail"]) {
  if (!detail) return "";
  const parts: string[] = [];
  if (detail.supportSessionId) parts.push("during a support session");
  if (typeof detail.reason === "string") parts.push("reason: " + detail.reason);
  if (Array.isArray(detail.changed))
    parts.push("changed: " + detail.changed.join(", "));
  if (typeof detail.email === "string") parts.push(detail.email);
  if (typeof detail.method === "string")
    parts.push(detail.method.toLowerCase());
  return parts.join(" · ");
}

/**
 * The server's audit trail: sign-ins, administrative actions, support
 * sessions and database-level record changes. Shown to School Admins for
 * their school and to Super Admins for the whole platform.
 */
export function ServerAuditTrail() {
  const [events, setEvents] = useState<ServerEvent[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    remote
      .api<{ events: ServerEvent[] }>("/audit-events?limit=200")
      .then((result) => live && setEvents(result.events))
      .catch((failure: unknown) => live && setError(errorText(failure)));
    return () => {
      live = false;
    };
  }, []);

  return (
    <SectionCard
      title="Server audit trail"
      description="Recorded by the LessonBox server and can't be edited. The latest 200 events."
      className="page-section"
    >
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {!events ? (
        <EmptyState>{error ? "Couldn't load." : "Loading…"}</EmptyState>
      ) : events.length ? (
        <div className="table-wrap">
          <table className="pro-table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Event</th>
                <th scope="col">By</th>
                <th scope="col">Details</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id}>
                  <td className="nowrap">
                    {new Date(event.createdAt).toLocaleString()}
                  </td>
                  <th scope="row">{describe(event)}</th>
                  <td>{event.user?.displayName ?? "System"}</td>
                  <td>{summary(event.detail)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState>No events yet.</EmptyState>
      )}
    </SectionCard>
  );
}
