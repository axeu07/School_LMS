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
 * The permissions that open each page (any one of them), for custom roles
 * ("role/slug" first, then the slug). A custom role sees only the pages its
 * permissions allow; pages not listed (dashboards, calendars to view,
 * announcements to read, courses, children, progress) are always shown.
 * Built-in roles keep their full workspace. The API enforces the same
 * permissions on every change.
 */
export const sectionPermissions: Record<string, string[]> = {
  "academic-years": ["classes.read", "classes.manage"],
  classes: ["classes.read", "classes.manage"],
  subjects: ["classes.read", "classes.manage"],
  allocations: ["classes.read", "classes.manage"],
  timetable: ["classes.read", "classes.manage"],
  teachers: ["people.read", "people.manage"],
  students: ["people.read", "people.manage"],
  parents: ["people.read", "people.manage"],
  import: ["import.run"],
  "school-admin/announcements": ["announcements.manage"],
  assignments: ["assignments.read", "assignments.manage", "assignments.submit"],
  homework: ["assignments.read", "assignments.submit"],
  attendance: ["attendance.read", "attendance.mark"],
  "leave-management": ["leave.approve"],
  "leave-requests": ["leave.request", "leave.approve"],
  results: ["results.read", "results.publish"],
  "school-admin/calendar": ["calendar.manage"],
  messages: ["messages.send"],
  fees: ["fees.read", "fees.manage", "fees.pay"],
  "school-admin/performance": ["insights.read"],
  "teacher/performance": [
    "insights.read",
    "results.read",
    "assignments.manage",
  ],
  "parent/performance": ["results.read", "assignments.read"],
  marketing: ["insights.read"],
  leads: ["insights.read"],
  recruitment: ["insights.read"],
  settings: ["school.settings.manage"],
  branding: ["school.settings.manage"],
  roles: ["roles.manage"],
  "school-admin/privacy": ["consent.manage"],
  "parent/privacy": ["consent.respond"],
  audit: ["audit.read"],
  assessments: [
    "assessments.read",
    "assessments.manage",
    "assessments.attempt",
  ],
  quizzes: ["assessments.read", "assessments.attempt"],
  "daily-quiz": ["assessments.attempt"],
  "doubt-board": ["doubts.post", "doubts.answer"],
};

/** Whether this workspace's custom role holds a permission that opens the page. */
export function useSectionPermitted(role: DemoRole) {
  const { session } = useAuthState();
  const custom =
    role !== "super-admin" && session?.api?.customRole && session.role === role
      ? session.api.permissions
      : undefined;
  return (slug: string) => {
    const needed =
      sectionPermissions[role + "/" + slug] ?? sectionPermissions[slug];
    return !custom || !needed || needed.some((code) => custom.includes(code));
  };
}

/**
 * Whether a page is open to this workspace. Only API sessions carry module
 * switches; the browser demo and the platform console show everything. A
 * custom role also needs a permission that opens the page.
 */
export function useSectionAllowed(role: DemoRole) {
  const { session } = useAuthState();
  const permitted = useSectionPermitted(role);
  const modules =
    role !== "super-admin" && session?.api && session.role === role
      ? session.api.modules
      : undefined;
  return (slug: string) => {
    const key = sectionModules[slug];
    return (!modules || !key || modules.includes(key)) && permitted(slug);
  };
}

/** Whether a module is on for this workspace (always, outside API sessions). */
export function useModuleOn(role: DemoRole, key: string) {
  const { session } = useAuthState();
  return !(
    role !== "super-admin" &&
    session?.api &&
    session.role === role &&
    session.api.modules &&
    !session.api.modules.includes(key)
  );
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
 * Pages already backed by the server for client schools (Phases 3a and
 * 3b). Other pages show a notice until their module moves to the server, so
 * a client school's records never sit in a browser.
 */
export const serverReadySections = new Set([
  "calendar",
  "messages",
  "doubt-board",
  "courses",
  "assessments",
  "quizzes",
  "daily-quiz",
  "results",
  "progress",
  "performance",
  "assignments",
  "homework",
  "attendance",
  "leave-management",
  "leave-requests",
  "import",
  "privacy",
  "children",
  "settings",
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
  // The School Admin's audit log reads the server trail (GET /audit-events).
  "audit",
  // Phase 4
  "fees",
]);

/** True in a signed-in client school, whose records live on the server. */
export function useIsClientSchool() {
  const { session } = useAuthState();
  return !!session?.api?.client;
}

/** True when this page isn't on the server yet for a client school. */
export function useClientPending(role: DemoRole) {
  const { session } = useAuthState();
  const client = !!session?.api?.client && session.role === role;
  return (slug: string) => client && !serverReadySections.has(slug);
}
