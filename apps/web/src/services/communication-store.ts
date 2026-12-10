"use client";

import { useSyncExternalStore } from "react";
import {
  communicationSeed,
  decodeCommunicationState,
  type CommunicationSchool,
  type CommunicationState,
} from "./communication-model";
import { createLocalStore, getClientSchool } from "./local-store";
import { serverCommunication } from "./server-communication";

/**
 * Calendar, PTM, messaging and in-app notification records. Demo schools:
 * in this browser only. A signed-in client school: its records from the
 * server (services/server-communication.ts), never stored here.
 */
const store = createLocalStore(
  "school-lms-communication",
  communicationSeed,
  decodeCommunicationState,
  undefined,
  () => ({
    events: [],
    ptmSlots: [],
    ptmBookings: [],
    conversations: [],
    messages: [],
    notifications: [],
  }),
);

let serverView:
  | {
      base: CommunicationState;
      doc: CommunicationSchool;
      slug: string;
      state: CommunicationState;
    }
  | undefined;

function snapshot(): CommunicationState {
  const base = store.snapshot();
  const slug = getClientSchool();
  const doc = slug ? serverCommunication.get(slug) : undefined;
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
  const server = serverCommunication.subscribe(callback);
  return () => {
    local();
    server();
  };
}

export function useCommunicationState() {
  return useSyncExternalStore(subscribe, snapshot, store.serverSnapshot);
}

/** Applies a change; skips the write when the change returns the same state. */
export function updateCommunicationState(
  update: (state: CommunicationState) => CommunicationState,
) {
  const slug = getClientSchool();
  if (slug) {
    // The LMS rules run here first (their messages show at once); the
    // server runs the same command again and records it.
    if (!serverCommunication.get(slug)) return;
    const current = snapshot();
    const next = update(current);
    const school = (next.schools as Record<string, CommunicationSchool>)[slug];
    if (next !== current && school) serverCommunication.save(slug, school);
    return;
  }
  const current = store.snapshot();
  const next = update(current);
  if (next !== current) store.update(() => next);
}

export function resetCommunicationState() {
  store.reset();
}
