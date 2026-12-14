import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { startApi } from "./helpers.mjs";

// Phase 3a: academic structure and people for a client school (LMS rules,
// role-filtered reads) and role administration (delegation, no escalation).
// Onboards a throwaway school through the platform API; deleted after.
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");

let api;
let owner;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const code = ("AC" + suffix).toUpperCase();
const email = (who) => who + "-" + suffix + "@example.test";
const password = "Classes2026x";
let schoolId;
let admin;
let doc;
const tokens = {};

const signIn = async (identifier) => {
  const result = await api.call("/auth/login", {
    method: "POST",
    body: { schoolCode: code, identifier, password },
  });
  assert.equal(
    result.status,
    200,
    identifier + ": " + JSON.stringify(result.json),
  );
  return result.json;
};
const setPassword = async (where) => {
  const user = await api.db.user.findFirst({ where });
  await api.db.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(password) },
  });
};
const change = (token, changes) =>
  api.call("/school/academics/changes", {
    method: "POST",
    token,
    body: { changes },
  });

before(async () => {
  api = await startApi();
  const login = await api.call("/auth/login", {
    method: "POST",
    body: { identifier: "platform.owner@example.test", password: "Demo@1234" },
  });
  seeded = login.status === 200;
  if (!seeded) return;
  owner = login.json.accessToken;
  const made = await api.call("/platform/schools", {
    method: "POST",
    token: owner,
    body: {
      name: "Academics " + suffix,
      code,
      subdomain: "academics-" + suffix,
      status: "ACTIVE",
      adminName: "Asha Admin",
      adminEmail: email("admin"),
    },
  });
  schoolId = made.json.school.id;
  await setPassword({ email: email("admin") });
  admin = await signIn(email("admin"));
});

after(async () => {
  if (api && schoolId) {
    const { db } = api;
    const where = { schoolId };
    await db.announcement.deleteMany({ where });
    await db.timetableSession.deleteMany({ where });
    await db.teacherAssignment.deleteMany({ where });
    await db.parentStudentRelationship.deleteMany({ where });
    await db.enrollment.deleteMany({ where });
    await db.section.deleteMany({ where });
    await db.subject.deleteMany({ where });
    await db.class.deleteMany({ where });
    await db.academicYear.deleteMany({ where });
    const members = await db.schoolMembership.findMany({
      where,
      select: { userId: true },
    });
    await db.schoolMembership.deleteMany({ where });
    await db.role.deleteMany({ where });
    await db.school.delete({ where: { id: schoolId } });
    await db.user.deleteMany({
      where: {
        id: { in: members.map((m) => m.userId) },
        schoolMemberships: { none: {} },
      },
    });
  }
  await api?.app.close();
});

test("a new client school starts with an empty workspace", async (t) => {
  if (!seeded) return t.skip("run npm run db:seed first");
  const view = await api.call("/school/academics", {
    token: admin.accessToken,
  });
  assert.equal(view.status, 200);
  for (const table of [
    "years",
    "sections",
    "students",
    "teachers",
    "announcements",
  ])
    assert.deepEqual(view.json[table], [], table + " starts empty");
  const demo = await api.call("/auth/login", {
    method: "POST",
    body: {
      schoolCode: "PRE26",
      identifier: "preschool.admin@example.test",
      password: "Demo@1234",
    },
  });
  const isolated = await api.call("/school/academics", {
    token: demo.json.accessToken,
  });
  assert.equal(isolated.status, 409, "demo schools never hold client records");
});

