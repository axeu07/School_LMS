import type { SchoolPlan } from "../../generated/prisma/client";

/**
 * School modules a plan can include. Keys follow the web app's modules
 * (features/demo/navigation.ts). Plans follow the Super Admin
 * "Subscriptions" page (features/demo/pages/preview-pages.tsx).
 *
 * Entitlements are stored and reported but NOT enforced until
 * ENTITLEMENTS_ENFORCED=true. Before switching that on, confirm the plan
 * for the modules marked "unconfirmed" below: the Subscriptions page does
 * not list them, so for now every plan includes them.
 */
export const featureCatalog = {
  academics: "Academic years, classes, subjects, allocations and timetable",
  people: "Students, teachers, parents and guardians",
  attendance: "Attendance",
  announcements: "Announcements",
  calendar: "School calendar",
  privacy: "Data, privacy and consent",
  audit: "Audit log",
  // Unconfirmed: not listed on the Subscriptions page.
  assignments: "Assignments and homework",
  results: "Exams and results",
  messages: "Communication",
  leave: "Leave management",
  courses: "Courses and lessons",
  import: "Bulk import",
  insights: "Performance, marketing, leads and recruitment insights",
  // Listed from Professional.
  "online-tests": "Online tests and quizzes",
  fees: "Fees and payments",
  "doubt-board": "Anonymous doubt board",
  "ai-tools": "AI teaching and homework tools",
  // Listed from Enterprise.
  "custom-domain": "Custom domain",
  "priority-support": "Priority support",
} as const;

export type FeatureKey = keyof typeof featureCatalog;
export const featureKeys = Object.keys(featureCatalog) as FeatureKey[];

const starter: FeatureKey[] = [
  "academics",
  "people",
  "attendance",
  "announcements",
  "calendar",
  "privacy",
  "audit",
  "assignments",
  "results",
  "messages",
  "leave",
  "courses",
  "import",
  "insights",
];
const professional: FeatureKey[] = [
  ...starter,
  "online-tests",
  "fees",
  "doubt-board",
  "ai-tools",
];

export const plans: Record<
  SchoolPlan,
  {
    name: string;
    features: FeatureKey[];
    /** null means unlimited. */
    limits: {
      students: number | null;
      storageGb: number;
      aiRequestsPerMonth: number;
    };
  }
> = {
  STARTER: {
    name: "Starter",
    features: starter,
    limits: { students: 750, storageGb: 50, aiRequestsPerMonth: 0 },
  },
  PROFESSIONAL: {
    name: "Professional",
    features: professional,
    limits: { students: 2000, storageGb: 200, aiRequestsPerMonth: 5000 },
  },
  ENTERPRISE: {
    name: "Enterprise",
    features: [...professional, "custom-domain", "priority-support"],
    limits: { students: null, storageGb: 1024, aiRequestsPerMonth: 20000 },
  },
};

export type FeatureOverrides = Partial<Record<FeatureKey, boolean>>;

/** Reads stored overrides, ignoring unknown keys and non-boolean values. */
export function readOverrides(value: unknown): FeatureOverrides {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: FeatureOverrides = {};
  for (const [key, on] of Object.entries(value as Record<string, unknown>))
    if (key in featureCatalog && typeof on === "boolean")
      result[key as FeatureKey] = on;
  return result;
}

/** The plan's features, with per-school switches applied on top. */
export function effectiveFeatures(
  plan: SchoolPlan,
  overrides: unknown,
): FeatureKey[] {
  const set = new Set(plans[plan].features);
  for (const [key, on] of Object.entries(readOverrides(overrides)))
    if (on) set.add(key as FeatureKey);
    else set.delete(key as FeatureKey);
  return featureKeys.filter((key) => set.has(key));
}
