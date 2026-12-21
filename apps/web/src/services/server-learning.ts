"use client";

import {
  api,
  ApiError,
  onProfileChange,
  profileEpoch,
  StaleResponseError,
} from "./api-client";
import type { LearningSchool } from "./learning-model";
import { onRefreshViews, QueuedChange } from "./offline-outbox";
import { syncErrorEvent } from "./server-academics";

/**
 * A client school's course content, question bank, online tests, exams and
 * marks live on the server. The pages keep using the LMS model functions
 * (same rules, same messages); each change is sent as the records it
 * touched, and the server runs the same command again for the signed-in
 * profile with its own clock. Students and parents never receive answer
 * keys of tests still open, nor unpublished marks. A profile switch drops
 * the records.
 */
type Listener = () => void;
const listeners = new Set<Listener>();
let current: { slug: string; epoch: number; doc: LearningSchool } | null =
  null;
let loading: string | null = null;

export const emptyLearning = (): LearningSchool => ({
  chapters: [],
  topics: [],
  materials: [],
  questions: [],
  tests: [],
  attempts: [],
  exams: [],
  marks: [],
});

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

export function subscribeServerLearning(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The loaded records, or undefined until loaded (loading starts here). */
export function serverLearning(slug: string) {
  if (current && isCurrent(slug, current.epoch)) return current.doc;
  void loadServerLearning(slug);
  return undefined;
}

export async function loadServerLearning(slug: string, force = false) {
  const epoch = profileEpoch();
  const key = slug + "#" + epoch;
  if (loading === key && !force) return;
  loading = key;
  try {
    const doc = await api<LearningSchool>("/school/learning");
    if (epoch === profileEpoch()) current = { slug, epoch, doc };
  } catch (error) {
    if (error instanceof StaleResponseError || epoch !== profileEpoch()) return;
    current = { slug, epoch, doc: emptyLearning() };
    if (!(error instanceof ApiError && error.status === 403))
      announce(error, "Learning records couldn't load.");
  } finally {
    if (loading === key) loading = null;
    emit();
  }
}

// Back online, or changes were sent: load the school's version again.
onRefreshViews(() => {
  if (current && isCurrent(current.slug, current.epoch))
    void loadServerLearning(current.slug, true);
});

type Change = {
  table: keyof LearningSchool;
  record?: object;
  remove?: string;
};

/** Rows are matched by ID; attempts and marks by what identifies them. */
const keys: Record<keyof LearningSchool, (row: never) => string> = {
  chapters: (row: { id: string }) => row.id,
  topics: (row: { id: string }) => row.id,
  materials: (row: { id: string }) => row.id,
  questions: (row: { id: string }) => row.id,
  tests: (row: { id: string }) => row.id,
  exams: (row: { id: string }) => row.id,
  attempts: (row: { test: string; student: string }) =>
    row.test + "|" + row.student,
  marks: (row: { exam: string; student: string; subject: string }) =>
    row.exam + "|" + row.student + "|" + row.subject,
};
const removable = new Set(["chapters", "topics", "materials", "questions"]);

function changesBetween(before: LearningSchool, after: LearningSchool) {
  const changes: Change[] = [];
  for (const table of Object.keys(keys) as (keyof LearningSchool)[]) {
    const key = keys[table] as (row: unknown) => string;
    const old = new Map(
      (before[table] as unknown[]).map((row) => [key(row), row]),
    );
    const next = new Set<string>();
    for (const row of after[table] as unknown[]) {
      next.add(key(row));
      const previous = old.get(key(row));
      if (!previous || JSON.stringify(previous) !== JSON.stringify(row))
        changes.push({ table, record: row as object });
    }
    if (removable.has(table))
      for (const id of old.keys())
        if (!next.has(id)) changes.push({ table, remove: id });
  }
  return changes;
}

/**
 * Shows the change straight away, then saves it. If the server refuses it,
 * the records go back to how they were and the reason is announced.
 */
export function saveServerLearning(slug: string, next: LearningSchool) {
  const epoch = profileEpoch();
  if (!current || !isCurrent(slug, epoch)) return;
  const before = current.doc;
  const changes = changesBetween(before, next);
  if (!changes.length) return;
  current = { slug, epoch, doc: next };
  emit();
  api<LearningSchool>("/school/learning/changes", {
    method: "POST",
    body: { changes },
    offline: { before, view: { path: "/school/learning", next } },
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
