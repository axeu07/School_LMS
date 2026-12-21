"use client";

import type { AcademicSchool, AttendanceStatus } from "./academic-model";
import type { LeaveSchool } from "./leave-model";
import {
  api,
  ApiError,
  onProfileChange,
  profileEpoch,
  StaleResponseError,
} from "./api-client";
import { onRefreshViews, QueuedChange } from "./offline-outbox";
import {
  replaceServerAcademics,
  serverRecords,
  syncErrorEvent,
} from "./server-academics";

/**
 * A client school's leave requests and notices live on the server. The
 * leave pages keep using the LMS model functions (same rules, same
 * messages); each change is sent as the records it touched, and the server
 * runs the same command again for the signed-in profile with the school's
 * clock. What each profile sees differs, so a profile switch drops them.
 */
type Listener = () => void;
const listeners = new Set<Listener>();
let current: { slug: string; epoch: number; doc: LeaveSchool } | null = null;
let loading: string | null = null;

onProfileChange(() => {
  current = null;
  loading = null;
  emit();
});

const isCurrent = (slug: string, epoch: number) =>
  current?.slug === slug && current.epoch === epoch && epoch === profileEpoch();

function emit() {
  listeners.forEach((listener) => listener());
}

const announce = (error: unknown, fallback: string) =>
  window.dispatchEvent(
    new CustomEvent(syncErrorEvent, {
      detail: error instanceof ApiError ? error.message : fallback,
    }),
  );

export function subscribeServerLeave(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The loaded records, or undefined until loaded (loading starts here). */
export function serverLeave(slug: string) {
  if (current && isCurrent(slug, current.epoch)) return current.doc;
  void loadServerLeave(slug);
  return undefined;
}

export async function loadServerLeave(slug: string, force = false) {
  const epoch = profileEpoch();
  const key = slug + "#" + epoch;
  if (loading === key && !force) return;
  loading = key;
  try {
    const doc = await api<LeaveSchool>("/school/leave");
    if (epoch === profileEpoch()) current = { slug, epoch, doc };
  } catch (error) {
    if (error instanceof StaleResponseError || epoch !== profileEpoch()) return;
    // Leave management switched off: an empty, working slot.
    current = { slug, epoch, doc: { requests: [], notifications: [] } };
    if (!(error instanceof ApiError && error.status === 403))
      announce(error, "Leave records couldn't load.");
  } finally {
    if (loading === key) loading = null;
    emit();
  }
}

// Back online, or changes were sent: load the school's version again.
onRefreshViews(() => {
  if (current && isCurrent(current.slug, current.epoch))
    void loadServerLeave(current.slug, true);
});

type Change = { table: "requests" | "notifications"; record: object };

function changesBetween(before: LeaveSchool, after: LeaveSchool) {
  const changes: Change[] = [];
  for (const table of ["requests", "notifications"] as const)
    for (const row of after[table] as { id: string }[]) {
      const old = (before[table] as { id: string }[]).find(
        (item) => item.id === row.id,
      );
      if (!old || JSON.stringify(old) !== JSON.stringify(row))
        changes.push({ table, record: row });
    }
  return changes;
}

/**
 * Shows the change straight away, then saves it. If the server refuses it,
 * the records go back to how they were and the reason is announced.
 */
export function saveServerLeave(slug: string, next: LeaveSchool) {
  const epoch = profileEpoch();
  if (!current || !isCurrent(slug, epoch)) return;
  const before = current.doc;
  const changes = changesBetween(before, next);
  if (!changes.length) return;
  current = { slug, epoch, doc: next };
  emit();
  api<LeaveSchool>("/school/leave/changes", {
    method: "POST",
    body: { changes },
    offline: { before, view: { path: "/school/leave", next } },
  })
    .then((doc) => {
      if (isCurrent(slug, epoch)) current = { slug, epoch, doc };
    })
    .catch((error: unknown) => {
      // Kept on this device: the change stays on screen and is sent later.
      if (error instanceof QueuedChange) return;
      if (error instanceof StaleResponseError || epoch !== profileEpoch())
        return;
      if (isCurrent(slug, epoch)) current = { slug, epoch, doc: before };
      announce(error, "The change couldn't be saved.");
    })
    .finally(emit);
}

/**
 * Saves a section's attendance on the server (the teacher's marks for one
 * date), then reloads the parents' absence alerts it may have changed.
 */
export function saveServerAttendance(
  slug: string,
  section: string,
  date: string,
  marks: Record<string, AttendanceStatus>,
  /** The marks saved before, if any: tells if someone else changed them. */
  before: Record<string, AttendanceStatus> | undefined,
) {
  return api<AcademicSchool>("/school/attendance", {
    method: "POST",
    body: { section, date, marks },
    offline: {
      base: { marks: before ?? null },
      view: { path: "/school/academics", next: serverRecords(slug) },
    },
  })
    .then((doc) => {
      replaceServerAcademics(slug, doc);
      void loadServerLeave(slug, true);
    })
    .catch((error: unknown) => {
      if (error instanceof StaleResponseError || error instanceof QueuedChange)
        return;
      announce(error, "The attendance couldn't be saved.");
      throw error;
    });
}
