"use client";

import { useSyncExternalStore } from "react";
import {
  decodeDoubtState,
  doubtSeed,
  type Doubt,
  type DoubtState,
} from "./doubt-model";
import { createLocalStore, getClientSchool } from "./local-store";
import { serverDoubts } from "./server-communication";

/**
 * Demo schools: doubts in this browser. A signed-in client school: its
 * doubts from the server, with authors and voters hidden, never stored here.
 */
const store = createLocalStore(
  "school-lms-doubts",
  doubtSeed,
  decodeDoubtState,
  undefined,
  () => [],
);

let serverView:
  | { base: DoubtState; doc: Doubt[]; slug: string; state: DoubtState }
  | undefined;

function snapshot(): DoubtState {
  const base = store.snapshot();
  const slug = getClientSchool();
  const doc = slug ? serverDoubts.get(slug) : undefined;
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
  const server = serverDoubts.subscribe(callback);
  return () => {
    local();
    server();
  };
}

export function useDoubtState() {
  return useSyncExternalStore(subscribe, snapshot, store.serverSnapshot);
}

export function updateDoubtState(update: (state: DoubtState) => DoubtState) {
  const slug = getClientSchool();
  if (slug) {
    if (!serverDoubts.get(slug)) return;
    const next = update(snapshot());
    const doubts = (next.schools as Record<string, Doubt[]>)[slug];
    if (doubts) serverDoubts.save(slug, doubts);
    return;
  }
  store.update(update);
}

export function resetDoubtState() {
  store.reset();
}