test("the School Admin builds the school with the LMS rules", async (t) => {
  if (!seeded) return t.skip("run npm run db:seed first");
  // One batch with the web app's temporary IDs; the server assigns UUIDs.
  const saved = await change(admin.accessToken, [
    {
      table: "years",
      record: {
        id: "y",
        name: "2026-27",
        start: "2026-06-01",
        end: "2027-03-31",
        status: "Active",
      },
    },
    { table: "subjects", record: { id: "m", name: "Maths", code: "MA" } },
    {
      table: "teachers",
      record: {
        id: "t",
        name: "Tara Teacher",
        email: email("teacher"),
        availability: "Mornings",
        status: "Active",
      },
    },
    {
      table: "students",
      record: { id: "s1", name: "Sam Student", code: "S-1" },
    },
    {
      table: "students",
      record: { id: "s2", name: "Riya Student", code: "S-2" },
    },
    {
      table: "guardians",
      record: { id: "g", name: "Gita Guardian", email: email("guardian") },
    },
    {
      table: "sections",
      record: {
        id: "a",
        grade: "Grade 8",
        name: "A",
        year: "y",
        capacity: "1",
        coordinator: "t",
        status: "Active",
      },
    },
    {
      table: "sections",
      record: {
        id: "b",
        grade: "Grade 8",
        name: "B",
        year: "y",
        capacity: "30",
        coordinator: "",
        status: "Active",
      },
    },
    {
      table: "enrollments",
      record: { id: "e1", student: "s1", section: "a", status: "Enrolled" },
    },
    {
      table: "enrollments",
      record: { id: "e2", student: "s2", section: "b", status: "Enrolled" },
    },
    {
      table: "links",
      record: {
        id: "l",
        guardian: "g",
        student: "s2",
        relationship: "Mother",
        primary: "Yes",
      },
    },
    {
      table: "allocations",
      record: { id: "al", teacher: "t", subject: "m", section: "a" },
    },
    {
      table: "sessions",
      record: {
        id: "se",
        allocation: "al",
        day: "Monday",
        start: "09:00",
        end: "09:45",
        room: "101",
      },
    },
    {
      table: "announcements",
      record: {
        id: "n1",
        name: "Welcome",
        message: "Hello all",
        audience: "All",
        section: "",
        status: "Published",
      },
    },
    {
      table: "announcements",
      record: {
        id: "n2",
        name: "Draft",
        message: "Not yet",
        audience: "All",
        section: "",
        status: "Draft",
      },
    },
  ]);
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  doc = saved.json;
  assert.equal(doc.sections.length, 2);
  assert.match(doc.years[0].id, /^[0-9a-f-]{36}$/);
  assert.equal(doc.sections[0].grade, "Grade 8");
  assert.equal(doc.links[0].primary, "Yes");

  const sectionA = doc.sections.find((s) => s.name === "A");
  const full = await change(admin.accessToken, [
    {
      table: "enrollments",
      record: {
        id: "x",
        student: doc.students[1].id,
        section: sectionA.id,
        status: "Enrolled",
      },
    },
  ]);
  assert.equal(full.status, 400);
  assert.match(full.json.message, /already has an enrollment|at capacity/);
  const clash = await change(admin.accessToken, [
    {
      table: "sessions",
      record: {
        id: "x",
        allocation: doc.allocations[0].id,
        day: "Monday",
        start: "09:30",
        end: "10:00",
        room: "102",
      },
    },
  ]);
  assert.equal(
    clash.json.message,
    "The teacher or section already has an overlapping session.",
  );
  const second = await change(admin.accessToken, [
    {
      table: "years",
      record: {
        id: "x",
        name: "2027-28",
        start: "2027-06-01",
        end: "2028-03-31",
        status: "Active",
      },
    },
  ]);
  assert.equal(second.status, 200);
  assert.deepEqual(
    second.json.years.map((y) => y.status).sort(),
    ["Active", "Draft"],
    "activating a year makes the old one Draft",
  );
  // Put 2026-27 back as the active year.
  const y = second.json.years.find((item) => item.name === "2026-27");
  doc = (
    await change(admin.accessToken, [
      { table: "years", record: { ...y, status: "Active" } },
    ])
  ).json;
});

test("each role sees only its own records", async (t) => {
  if (!doc) return t.skip("needs the school");
  await setPassword({ email: email("teacher") });
  await setPassword({ email: email("guardian") });
  const student = await api.db.schoolMembership.findFirst({
    where: { schoolId, studentNumber: "S-1" },
    select: { userId: true },
  });
  await setPassword({ id: student.userId });

  const teacher = await signIn(email("teacher"));
  tokens.teacher = teacher.accessToken;
  const tv = (
    await api.call("/school/academics", { token: teacher.accessToken })
  ).json;
  assert.deepEqual(
    tv.students.map((s) => s.code),
    ["S-1"],
    "teacher: own section only",
  );
  assert.deepEqual(
    tv.announcements.map((a) => a.name),
    ["Welcome"],
    "drafts hidden",
  );
  const denied = await change(teacher.accessToken, [
    { table: "subjects", record: { id: "x", name: "Art", code: "AR" } },
  ]);
  assert.equal(denied.status, 403);

  const learner = await signIn("S-1");
  const sv = (
    await api.call("/school/academics", { token: learner.accessToken })
  ).json;
  assert.deepEqual(
    sv.students.map((s) => s.code),
    ["S-1"],
  );
  assert.equal(sv.teachers[0].email, "", "students don't see staff emails");
  assert.deepEqual(sv.guardians, []);

  const parent = await signIn(email("guardian"));
  const pv = (
    await api.call("/school/academics", { token: parent.accessToken })
  ).json;
  assert.deepEqual(
    pv.students.map((s) => s.code),
    ["S-2"],
  );
  assert.equal(pv.sections.length, 1);
  const children = await api.call("/me/children", {
    token: parent.accessToken,
  });
  assert.deepEqual(
    children.json.children.map((c) => c.studentNumber),
    ["S-2"],
  );
});

test("names and emails shared with another school can't be changed here", async (t) => {
  if (!doc) return t.skip("needs the school");
  const joined = await change(admin.accessToken, [
    {
      table: "teachers",
      record: {
        id: "x",
        name: "Maya Patel",
        email: "preschool.teacher@example.test",
        availability: "",
        status: "Active",
      },
    },
  ]);
  assert.equal(joined.status, 200, "an existing account joins the school");
  const shared = joined.json.teachers.find(
    (item) => item.email === "preschool.teacher@example.test",
  );
  const renamed = await change(admin.accessToken, [
    { table: "teachers", record: { ...shared, name: "Someone Else" } },
  ]);
  assert.equal(renamed.status, 400);
  assert.match(renamed.json.message, /elsewhere/);
});

