import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) {
      return next(
        new URL("../src/" + specifier.slice(2) + ".ts", import.meta.url).href,
        context,
      );
    }
    if (
      specifier.startsWith("./") &&
      !specifier.endsWith(".ts") &&
      context.parentURL?.endsWith(".ts")
    ) {
      return next(specifier + ".ts", context);
    }
    return next(specifier, context);
  },
});

const source = (path) =>
  readFile(new URL("../src/" + path, import.meta.url), "utf8");

const { fullNavigation, navigationFor, navItems, findNavItem, roleHref } =
  await import("../src/features/demo/navigation.ts");
const { menuFor } = await import("../src/features/demo/section-modules.ts");
const { demoView, roleHidden, sessionView } =
  await import("../src/features/preschool/config.ts");
const { academicSeed } = await import("../src/services/academic-seed.ts");
const {
  answerDoubt,
  decodeDoubtState,
  doubtSeed,
  doubtsFor,
  postDoubt,
  toggleDoubtVote,
} = await import("../src/services/doubt-model.ts");
const { sectionSummary, studentSummary } =
  await import("../src/services/insights.ts");
const { reviewAssignment, submitAssignment } =
  await import("../src/services/assignment-model.ts");

const roles = [
  "super-admin",
  "school-admin",
  "teacher",
  "staff",
  "student",
  "parent",
  "vendor",
];
/** The complete K-12 menus, kept in code while preschool mode hides parts. */
const fullExpected = {
  "super-admin": [
    "Dashboard",
    "Schools",
    "Subscriptions",
    "Platform Analytics",
    "White-Label Branding",
    "Platform Settings",
  ],
  "school-admin": [
    "Dashboard",
    "Academic Years",
    "Classes & Sections",
    "Subjects",
    "Teacher Allocations",
    "Timetable",
    "Teachers",
    "Students",
    "Parents & Guardians",
    "Bulk Import",
    "Exits & Graduation",
    "Support Staff",
    "Staff Attendance",
    "Payroll",
    "Staff Tasks",
    "Vendors",
    "Vendor Orders",
    "Vendor Messages",
    "CRM Overview",
    "Leads",
    "Newsletter",
    "Website Settings",
    "Alumni Directory",
    "Alumni Events & Mentoring",
    "Import Alumni",
    "Announcements",
    "Assignments",
    "Attendance",
    "Exams & Results",
    "Leave Management",
    "School Calendar",
    "Communication",
    "Fees & Payments",
    "Performance Analytics",
    "Marketing Insights",
    "Leads & Deals",
    "Recruitment",
    "School Settings",
    "Attendance Settings",
    "School Branding",
    "Roles & Permissions",
    "Data & Privacy",
    "Audit Log",
  ],
  teacher: [
    "Dashboard",
    "Anonymous Doubt Board",
    "Weekly Timetable",
    "Assigned Classes",
    "Courses & Lessons",
    "Assignments",
    "Attendance",
    "My Attendance",
    "Leave Requests",
    "School Calendar",
    "Parent Messages",
    "Support Staff",
    "Staff Tasks",
    "Assessments & Quizzes",
    "AI Teaching Tools",
    "Class Performance",
    "Announcements",
  ],
  staff: ["Dashboard", "Tasks", "My Attendance", "My Payslips"],
  vendor: ["Dashboard", "Orders", "Messages"],
  student: [
    "Dashboard",
    "Anonymous Doubt Board",
    "My Courses",
    "My Timetable",
    "Assignments",
    "Quizzes & Assessments",
    "Attendance",
    "Leave Requests",
    "School Calendar",
    "AI Homework Helper",
    "AI Notes & Revision",
    "Daily Revision Quiz",
    "My Progress",
    "Announcements",
  ],
  parent: [
    "Dashboard",
    "My Children",
    "Attendance",
    "Child Leave Requests",
    "School Calendar",
    "Homework & Assignments",
    "Academic Performance",
    "Assessments",
    "Fees",
    "Consent & Privacy",
    "Alumni Profile",
    "Announcements",
    "Messages",
  ],
};

