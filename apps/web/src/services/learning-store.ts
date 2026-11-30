"use client";

import { useSyncExternalStore } from "react";
import {
  decodeLearningState,
  learningSeed,
  type LearningSchool,
  type LearningState,
} from "./learning-model";
import { createLocalStore, getClientSchool } from "./local-store";
import {
  saveServerLearning,
  serverLearning,
  subscribeServerLearning,
} from "./server-learning";
import { getAcademicSnapshot } from "./academic-store";
import { diffLearning } from "./audit-model";
import { recordAudit } from "./audit-store";

const store = createLocalStore(
  "school-lms-learning",
  learningSeed,
  decodeLearningState,
  (before, after) =>
    recordAudit(
      diffLearning(before, after, (id) => getAcademicSnapshot().schools[id]),
    ),
  () => ({
    chapters: [],
    topics: [],
    materials: [],
    questions: [],
    tests: [],
    attempts: [],
    exams: [],
    marks: [],
  }),
);

/**
 * Demo schools: learning records in this browser. A signed-in client
 * school: its records from the server (services/server-learning.ts), never
 * stored here.
 */
let serverView:
  | { base: LearningState; doc: LearningSchool; slug: string; state: LearningState }
  | undefined;

function snapshot(): LearningState {
  const base = store.snapshot();
  const slug = getClientSchool();
  const doc = slug ? serverLearning(slug) : undefined;
  if (!slug || !doc) return base;
  if (
    serverView?.base !== base ||
    serverView.doc !== doc ||
    serverView.slug !== slug
  )
    serverView = {
      base,
      doc,
      slug,
      state: { ...base, schools: { ...base.schools, [slug]: doc } },
    };
  return serverView.state;
}

function subscribe(callback: () => void) {
  const local = store.subscribe(callback);
  const server = subscribeServerLearning(callback);
  return () => {
    local();
    server();
  };
}

export function useLearningState() {
  return useSyncExternalStore(subscribe, snapshot, store.serverSnapshot);
}

export function updateLearningState(
  update: (state: LearningState) => LearningState,
) {
  const slug = getClientSchool();
  if (slug && serverLearning(slug)) {
    // The LMS rules run here first (their messages show at once); the
    // server runs the same command again and records it.
    const next = update(snapshot());
    const school = (next.schools as Record<string, LearningSchool>)[slug];
    if (school) saveServerLearning(slug, school);
    return;
  }
  if (slug) return; // still loading: nothing is stored in this browser
  store.update(update);
}

/**
 * Only the questions whose answer key this profile holds. A client
 * school's server withholds keys (answer -1) from students and parents
 * while a test using the question is still open, so practice and topic
 * scores leave those questions out. Demo records always hold their keys.
 */
export function withKnownAnswers(learning: LearningSchool): LearningSchool {
  return learning.questions.every((item) => item.answer >= 0)
    ? learning
    : {
        ...learning,
        questions: learning.questions.filter((item) => item.answer >= 0),
      };
}

export function resetLearningState() {
  store.reset();
}

/* A shared clock, so time-based states (open, closed, countdowns) stay in sync. */
const clocks = new Map<
  number,
  { value: number; subscribe: (callback: () => void) => () => void }
>();

function clock(interval: number) {
  let entry = clocks.get(interval);
  if (!entry) {
    const listeners = new Set<() => void>();
    let timer: ReturnType<typeof setInterval> | undefined;
    const created = {
      value: Date.now(),
      subscribe(callback: () => void) {
        listeners.add(callback);
        if (listeners.size === 1) {
          created.value = Date.now();
          timer = setInterval(() => {
            created.value = Date.now();
            listeners.forEach((listener) => listener());
          }, interval);
        }
        return () => {
          listeners.delete(callback);
          if (!listeners.size) clearInterval(timer);
        };
      },
    };
    entry = created;
    clocks.set(interval, entry);
  }
  return entry;
}

/**
 * The current time, refreshed every `interval` ms. Undefined during server
 * rendering and hydration so time-based text never mismatches.
 */
export function useNow(interval = 15_000) {
  const entry = clock(interval);
  const value = useSyncExternalStore(
    entry.subscribe,
    () => entry.value,
    () => 0,
  );
  return value ? new Date(value) : undefined;
}
