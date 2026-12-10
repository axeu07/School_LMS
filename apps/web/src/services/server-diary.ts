"use client";

import { useSyncExternalStore } from "react";
import { diaryExport, type Diary, type DiaryInput } from "./care/diary-model";
import { getClientSchool } from "./local-store";
import {
  api,
  ApiError,
  onProfileChange,
  profileEpoch,
  StaleResponseError,
} from "./api-client";

/**
 * A client school's daily diary lives on the server (modules/diary). The
 * page keeps the same rules (care/diary-model.ts) and the server applies
 * them again for the signed-in profile with the school's own day. Records
 * are never stored in the browser; a profile switch drops them.
 */
export type DiaryView = {
  today: string;
  timeZone: string;
  /** "HH:MM" in the school's time zone. */
  deadline: string;
  /** Staff: the day shown, and the earliest day they may write for. */
  date?: string;
  earliest?: string;
  diaries: Diary[];
  /** Staff: children marked absent that day (shown, not blocking). */
  absent: string[];
};

type Listener = () => void;
const listeners = new Set<Listener>();
const views = new Map<string, DiaryView>();
const failed = new Map<string, string>();
const loading = new Set<string>();

onProfileChange(() => {
  views.clear();
  failed.clear();
  loading.clear();
  emit();
});

function emit() {
  listeners.forEach((listener) => listener());
}

const keyOf = (date: string | undefined) => profileEpoch() + "|" + (date ?? "");
const messageOf = (error: unknown, fallback: string) =>
  error instanceof ApiError ? error.message : fallback;

async function load(date: string | undefined) {
  const key = keyOf(date);
  if (loading.has(key)) return;
  loading.add(key);
  const epoch = profileEpoch();
  try {
    const view = await api<DiaryView>(
      "/school/diary" + (date ? "?date=" + encodeURIComponent(date) : ""),
    );
    if (epoch === profileEpoch()) {
      views.set(key, view);
      failed.delete(key);
    }
  } catch (error) {
    if (error instanceof StaleResponseError || epoch !== profileEpoch()) return;
    failed.set(key, messageOf(error, "Diaries couldn't load."));
  } finally {
    loading.delete(key);
    emit();
  }
}

function subscribe(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The server's diaries for a staff day (or a parent's list, with no date).
 * Loading starts on first use; `error` explains a refusal.
 */
export function useServerDiary(enabled: boolean, date?: string) {
  const view = useSyncExternalStore(
    subscribe,
    () => {
      if (!enabled) return undefined;
      const key = keyOf(date);
      const found = views.get(key);
      if (!found && !failed.has(key)) void load(date);
      return found;
    },
    () => undefined,
  );
  const error = useSyncExternalStore(
    subscribe,
    () => (enabled ? failed.get(keyOf(date)) : undefined),
    () => undefined,
  );
  return { view, error };
}

/** Reloads every loaded day (after a change). */
function refresh() {
  const dates = [...views.keys(), ...failed.keys()]
    .filter((key) => key.startsWith(profileEpoch() + "|"))
    .map((key) => key.slice(key.indexOf("|") + 1) || undefined);
  for (const date of new Set(dates)) void load(date);
}

/** Runs a change; resolves with an error message, or null when it worked. */
async function change(run: () => Promise<unknown>, fallback: string) {
  const epoch = profileEpoch();
  try {
    await run();
    return null;
  } catch (error) {
    if (error instanceof StaleResponseError || epoch !== profileEpoch())
      return null;
    return messageOf(error, fallback);
  } finally {
    if (epoch === profileEpoch()) refresh();
  }
}

export function saveServerDiary(input: DiaryInput, send: boolean) {
  const body = {
    student: input.student,
    date: input.date,
    meals: input.meals,
    napStart: input.napStart,
    napEnd: input.napEnd,
    mood: input.mood,
    potty: input.potty,
    diaper: input.diaper,
    activities: input.activities,
    note: input.note,
    send,
  };
  return change(
    () => api("/school/diary", { method: "PUT", body }),
    "The diary couldn't be saved.",
  );
}

export function sendServerDrafts(ids: string[]) {
  return change(
    () => api("/school/diary/send", { method: "POST", body: { ids } }),
    "The diaries couldn't be sent.",
  );
}

export function deleteServerDraft(id: string) {
  return change(
    () => api("/school/diary/" + id, { method: "DELETE" }),
    "The draft couldn't be deleted.",
  );
}

export function markServerDiaryRead(id: string) {
  return change(
    () => api("/school/diary/" + id + "/read", { method: "POST" }),
    "The diary couldn't be marked as read.",
  );
}

export function replyToServerDiary(id: string, reply: string) {
  return change(
    () =>
      api("/school/diary/" + id + "/reply", {
        method: "POST",
        body: { reply },
      }),
    "The reply couldn't be sent.",
  );
}

export function saveServerDiaryDeadline(deadline: string) {
  return change(
    () => api("/school/diary/settings", { method: "PUT", body: { deadline } }),
    "The deadline couldn't be saved.",
  );
}

/** The diary section of a child's data export (privacy requests). */
export async function serverDiaryExport(student: string) {
  try {
    const data = await api<{ dailyDiary: unknown[] }>(
      "/school/diary/export/" + student,
    );
    return data.dailyDiary;
  } catch {
    // Diary switched off, or no diary access: the export leaves it out.
    return undefined;
  }
}

/**
 * The diary section of a child's export, for the privacy pages: from the
 * server for a client school, from the demo's diaries otherwise. The
 * school's copy (a legal request) includes drafts; a parent's copy only
 * sent diaries and their own reply.
 */
export async function diaryExportSection(
  demoDiaries: Diary[],
  student: string,
  audience: { school: true } | { guardian: string },
) {
  if (getClientSchool()) return serverDiaryExport(student);
  return diaryExport(demoDiaries, student, audience);
}
