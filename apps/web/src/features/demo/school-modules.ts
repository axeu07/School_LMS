"use client";

import { createContext, useContext } from "react";
import { useAuthState } from "@/services/auth-store";
import type { DemoRole } from "@/types/demo";
import { workspaceView, type ProductView } from "@/features/preschool/config";
import type { NavGroup } from "./navigation";
import { menuFor, pageOpen } from "./section-modules";

export { pageModules, sectionModules } from "./section-modules";

/**
 * The product view of the workspace on screen (DemoProvider sets it from the
 * selected school): its product, modules and experience.
 */
export const ProductViewContext = createContext<ProductView | null>(null);

/**
 * The school's product view for a role: the workspace's, or outside one,
 * the role's server session (or the demo defaults).
 */
export function useProductView(role: DemoRole): ProductView {
  const { session } = useAuthState();
  const shown = useContext(ProductViewContext);
  return shown ?? workspaceView(role, undefined, session);
}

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
  // 4B.4 pickup, 4B.6 transport
  pickup: ["pickup.read", "pickup.verify", "pickup.manage"],
  transport: ["transport.read", "transport.manage", "transport.events.record"],
  audit: ["audit.read"],
  assessments: [
    "assessments.read",
    "assessments.manage",
    "assessments.attempt",
  ],
  quizzes: ["assessments.read", "assessments.attempt"],
  "daily-quiz": ["assessments.attempt"],
  "doubt-board": ["doubts.post", "doubts.answer"],
  // 4B.2 daily diary
  "daily-diary": ["diary.read", "diary.write"],
  // 4B.3 health and 4B.5 emergency
  health: ["health.read", "health.manage", "incidents.report"],
  emergency: ["emergency.read", "emergency.broadcast", "emergency.contacts"],
  // Phase 4C
  exits: ["people.manage"],
  alumni: ["alumni.read", "alumni.manage"],
  "alumni-community": ["alumni.read", "alumni.manage"],
  "alumni-import": ["alumni.manage"],
  // Support staff
  "support-staff": ["staff.read", "staff.manage", "payroll.manage"],
  "staff-attendance": ["staff.manage"],
  "attendance-settings": ["staff.manage"],
  payroll: ["payroll.manage"],
  "staff-tasks": ["staff.read"],
  tasks: ["staff.self"],
  "my-attendance": ["staff.self"],
  // Every teacher checks in, whatever their custom role allows.
  "teacher/my-attendance": [],
  payslips: ["staff.self"],
  // Vendors
  vendors: ["vendors.manage"],
  "vendor-orders": ["vendors.manage", "vendors.self"],
  "vendor-messages": ["vendors.manage", "vendors.self"],
  // CRM
  "crm-overview": ["crm.read"],
  "crm-leads": ["crm.read"],
  "crm-newsletter": ["crm.read"],
  "crm-settings": ["crm.settings"],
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
    return (
      !custom || !needed?.length || needed.some((code) => custom.includes(code))
    );
  };
}

/**
 * Whether a page is open to this workspace: its module is switched on for the
 * school (the server session's modules, or a demo school's product
 * defaults). The platform console shows everything. A custom role also needs
 * a permission that opens the page.
 */
export function useSectionAllowed(role: DemoRole) {
  const permitted = useSectionPermitted(role);
  const view = useProductView(role);
  return (slug: string) =>
    (role === "super-admin" || pageOpen(view, slug)) && permitted(slug);
}

/** Whether a module is on for this workspace's school. */
export function useModuleOn(role: DemoRole, key: string) {
  const view = useProductView(role);
  return role === "super-admin" || view.moduleOn(key);
}

/** The role's navigation without switched-off modules (and empty groups). */
export function useNavigation(role: DemoRole): NavGroup[] {
  const permitted = useSectionPermitted(role);
  const view = useProductView(role);
  return menuFor(role, role === "super-admin" ? undefined : view, permitted);
}

/**
 * Pages already backed by the server for client schools. Other pages show a
 * notice until their module moves to the server, so a client school's
 * records never sit in a browser. The care and safety pages (daily diary,
 * pickup, health, transport, emergency) are not here: their records are
 * browser-only until their server modules are built.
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
  // 4B.2 daily diary (modules/diary on the server)
  "daily-diary",
  // 4B.3 health and 4B.5 emergency
  "health",
  "emergency",
  // 4B.4 pickup, 4B.6 transport
  "pickup",
  "transport",
  // Phase 4C alumni (modules/alumni on the server)
  "exits",
  "alumni",
  "alumni-community",
  "alumni-import",
  "alumni-profile",
  "alumni-events",
  "alumni-opportunities",
  "alumni-network",
  "alumni-privacy",
  // Support staff (modules/staff on the server)
  "support-staff",
  "staff-attendance",
  "attendance-settings",
  "payroll",
  "staff-tasks",
  "tasks",
  "my-attendance",
  "payslips",
  // Vendors (modules/vendors on the server)
  "vendors",
  "vendor-orders",
  "vendor-messages",
  // CRM (modules/crm on the server)
  "crm-overview",
  "crm-leads",
  "crm-newsletter",
  "crm-settings",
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