/** What each role sees at the preschool demo (westfield). */
const expected = {
  "super-admin": fullExpected["super-admin"],
  "school-admin": [
    "Dashboard",
    "Daily Diaries",
    "Pickup & Gate Log",
    "Health Records",
    "Transport & Fleet",
    "Emergency Broadcasts",
    "Academic Years",
    "Classes & Groups",
    "Learning Areas",
    "Teacher Allocations",
    "Timetable",
    "Teachers",
    "Children",
    "Parents & Guardians",
    "Bulk Import",
    "Exits & Graduation",
    "Support Staff",
    "Staff Attendance",
    "Payroll",
    "Staff Tasks",
    "Vendors",
    "Vendor Orders",
    "Vendor Messages",
    "CRM Overview",
    "Leads",
    "Newsletter",
    "Website Settings",
    "Announcements",
    "Attendance",
    "Leave Management",
    "School Calendar",
    "Communication",
    "Fees & Payments",
    "School Settings",
    "Attendance Settings",
    "School Branding",
    "Roles & Permissions",
    "Data & Privacy",
    "Audit Log",
  ],
  teacher: [
    "Dashboard",
    "Daily Diary",
    "Check-in & Pickup",
    "Health & Incidents",
    "Vehicle Tracking",
    "Emergency & Alerts",
    "Weekly Timetable",
    "My Classes",
    "School Calendar",
    "Attendance",
    "My Attendance",
    "Leave Requests",
    "Announcements",
    "Parent Messages",
    "Support Staff",
    "Staff Tasks",
  ],
  student: [],
  staff: ["Dashboard", "Tasks", "My Attendance", "My Payslips"],
  vendor: ["Dashboard", "Orders", "Messages"],
  parent: [
    "Dashboard",
    "Daily Diary",
    "Pickup & Drop",
    "Health & Medical",
    "Bus Tracking",
    "Emergency Contacts",
    "My Children",
    "Attendance",
    "Child Leave Requests",
    "Fees",
    "School Calendar",
    "Consent & Privacy",
    "Announcements",
    "Messages",
  ],
};

test("the full K-12 menus are kept, and every page still has a route", async () => {
  const pages = await source("features/demo/section-page.tsx");
  for (const role of roles) {
    const titles = fullNavigation[role].flatMap((group) =>
      group.items.map((item) => item.title),
    );
    assert.deepEqual([...titles].sort(), [...fullExpected[role]].sort(), role);
    for (const group of fullNavigation[role])
      for (const item of group.items)
        if (item.slug)
          assert.ok(
            pages.includes('"' + role + "/" + item.slug + '"'),
            role + "/" + item.slug + " still has a page",
          );
  }
});

const P = "westfield"; // the preschool demo (Preschool LMS)
const K12 = "harborview"; // the Senior School Demo (School LMS)

/**
 * A role's pages at a demo school: its menu with the school's modules (its
 * product's defaults). Nothing is decided by the school's name.
 */
const menu = (role, school) =>
  menuFor(role, demoView(school)).flatMap((group) =>
    group.items.map((item) => ({ ...item, group: group.label })),
  );
const inMenu = (role, slug, school) =>
  menu(role, school).find((item) => item.slug === slug);

test("the preschool hides the student workspace and K-12 pages", () => {
  assert.equal(demoView(P).product, "preschool");
  assert.equal(roleHidden("student", P), true);
  const teacher = menu("teacher", P).map((item) => item.slug);
  for (const slug of ["doubt-board", "assessments", "ai-tools", "courses"])
    assert.ok(!teacher.includes(slug), slug);
  const parent = menu("parent", P).map((item) => item.slug);
  for (const slug of ["homework", "performance", "assessments"])
    assert.ok(!parent.includes(slug), slug);
  for (const role of ["school-admin", "teacher", "parent"])
    for (const slug of [
      "daily-diary",
      "pickup",
      "health",
      "transport",
      "emergency",
    ])
      assert.ok(inMenu(role, slug, P), role + "/" + slug);
  // Preschool names, and the care pages right below the dashboard.
  assert.equal(inMenu("school-admin", "students", P).title, "Children");
  assert.equal(menu("parent", P)[1].slug, "daily-diary");
});

/** Opt-in pages: no product has the CRM until the Super Admin switches it on. */
const optInTitles = ["CRM Overview", "Leads", "Newsletter", "Website Settings"];

test("Senior School Demo gets the full K-12 menus and no preschool pages", () => {
  for (const role of roles)
    assert.deepEqual(
      menu(role, K12)
        .map((item) => item.title)
        .sort(),
      [...fullExpected[role]]
        .filter((title) => role !== "school-admin" || !optInTitles.includes(title))
        .sort(),
      role,
    );
  for (const slug of ["doubt-board", "assessments", "ai-tools", "courses"])
    assert.ok(inMenu("teacher", slug, K12), slug);
  assert.ok(inMenu("student", "ai-homework-helper", K12));
  assert.equal(inMenu("parent", "daily-diary", K12), undefined);
  assert.equal(roleHidden("student", K12), false);
});

