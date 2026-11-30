import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { after, before, test } from "node:test";
import { startApi } from "./helpers.mjs";

// Phase 2 (Security): school scoping is used everywhere it must be,
// record-level access, the database audit trail, rate-limit keys, request
// IDs and no secrets in responses. Uses a throwaway school, deleted after.
const require = createRequire(import.meta.url);
const {
  AccessPolicyService,
} = require("../dist/common/access/access-policy.service.js");
const { hashPassword } = require("../dist/modules/auth/password.js");

let api;
let access;
const suffix = randomBytes(3).toString("hex");
const ids = {};
const userIds = [];

async function person(db, schoolId, roleId, name, extra = {}) {
  const user = await db.user.create({
    data: { displayName: name, email: name + "-" + suffix + "@example.test" },
  });
  userIds.push(user.id);
  const membership = await db.schoolMembership.create({
    data: { schoolId, userId: user.id, ...extra },
  });
  await db.membershipRole.create({
    data: { schoolId, membershipId: membership.id, roleId },
  });
  return membership.id;
}

before(async () => {
  api = await startApi();
  access = api.app.get(AccessPolicyService);
  const { db } = api;
  const school = await db.school.create({
    data: {
      slug: "sec-" + suffix,
      code: ("SC" + suffix).toUpperCase(),
      name: "Security " + suffix,
    },
  });
  ids.school = school.id;
  const role = {};
  for (const code of ["school-admin", "teacher", "student", "parent"])
    role[code] = (
      await db.role.create({ data: { schoolId: school.id, code, name: code } })
    ).id;
  const year = await db.academicYear.create({
    data: {
      schoolId: school.id,
      name: "2026-27",
      startsOn: new Date("2026-06-01"),
      endsOn: new Date("2027-03-31"),
    },
  });
  const klass = await db.class.create({
    data: { schoolId: school.id, code: "G8", name: "Grade 8" },
  });
  const subject = await db.subject.create({
    data: { schoolId: school.id, code: "MA", name: "Maths" },
  });
  const section = async (name) =>
    (
      await db.section.create({
        data: {
          schoolId: school.id,
          academicYearId: year.id,
          classId: klass.id,
          name,
        },
      })
    ).id;
  ids.sectionA = await section("A");
  ids.sectionB = await section("B");
  ids.admin = await person(db, school.id, role["school-admin"], "admin");
  ids.teacher = await person(db, school.id, role.teacher, "teacher");
  ids.studentA = await person(db, school.id, role.student, "student-a", {
    studentNumber: "A1",
  });
  ids.studentB = await person(db, school.id, role.student, "student-b", {
    studentNumber: "B1",
  });
  ids.parent = await person(db, school.id, role.parent, "parent");
  for (const [student, sectionId] of [
    [ids.studentA, ids.sectionA],
    [ids.studentB, ids.sectionB],
  ])
    await db.enrollment.create({
      data: {
        schoolId: school.id,
        academicYearId: year.id,
        sectionId,
        studentMembershipId: student,
      },
    });
  await db.teacherAssignment.create({
    data: {
      schoolId: school.id,
      sectionId: ids.sectionA,
      subjectId: subject.id,
      teacherMembershipId: ids.teacher,
    },
  });
  await db.parentStudentRelationship.create({
    data: {
      schoolId: school.id,
      parentMembershipId: ids.parent,
      studentMembershipId: ids.studentB,
    },
  });
});

after(async () => {
  if (api && ids.school) {
    const { db } = api;
    const schoolId = ids.school;
    await db.parentStudentRelationship.deleteMany({ where: { schoolId } });
    await db.teacherAssignment.deleteMany({ where: { schoolId } });
    await db.enrollment.deleteMany({ where: { schoolId } });
    await db.section.deleteMany({ where: { schoolId } });
    await db.subject.deleteMany({ where: { schoolId } });
    await db.class.deleteMany({ where: { schoolId } });
    await db.academicYear.deleteMany({ where: { schoolId } });
    await db.schoolMembership.deleteMany({ where: { schoolId } });
    await db.role.deleteMany({ where: { schoolId } });
    await db.school.delete({ where: { id: schoolId } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
  }
  await api?.app.close();
});

const actor = (membershipId, roles) => ({
  userId: "u",
  sessionId: "s",
  schoolId: ids.school,
  membershipId,
  role: roles[0],
  roles,
  permissions: new Set(),
  features: new Set(),
  modules: new Set(),
  isSuperAdmin: false,
  isPlatformOwner: false,
  support: null,
});
const list = (scope) => (scope.all ? "all" : [...scope.ids].sort());

test("school-owned tables are only queried through the school scope", () => {
  // These files work across schools on purpose (sign-in, the platform
  // console, the seed). Every other service must use prisma.forSchool().
  const allowed = new Set([
    "modules/auth/auth.service.ts",
    "modules/auth/sessions.service.ts",
    "modules/platform/platform.service.ts",
    "database/seed.ts",
  ]);
  const models =
    "schoolMembership|role|rolePermission|membershipRole|academicYear|class|section|subject|enrollment|teacherAssignment|parentStudentRelationship|timetableSession|announcement|consentRecord|dataRequest|attendanceMark|leaveRequest|leaveNotification";
  const pattern = new RegExp("\\b(?:db|tx)\\.(?:" + models + ")\\.", "g");
  const root = fileURLToPath(new URL("../src/", import.meta.url));
  const offenders = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (name === "generated") continue;
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".ts")) {
        const relative = path.slice(root.length).replace(/\\/g, "/");
        if (!allowed.has(relative) && pattern.test(readFileSync(path, "utf8")))
          offenders.push(relative);
        pattern.lastIndex = 0;
      }
    }
  };
  walk(root);
  assert.deepEqual(offenders, []);
});

