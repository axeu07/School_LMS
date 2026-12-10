"use client";

import type { PrivacySchool } from "./privacy-model";
import {
  api,
  ApiError,
  onProfileChange,
  profileEpoch,
  StaleResponseError,
} from "./api-client";
import {
  loadServerAcademics,
  syncErrorEvent,
} from "./server-academics";

/**
 * A client school's consent and data requests live on the server. The
 * privacy pages keep using the LMS model functions (same rules, same
 * messages); each change is sent as the records it touched, and the server
 * runs the same command again with its own date and the signed-in person.
 * What a parent sees (their children) differs from an administrator's
 * view, so a profile switch drops the records at once.
 */
type Listener = () => void;
const listeners = new Set<Listener>();
let current: { slug: string; epoch: number; doc: PrivacySchool } | null = null;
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

export function subscribeServerPrivacy(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The loaded records, or undefined until loaded (loading starts here). */
export function serverPrivacy(slug: string) {
  if (current && isCurrent(slug, current.epoch)) return current.doc;
  void loadServerPrivacy(slug);
  return undefined;
}

async function loadServerPrivacy(slug: string) {
  const epoch = profileEpoch();
  const key = slug + "#" + epoch;
  if (loading === key) return;
  loading = key;
  try {
    const doc = await api<PrivacySchool>("/school/privacy");
    if (epoch === profileEpoch()) current = { slug, epoch, doc };
  } catch (error) {
    if (error instanceof StaleResponseError || epoch !== profileEpoch()) return;
    current = { slug, epoch, doc: { consents: [], requests: [] } };
    window.dispatchEvent(
      new CustomEvent(syncErrorEvent, {
        detail:
          error instanceof ApiError
            ? error.message
            : "Consent and privacy records couldn't load.",
      }),
    );
  } finally {
    if (loading === key) loading = null;
    emit();
  }
}

type Change = { table: "consents" | "requests"; record: object };

function changesBetween(before: PrivacySchool, after: PrivacySchool) {
  const changes: Change[] = [];
  for (const table of ["consents", "requests"] as const)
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
 * the records go back to how they were and the reason is announced. A
 * completed deletion erases the student on the server, so the academic
 * records are reloaded afterwards.
 */
export function saveServerPrivacy(slug: string, next: PrivacySchool) {
  const epoch = profileEpoch();
  if (!current || !isCurrent(slug, epoch)) return;
  const before = current.doc;
  const changes = changesBetween(before, next);
  if (!changes.length) return;
  const erases = next.requests.some(
    (item) =>
      item.kind === "Deletion" &&
      item.status === "Completed" &&
      before.requests.some(
        (old) => old.id === item.id && old.status === "Pending",
      ),
  );
  current = { slug, epoch, doc: next };
  emit();
  api<PrivacySchool>("/school/privacy/changes", {
    method: "POST",
    body: { changes },
  })
    .then((doc) => {
      if (isCurrent(slug, epoch)) current = { slug, epoch, doc };
      if (erases) void loadServerAcademics(slug);
    })
    .catch((error: unknown) => {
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
