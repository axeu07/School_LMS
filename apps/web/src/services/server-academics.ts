"use client";

import type { AcademicSchool } from "./academic-model";
import { academicTables } from "./academic-model";
import { getAuthSnapshot } from "./auth-store";
import { onRefreshViews, QueuedChange } from "./offline-outbox";
import {
  api,
  ApiError,
  onProfileChange,
  profileEpoch,
  StaleResponseError,
} from "./api-client";

/**
 * A client school's academic records live on the server. The workspace
 * still uses the LMS model functions (same rules, same messages); this
 * module loads the records and sends each change to the API, which applies
 * the same rules again and stores them.
 *
 * The records belong to the active profile (what a Teacher sees differs
 * from what the same person sees as a Parent): switching profile drops
 * them at once, and a response for an earlier profile is never applied.
 */

type Listener = () => void;
const listeners = new Set<Listener>();
let current: { slug: string; epoch: number; doc: AcademicSchool } | null = null;
let loading: string | null = null;

onProfileChange(() => {
  current = null;
  loading = null;
  emit();
});

const isCurrent = (slug: string, epoch: number) =>
  current?.slug === slug && current.epoch === epoch && epoch === profileEpoch();

export const syncErrorEvent = "school-lms-sync-error";

const empty = (): AcademicSchool =>
  ({
    ...Object.fromEntries(academicTables.map((table) => [table, []])),
    assignments: [],
    submissions: [],
    attendance: [],
  }) as unknown as AcademicSchool;

function emit() {
  listeners.forEach((listener) => listener());
}

export function subscribeServerAcademics(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The loaded records for a client school, or undefined until loaded. */
export function serverRecords(slug: string) {
  return current && isCurrent(slug, current.epoch) ? current.doc : undefined;
}

export async function loadServerAcademics(slug: string, force = false) {
  const epoch = profileEpoch();
  const key = slug + "#" + epoch;
  if (loading === key && !force) return;
  // Phase 4C: an Alumni profile reads no current school records, only its
  // portal, and a vendor only its orders and chat (the API refuses
  // /school/academics to both).
  if (["alumni", "vendor"].includes(getAuthSnapshot().session?.role ?? "")) {
    current = { slug, epoch, doc: empty() };
    emit();
    return;
  }
  loading = key;
  try {
    const doc = await api<AcademicSchool>("/school/academics");
    if (epoch === profileEpoch()) current = { slug, epoch, doc };
  } catch (error) {
    // Records requested for a profile that is no longer active are dropped.
    if (error instanceof StaleResponseError || epoch !== profileEpoch()) return;
    current = { slug, epoch, doc: empty() };
    window.dispatchEvent(
      new CustomEvent(syncErrorEvent, {
        detail:
          error instanceof ApiError
            ? error.message
            : "The school's records couldn't load.",
      }),
    );
  } finally {
    if (loading === key) loading = null;
    emit();
  }
}

// Back online, or changes were sent: load the school's version again.
onRefreshViews(() => {
  if (current && isCurrent(current.slug, current.epoch))
    void loadServerAcademics(current.slug, true);
});

/** Replaces the loaded records, e.g. with the server's reply to a save. */
export function replaceServerAcademics(slug: string, doc: AcademicSchool) {
  const epoch = profileEpoch();
  if (current?.slug !== slug && current) return;
  current = { slug, epoch, doc };
  emit();
}

export function clearServerAcademics() {
  current = null;
  emit();
}

/**
 * A bulk import: the server checks every row again with the LMS rules and
 * saves them together, or refuses the import as a whole with the reason.
 * Imported people wait as pending activation until the school invites them.
 */
export async function importServerAcademics(slug: string, next: AcademicSchool) {
  const epoch = profileEpoch();
  if (!current || !isCurrent(slug, epoch))
    throw new Error("The school's records are still loading. Try again.");
  const changes = changesBetween(current.doc, next);
  if (!changes.length) throw new Error("No valid rows to import.");
  const doc = await api<AcademicSchool>("/school/academics/import", {
    method: "POST",
    body: { changes },
  });
  if (isCurrent(slug, epoch)) {
    current = { slug, epoch, doc };
    emit();
  }
}

type Change = {
  table: string;
  record?: Record<string, string>;
  remove?: string;
};

/** What changed between two versions of the records. */
function changesBetween(before: AcademicSchool, after: AcademicSchool) {
  const changes: Change[] = [];
  for (const table of academicTables) {
    const old = before[table] as unknown as Record<string, string>[];
    const next = after[table] as unknown as Record<string, string>[];
    for (const row of next) {
      const previous = old.find((item) => item.id === row.id);
      if (!previous || JSON.stringify(previous) !== JSON.stringify(row))
        changes.push({ table, record: row });
    }
    for (const row of old)
      if (!next.some((item) => item.id === row.id))
        changes.push({ table, remove: row.id });
  }
  return changes;
}

/**
 * Assignment work that changed: an assignment by its ID, a submission by
 * its assignment and student (one each). The server turns each back into
 * the LMS command (save, submit, grade, ask for a revision).
 */
function workBetween(before: AcademicSchool, after: AcademicSchool) {
  const changes: { table: "assignments" | "submissions"; record: object }[] =
    [];
  for (const row of after.assignments) {
    const previous = before.assignments.find((item) => item.id === row.id);
    if (!previous || JSON.stringify(previous) !== JSON.stringify(row))
      changes.push({ table: "assignments", record: row });
  }
  for (const row of after.submissions) {
    const previous = before.submissions.find(
      (item) => item.assignment === row.assignment && item.student === row.student,
    );
    if (!previous || JSON.stringify(previous) !== JSON.stringify(row))
      changes.push({ table: "submissions", record: row });
  }
  return changes;
}

/**
 * Shows the change straight away, then saves it. If the server refuses it,
 * the records go back to how they were and the reason is announced.
 */
export function saveServerAcademics(slug: string, next: AcademicSchool) {
  const epoch = profileEpoch();
  if (!current || !isCurrent(slug, epoch)) return;
  const before = current.doc;
  // Assignment work has its own endpoint; other records are academic.
  const work = workBetween(before, next);
  const changes = work.length ? work : changesBetween(before, next);
  if (!changes.length) return;
  current = { slug, epoch, doc: next };
  emit();
  api<AcademicSchool>(
    work.length ? "/school/assignments/changes" : "/school/academics/changes",
    {
      method: "POST",
      body: { changes },
      offline: { before, view: { path: "/school/academics", next } },
    },
  )
    .then((doc) => {
      if (isCurrent(slug, epoch)) current = { slug, epoch, doc };
    })
    .catch((error: unknown) => {
      // Kept on this device: the change stays on screen and is sent later.
      if (error instanceof QueuedChange) return;
      if (error instanceof StaleResponseError || epoch !== profileEpoch())
        return;
      if (isCurrent(slug, epoch)) current = { slug, epoch, doc: before };
      window.dispatchEvent(
        new CustomEvent(syncErrorEvent, {
          detail:
            error instanceof ApiError
              ? error.message
              : "The change couldn't be saved.",
        }),
      );
    })
    .finally(emit);
}
