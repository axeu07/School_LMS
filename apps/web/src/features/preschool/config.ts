import type { Session } from "@/services/auth-model";
import {
  demoSchoolModulesOn,
  demoSchoolProducts,
  moduleOnByDefault,
  productCatalog,
  productOf,
  type DashboardKind,
  type ProductType,
} from "@/services/product-model";
import type { DemoRole, SchoolId } from "@/types/demo";

/**
 * What a workspace's school runs as: its product, the modules switched on,
 * who signs in and its dashboard. Nothing here names a school: a signed-in
 * school's view comes from the server (its product, modules and experience,
 * set by the Super Admin), and a browser demo school's view from its
 * product's defaults (services/product-model.ts).
 */
export type ProductView = {
  product: ProductType;
  /** Whether a module is switched on for the school. */
  moduleOn: (key: string) => boolean;
  signInRoles: readonly string[];
  dashboard: DashboardKind;
  /** The preschool experience: care dashboards, preschool page names. */
  preschool: boolean;
};

/**
 * The schools offered in the demo: the Oak & Ivy Demo (Preschool LMS) and
 * the Senior School Demo (School LMS, Nursery to Class 12).
 */
export const demoSchools: SchoolId[] = ["westfield", "harborview"];

/** A browser demo school: its product's defaults. */
export function demoView(
  school: SchoolId | "platform" | undefined,
): ProductView {
  const product =
    school && school !== "platform"
      ? (demoSchoolProducts[school as SchoolId] ?? "school")
      : "school";
  const defaults = productCatalog[product];
  return {
    product,
    moduleOn: (key) =>
      !!demoSchoolModulesOn[school as SchoolId]?.includes(key) ||
      moduleOnByDefault(key, product),
    signInRoles: defaults.signInRoles,
    dashboard: defaults.dashboard,
    preschool: defaults.dashboard === "preschool",
  };
}

/** A school signed in on the server: what the Super Admin set for it. */
export function sessionView(api: NonNullable<Session["api"]>): ProductView {
  const product = productOf(api.product);
  const defaults = productCatalog[product];
  const dashboard = api.experience?.dashboard ?? defaults.dashboard;
  const modules = api.modules;
  return {
    product,
    moduleOn: (key) => !modules || modules.includes(key),
    signInRoles: api.experience?.signInRoles ?? defaults.signInRoles,
    dashboard,
    preschool: dashboard === "preschool",
  };
}

/** The view for a role's workspace: the role's server session, else the demo. */
export function workspaceView(
  role: DemoRole,
  school: SchoolId | "platform" | undefined,
  session: Session | null | undefined,
): ProductView {
  const api =
    role !== "super-admin" && session?.api && session.role === role
      ? session.api
      : undefined;
  return api ? sessionView(api) : demoView(school);
}

/**
 * Roles that don't sign in at a demo school (children, at a preschool). The
 * server enforces each signed-in school's own sign-in roles. Without a
 * school: hidden only when no demo school offers the role, which is what the
 * static routes need.
 */
export function roleHidden(role: DemoRole, school?: SchoolId | "platform") {
  // Support staff and vendors sign in at every school, like the School Admin.
  if (["super-admin", "school-admin", "staff", "vendor"].includes(role))
    return false;
  if (school === "platform") return false;
  // Phase 4C: alumni sign in wherever the alumni module is on.
  const hiddenAt = (id: SchoolId) =>
    role === "alumni"
      ? !demoView(id).moduleOn("alumni")
      : !demoView(id).signInRoles.includes(role);
  if (school) return hiddenAt(school);
  return demoSchools.every(hiddenAt);
}

/** Friendlier names for pages in the preschool experience. */
export const preschoolPageNames: Record<
  string,
  { title: string; description: string }
> = {
  "school-admin/subjects": {
    title: "Learning Areas",
    description: "Play-based learning areas such as numeracy and phonics.",
  },
  "school-admin/classes": {
    title: "Classes & Groups",
    description: "Nursery, LKG and UKG groups, capacity and class teachers.",
  },
  "school-admin/students": {
    title: "Children",
    description: "Every child enrolled at the school, with their class.",
  },
  "teacher/classes": {
    title: "My Classes",
    description: "Your groups and the children in each.",
  },
};
