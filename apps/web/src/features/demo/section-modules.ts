import type { ProductView } from "@/features/preschool/config";
import type { DemoRole } from "@/types/demo";
import { navigationFor, type NavGroup } from "./navigation";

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
  // Care and safety modules (browser-only records for now; see
  // serverReadySections in school-modules.ts).
  "daily-diary": "daily-diary",
  pickup: "pickup",
  health: "health",
  transport: "transport",
  emergency: "emergency",
  // Phase 4C. Exits & Graduation is a People page: graduating and recording
  // exits work whether or not the alumni module is on.
  exits: "people",
  alumni: "alumni",
  "alumni-community": "alumni",
  "alumni-import": "alumni",
  "alumni-profile": "alumni",
  "alumni-events": "alumni",
  "alumni-opportunities": "alumni",
  "alumni-network": "alumni",
  "alumni-privacy": "alumni",
  // CRM (off unless the Super Admin switches it on for the school)
  "crm-overview": "crm",
  "crm-leads": "crm",
  "crm-newsletter": "crm",
  "crm-settings": "crm",
};

/**
 * Pages another module replaces when it is on: a school with the CRM has
 * one Leads page, in the CRM, instead of the Insights preview.
 */
export const replacedBy: Record<string, string> = { leads: "crm" };

/** Every module a page belongs to. */
export const pageModules = [...new Set(Object.values(sectionModules))];

/** Whether a page's module is switched on for the school. */
export function pageOpen(view: ProductView, slug: string) {
  const key = sectionModules[slug];
  const replacement = replacedBy[slug];
  if (replacement && view.moduleOn(replacement)) return false;
  return !key || view.moduleOn(key);
}

/**
 * A role's menu at a school: the pages whose modules are switched on (and,
 * for a custom role, that its permissions open), without empty groups. No
 * view (the platform console): every page.
 */
export function menuFor(
  role: DemoRole,
  view: ProductView | undefined,
  permitted: (slug: string) => boolean = () => true,
): NavGroup[] {
  return navigationFor(role, view?.preschool)
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (entry) =>
          (!view || pageOpen(view, entry.slug)) && permitted(entry.slug),
      ),
    }))
    .filter((group) => group.items.length);
}
