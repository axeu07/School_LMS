"use client";

import { useSyncExternalStore } from "react";
import {
  api,
  ApiError,
  onProfileChange,
  profileEpoch,
  StaleResponseError,
} from "../api-client";
import { onRefreshViews, QueuedChange, saveView } from "../offline-outbox";

/**
 * A client school's records for one care module, read from the server and
 * replaced by the view each command returns (the server applies every
 * rule). Keyed by profile epoch, so a profile switch drops them, as in
 * server-fees.ts. Used by server-pickup.ts and server-transport.ts.
 */
export function createServerStore<T>(path: string) {
  const listeners = new Set<() => void>();
  let current: { epoch: number; view: T } | null = null;
  let failed: { epoch: number; message: string } | null = null;
  let loading: number | null = null;
  /** The day or month on screen. */
  let shown = "";
  const emit = () => listeners.forEach((listener) => listener());
  onProfileChange(() => {
    current = null;
    failed = null;
    loading = null;
    shown = "";
    emit();
  });
  // Back online, or changes were sent: load the school's version again.
  onRefreshViews(() => {
    if (snapshot() || failure()) void load(shown, true);
  });

  async function load(query = "", force = false) {
    const epoch = profileEpoch();
    if (loading === epoch && !force) return;
    loading = epoch;
    try {
      const view = await api<T>(path + query);
      if (epoch === profileEpoch()) {
        current = { epoch, view };
        shown = query;
        failed = null;
      }
    } catch (error) {
      if (error instanceof StaleResponseError || epoch !== profileEpoch()) return;
      failed = {
        epoch,
        message:
          error instanceof ApiError ? error.message : "Records couldn't load.",
      };
    } finally {
      if (loading === epoch) loading = null;
      emit();
    }
  }

  /**
   * Runs a command; the server's view replaces the records. Throws its
   * message. A command that may wait on this device while offline says with
   * `offline` how the records look until it is sent.
   */
  async function run<R = T>(
    sub: string,
    method: "POST" | "PUT" | "DELETE",
    body?: unknown,
    pick: (result: R) => T = (result) => result as unknown as T,
    offline?: (view: T) => T,
  ): Promise<R> {
    const epoch = profileEpoch();
    try {
      const result = await api<R>(path + sub, { method, body });
      if (epoch === profileEpoch()) {
        current = { epoch, view: pick(result) };
        emit();
      }
      return result;
    } catch (error) {
      const view = snapshot();
      if (error instanceof QueuedChange && view) {
        const next = offline?.(view) ?? view;
        current = { epoch, view: next };
        emit();
        await saveView(path, next);
        if (shown) await saveView(path + shown, next);
        return next as unknown as R;
      }
      if (error instanceof ApiError) throw new Error(error.message);
      throw error;
    }
  }

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const snapshot = () =>
    current && current.epoch === profileEpoch() ? current.view : undefined;
  const failure = () =>
    failed && failed.epoch === profileEpoch() ? failed.message : undefined;

  /** The records (loading starts on first use), or undefined until loaded. */
  function useView(enabled: boolean) {
    const view = useSyncExternalStore(subscribe, snapshot, () => undefined);
    const error = useSyncExternalStore(subscribe, failure, () => undefined);
    if (enabled && !view && !error && loading !== profileEpoch()) void load();
    return { view: enabled ? view : undefined, error: enabled ? error : undefined };
  }

  return { load, run, useView, peek: snapshot };
}
