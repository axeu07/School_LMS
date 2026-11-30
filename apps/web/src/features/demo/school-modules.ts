"use client";

import { useAuthState } from "@/services/auth-store";
import type { DemoRole } from "@/types/demo";
import { navigation, type NavGroup } from "./navigation";

/**
 * Which school module (apps/api/src/modules/platform/modules.ts) each page
 * belongs to. Pages not listed (dashboards, settings, branding, children,
 * progress) are always available. Module switches are set per school by
 * the Super Admin and also enforced by the API.
 */
export const sectionModules: Record<string, string> = {
  "academic-years": "academics",
  classes: "academics",
  subjects: "academics",
  allocations: "academics",
  timetable: "academics",
  teachers: "people",
  students: "people",
  parents: "people",
  import: "import",
  announcements: "announcements",
  assignments: "assignments",
  homework: "assignments",
  attendance: "attendance",
  "leave-management": "leave",
  "leave-requests": "leave",
  results: "results",
  calendar: "calendar",
  messages: "messages",
  fees: "fees",
  performance: "insights",
  marketing: "insights",
  leads: "insights",
  recruitment: "insights",
  privacy: "privacy",
  audit: "audit",
  courses: "courses",
  assessments: "online-tests",
  quizzes: "online-tests",
  "daily-quiz": "online-tests",
  "ai-tools": "ai-tools",
  "ai-homework-helper": "ai-tools",
  "ai-notes": "ai-tools",
  "doubt-board": "doubt-board",
};

/**
 * Whether a page is open to this workspace. Only API sessions carry module
 * switches; the browser demo and the platform console show everything.
 */
export function useSectionAllowed(role: DemoRole) {
  const { session } = useAuthState();
  const modules =
    role !== "super-admin" && session?.api && session.role === role
      ? session.api.modules
      : undefined;
  return (slug: string) => {
    const key = sectionModules[slug];
    return !modules || !key || modules.includes(key);
  };
}

/** The role's navigation without switched-off modules (and empty groups). */
export function useNavigation(role: DemoRole): NavGroup[] {
  const allowed = useSectionAllowed(role);
  return navigation[role]
    .map((group) => ({
      ...group,
      items: group.items.filter((entry) => allowed(entry.slug)),
    }))
    .filter((group) => group.items.length);
}

/**
 * Pages already backed by the server for client schools (Phase 3a). Other
 * pages show a notice until their module moves to the server, so a client
 * school's records never sit in a browser.
 */
export const serverReadySections = new Set([
  "",
  "academic-years",
  "classes",
  "subjects",
  "allocations",
  "timetable",
  "teachers",
  "students",
  "parents",
  "announcements",
  "branding",
  "roles",
]);

/** True when this page isn't on the server yet for a client school. */
export function useClientPending(role: DemoRole) {
  const { session } = useAuthState();
  const client = !!session?.api?.client && session.role === role;
  return (slug: string) => client && !serverReadySections.has(slug);
}