test("custom roles follow delegation and anti-escalation rules", async (t) => {
  if (!doc) return t.skip("needs the school");
  const token = admin.accessToken;
  const listed = await api.call("/school/roles", { token });
  assert.equal(listed.status, 200);
  assert.deepEqual(
    listed.json.roles
      .filter((r) => r.builtIn)
      .map((r) => r.baseRole)
      .sort(),
    // Phase 4C: every school also has the built-in Alumni role, and the
    // Staff role for support staff (guards, wardens…).
    ["alumni", "parent", "school-admin", "staff", "student", "teacher"],
  );
  const adminRole = listed.json.roles.find(
    (r) => r.baseRole === "school-admin" && r.builtIn,
  );
  assert.equal(
    (
      await api.call("/school/roles/" + adminRole.id, {
        method: "PATCH",
        token,
        body: { permissions: [] },
      })
    ).status,
    403,
    "built-in roles keep their defaults",
  );
  assert.equal(
    (
      await api.call("/school/roles", {
        method: "POST",
        token: tokens.teacher,
        body: { name: "X", baseRole: "teacher", permissions: [] },
      })
    ).status,
    403,
    "teachers can't manage roles",
  );

  const office = await api.call("/school/roles", {
    method: "POST",
    token,
    body: {
      name: "Office lead",
      baseRole: "teacher",
      permissions: ["people.read", "roles.manage", "results.publish"],
    },
  });
  assert.equal(office.status, 201, JSON.stringify(office.json));
  const members = (await api.call("/school/members", { token })).json.members;
  const teacherMember = members.find((m) => m.email === email("teacher"));
  const me = members.find((m) => m.isYou);
  assert.equal(
    (
      await api.call("/school/members/" + me.id + "/roles", {
        method: "PUT",
        token,
        body: { roleIds: [] },
      })
    ).status,
    403,
    "nobody changes their own roles",
  );
  const assigned = await api.call(
    "/school/members/" + teacherMember.id + "/roles",
    {
      method: "PUT",
      token,
      body: { roleIds: [office.json.id] },
    },
  );
  assert.equal(assigned.status, 204, JSON.stringify(assigned.json));
  // Two roles are two profiles (Teacher, Office lead): never combined.
  const chooser = await signIn(email("teacher"));
  assert.equal(chooser.chooseSchool, true);
  assert.deepEqual(chooser.options.map((option) => option.roleName).sort(), [
    "Office lead",
    "Teacher",
  ]);
  const picked = await api.call("/auth/select", {
    method: "POST",
    body: {
      selectionToken: chooser.selectionToken,
      profile: chooser.options.find((o) => o.roleName === "Office lead")
        .profile,
    },
  });
  assert.equal(picked.status, 200, JSON.stringify(picked.json));
  const teacher = picked.json;
  assert.ok(teacher.permissions.includes("results.publish"));
  assert.ok(
    !teacher.permissions.includes("attendance.mark"),
    "the Teacher role's permissions aren't added",
  );
  assert.equal(teacher.role, "teacher", "the base workspace is unchanged");

  // The teacher now holds roles.manage but can't escalate.
  const escalate = await api.call("/school/roles", {
    method: "POST",
    token: teacher.accessToken,
    body: {
      name: "Fees desk",
      baseRole: "school-admin",
      permissions: ["fees.manage"],
    },
  });
  assert.equal(escalate.status, 403);
  assert.match(escalate.json.message, /don't hold/);
  const promote = await api.call(
    "/school/members/" + teacherMember.id + "/roles",
    {
      method: "PUT",
      token: teacher.accessToken,
      body: { roleIds: [office.json.id, adminRole.id] },
    },
  );
  assert.equal(promote.status, 403, "can't change own roles");
  const demote = await api.call("/school/members/" + me.id + "/roles", {
    method: "PUT",
    token: teacher.accessToken,
    body: { roleIds: [office.json.id] },
  });
  assert.equal(demote.status, 409, "the last School Admin can't be removed");
  const editHeld = await api.call("/school/roles/" + office.json.id, {
    method: "PATCH",
    token: teacher.accessToken,
    body: {
      permissions: [
        "people.read",
        "roles.manage",
        "results.publish",
        "fees.manage",
      ],
    },
  });
  assert.equal(editHeld.status, 403, "can't edit a role you hold");

  assert.equal(
    (
      await api.call("/school/roles/" + office.json.id, {
        method: "DELETE",
        token,
      })
    ).status,
    409,
    "a role in use can't be deleted",
  );
  await api.call("/school/members/" + teacherMember.id + "/roles", {
    method: "PUT",
    token,
    body: { roleIds: [] },
  });
  assert.equal(
    (
      await api.call("/school/roles/" + office.json.id, {
        method: "DELETE",
        token,
      })
    ).status,
    204,
  );
  const events = await api.db.auditEvent.findMany({
    where: { schoolId, action: { startsWith: "school.role" } },
    select: { action: true },
  });
  assert.deepEqual([...new Set(events.map((e) => e.action))].sort(), [
    "school.role_created",
    "school.role_deleted",
  ]);
});
