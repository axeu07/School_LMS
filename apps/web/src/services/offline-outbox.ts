"use client";

import { isConnected, onConnection, setConnected } from "./offline-connection";
import {
  addChange,
  checkPath,
  conflictsWith,
  type Change,
} from "./offline-rules";
import * as vault from "./offline-vault";

/**
 * Working without internet, for a client school's signed-in profile:
 * - the last records it loaded, to read offline ("views");
 * - the changes it made offline, waiting to be sent in order ("changes").
 * api-client.ts decides when to use them; this module stores and sends.
 * Everything belongs to one profile and is removed when it signs out.
 */

/** How long someone may keep working without the server confirming them. */
export const offlineDays = 7;
const day = 86_400_000;
const accessKey = "lessonbox-offline-access";
/** Refused by the server's own fault this often: the person is told. */
const maxTries = 5;

/** The change is safe on this device and will be sent later. */
export class QueuedChange extends Error {
  constructor() {
    super("Saved on this device. It will be sent when you're back online.");
  }
}
/** Fired on `window` whenever a change is kept for later. */
export const savedOfflineEvent = "lessonbox-saved-offline";

export type SendInit = {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  timeout?: number;
};
type Sender = (path: string, init: SendInit) => Promise<unknown>;
let sender: Sender | null = null;
let probe: (() => Promise<void>) | null = null;
export function connectOutbox(send: Sender, check: () => Promise<void>) {
  sender = send;
  probe = check;
}

/* ---------- Whose records ---------- */

let owner: string | null | undefined;
let changes: Change[] = [];

function readAccess(): { owner: string; seenAt: number } | null {
  try {
    const value = JSON.parse(localStorage.getItem(accessKey) ?? "null");
    return value && typeof value.owner === "string" ? value : null;
  } catch {
    return null;
  }
}

/** The signed-in profile; after a restart without internet, the last one. */
function me() {
  if (owner === undefined && typeof window !== "undefined") {
    owner = readAccess()?.owner ?? null;
    if (owner) void reload().then(sync);
  }
  return owner ?? null;
}

/** The server confirmed this profile (null: one that never works offline). */
export function confirmOwner(next: string | null) {
  const same = next === owner;
  owner = next;
  try {
    if (next)
      localStorage.setItem(
        accessKey,
        JSON.stringify({ owner: next, seenAt: Date.now() }),
      );
    else localStorage.removeItem(accessKey);
  } catch {
    // Storage blocked: online only.
  }
  if (same) return;
  shownAt = null;
  void reload().then(sync);
}

/** False once the server hasn't confirmed this person for a week. */
export function offlineAllowed() {
  const access = readAccess();
  if (!me() || !access) return false;
  const age = Date.now() - access.seenAt;
  // A clock turned back doesn't extend it.
  return age < offlineDays * day && age > -day;
}

/**
 * Signing out: this device forgets the records. `deleteChanges` also drops
 * changes not sent yet; when the server ended the session instead, they stay
 * (encrypted) for when the same person signs in again.
 */
export async function endOffline(deleteChanges: boolean) {
  const user = (me() ?? "").split(":")[0];
  owner = null;
  changes = [];
  shownAt = null;
  publish();
  try {
    localStorage.removeItem(accessKey);
  } catch {
    // Storage blocked.
  }
  await vault.forget("views");
  if (deleteChanges && user)
    await vault.forget("changes", (row) => row.owner.startsWith(user + ":"));
}

/* ---------- Saved records ---------- */

let shownAt: number | null = null;
const viewId = (path: string) => me() + "|" + path;

export async function saveView(path: string, doc: unknown) {
  const by = me();
  if (by) await vault.keep("views", viewId(path), by, doc);
}

/** The records as last seen, when offline use is allowed. */
export async function readView<T>(path: string) {
  if (!offlineAllowed()) return null;
  const kept = await vault.find<T>("views", viewId(path));
  if (!kept) return null;
  shownAt = Math.min(shownAt ?? kept.savedAt, kept.savedAt);
  publish();
  return kept.value;
}

/** Access was taken away: the saved copy goes too. */
export const forgetView = (path: string) => {
  const id = viewId(path);
  return vault.forget("views", (row) => row.id === id);
};

