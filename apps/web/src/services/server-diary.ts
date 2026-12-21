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
import {
  isUnreachable,
  onRefreshViews,
  QueuedChange,
  readView,
  saveView,
} from "./offline-outbox";
import { deviceClock } from "./offline-rules";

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

const pathOf = (date?: string) =>
  "/school/diary" + (date ? "?date=" + encodeURIComponent(date) : "");

/**
 * Offline, today's page may never have been opened (it is a new day): staff
 * start from an empty one. If a colleague wrote a diary meanwhile, sending
 * this one asks which to keep (offline-rules.ts).
 */
async function blankToday(date: string | undefined) {
  const kept = await readView<DiaryView>("/school/diary");
  if (!kept?.date) return null;
  const { today } = deviceClock(new Date(), kept.timeZone);
  if ((date ?? today) !== today) return null;
  return { ...kept, today, date: today, diaries: [], absent: [] };
}

/** The page was saved on an earlier day: it isn't today's. */
const isOld = (view: DiaryView, date: string | undefined) =>
  !date && !!view.date && view.date !== view.today;

async function load(date: string | undefined) {
  const key = keyOf(date);
  if (loading.has(key)) return;
  loading.add(key);
  const epoch = profileEpoch();
  try {
    let view: DiaryView | null;
    try {
      view = await api<DiaryView>(pathOf(date));
      if (isOld(view, date)) view = (await blankToday(date)) ?? view;
    } catch (error) {
      view = isUnreachable(error) ? await blankToday(date) : null;
      if (!view) throw error;
    }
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

// Back online, or diaries were sent: load the school's version again.
onRefreshViews(refresh);

/** Shows a change made offline on every page that has the diary. */
async function showOffline(edit: (diaries: Diary[], date?: string) => Diary[]) {
  const saves: Promise<void>[] = [];
  for (const [key, view] of views) {
    if (!key.startsWith(profileEpoch() + "|")) continue;
    const next = { ...view, diaries: edit(view.diaries, view.date) };
    views.set(key, next);
    const date = key.slice(key.indexOf("|") + 1);
    saves.push(saveView(pathOf(date || undefined), next));
    // Today's page opens with and without its date.
    if (date && date === view.today)
      saves.push(saveView(pathOf(), next));
  }
  emit();
  await Promise.all(saves);
}

/**
 * Runs a change; resolves with an error message, or null when it worked or
 * was kept on this device for later (`offline` then shows it).
 */
async function change(
  run: () => Promise<unknown>,
  fallback: string,
  offline?: (diaries: Diary[], date?: string) => Diary[],
) {
  const epoch = profileEpoch();
  let waiting = false;
  try {
    await run();
    return null;
  } catch (error) {
    if (error instanceof QueuedChange) {
      waiting = true;
      if (offline) await showOffline(offline);
      return null;
    }
    if (error instanceof StaleResponseError || epoch !== profileEpoch())
      return null;
    return messageOf(error, fallback);
  } finally {
    if (epoch === profileEpoch() && !waiting) refresh();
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
  const before = [...views.values()]
    .flatMap((view) => view.diaries)
    .find((row) => row.student === input.student && row.date === input.date);
  return change(
    () =>
      api("/school/diary", {
        method: "PUT",
        body,
        offline: { base: { diary: before ?? null } },
      }),
    "The diary couldn't be saved.",
    (diaries, date) =>
      date && date !== input.date
        ? diaries
        : [
            ...diaries.filter(
              (row) =>
                row.student !== input.student || row.date !== input.date,
            ),
            {
              author: "You",
              ...before,
              ...input,
              id: before?.id ?? "offline-" + input.student,
              status:
                send || before?.status === "Sent"
                  ? ("Sent" as const)
                  : ("Draft" as const),
              sentVersion: before?.sentVersion ?? 0,
            } as Diary,
          ],
  );
}

export async function sendServerDrafts(all: string[]) {
  const made = [...views.values()].flatMap((view) => view.diaries);
  const ids: string[] = [];
  for (const id of new Set(all)) {
    // A draft made offline has no server ID yet: it is saved as sent.
    const draft = id.startsWith("offline-") && made.find((row) => row.id === id);
    if (!draft) ids.push(id);
    else {
      const failure = await saveServerDiary(draft, true);
      if (failure) return failure;
    }
  }
  if (!ids.length) return null;
  return change(
    () => api("/school/diary/send", { method: "POST", body: { ids } }),
    "The diaries couldn't be sent.",
    (diaries) =>
      diaries.map((row) =>
        ids.includes(row.id) ? { ...row, status: "Sent" as const } : row,
      ),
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
    (diaries) =>
      diaries.map((row) =>
        row.id === id
          ? { ...row, readAt: row.readAt ?? new Date().toISOString() }
          : row,
      ),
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
    (diaries) => diaries.map((row) => (row.id === id ? { ...row, reply } : row)),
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
