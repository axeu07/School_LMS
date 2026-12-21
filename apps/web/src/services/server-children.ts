"use client";

import { useSyncExternalStore } from "react";
import {
  myChildren,
  onProfileChange,
  profileEpoch,
  StaleResponseError,
} from "./api-client";
import { onRefreshViews } from "./offline-outbox";

/**
 * A signed-in parent's linked children in a client school, from the server
 * (GET /me/children, AccessPolicyService). The child switcher offers
 * exactly these; the list belongs to the active profile, so a profile
 * switch drops it.
 */
type Child = { id: string; name: string };
type Listener = () => void;
const listeners = new Set<Listener>();
let current: { epoch: number; children: Child[] } | null = null;
let loading: number | null = null;

onProfileChange(() => {
  current = null;
  loading = null;
  emit();
});

onRefreshViews(() => {
  if (current?.epoch === profileEpoch()) void load(current.epoch);
});

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function load(epoch: number) {
  if (loading === epoch) return;
  loading = epoch;
  try {
    const { children } = await myChildren();
    if (epoch === profileEpoch())
      current = {
        epoch,
        children: children.map(({ id, name }) => ({ id, name })),
      };
  } catch (error) {
    if (error instanceof StaleResponseError) return;
    if (epoch === profileEpoch()) current = { epoch, children: [] };
  } finally {
    if (loading === epoch) loading = null;
    emit();
  }
}

function snapshot(enabled: boolean) {
  if (!enabled) return undefined;
  const epoch = profileEpoch();
  if (current?.epoch === epoch) return current.children;
  void load(epoch);
  return undefined;
}

/** The parent's children from the server, or undefined (not a client parent, or loading). */
export function useServerChildren(enabled: boolean) {
  return useSyncExternalStore(
    subscribe,
    () => snapshot(enabled),
    () => undefined,
  );
}