test("the same menus follow a school's modules, not its name", () => {
  const view = (product, modules) => ({
    ...demoView(K12),
    product,
    moduleOn: (key) => modules.includes(key),
  });
  // A School LMS that bought bus tracking gets only that care page, at the end.
  const k12 = demoView(K12);
  const withBus = {
    ...k12,
    moduleOn: (key) => key === "transport" || k12.moduleOn(key),
  };
  const parent = menuFor("parent", withBus).flatMap((group) => group.items);
  assert.equal(parent.at(-1).slug, "transport");
  assert.ok(!parent.some((item) => item.slug === "daily-diary"));
  // No modules but the foundation: only always-open pages remain.
  const bare = menuFor("teacher", view("custom", ["academics", "people"]))
    .flatMap((group) => group.items)
    .map((item) => item.slug);
  assert.ok(!bare.includes("attendance"));
  assert.ok(!bare.includes("daily-diary"));
  assert.ok(bare.includes(""));
});

test("every page at either school has a static route", () => {
  for (const role of roles) {
    const all = navItems(role).map((item) => item.slug);
    for (const school of [P, K12])
      for (const item of menu(role, school))
        assert.ok(all.includes(item.slug), role + "/" + item.slug);
  }
});

test("each role has its required menu, with Dashboard first", () => {
  for (const role of roles) {
    if (roleHidden(role, P)) continue; // children don't sign in
    const items = menu(role, P);
    assert.equal(items[0].slug, "", role + " starts with Dashboard");
    assert.deepEqual(
      [...items.map((item) => item.title)].sort(),
      [...expected[role]].sort(),
      role,
    );
    assert.equal(
      new Set(items.map((item) => item.slug)).size,
      items.length,
      role + " slugs are unique",
    );
  }
});

test("every menu item is a dedicated route with a rendered page", async () => {
  const pages = await source("features/demo/section-page.tsx");
  for (const role of roles) {
    for (const item of navItems(role)) {
      const href = roleHref(role, item.slug);
      assert.match(href, /^\/demo\/[a-z-]+(\/[a-z-]+)?$/);
      assert.ok(!href.includes("#"), href + " is not an anchor");
      if (item.slug)
        assert.ok(
          pages.includes('"' + role + "/" + item.slug + '"'),
          role + "/" + item.slug + " has a page",
        );
    }
  }
  assert.equal(findNavItem("teacher", "missing"), undefined);
});

