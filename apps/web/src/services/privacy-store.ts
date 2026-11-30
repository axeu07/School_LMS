"use client";

import { useSyncExternalStore } from "react";
import {
  decodePrivacyState,
  privacySeed,
  type PrivacySchool,
  type PrivacyState,
} from "./privacy-model";
import { createLocalStore, getClientSchool } from "./local-store";
import {
  saveServerPrivacy,
  serverPrivacy,
  subscribeServerPrivacy,
} from "./server-privacy";

const store = createLocalStore(
  "school-lms-privacy",
  privacySeed,
  decodePrivacyState,
  undefined,
  () => ({ consents: [], requests: [] }),
);

/**
 * Demo schools: consent and data requests in this browser. A signed-in
 * client school: its records from the server (services/server-privacy.ts),
 * never stored here; until they load, its slot is empty.
 */
let serverView:
  | { base: PrivacyState; doc: PrivacySchool; slug: string; state: PrivacyState }
  | undefined;

function snapshot(): PrivacyState {
  const base = store.snapshot();
  const slug = getClientSchool();
  const doc = slug ? serverPrivacy(slug) : undefined;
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
  const server = subscribeServerPrivacy(callback);
  return () => {
    local();
    server();
  };
}

export function usePrivacyState() {
  return useSyncExternalStore(subscribe, snapshot, store.serverSnapshot);
}

export function updatePrivacyState(
  update: (state: PrivacyState) => PrivacyState,
) {
  const slug = getClientSchool();
  if (slug && serverPrivacy(slug)) {
    // The LMS rules run here first (their messages show at once); the
    // server runs them again and records the change.
    const next = update(snapshot());
    const school = (next.schools as Record<string, PrivacySchool>)[slug];
    if (school) saveServerPrivacy(slug, school);
    return;
  }
  store.update(update);
}

export function resetPrivacyState() {
  store.reset();
}
