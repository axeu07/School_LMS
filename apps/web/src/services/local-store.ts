"use client";

import { useSyncExternalStore } from "react";
import "@/services/demo-reset";

/**
 * The signed-in client school (an API school that isn't a demo school), if
 * any. Browser stores give it an empty, in-memory slot so its workspace
 * opens empty, and never save that slot: a client school's records live on
 * the server, never in this browser's storage.
 */
let clientSchool: string | null = null;
const clientEvent = "school-lms-client-school";

export function setClientSchool(slug: string | null) {
  if (slug === clientSchool) return;
  clientSchool = slug;
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event(clientEvent));
}

export function getClientSchool() {
  return clientSchool;
}

type Schooled = { schools: Record<string, unknown> };

/**
 * A small localStorage-backed external store shared by every tab and route.
 * Falls back to in-memory state when storage is blocked.
 */
export function createLocalStore<T>(
  key: string,
  seed: T,
  decode: (raw: string | null) => T,
  /** Called after each update (not after reset), e.g. to write the audit log. */
  onChange?: (before: T, after: T) => void,
  /** For school-keyed stores: an empty school, used for a client school. */
  blankSchool?: () => unknown,
) {
  const updateEvent = key + "-updated";
  let cachedRaw: string | null | undefined;
  let cachedState = seed;
  let memoryOnly = false;
  let withClient: { base: T; slug: string; value: T } | undefined;

  function stored() {
    if (memoryOnly) return cachedState;
    try {
      const raw = localStorage.getItem(key);
      if (raw !== cachedRaw) {
        cachedRaw = raw;
        cachedState = decode(raw);
      }
    } catch {
      memoryOnly = true;
    }
    return cachedState;
  }

  /** The stored state, plus an empty slot for the client school if needed. */
  function snapshot() {
    const base = stored();
    const slug = clientSchool;
    if (!blankSchool || !slug || (base as Schooled).schools?.[slug])
      return base;
    if (withClient?.base !== base || withClient.slug !== slug)
      withClient = {
        base,
        slug,
        value: {
          ...base,
          schools: { ...(base as Schooled).schools, [slug]: blankSchool() },
        } as T,
      };
    return withClient.value;
  }

  /** Drops the client school's slot before saving. */
  function forStorage(state: T): T {
    const slug = clientSchool;
    if (!blankSchool || !slug || !(state as Schooled).schools?.[slug])
      return state;
    const schools = { ...(state as Schooled).schools };
    delete schools[slug];
    return { ...state, schools } as T;
  }

  function subscribe(callback: () => void) {
    const storage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) callback();
    };
    window.addEventListener("storage", storage);
    window.addEventListener(updateEvent, callback);
    window.addEventListener(clientEvent, callback);
    return () => {
      window.removeEventListener("storage", storage);
      window.removeEventListener(updateEvent, callback);
      window.removeEventListener(clientEvent, callback);
    };
  }

  function update(change: (state: T) => T) {
    const before = snapshot();
    const state = change(before);
    write(forStorage(state));
    if (onChange && state !== before) onChange(before, state);
  }

  function write(state: T) {
    const raw = JSON.stringify(state);
    try {
      localStorage.setItem(key, raw);
      memoryOnly = false;
    } catch {
      memoryOnly = true;
    }
    cachedRaw = raw;
    cachedState = state;
    window.dispatchEvent(new Event(updateEvent));
  }

  return {
    subscribe,
    snapshot,
    serverSnapshot: () => seed,
    update,
    reset: () => write(seed),
  };
}

export function useLocalStore<T>(store: {
  subscribe: (callback: () => void) => () => void;
  snapshot: () => T;
  serverSnapshot: () => T;
}) {
  return useSyncExternalStore(
    store.subscribe,
    store.snapshot,
    store.serverSnapshot,
  );
}
