import { effectiveFeatures } from "./features";
import { productCatalog, productOf } from "./products";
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
 * The school's product (products.ts) can change these defaults; a school's
 * stored switches are differences from its product's defaults.
 * - requires: modules whose records this one's workflow reads, checked
 *   against the LMS (apps/web/src/services): Leave management raises
 *   absence alerts from attendance marks and shows approved leave on them;
 *   the Performance pages compute attendance and grades from attendance
 *   marks and assignment marks. A change that breaks one is refused with
 *   the reason; dependent modules are never switched off silently.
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
  leave: { label: "Leave management", requires: ["attendance"] },
  fees: { label: "Fees and payments" },
  courses: { label: "Courses and lessons" },
  "doubt-board": { label: "Anonymous doubt board" },
  import: { label: "Bulk import" },
  insights: {
    label: "Performance, marketing, leads and recruitment",
    requires: ["attendance", "assignments"],
  },
  "ai-tools": { label: "AI teaching and homework tools" },
  // Care and safety modules (first built for the Preschool LMS, which
  // switches them on; any school can have them). All five are server-backed
  // (Phase 4B.2-4B.6); demo schools keep their records in the browser.
  // Transport has no live GPS provider connected yet.
  "daily-diary": { label: "Daily diary", custom: true },
  pickup: { label: "Check-in, pickup and gate log", custom: true },
  health: { label: "Health and medical records", custom: true },
  transport: { label: "Transport and bus tracking", custom: true },
  emergency: {
    label: "Emergency contacts and alerts",
    custom: true,
  },
  // Phase 4C: the alumni portal and the Alumni & Community pages. Exits and
  // graduations are People actions and work with this module off.
  alumni: { label: "Alumni and community" },
  // The back office of the school's public website: enquiries, leads and
  // the newsletter (modules/crm). Off for every product until the Super
  // Admin switches it on for a school.
  crm: { label: "CRM and website", custom: true },
} as const satisfies Record<
  string,
  {
    label: string;
    foundation?: boolean;
    custom?: boolean;
    /** No server backend yet: its records exist only in the browser demo. */
    pending?: boolean;
    requires?: readonly string[];
  }
>;

export type ModuleKey = keyof typeof moduleCatalog;
export const moduleKeys = Object.keys(moduleCatalog) as ModuleKey[];
type Entry = {
  label: string;
  foundation?: boolean;
  custom?: boolean;
  requires?: readonly ModuleKey[];
};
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

/** Whether a module is on for a product's schools that haven't chosen. */
export function defaultOn(key: ModuleKey, product?: unknown): boolean {
  const item = entry(key);
  if (item.foundation) return true;
  const defaults = productCatalog[productOf(product)];
  if ((defaults.modulesOff as readonly string[]).includes(key)) return false;
  if ((defaults.modulesOn as readonly string[]).includes(key)) return true;
  return !item.custom;
}

/** A product's default modules (foundation included). */
export function productModules(product?: unknown): ModuleKey[] {
  return moduleKeys.filter((key) => defaultOn(key, product));
}

/** Modules switched on for a school (before any plan rules). */
export function enabledModules(
  switches: unknown,
  product?: unknown,
): ModuleKey[] {
  const stored = readSwitches(switches);
  return moduleKeys.filter((key) =>
    entry(key).foundation ? true : (stored[key] ?? defaultOn(key, product)),
  );
}

/**
 * Modules a school's users can open: its switches, narrowed by its plan
 * only when entitlements are enforced (future commercial model).
 */
export function accessibleModules(
  school: {
    moduleSwitches: unknown;
    productType: unknown;
    plan: SchoolPlan;
    featureOverrides: unknown;
  },
  entitlementsEnforced: boolean,
): ModuleKey[] {
  const enabled = enabledModules(school.moduleSwitches, school.productType);
  if (!entitlementsEnforced) return enabled;
  const planned = new Set<string>(
    effectiveFeatures(school.plan, school.featureOverrides),
  );
  return enabled.filter((key) => entry(key).foundation || planned.has(key));
}

/**
 * Why a set of switched-on modules breaks a dependency, one sentence each
 * (empty when it doesn't). With the modules on before the change, the
 * reason names what was switched off.
 */
export function dependencyProblems(
  next: Iterable<string>,
  before?: Iterable<string>,
): string[] {
  const on = new Set(next);
  const was = before ? new Set(before) : undefined;
  const problems: string[] = [];
  for (const key of moduleKeys) {
    if (!on.has(key)) continue;
    for (const needed of entry(key).requires ?? []) {
      if (on.has(needed) || entry(needed).foundation) continue;
      const label = entry(key).label;
      const neededLabel = entry(needed).label;
      problems.push(
        was?.has(needed) && was.has(key)
          ? neededLabel +
              " can't be switched off while " +
              label +
              " is on, because " +
              label +
              " uses it. Switch off " +
              label +
              " first."
          : label +
              " needs " +
              neededLabel +
              ". Switch on " +
              neededLabel +
              " too.",
      );
    }
  }
  return problems;
}

/**
 * Switches to store so that exactly `wanted` (plus foundation) is on for a
 * school of this product: only the differences from its defaults.
 */
export function switchesFor(
  wanted: Iterable<string>,
  product?: unknown,
): ModuleSwitches {
  const on = new Set(wanted);
  const result: ModuleSwitches = {};
  for (const key of moduleKeys) {
    if (entry(key).foundation) continue;
    const isOn = on.has(key);
    if (isOn !== defaultOn(key, product)) result[key] = isOn;
  }
  return result;
}