test("sidebar and dashboard links use routes, not scrolling anchors", async () => {
  for (const file of [
    "features/demo/dashboard-navigation.tsx",
    "features/demo/overview.tsx",
    "features/demo/dashboard-widgets.tsx",
  ]) {
    const text = await source(file);
    assert.doesNotMatch(text, /href=\{?["'`]#/, file);
    assert.doesNotMatch(text, /"#" \+/, file);
  }
  const sidebar = await source("features/demo/dashboard-navigation.tsx");
  assert.match(sidebar, /usePathname/);
  assert.match(sidebar, /aria-current/);
});

test("preview pages are labelled, and live pages never render previews", async () => {
  const previews = await source("features/demo/pages/preview-pages.tsx");
  const exported = previews.match(/export function \w+Preview\(/g) ?? [];
  const notices = previews.match(/<PreviewNotice/g) ?? [];
  assert.equal(notices.length, exported.length, "each preview shows a notice");
  // Map every "role/slug" case to the component it renders.
  const pages = await source("features/demo/section-page.tsx");
  const rendered = new Map();
  let pending = [];
  for (const line of pages.split("\n")) {
    const caseMatch = line.match(/case "([a-z-]+\/[a-z-]+)":/);
    if (caseMatch) pending.push(caseMatch[1]);
    const returnMatch = line.match(/return <(\w+)/);
    if (returnMatch && pending.length) {
      for (const key of pending) rendered.set(key, returnMatch[1]);
      pending = [];
    }
  }
  for (const role of roles)
    for (const group of [
      ...navigationFor(role, true),
      ...navigationFor(role, false),
    ])
      for (const item of group.items) {
        assert.ok(["live", "preview"].includes(item.status));
        if (!item.slug) continue;
        const component = rendered.get(role + "/" + item.slug);
        assert.equal(
          component.endsWith("Preview"),
          item.status === "preview",
          role + "/" + item.slug + " renders " + component,
        );
      }
});

const school = academicSeed.schools.westfield;
const student = {
  school: "westfield",
  role: "student",
  person: "westfield-student-0",
};
const teacher = { ...student, role: "teacher", person: "westfield-teacher" };
const allocation = "westfield-class-0-allocation";

test("doubts stay anonymous to everyone, rank by upvotes and accept teacher replies", () => {
  let state = postDoubt(
    doubtSeed,
    school,
    student,
    allocation,
    "How do I convert a recurring decimal to a fraction?",
    "new-doubt",
    "2026-11-23T10:00:00.000Z",
  );
  assert.throws(
    () => postDoubt(state, school, student, allocation, "short", "x"),
    /at least 10/,
  );
  assert.throws(
    () =>
      postDoubt(state, school, teacher, allocation, "A teacher question", "x"),
    /Only students/,
  );
  assert.throws(
    () => toggleDoubtVote(state, school, student, "new-doubt"),
    /own doubt/,
  );
  state = toggleDoubtVote(state, school, student, "westfield-doubt-1");
  const ranked = doubtsFor(state, school, teacher);
  assert.equal(ranked[0].id, "westfield-doubt-0");
  assert.equal(
    ranked.find((item) => item.id === "westfield-doubt-1").voteCount,
    2,
  );
  // No viewer — teacher or student — receives author or voter identities.
  for (const viewer of [teacher, student]) {
    for (const item of doubtsFor(state, school, viewer)) {
      assert.equal("author" in item, false);
      assert.equal("votes" in item, false);
    }
  }
  const mine = doubtsFor(state, school, student);
  assert.equal(mine.find((item) => item.id === "new-doubt").own, true);
  assert.equal(
    mine.find((item) => item.id === "westfield-doubt-1").voted,
    true,
  );
  assert.equal(
    ranked.some((item) => item.own),
    false,
  );
  assert.throws(
    () => answerDoubt(state, school, teacher, "new-doubt", "", false),
    /reply/,
  );
  state = answerDoubt(state, school, teacher, "new-doubt", "", true);
  assert.equal(
    state.schools.westfield.find((item) => item.id === "new-doubt").status,
    "Answered in class",
  );
  assert.equal(state.schools.harborview, doubtSeed.schools.harborview);
  assert.deepEqual(decodeDoubtState(JSON.stringify(state)), state);
  assert.equal(decodeDoubtState("{bad"), doubtSeed);
  assert.equal(decodeDoubtState(JSON.stringify({ version: 2 })), doubtSeed);
});

test("doubts are limited to the actor's sections", () => {
  const otherStudent = { ...student, person: "westfield-student-1" };
  assert.equal(doubtsFor(doubtSeed, school, otherStudent).length, 0);
  assert.equal(doubtsFor(doubtSeed, school, student).length, 2);
  assert.equal(
    doubtsFor(doubtSeed, school, { ...student, role: "parent" }).length,
    0,
  );
});

test("insights reflect graded work and attendance from shared records", () => {
  const assignment = school.assignments[0].id;
  let state = submitAssignment(
    academicSeed,
    student,
    assignment,
    "My answer",
    true,
    "2026-11-23",
  );
  state = reviewAssignment(
    state,
    teacher,
    assignment,
    student.person,
    "Good",
    15,
  );
  const records = state.schools.westfield;
  const learner = studentSummary(records, student.person);
  assert.equal(learner.average, 75);
  assert.equal(learner.completion, 100);
  assert.equal(learner.graded[0].score, 75);
  assert.equal(learner.attendance, 100);
  const section = sectionSummary(records, "westfield-class-0");
  assert.equal(section.average, 75);
  assert.equal(section.submissionRate, 100);
  assert.equal(section.roster.length, 1);
  assert.equal(
    sectionSummary(academicSeed.schools.westfield, "westfield-class-0").average,
    undefined,
  );
});

test("the CRM is off unless switched on, and then replaces the Leads preview", () => {
  const crmPages = ["crm-overview", "crm-leads", "crm-newsletter", "crm-settings"];
  // The Senior School Demo keeps the Insights preview and has no CRM.
  for (const slug of crmPages) assert.ok(!inMenu("school-admin", slug, K12), slug);
  assert.ok(inMenu("school-admin", "leads", K12));
  // The Oak & Ivy Demo shows the CRM with sample records.
  for (const slug of crmPages) assert.ok(inMenu("school-admin", slug, P), slug);
  assert.equal(inMenu("school-admin", "crm-leads", P).group, "CRM");
  // A signed-in school: only what the Super Admin switched on.
  const signed = (modules) =>
    menuFor("school-admin", sessionView({ product: "school", modules })).flatMap(
      (group) => group.items.map((item) => item.slug),
    );
  const without = signed(["insights", "people"]);
  assert.ok(without.includes("leads"));
  assert.ok(!without.includes("crm-leads"));
  const withCrm = signed(["insights", "people", "crm"]);
  assert.ok(!withCrm.includes("leads"), "one Leads page, in the CRM");
  for (const slug of crmPages) assert.ok(withCrm.includes(slug), slug);
});
