/**
 * Demo schools and accounts. These mirror the web app's demo data
 * (apps/web/src/mocks/academics.ts, services/academic-seed.ts,
 * services/branding-model.ts and services/auth-model.ts) so the same
 * sign-ins work against the API. Keep them in step if the demo changes.
 */
import { demoSchoolProducts } from "../modules/platform/lms/product-model";
import type { ProductType } from "../modules/platform/products";

export const demoPassword = "Demo@1234";

export interface SeedPerson {
  key: string;
  name: string;
  email?: string;
  phone?: string;
  studentNumber?: string;
  role: "school-admin" | "teacher" | "staff" | "vendor" | "student" | "parent";
  /** People the demo lets sign in get the demo password; others get none. */
  canSignIn: boolean;
  /** For parents: keys of their children in the same school. */
  children?: string[];
}

export interface SeedSchool {
  slug: string;
  code: string;
  name: string;
  /** Matches apps/web/src/mocks/schools.ts. */
  location: string;
  /** The product the demo school runs as (services/product-model.ts). */
  productType: ProductType;
  /**
   * Earlier builds' demo sign-in prefixes (e.g. "westfield", "greenwood"): the
   * seed renames those demo accounts to the current prefix instead of adding
   * new ones.
   */
  legacyEmailPrefixes: string[];
  plan: "STARTER" | "PROFESSIONAL" | "ENTERPRISE";
  status: "ACTIVE" | "TRIAL";
  /**
   * Switches over the plan. Cedar is on Starter but its demo uses every
   * module, so the Professional modules stay on until plans are enforced.
   */
  featureOverrides?: Record<string, boolean>;
  theme: {
    primary: string;
    tagline: string;
    welcome: string;
    subdomain: string;
    /** A school look, e.g. "oak-ivy" (see branding.rules.ts). */
    preset?: string;
  };
  people: SeedPerson[];
}

function school(
  slug: string,
  code: string,
  name: string,
  account: Pick<
    SeedSchool,
    "location" | "plan" | "status" | "featureOverrides"
  >,
  theme: SeedSchool["theme"],
  names: {
    admin: string;
    teacher: string;
    substitute: string;
    parent: string;
    parentPhone: string;
    children: [string, string];
    /** The Class 10 demo student, who signs in with their own number. */
    senior: string;
  },
  /** Sign-in prefixes this school used before its current subdomain. */
  earlierPrefixes: string[] = [],
): SeedSchool {
  // Demo sign-ins start with the subdomain, as in apps/web/src/mocks/academics.ts
  // (emailPrefix), e.g. senior.teacher@example.test.
  const prefix = theme.subdomain;
  return {
    slug,
    code,
    name,
    ...account,
    productType: demoSchoolProducts[slug as keyof typeof demoSchoolProducts],
    legacyEmailPrefixes: [slug, ...earlierPrefixes].filter((p) => p !== prefix),
    theme,
    people: [
      {
        key: "admin",
        name: names.admin,
        email: prefix + ".admin@example.test",
        role: "school-admin",
        canSignIn: true,
      },
      {
        key: "teacher",
        name: names.teacher,
        email: prefix + ".teacher@example.test",
        role: "teacher",
        canSignIn: true,
      },
      {
        key: "teacher-2",
        name: names.substitute,
        email: prefix + ".faculty@example.test",
        role: "teacher",
        canSignIn: false,
      },
      {
        key: "staff",
        name: "Ramesh Kumar",
        email: prefix + ".staff@example.test",
        role: "staff",
        canSignIn: true,
      },
      {
        key: "vendor",
        name: "Rakesh Sharma",
        email: prefix + ".vendor@example.test",
        role: "vendor",
        canSignIn: true,
      },
      {
        key: "student-0",
        name: names.children[0],
        studentNumber: "ST-1",
        role: "student",
        canSignIn: true,
      },
      {
        key: "student-1",
        name: names.children[1],
        studentNumber: "ST-2",
        role: "student",
        canSignIn: false,
      },
      {
        key: "student-senior",
        name: names.senior,
        studentNumber: "ST-3",
        role: "student",
        canSignIn: true,
      },
      {
        key: "parent",
        name: names.parent,
        email: prefix + ".family@example.test",
        phone: names.parentPhone,
        role: "parent",
        canSignIn: true,
        children: ["student-0", "student-1"],
      },
      {
        key: "guardian",
        name: "Sam Rivera",
        email: prefix + ".guardian@example.test",
        role: "parent",
        canSignIn: false,
        children: ["student-0"],
      },
    ],
  };
}

export const seedSchools: SeedSchool[] = [
  school(
    "westfield",
    "PRE26",
    "Oak & Ivy Demo",
    { location: "Dehradun", plan: "PROFESSIONAL", status: "ACTIVE" },
    {
      primary: "#2447d8",
      preset: "oak-ivy",
      tagline: "Dehradun · Where little roots grow strong",
      welcome:
        "Welcome to the Oak & Ivy Demo. Sign in to follow your child's day.",
      subdomain: "preschool",
    },
    {
      admin: "Amelia Brooks",
      teacher: "Maya Patel",
      substitute: "Daniel Okafor",
      parent: "Jordan Chen",
      parentPhone: "+919820011001",
      children: ["Avery Chen", "Robin Chen"],
      senior: "Aarav Sharma",
    },
  ),
  school(
    "harborview",
    "SSD26",
    "Senior School Demo",
    { location: "Dehradun", plan: "PROFESSIONAL", status: "ACTIVE" },
    {
      primary: "#1d4f8c",
      tagline: "Dehradun · Nursery to Class 12",
      welcome:
        "Welcome to the Senior School Demo. Sign in for classes, homework, tests and results.",
      subdomain: "senior",
    },
    {
      admin: "Nisha Rao",
      teacher: "Leena Das",
      substitute: "Farah Iqbal",
      parent: "Dev Menon",
      parentPhone: "+919847022002",
      children: ["Kiran Menon", "Isha Menon"],
      senior: "Meera Iyer",
    },
    // Was Greenwood Public School (greenwood.admin@… and so on).
    ["greenwood"],
  ),
  school(
    "cedar",
    "CGC26",
    "Cedar Grove College",
    {
      location: "Bengaluru",
      plan: "STARTER",
      status: "TRIAL",
      featureOverrides: {
        "online-tests": true,
        fees: true,
        "doubt-board": true,
        "ai-tools": true,
      },
    },
    {
      primary: "#5b398f",
      tagline: "Grow with purpose",
      welcome: "Welcome to Cedar Grove College.",
      subdomain: "cedar",
    },
    {
      admin: "Rafael D'Souza",
      teacher: "Anika Shah",
      substitute: "Marcus Lee",
      parent: "Priya Mehta",
      parentPhone: "+919845033003",
      children: ["Neel Mehta", "Tara Mehta"],
      senior: "Rohan Verma",
    },
  ),
];

export const platformOwner = {
  name: "Morgan Reed",
  email: "platform.owner@example.test",
};
