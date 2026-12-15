import type { ModuleKey } from "./modules";
import {
  productCatalog as sharedCatalog,
  productOf,
  signInRoleKeys,
  type ProductType,
  type SignInRole,
} from "./lms/product-model";

/**
 * Products LessonBox sells from the same platform. A product is a set of
 * DEFAULTS for a school (modules, who signs in, which dashboard), not a plan,
 * a price or a restriction: the Super Admin can change any of it for any
 * school. A school's own choices are stored on the school and win over its
 * product; whatever it hasn't chosen follows the product.
 */
export {
  isProductType,
  productOf,
  productTypes,
  signInRoleKeys,
  type ProductType,
  type SignInRole,
} from "./lms/product-model";

/** Dashboards a school can use. */
export const dashboards = {
  standard: { label: "Standard (K-12)", available: true },
  // The preschool dashboards read the care modules, all server-backed since
  // Phase 4B.7 (demo schools read their browser records).
  preschool: { label: "Preschool", available: true },
} as const;
export type Dashboard = keyof typeof dashboards;

type Product = {
  label: string;
  description: string;
  /** Standard modules this product switches off by default. */
  modulesOff: readonly ModuleKey[];
  /** `custom` catalogue modules this product switches on by default. */
  modulesOn: readonly ModuleKey[];
  signInRoles: readonly SignInRole[];
  dashboard: Dashboard;
};

/**
 * The catalogue itself is shared with the web app (services/product-model.ts,
 * copied by scripts/sync-lms-models.js); this checks it against the API's
 * module keys.
 */
export const productCatalog = sharedCatalog satisfies Record<
  ProductType,
  Product
>;

/** A school's own experience choices; unset fields follow its product. */
export type ExperienceChoices = {
  signInRoles?: SignInRole[];
  dashboard?: Dashboard;
};

/** Stored choices, ignoring anything unknown or malformed. */
export function readExperience(value: unknown): ExperienceChoices {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const result: ExperienceChoices = {};
  if (Array.isArray(raw.signInRoles))
    result.signInRoles = signInRoleKeys.filter((key) =>
      (raw.signInRoles as unknown[]).includes(key),
    );
  if (typeof raw.dashboard === "string" && raw.dashboard in dashboards)
    result.dashboard = raw.dashboard as Dashboard;
  return result;
}

/** The experience a school's users get: its choices over its product. */
export function effectiveExperience(product: unknown, stored: unknown) {
  const defaults = productCatalog[productOf(product)];
  const choices = readExperience(stored);
  return {
    signInRoles: [...(choices.signInRoles ?? defaults.signInRoles)],
    dashboard: choices.dashboard ?? defaults.dashboard,
  };
}
export type Experience = ReturnType<typeof effectiveExperience>;

/** True when a profile of this workspace role may sign in at the school. */
export function roleSignsIn(experience: Experience, role: string) {
  return (
    role === "school-admin" ||
    // Support staff (guards, wardens…) sign in at every school.
    role === "staff" ||
    // Vendors do too: the school office adds them.
    role === "vendor" ||
    // Alumni sign in wherever the alumni module is on (checked with the
    // modules); the product experience does not list them.
    role === "alumni" ||
    (experience.signInRoles as readonly string[]).includes(role)
  );
}
