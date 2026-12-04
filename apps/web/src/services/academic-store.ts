"use client";

import { useSyncExternalStore } from "react";
import "@/services/demo-reset";
import { academicDemoSeed, decodeAcademicState } from "./academic-seed";
import type { AcademicSchool, AcademicState } from "./academic-model";
import { diffAcademic } from "./audit-model";
import { recordAudit } from "./audit-store";
import { getClientSchool } from "./local-store";
import {
  saveServerAcademics,
  serverRecords,
  subscribeServerAcademics,
} from "./server-academics";

const key = "school-lms-academics";
const updateEvent = "school-lms-academics-updated";
let cachedRaw: string | null | undefined;
let cachedState = academicDemoSeed;
let memoryOnly = false;

/**
 * Demo schools: records in this browser. A signed-in client school: its
 * records from the server (services/server-academics.ts), never stored here.
 */
let serverView:
  { doc: AcademicSchool; slug: string; state: AcademicState } | undefined;

function stored() {
  if (memoryOnly) return cachedState;
  try {
    const raw = localStorage.getItem(key);
    if (raw !== cachedRaw) {
      cachedRaw = raw;
      // Nothing saved yet: start from the demo seed with full class rosters.
      cachedState = raw ? decodeAcademicState(raw) : academicDemoSeed;
    }
  } catch {
    memoryOnly = true;
  }
  return cachedState;
}

function snapshot(): AcademicState {
  const slug = getClientSchool();
  const doc = slug ? serverRecords(slug) : undefined;
  if (!slug || !doc) return stored();
  if (serverView?.doc !== doc || serverView.slug !== slug)
    serverView = {
      doc,
      slug,
      state: {
        version: 1,
        schools: { [slug]: doc } as unknown as AcademicState["schools"],
      },
    };
  return serverView.state;
}

function subscribe(callback: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) callback();
  };
  window.addEventListener("storage", storage);
  window.addEventListener(updateEvent, callback);
  window.addEventListener("school-lms-client-school", callback);
  const unsubscribe = subscribeServerAcademics(callback);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener(updateEvent, callback);
    window.removeEventListener("school-lms-client-school", callback);
    unsubscribe();
  };
}

export function useAcademicState() {
  return useSyncExternalStore(subscribe, snapshot, () => academicDemoSeed);
}

/** The latest academic records, for non-React code such as audit labels. */
export function getAcademicSnapshot() {
  return snapshot();
}

export function updateAcademicState(
  update: (state: AcademicState) => AcademicState,
) {
  const before = snapshot();
  const state = update(before);
  if (state === before) return;
  const slug = getClientSchool();
  if (slug && serverRecords(slug)) {
    // The server records and audits client-school changes.
    const next = (state.schools as Record<string, AcademicSchool>)[slug];
    if (next) saveServerAcademics(slug, next);
    return;
  }
  write(state);
  recordAudit(diffAcademic(before, state));
}

function write(state: AcademicState) {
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

export function resetAcademicState() {
  write(academicDemoSeed);
}
