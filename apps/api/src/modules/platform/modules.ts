import { effectiveFeatures } from "./features";
import type { SchoolPlan } from "../../generated/prisma/client";

/**
 * School modules the Super Admin switches on or off per school, following
 * the custom client model: each school gets the modules agreed with it.
 * These switches are ALWAYS enforced (API and UI).
 *
 * Separate from subscription plans (features.ts), which are kept for future
 * commercial use and enforced only with ENTITLEMENTS_ENFORCED=true.
 *
 * - foundation: always on; other modules and the role workspaces depend on them.
 * - custom: built for particular schools; off unless switched on for a school.
 * - otherwise: a standard LMS module, on unless switched off for a school.
 */
export const moduleCatalog = {
  academics: {
    label: "Academic years, classes, subjects and timetable",
    foundation: true,
  },
  people: { label: "Students, teachers and parents", foundation: true },
  privacy: { label: "Data, privacy and consent", foundation: true },
  audit: { label: "Audit log", foundation: true },
  attendance: { label: "Attendance" },
  announcements: { label: "Announcements" },
  calendar: { label: "School calendar" },
  assignments: { label: "Assignments and homework" },
  "online-tests": { label: "Online tests and quizzes" },
  results: { label: "Exams and results" },
  messages: { label: "Communication" },
  leave: { label: "Leave management" },
  fees: { label: "Fees and payments" },
  courses: { label: "Courses and lessons" },
  "doubt-board": { label: "Anonymous doubt board" },
  import: { label: "Bulk import" },
  insights: { label: "Performance, marketing, leads and recruitment" },
  "ai-tools": { label: "AI teaching and homework tools" },
} as const satisfies Record<
  string,
  { label: string; foundation?: boolean; custom?: boolean }
>;

export type ModuleKey = keyof typeof moduleCatalog;
export const moduleKeys = Object.keys(moduleCatalog) as ModuleKey[];
type Entry = { label: string; foundation?: boolean; custom?: boolean };
const entry = (key: ModuleKey): Entry => moduleCatalog[key];

export type ModuleSwitches = Partial<Record<ModuleKey, boolean>>;

/** Stored switches, ignoring unknown keys, non-booleans and foundation modules. */
export function readSwitches(value: unknown): ModuleSwitches {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: ModuleSwitches = {};
  for (const [key, on] of Object.entries(value as Record<string, unknown>))
    if (key in moduleCatalog && typeof on === "boolean")
      if (!entry(key as ModuleKey).foundation) result[key as ModuleKey] = on;
  return result;
}

/** Modules switched on for a school (before any plan rules). */
export function enabledModules(switches: unknown): ModuleKey[] {
  const stored = readSwitches(switches);
  return moduleKeys.filter((key) => {
    const item = entry(key);
    if (item.foundation) return true;
    return stored[key] ?? !item.custom;
  });
}

/**
 * Modules a school's users can open: its switches, narrowed by its plan
 * only when entitlements are enforced (future commercial model).
 */
export function accessibleModules(
  school: {
    moduleSwitches: unknown;
    plan: SchoolPlan;
    featureOverrides: unknown;
  },
  entitlementsEnforced: boolean,
): ModuleKey[] {
  const enabled = enabledModules(school.moduleSwitches);
  if (!entitlementsEnforced) return enabled;
  const planned = new Set<string>(
    effectiveFeatures(school.plan, school.featureOverrides),
  );
  return enabled.filter((key) => entry(key).foundation || planned.has(key));
}

/** Switches to store so that exactly `wanted` (plus foundation) is on. */
export function switchesFor(wanted: Iterable<string>): ModuleSwitches {
  const on = new Set(wanted);
  const result: ModuleSwitches = {};
  for (const key of moduleKeys) {
    const item = entry(key);
    if (item.foundation) continue;
    const isOn = on.has(key);
    if (isOn !== !item.custom) result[key] = isOn;
  }
  return result;
}
