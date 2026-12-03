import type { DemoRole, SchoolId } from "@/types/demo";

/**
 * Preschool mode applies per school. The schools listed in `schools` are
 * kindergartens, so only parents, teachers and the school office use the app
 * there, and everything listed here is hidden from their menus and
 * dashboards. Every other school gets the full K-12 LMS. Nothing is deleted:
 * the full menus stay in `fullNavigation`. Set `enabled` to false to bring the
 * full LMS back everywhere, or delete a slug below to bring back one page.
 */
export const preschool = {
  enabled: true,
  /** Children never sign in, so the student workspace is hidden. */
  hiddenRoles: ["student"] as DemoRole[],
  /** The schools that run as a preschool. */
  schools: ["westfield"] as SchoolId[],
  /** The floating assistant answers K-12 questions (homework, doubts, leads). */
  showAssistant: false,
  hiddenSections: {
    "super-admin": [],
    "school-admin": [
      "assignments",
      "results",
      "performance",
      "marketing",
      "leads",
      "recruitment",
    ],
    teacher: [
      "doubt-board",
      "courses",
      "assignments",
      "assessments",
      "ai-tools",
      "performance",
    ],
    student: [],
    parent: ["homework", "performance", "assessments"],
  } as Record<DemoRole, string[]>,
  /** Friendlier names for pages that stay visible. */
  renamed: {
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
  } as Record<string, { title: string; description: string }>,
};

/**
 * The schools offered in the demo: the preschool, and Greenwood Public School
 * (Nursery to Class 12) on the full K-12 LMS.
 */
export const demoSchools: SchoolId[] = ["westfield", "harborview"];

export function isPreschool(school: SchoolId | "platform" | undefined) {
  return (
    preschool.enabled &&
    !!school &&
    preschool.schools.includes(school as SchoolId)
  );
}

/**
 * Without a school: hidden only when no demo school offers the role, which is
 * what the static routes need. With a school: hidden in that school.
 */
export function roleHidden(role: DemoRole, school?: SchoolId | "platform") {
  if (!preschool.hiddenRoles.includes(role)) return false;
  if (school) return isPreschool(school);
  return demoSchools.every(isPreschool);
}

export function sectionHidden(role: DemoRole, slug: string, school?: SchoolId) {
  if (roleHidden(role, school)) return true;
  if (school)
    return isPreschool(school) && preschool.hiddenSections[role].includes(slug);
  return (
    demoSchools.every(isPreschool) &&
    preschool.hiddenSections[role].includes(slug)
  );
}
