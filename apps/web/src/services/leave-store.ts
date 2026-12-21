"use client";

import { useSyncExternalStore } from "react";
import type { SchoolId } from "@/types/demo";
import type {
  AcademicSchool,
  AcademicState,
  AttendanceStatus,
} from "./academic-model";
import { getAcademicSnapshot, updateAcademicState } from "./academic-store";
import type { AssignmentActor } from "./assignment-model";
import { saveAttendance } from "./attendance-model";
import { createLocalStore, getClientSchool } from "./local-store";
import {
  leaveSchool,
  localStamp,
  syncAbsenceAlerts,
  type LeaveSchool,
  type LeaveState,
} from "./leave-model";
import { decodeLeave, leaveSeed } from "./leave-seed";
import {
  loadServerAcademics,
  replaceServerAcademics,
  serverRecords,
} from "./server-academics";
import {
  saveServerAttendance,
  saveServerLeave,
  serverLeave,
  subscribeServerLeave,
} from "./server-leave";

/** Versioned, school-keyed leave records on the shared local-store layer. */
const store = createLocalStore(
  "school-lms-leave",
  leaveSeed,
  decodeLeave,
  undefined,
  () => ({ requests: [], notifications: [] }),
);

/**
 * Demo schools: leave in this browser. A signed-in client school: its
 * records from the server (services/server-leave.ts), never stored here.
 */
let serverView:
  | { base: LeaveState; doc: LeaveSchool; slug: string; state: LeaveState }
  | undefined;

function snapshot(): LeaveState {
  const base = store.snapshot();
  const slug = getClientSchool();
  const doc = slug ? serverLeave(slug) : undefined;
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
  const server = subscribeServerLeave(callback);
  return () => {
    local();
    server();
  };
}

export function useLeaveState() {
  return useSyncExternalStore(subscribe, snapshot, store.serverSnapshot);
}

export function useLeaveSchool(school: SchoolId) {
  return leaveSchool(useLeaveState(), school);
}

export function updateLeaveState(update: (state: LeaveState) => LeaveState) {
  const slug = getClientSchool();
  if (slug && serverLeave(slug)) {
    // The LMS rules run here first (their messages show at once); the
    // server runs the same command again and records it.
    const next = update(snapshot());
    const school = (next.schools as Record<string, LeaveSchool>)[slug];
    if (school) saveServerLeave(slug, school);
    return;
  }
  store.update(update);
}

export function resetLeaveState() {
  store.reset();
}

/**
 * Saves a section's attendance through the existing attendance service, then
 * reconciles parent absence alerts for exactly that record. A client
 * school's server does both; the marks show at once and the server's
 * reply replaces them.
 */
export function recordAttendance(
  actor: AssignmentActor,
  section: string,
  date: string,
  marks: Record<string, AttendanceStatus>,
) {
  const slug = getClientSchool();
  if (slug && serverRecords(slug)) {
    const before = serverRecords(slug)?.attendance.find(
      (item) => item.section === section && item.date === date,
    )?.marks;
    const saved = saveAttendance(
      getAcademicSnapshot(),
      actor,
      section,
      date,
      marks,
    );
    const doc = (saved.schools as Record<string, AcademicSchool>)[slug];
    if (doc) replaceServerAcademics(slug, doc);
    void saveServerAttendance(slug, section, date, marks, before).catch(
      () => loadServerAcademics(slug),
    );
    return;
  }
  let saved: AcademicState | undefined;
  updateAcademicState((state) => {
    saved = saveAttendance(state, actor, section, date, marks);
    return saved;
  });
  const school = saved!.schools[actor.school];
  updateLeaveState((state) =>
    syncAbsenceAlerts(state, school, actor.school, localStamp(), {
      section,
      date,
    }),
  );
}
