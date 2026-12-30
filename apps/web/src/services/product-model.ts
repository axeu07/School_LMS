import type { SchoolId } from "@/types/demo";

/**
 * Products LessonBox sells from one platform. A product is a set of DEFAULTS
 * for a school (modules, who signs in, which dashboard), not a plan, a price
 * or a restriction: the Super Admin can change any of it for any school.
 *
 * The API runs this same file (apps/api/scripts/sync-lms-models.js copies it
 * to modules/platform/lms), so the browser demo and client schools on the
 * server get the same defaults.
 */
export const productTypes = ["school", "preschool", "custom"] as const;
export type ProductType = (typeof productTypes)[number];

/** Roles that may or may not sign in at a school. School Admins always do. */
export const signInRoleKeys = ["teacher", "student", "parent"] as const;
export type SignInRole = (typeof signInRoleKeys)[number];
export type DashboardKind = "standard" | "preschool";

/**
 * Day-care and safety modules (first built for the preschool). Each is an
 * independent module that any product can switch on. Their records are
 * still browser-only (demo schools); a client school sees them as "being
 * connected" until their server modules are built.
 */
export const careModules = [
  "daily-diary",
  "pickup",
  "health",
  "transport",
  "emergency",
] as const;
export type CareModule = (typeof careModules)[number];

/**
 * Modules no product switches on by itself: the Super Admin opts each
 * school in (the CRM, which needs the school's website connected).
 */
export const optInModules = ["crm"] as const;

export const productCatalog = {
  school: {
    label: "School LMS",
    description: "K-12 schools: every standard module.",
    modulesOff: [],
    modulesOn: [],
    signInRoles: ["teacher", "student", "parent"],
    dashboard: "standard",
  },
  // Every page the preschool app hides belongs to one of the modules it
  // switches off, and no preschool role uses them.
  preschool: {
    label: "Preschool LMS",
    description:
      "Kindergartens and day care: daily care and safety, no homework, exams, online tests or K-12 tools, and children don't sign in.",
    modulesOff: [
      "assignments",
      "results",
      "online-tests",
      "courses",
      "doubt-board",
      "insights",
      "ai-tools",
      "alumni",
    ],
    modulesOn: careModules,
    signInRoles: ["teacher", "parent"],
    dashboard: "preschool",
  },
  custom: {
    label: "Custom LMS",
    description:
      "Hybrid schools and one-off agreements: starts like the School LMS, then tailored.",
    // Phase 4C: alumni is opt-in for custom schools (approved 2026-12-05).
    modulesOff: ["alumni"],
    modulesOn: [],
    signInRoles: ["teacher", "student", "parent"],
    dashboard: "standard",
  },
} as const;

export function isProductType(value: unknown): value is ProductType {
  return (productTypes as readonly unknown[]).includes(value);
}

/** The stored product, falling back to the School LMS for unknown values. */
export function productOf(value: unknown): ProductType {
  return isProductType(value) ? value : "school";
}

/**
 * The product each demo school runs as. The API seeds the same products, so
 * a demo school looks the same in the browser demo and signed in.
 */
export const demoSchoolProducts: Record<SchoolId, ProductType> = {
  westfield: "preschool",
  harborview: "school",
  cedar: "school",
};

/**
 * Modules a demo school shows on top of its product's defaults, with
 * read-only sample records: the Oak & Ivy Demo shows the CRM.
 */
export const demoSchoolModulesOn: Partial<Record<SchoolId, string[]>> = {
  westfield: ["crm"],
};

/**
 * Whether a module is on by default for a product: off when the product
 * switches it off, care modules only when the product switches them on,
 * everything else on. (The API's `defaultOn` applies the same rules to its
 * full module catalogue.)
 */
export function moduleOnByDefault(key: string, product: unknown) {
  const defaults = productCatalog[productOf(product)];
  if ((defaults.modulesOff as readonly string[]).includes(key)) return false;
  if ((optInModules as readonly string[]).includes(key)) return false;
  if ((careModules as readonly string[]).includes(key))
    return (defaults.modulesOn as readonly string[]).includes(key);
  return true;
}
