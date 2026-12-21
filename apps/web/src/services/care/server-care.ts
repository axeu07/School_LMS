"use client";

import { useSyncExternalStore } from "react";
import {
  api,
  ApiError,
  onProfileChange,
  profileEpoch,
  StaleResponseError,
} from "../api-client";
import { onRefreshViews, QueuedChange } from "../offline-outbox";
import { syncErrorEvent } from "../server-academics";

/**
 * A client school's records for one care module (health, emergency), as the
 * server shows them to the signed-in profile. Pages keep running the care
 * model's rules first (same checks, same messages), show the result straight
 * away, then send the command; the server's answer replaces it, and a
 * refusal puts the records back and is announced. Nothing is stored in the
 * browser, and a profile switch drops the records.
 */
export function createServerSlice<T>(path: string, empty: T, what: string) {
  type Listener = () => void;
  const listeners = new Set<Listener>();
  let current: { slug: string; epoch: number; doc: T } | null = null;
  let loading: string | null = null;

  const emit = () => listeners.forEach((listener) => listener());
  const isCurrent = (slug: string, epoch: number) =>
    current?.slug === slug &&
    current.epoch === epoch &&
    epoch === profileEpoch();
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

  async function load(slug: string, force = false) {
    const epoch = profileEpoch();
    const key = slug + "#" + epoch;
    if (loading === key && !force) return;
    loading = key;
    try {
      const doc = await api<T>(path);
      if (epoch === profileEpoch()) current = { slug, epoch, doc };
    } catch (error) {
      if (error instanceof StaleResponseError || epoch !== profileEpoch())
        return;
      // Module switched off or no access: an empty, working slot.
      current = { slug, epoch, doc: empty };
      if (!(error instanceof ApiError && [403, 404].includes(error.status)))
        announce(error, what + " couldn't load.");
    } finally {
      if (loading === key) loading = null;
      emit();
    }
  }

  // Back online, or changes were sent: load the school's version again.
  onRefreshViews(() => {
    if (current && isCurrent(current.slug, current.epoch))
      void load(current.slug, true);
  });

  /** The loaded records, or undefined until loaded (loading starts here). */
  function get(slug: string) {
    if (current && isCurrent(slug, current.epoch)) return current.doc;
    void load(slug);
    return undefined;
  }

  function subscribe(listener: Listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  /**
   * Shows `optimistic` (when given), sends the command, then keeps the
   * server's answer. Resolves true when the server accepted it.
   */
  async function send(
    slug: string,
    request: { path: string; method: string; body?: unknown },
    optimistic?: (doc: T) => T,
  ): Promise<boolean> {
    const epoch = profileEpoch();
    if (!current || !isCurrent(slug, epoch)) return false;
    const before = current.doc;
    if (optimistic) {
      current = { slug, epoch, doc: optimistic(before) };
      emit();
    }
    try {
      const doc = await api<T>(request.path, {
        method: request.method,
        body: request.body,
        offline: { before, view: { path, next: current.doc } },
      });
      if (isCurrent(slug, epoch)) current = { slug, epoch, doc };
      return true;
    } catch (error) {
      // Kept on this device: the change stays on screen and is sent later.
      if (error instanceof QueuedChange) return true;
      if (error instanceof StaleResponseError || epoch !== profileEpoch())
        return false;
      if (isCurrent(slug, epoch)) current = { slug, epoch, doc: before };
      announce(error, "The change couldn't be saved.");
      return false;
    } finally {
      emit();
    }
  }

  /** The records for a client school (undefined while loading or for a demo school). */
  function useSlice(slug: string | null) {
    return useSyncExternalStore(
      subscribe,
      () => (slug ? get(slug) : undefined),
      () => undefined,
    );
  }

  return { get, load, send, subscribe, useSlice };
}
