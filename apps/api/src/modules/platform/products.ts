import type { ModuleKey } from "./modules";

/**
 * Products ACADMAXIS sells from the same platform. A product is a set of
 * DEFAULTS for a school (modules, who signs in, which dashboard), not a plan,
 * a price or a restriction: the Super Admin can change any of it for any
 * school. A school's own choices are stored on the school and win over its
 * product; whatever it hasn't chosen follows the product.
 */
export const productTypes = ["school", "preschool", "custom"] as const;
export type ProductType = (typeof productTypes)[number];

/** Roles that may or may not sign in at a school. School Admins always do. */
export const signInRoleKeys = ["teacher", "student", "parent"] as const;
export type SignInRole = (typeof signInRoleKeys)[number];

/** Dashboards a school can use. */
export const dashboards = {
  standard: { label: "Standard (K-12)", available: true },
  // Arrives with the preschool modules; until then the standard dashboard shows.
  preschool: { label: "Preschool", available: false },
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

export const productCatalog = {
  school: {
    label: "School LMS",
    description: "K-12 schools: every standard module.",
    modulesOff: [],
    modulesOn: [],
    signInRoles: ["teacher", "student", "parent"],
    dashboard: "standard",
  },
  // Every page the preschool app hides belongs to one of these modules, and
  // no preschool role uses them, so the defaults reproduce its menus.
  preschool: {
    label: "Preschool LMS",
    description:
      "Kindergartens and day care: no homework, exams, online tests or K-12 tools, and children don't sign in.",
    modulesOff: [
      "assignments",
      "results",
      "online-tests",
      "courses",
      "doubt-board",
      "insights",
      "ai-tools",
    ],
    modulesOn: [],
    signInRoles: ["teacher", "parent"],
    dashboard: "preschool",
  },
  custom: {
    label: "Custom LMS",
    description:
      "Hybrid schools and one-off agreements: starts like the School LMS, then tailored.",
    modulesOff: [],
    modulesOn: [],
    signInRoles: ["teacher", "student", "parent"],
    dashboard: "standard",
  },
} as const satisfies Record<ProductType, Product>;

export function isProductType(value: unknown): value is ProductType {
  return (productTypes as readonly unknown[]).includes(value);
}

/** The stored product, falling back to the School LMS for unknown values. */
export function productOf(value: unknown): ProductType {
  return isProductType(value) ? value : "school";
}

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
    (experience.signInRoles as readonly string[]).includes(role)
  );
}