export async function viewAge(path: string) {
  const kept = await vault.find("views", viewId(path));
  return kept ? Date.now() - kept.savedAt : Infinity;
}

/* ---------- The changes waiting ---------- */

export type OutboxState = {
  connected: boolean;
  sending: boolean;
  /** When the records on screen were last loaded, if they are saved ones. */
  shownAt: number | null;
  changes: Change[];
};
const initial: OutboxState = {
  connected: true,
  sending: false,
  shownAt: null,
  changes: [],
};
let state = initial;
let running: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish() {
  state = {
    connected: isConnected(),
    sending: !!running,
    shownAt,
    changes: changes.filter((item) => !item.quiet && item.owner === owner),
  };
  listeners.forEach((listener) => listener());
}
export const outboxState = () => state;
export const outboxInitial = () => initial;
export function onOutbox(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const unsent = (item: Change) => item.status !== "attention";
export const hasWaiting = () =>
  !!me() && changes.some((item) => item.owner === owner && unsent(item));

/** This person's changes not at the school yet, in any of their profiles. */
export function unsentCount() {
  const user = (me() ?? "").split(":")[0];
  return changes.filter(
    (item) => !item.quiet && !!user && item.owner.startsWith(user + ":"),
  ).length;
}

const channel =
  typeof window !== "undefined" && "BroadcastChannel" in window
    ? new BroadcastChannel("lessonbox-offline")
    : null;
if (channel) channel.onmessage = () => void reload();

async function reload() {
  const rows = await vault.list<Change>("changes");
  const user = (owner ?? "").split(":")[0];
  changes = rows
    .map((row) => row.value)
    .filter((item) => !!user && item.owner.startsWith(user + ":"))
    .sort((a, b) => a.order - b.order);
  publish();
}

/** One tab at a time. `skip`: do nothing if another tab is already at it. */
async function alone(name: string, run: () => Promise<void>, skip = false) {
  if (typeof navigator === "undefined" || !navigator.locks) return run();
  await navigator.locks.request(name, { ifAvailable: skip }, async (lock) => {
    if (lock) await run();
  });
}

/** Replaces this profile's list on the device; false if that failed. */
async function store(next: Change[]) {
  const mine = changes.filter((item) => item.owner === owner);
  let ok = true;
  for (const item of next)
    if (!mine.includes(item))
      ok = (await vault.keep("changes", item.id, item.owner, item)) && ok;
  if (!ok) return false;
  const kept = new Set(next.map((item) => item.id));
  const gone = new Set(
    mine.filter((item) => !kept.has(item.id)).map((item) => item.id),
  );
  if (gone.size) await vault.forget("changes", (row) => gone.has(row.id));
  await reload();
  channel?.postMessage("changed");
  return true;
}

const edit = (change: (mine: Change[]) => Change[]) => {
  let ok = false;
  return alone("lessonbox-changes", async () => {
    await reload();
    ok = await store(change(changes.filter((item) => item.owner === owner)));
  }).then(() => ok);
};

/** Keeps a change for later. False if this device can't store it. */
export async function hold(
  change: Omit<Change, "owner" | "order" | "status" | "tries">,
) {
  const by = me();
  if (!by || !offlineAllowed()) return false;
  const ok = await edit((mine) =>
    addChange(mine, {
      ...change,
      owner: by,
      order: Math.max(0, ...changes.map((item) => item.order)) + 1,
      status: "waiting",
      tries: 0,
    }),
  );
  if (ok && !change.quiet) window.dispatchEvent(new Event(savedOfflineEvent));
  return ok;
}

const patch = (id: string, fields: Partial<Change>) =>
  edit((mine) =>
    mine.map((item) => (item.id === id ? { ...item, ...fields } : item)),
  );
const remove = (id: string) =>
  edit((mine) => mine.filter((item) => item.id !== id));

/** Gives up a change: the school's version stays. */
export async function discardChange(id: string) {
  await remove(id);
  refreshViews();
}
/** Sends it again; `mine` replaces what someone else saved meanwhile. */
export async function retryChange(id: string, mine = false) {
  await patch(id, {
    status: "waiting",
    problem: undefined,
    conflict: undefined,
    tries: 0,
    ...(mine ? { force: true } : {}),
  });
  await sync();
}

/* ---------- Sending ---------- */

const statusOf = (error: unknown) =>
  (error as { status?: number } | null)?.status;
/** No answer from the server itself (offline, or it is restarting). */
export const isUnreachable = (error: unknown) =>
  [0, 502, 503, 504].includes(statusOf(error) ?? -1);

async function nameFinder(doc: unknown) {
  type Named = { students?: { id: string; name: string }[] };
  const students =
    (doc as Named).students ??
    (await vault.find<Named>("views", viewId("/school/academics")))?.value
      .students ??
    [];
  return (id: string) =>
    students.find((item) => item.id === id)?.name ?? "A student";
}

/** Sends one change. "later" stops here and tries again another time. */
async function deliver(item: Change): Promise<"sent" | "refused" | "later"> {
  try {
    const check = checkPath(item);
    if (check) {
      const doc = await sender!(check, { timeout: 20_000 });
      const conflict = conflictsWith(item, doc, await nameFinder(doc));
      if (conflict.length) {
        await patch(item.id, {
          status: "attention",
          problem: "Someone else changed this while you were offline.",
          conflict,
        });
        return "refused";
      }
    }
    if (!item.attempted && navigator.onLine !== false)
      await patch(item.id, { attempted: true });
    await sender!(item.path, {
      method: item.method,
      body: item.body,
      headers: { "x-change-id": item.id, "x-made-at": item.madeAt },
      timeout: 45_000,
    });
    await remove(item.id);
    return "sent";
  } catch (error) {
    const status = statusOf(error);
    const later =
      status === undefined ||
      isUnreachable(error) ||
      [401, 408, 425, 429].includes(status);
    if (later || (status >= 500 && item.tries + 1 < maxTries)) {
      await patch(item.id, {
        status: "waiting",
        tries: item.tries + (later ? 0 : 1),
      });
      return "later";
    }
    if (item.quiet) await remove(item.id);
    else
      await patch(item.id, {
        status: "attention",
        problem: (error as Error).message,
      });
    return "refused";
  }
}

async function sendAll() {
  let handled = false;
  await alone(
    "lessonbox-sync",
    async () => {
      const by = me();
      for (;;) {
        await reload();
        const item = changes.find((row) => row.owner === by && unsent(row));
        // Signed out or switched profile meanwhile: not theirs to send.
        if (!item || !by || me() !== by) return;
        await patch(item.id, { status: "sending" });
        if ((await deliver(item)) === "later") return;
        handled = true;
      }
    },
    true,
  );
  if (handled) setTimeout(refreshViews);
}

/** Sends everything waiting (one run at a time, across tabs too). */
export function sync(): Promise<void> {
  if (!running) {
    if (!sender || !hasWaiting()) return Promise.resolve();
    running = sendAll().finally(() => {
      running = null;
      publish();
    });
    publish();
  }
  return running;
}

/* ---------- Coming back online ---------- */

const viewListeners = new Set<() => void>();
/** Loaded records may be out of date: each store loads its own again. */
export function onRefreshViews(listener: () => void) {
  viewListeners.add(listener);
  return () => {
    viewListeners.delete(listener);
  };
}
function refreshViews() {
  shownAt = null;
  publish();
  viewListeners.forEach((listener) => listener());
}

onConnection(() => {
  publish();
  if (isConnected()) void sync().then(refreshViews);
});

/** Watches the connection while a workspace is open. */
export function watchConnection() {
  me();
  const check = () => {
    if (document.visibilityState !== "visible" || !me()) return;
    if (!isConnected()) void probe?.();
    else if (hasWaiting()) void sync();
  };
  const lost = () => void probe?.();
  const timer = setInterval(check, 15_000);
  window.addEventListener("online", check);
  window.addEventListener("offline", lost);
  document.addEventListener("visibilitychange", check);
  check();
  return () => {
    clearInterval(timer);
    window.removeEventListener("online", check);
    window.removeEventListener("offline", lost);
    document.removeEventListener("visibilitychange", check);
  };
}

export { setConnected };
