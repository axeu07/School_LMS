"use client";

import {
  api,
  ApiError,
  onProfileChange,
  profileEpoch,
  StaleResponseError,
} from "./api-client";
import type { CommunicationSchool } from "./communication-model";
import type { Doubt } from "./doubt-model";
import { onRefreshViews, QueuedChange } from "./offline-outbox";
import { syncErrorEvent } from "./server-academics";

/**
 * A client school's calendar, PTM bookings, teacher–parent messages and
 * in-app notifications (/school/communication) and its anonymous doubt
 * board (/school/doubts) live on the server. The pages keep using the LMS
 * model functions; each change is sent as the records it touched and the
 * server runs the same command again for the signed-in profile. A profile
 * switch drops the records.
 */
type Listener = () => void;
type Slot<T> = { slug: string; epoch: number; doc: T } | null;

function serverStore<T>(
  path: string,
  empty: () => T,
  changesBetween: (before: T, after: T) => object[],
  failure: string,
) {
  const listeners = new Set<Listener>();
  let current: Slot<T> = null;
  let loading: string | null = null;
  const emit = () => listeners.forEach((listener) => listener());
  const isCurrent = (slug: string, epoch: number) =>
    current?.slug === slug && current.epoch === epoch && epoch === profileEpoch();
  const announce = (error: unknown, fallback: string) =>
    window.dispatchEvent(
      new CustomEvent(syncErrorEvent, {
        detail: error instanceof ApiError ? error.message : fallback,
      }),
    );
  onProfileChange(() => {
    current = null;
    loading = null;
    emit();
  });

  onRefreshViews(() => {
    if (current && isCurrent(current.slug, current.epoch))
      void load(current.slug, true);
  });

  async function load(slug: string, force = false) {
    const epoch = profileEpoch();
    const key = slug + "#" + epoch;
    if (loading === key && !force) return;
    loading = key;
    try {
      const doc = await api<T>(path);
      if (epoch === profileEpoch()) current = { slug, epoch, doc };
    } catch (error) {
      if (error instanceof StaleResponseError || epoch !== profileEpoch()) return;
      current = { slug, epoch, doc: empty() };
      if (!(error instanceof ApiError && error.status === 403))
        announce(error, failure);
    } finally {
      if (loading === key) loading = null;
      emit();
    }
  }

  return {
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** The loaded records, or undefined until loaded (loading starts here). */
    get(slug: string) {
      if (current && isCurrent(slug, current.epoch)) return current.doc;
      void load(slug);
      return undefined;
    },
    load,
    /** Shows the change at once, saves it, and rolls back if refused. */
    save(slug: string, next: T) {
      const epoch = profileEpoch();
      if (!current || !isCurrent(slug, epoch)) return;
      const before = current.doc;
      const changes = changesBetween(before, next);
      if (!changes.length) {
        current = { slug, epoch, doc: next };
        emit();
        return;
      }
      current = { slug, epoch, doc: next };
      emit();
      api<T>(path + "/changes", {
        method: "POST",
        body: { changes },
        offline: { before, view: { path, next } },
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
    },
  };
}

const changedRows = <T extends { id: string }>(before: T[], after: T[]) =>
  after.filter((row) => {
    const old = before.find((item) => item.id === row.id);
    return !old || JSON.stringify(old) !== JSON.stringify(row);
  });

export const emptyCommunication = (): CommunicationSchool => ({
  events: [],
  ptmSlots: [],
  ptmBookings: [],
  conversations: [],
  messages: [],
  notifications: [],
});

export const serverCommunication = serverStore<CommunicationSchool>(
  "/school/communication",
  emptyCommunication,
  (before, after) => {
    const changes: object[] = [];
    for (const table of [
      "events",
      "ptmSlots",
      "ptmBookings",
      "conversations",
      "messages",
    ] as const)
      for (const record of changedRows<{ id: string }>(before[table], after[table]))
        changes.push({ table, record });
    for (const event of before.events)
      if (!after.events.some((item) => item.id === event.id))
        changes.push({ table: "events", remove: event.id });
    // Notifications are created by the server's rules; only reading them
    // is sent (reminders the browser adds on opening are never posted).
    for (const record of changedRows(before.notifications, after.notifications))
      if (
        record.readAt &&
        before.notifications.some(
          (item) => item.id === record.id && !item.readAt,
        )
      )
        changes.push({ table: "notifications", record });
    return changes;
  },
  "Calendar and messages couldn't load.",
);

export const serverDoubts = serverStore<Doubt[]>(
  "/school/doubts",
  () => [],
  (before, after) =>
    changedRows(before, after).map((record) => ({ record })),
  "The doubt board couldn't load.",
);