test("record-level access follows the LMS roles", async () => {
  const admin = actor(ids.admin, ["school-admin"]);
  const teacher = actor(ids.teacher, ["teacher"]);
  const parent = actor(ids.parent, ["parent"]);
  const student = actor(ids.studentA, ["student"]);
  assert.equal(list(await access.students(admin)), "all");
  assert.deepEqual(list(await access.students(teacher)), [ids.studentA]);
  assert.deepEqual(list(await access.sections(teacher)), [ids.sectionA]);
  assert.deepEqual(list(await access.students(parent)), [ids.studentB]);
  assert.deepEqual(list(await access.sections(parent)), [ids.sectionB]);
  assert.deepEqual(list(await access.students(student)), [ids.studentA]);

  await assert.rejects(
    access.assertStudent(teacher, ids.studentB),
    /Not found/,
  );
  await assert.rejects(access.assertStudent(parent, ids.studentA), /Not found/);
  await access.assertStudent(parent, ids.studentB);
  await access.assertSection(teacher, ids.sectionA);
  await assert.rejects(
    access.assertSection(student, ids.sectionB),
    /Not found/,
  );

  const children = await access.children(parent);
  assert.deepEqual(
    children.map((child) => child.studentNumber),
    ["B1"],
  );

  // An ID from another school is never found, even for a School Admin.
  const other = await api.db.schoolMembership.findFirst({
    where: { schoolId: { not: ids.school } },
  });
  if (other)
    await assert.rejects(access.assertStudent(admin, other.id), /Not found/);
});

test("the database records redacted before/after snapshots", async () => {
  const { db } = api;
  await db.schoolMembership.update({
    where: { id: ids.studentA },
    data: { studentNumber: "A2" },
  });
  const change = await db.auditEvent.findFirst({
    where: { schoolId: ids.school, action: "data.SchoolMembership.update" },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(change.detail.before.studentNumber, "A1");
  assert.equal(change.detail.after.studentNumber, "A2");

  const user = await db.schoolMembership.findUnique({
    where: { id: ids.studentA },
    select: { userId: true },
  });
  await db.user.update({
    where: { id: user.userId },
    data: { passwordHash: await hashPassword("Secret2026x") },
  });
  const password = await db.auditEvent.findFirst({
    where: { action: "data.User.update" },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(password.schoolId, null, "identity changes are platform-only");
  assert.equal(password.detail.after.passwordChanged, true);
  assert.doesNotMatch(JSON.stringify(password.detail), /scrypt\$|passwordHash/);

  // Bookkeeping-only updates are not recorded.
  const before = await db.auditEvent.count({
    where: { action: "data.User.update" },
  });
  await db.user.update({
    where: { id: user.userId },
    data: { lastSignInAt: new Date() },
  });
  assert.equal(
    await db.auditEvent.count({ where: { action: "data.User.update" } }),
    before,
  );
});

test("sign-in limits are per account, not per school network", async () => {
  const attempt = (identifier) =>
    api.call("/auth/login", {
      method: "POST",
      body: { schoolCode: "WFA26", identifier, password: "wrong" },
    });
  const crowded = "nobody-" + suffix + "@example.test";
  const statuses = [];
  for (let i = 0; i < 11; i++) statuses.push((await attempt(crowded)).status);
  assert.equal(statuses.at(-1), 429, "one account is limited");
  const neighbour = await attempt("someone-else-" + suffix + "@example.test");
  assert.equal(neighbour.status, 401, "others on the same network aren't");
});

test("responses carry a request ID and never secrets", async () => {
  const owner = await api.call("/auth/login", {
    method: "POST",
    body: { identifier: "platform.owner@example.test", password: "Demo@1234" },
  });
  if (owner.status !== 200) return; // needs the seed
  const token = owner.json.accessToken;
  const bodies = [JSON.stringify(owner.json)];
  for (const path of [
    "/auth/me",
    "/auth/schools",
    "/platform/schools",
    "/platform/admins",
    "/audit-events?limit=200",
  ]) {
    const response = await api.call(path, { token });
    assert.equal(response.status, 200, path);
    bodies.push(JSON.stringify(response.json));
  }
  for (const body of bodies)
    assert.doesNotMatch(
      body,
      /passwordHash|refreshTokenHash|codeHash|scrypt\$/,
    );
  const health = await fetch(
    (await api.app.getUrl()).replace("[::1]", "127.0.0.1") + "/api/health",
    { headers: { "x-request-id": "trace-12345678" } },
  );
  assert.equal(health.headers.get("x-request-id"), "trace-12345678");
});
