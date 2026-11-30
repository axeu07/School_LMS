import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { codeIn, startApi } from "./helpers.mjs";

// One person, several roles: a teacher who is also a parent at the same
// school, and a parent at a second school. One account; separate profiles;
// every session and token bound to one school, role and profile; never a
// combination of permissions. Onboards two throwaway client schools.
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");
const {
  tokenAudience,
  tokenIssuer,
} = require("../dist/modules/auth/auth.policy.js");
const { JwtService } = require("@nestjs/jwt");

let api;
let owner;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const password = "Profiles2026x";
const email = (who) => who + "-" + suffix + "@example.test";
const dual = email("dual");
const phone = "+9199" + String(randomInt(10_000_000, 99_999_999));
const schools = {};
const ids = {};
const profiles = {};
const sessions = {};

const call = (path, options) => api.call(path, options);
const login = (body) => call("/auth/login", { method: "POST", body });
const view = async (token) => (await call("/school/academics", { token })).json;
const me = (token) => call("/auth/me", { token });
const change = (token, changes) =>
  call("/school/academics/changes", {
    method: "POST",
    token,
    body: { changes },
  });
const setPassword = async (address) => {
  const user = await api.db.user.findFirst({ where: { email: address } });
  await api.db.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(password) },
  });
};

async function onboard(key, label) {
  const code = (label + suffix).toUpperCase();
  const adminEmail = email("admin-" + key);
  const made = await call("/platform/schools", {
    method: "POST",
    token: owner,
    body: {
      name: "Profiles " + label + " " + suffix,
      code,
      subdomain: "profiles-" + key + "-" + suffix,
      status: "ACTIVE",
      adminName: "Admin " + label,
      adminEmail,
    },
  });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  await setPassword(adminEmail);
  const signed = await login({
    schoolCode: code,
    identifier: adminEmail,
    password,
  });
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  schools[key] = {
    id: made.json.school.id,
    code,
    admin: signed.json.accessToken,
  };
}

before(async () => {
  api = await startApi();
  const signed = await login({
    identifier: "platform.owner@example.test",
    password: "Demo@1234",
  });
  seeded = signed.status === 200;
  if (!seeded) return;
  owner = signed.json.accessToken;
  await onboard("a", "PA");
  await onboard("b", "PB");

  // School A: the dual person teaches section X; their child is in section Z.
  const built = await change(schools.a.admin, [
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
        name: "Dev Dual",
        email: dual,
        availability: "",
        status: "Active",
      },
    },
    {
      table: "students",
      record: { id: "s1", name: "Tia Taught", code: "P-1" },
    },
    { table: "students", record: { id: "s2", name: "Cal Child", code: "P-2" } },
    ...["X", "Z"].map((name) => ({
      table: "sections",
      record: {
        id: name,
        grade: "Grade 5",
        name,
        year: "y",
        capacity: "30",
        coordinator: "",
        status: "Active",
      },
    })),
    {
      table: "enrollments",
      record: { id: "e1", student: "s1", section: "X", status: "Enrolled" },
    },
    {
      table: "enrollments",
      record: { id: "e2", student: "s2", section: "Z", status: "Enrolled" },
    },
    {
      table: "allocations",
      record: { id: "al", teacher: "t", subject: "m", section: "X" },
    },
  ]);
  assert.equal(built.status, 200, JSON.stringify(built.json));
  const doc = built.json;
  const byName = (table, name) =>
    doc[table].find((row) => row.name === name).id;
  ids.teacher = doc.teachers.find((row) => row.email === dual).id;
  ids.taught = byName("students", "Tia Taught");
  ids.child = byName("students", "Cal Child");
  ids.x = byName("sections", "X");

  // The School Admin links the existing teacher as a guardian (the web
  // app's link: the new guardian record reuses the teacher's record).
  const linked = await change(schools.a.admin, [
    {
      table: "guardians",
      record: { id: ids.teacher, name: "Dev Dual", email: dual },
    },
    {
      table: "links",
      record: {
        id: "l",
        guardian: ids.teacher,
        student: ids.child,
        relationship: "Parent",
        primary: "Yes",
      },
    },
  ]);
  assert.equal(linked.status, 200, JSON.stringify(linked.json));
  await setPassword(dual);
  const assignments = await api.db.membershipRole.findMany({
    where: { membershipId: ids.teacher },
    select: { id: true, role: { select: { code: true } } },
  });
  for (const row of assignments) profiles[row.role.code] = row.id;
});

after(async () => {
  if (api && seeded) {
    const { db } = api;
    for (const { id: schoolId } of Object.values(schools)) {
      const where = { schoolId };
      await db.consentRecord.deleteMany({ where });
      await db.dataRequest.deleteMany({ where });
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
  }
  await api?.app.close();
});

test("a teacher who is also a parent has one account and one record", async (t) => {
  if (!seeded) return t.skip("run npm run db:seed first");
  assert.equal(await api.db.user.count({ where: { email: dual } }), 1);
  assert.deepEqual(Object.keys(profiles).sort(), ["parent", "teacher"]);
  const doc = await view(schools.a.admin);
  assert.ok(doc.teachers.some((row) => row.id === ids.teacher));
  assert.ok(doc.guardians.some((row) => row.id === ids.teacher));

  // One batch adding a teacher and a guardian with the same email makes one
  // person; the link in the same batch follows them.
  const pair = email("pair");
  const paired = await change(schools.a.admin, [
    {
      table: "teachers",
      record: {
        id: "pt",
        name: "Pat Pair",
        email: pair,
        availability: "",
        status: "Active",
      },
    },
    { table: "guardians", record: { id: "pg", name: "Pat Pair", email: pair } },
    {
      table: "links",
      record: {
        id: "pl",
        guardian: "pg",
        student: ids.taught,
        relationship: "Parent",
        primary: "Yes",
      },
    },
  ]);
  assert.equal(paired.status, 200, JSON.stringify(paired.json));
  const pat = paired.json.teachers.find((row) => row.email === pair);
  assert.deepEqual(
    paired.json.guardians.filter((row) => row.email === pair).map((r) => r.id),
    [pat.id],
  );
  assert.ok(
    paired.json.links.some(
      (row) => row.guardian === pat.id && row.student === ids.taught,
    ),
  );
  assert.equal(await api.db.user.count({ where: { email: pair } }), 1);
  ids.pat = pat.id;
});

test("sign-in offers each profile; a chosen role opens directly", async (t) => {
  if (!seeded) return t.skip("run npm run db:seed first");
  const chooser = await login({
    schoolCode: schools.a.code,
    identifier: dual,
    password,
  });
  assert.equal(chooser.status, 200);
  assert.equal(chooser.json.chooseSchool, true);
  assert.equal(chooser.cookie, undefined, "no session before choosing");
  assert.deepEqual(
    chooser.json.options.map((option) => option.role),
    ["teacher", "parent"],
  );
  assert.ok(
    chooser.json.options.every((o) => o.school.id === schools.a.id),
    "a school's sign-in page offers that school's profiles only",
  );

  const vague = await call("/auth/select", {
    method: "POST",
    body: { selectionToken: chooser.json.selectionToken, school: schools.a.id },
  });
  assert.equal(vague.status, 400, "a school with two profiles needs a choice");
  const parent = await call("/auth/select", {
    method: "POST",
    body: {
      selectionToken: chooser.json.selectionToken,
      profile: profiles.parent,
    },
  });
  assert.equal(parent.status, 200);
  assert.equal(parent.json.role, "parent");
  assert.equal(parent.json.profileId, profiles.parent);
  sessions.parent = parent.json;

  const teacher = await login({
    schoolCode: schools.a.code,
    identifier: dual,
    password,
    role: "teacher",
  });
  assert.equal(teacher.status, 200);
  assert.equal(teacher.json.role, "teacher", "an explicit role opens directly");
  assert.equal(teacher.json.profileId, profiles.teacher);
  assert.ok(teacher.cookie);
  sessions.teacher = { ...teacher.json, cookie: teacher.cookie };

  // A parent's phone code opens the Parent profile, and can't open the
  // Teacher profile later without a password.
  await api.db.user.update({ where: { email: dual }, data: { phone } });
  const sent = await call("/auth/otp/request", {
    method: "POST",
    body: { schoolCode: schools.a.code, phone },
  });
  assert.equal(sent.status, 202);
  const sms = api.outbox.findLast((m) => m.channel === "sms" && m.to === phone);
  const otp = await call("/auth/otp/verify", {
    method: "POST",
    body: { schoolCode: schools.a.code, phone, code: codeIn(sms.text) },
  });
  assert.equal(otp.status, 200);
  assert.equal(otp.json.role, "parent");
  const offered = await call("/auth/profiles", { token: otp.json.accessToken });
  assert.deepEqual(
    offered.json.options.map((option) => option.role),
    ["parent"],
  );
  const escalate = await call("/auth/switch", {
    method: "POST",
    token: otp.json.accessToken,
    body: { profile: profiles.teacher },
  });
  assert.equal(escalate.status, 403, "a phone code can't open staff profiles");
});

test("each profile has only its own permissions and records", async (t) => {
  if (!seeded || !sessions.teacher) return t.skip("needs the sign-ins");
  const teacher = sessions.teacher.accessToken;
  const parent = sessions.parent.accessToken;

  const teaching = (await me(teacher)).json;
  const parenting = (await me(parent)).json;
  assert.equal(teaching.membershipId, parenting.membershipId, "same person");
  assert.ok(teaching.permissions.includes("attendance.mark"));
  assert.ok(!teaching.permissions.includes("fees.pay"));
  assert.ok(parenting.permissions.includes("fees.pay"));
  assert.ok(!parenting.permissions.includes("attendance.mark"));
  assert.deepEqual(teaching.roles, ["teacher"]);
  assert.deepEqual(parenting.roles, ["parent"]);

  const tv = await view(teacher);
  assert.ok(tv.students.some((row) => row.id === ids.taught));
  assert.ok(
    !tv.students.some((row) => row.id === ids.child),
    "Teacher mode doesn't show their own child, whom they don't teach",
  );
  assert.ok(!tv.links.some((row) => row.student === ids.child));
  assert.ok(!tv.guardians.some((row) => row.id === ids.teacher));

  const pv = await view(parent);
  assert.deepEqual(
    pv.students.map((row) => row.id),
    [ids.child],
  );
  assert.ok(!pv.allocations.some((row) => row.section === ids.x));
  assert.ok(
    !pv.teachers.some((row) => row.id === ids.teacher),
    "Parent mode doesn't show their own teacher record",
  );

  const teacherKids = await call("/me/children", { token: teacher });
  assert.deepEqual(teacherKids.json.children, []);
  const parentKids = await call("/me/children", { token: parent });
  assert.deepEqual(
    parentKids.json.children.map((child) => child.id),
    [ids.child],
  );

  const denied = await change(parent, [
    {
      table: "sessions",
      record: {
        id: "s",
        allocation: tv.allocations[0].id,
        day: "Monday",
        start: "09:00",
        end: "09:45",
        room: "R1",
      },
    },
  ]);
  assert.equal(denied.status, 403, "Parent mode can't edit the timetable");
});

test("switching profiles needs no new sign-in and survives a reload", async (t) => {
  if (!seeded || !sessions.teacher) return t.skip("needs the sign-ins");
  const start = sessions.teacher;
  const listed = await call("/auth/profiles", { token: start.accessToken });
  assert.equal(listed.status, 200);
  assert.equal(listed.json.current, profiles.teacher);

  const switched = await call("/auth/switch", {
    method: "POST",
    token: start.accessToken,
    body: { profile: profiles.parent },
  });
  assert.equal(switched.status, 200, JSON.stringify(switched.json));
  assert.equal(switched.json.role, "parent");
  assert.equal(switched.json.session.id, start.session.id, "same session");
  assert.ok(switched.cookie, "a new refresh token");
  assert.equal(
    (await me(start.accessToken)).status,
    401,
    "the Teacher token stops working",
  );
  assert.equal((await me(switched.json.accessToken)).json.role, "parent");

  // A token naming another profile than its session is refused.
  const jwt = api.app.get(JwtService, { strict: false });
  const forged = await jwt.signAsync(
    {
      sub: switched.json.user.id,
      sid: switched.json.session.id,
      sch: schools.a.id,
      prf: profiles.teacher,
      rol: "teacher",
    },
    { expiresIn: 300, issuer: tokenIssuer, audience: tokenAudience },
  );
  assert.equal((await me(forged)).status, 401);

  const restored = await call("/auth/refresh", {
    method: "POST",
    cookie: switched.cookie,
  });
  assert.equal(restored.status, 200);
  assert.equal(restored.json.role, "parent", "the profile survives a reload");
  assert.equal(restored.json.profileId, profiles.parent);
  const old = await call("/auth/refresh", {
    method: "POST",
    cookie: start.cookie,
  });
  assert.equal(old.status, 401, "the refresh token from before is replaced");

  const back = await call("/auth/switch", {
    method: "POST",
    token: restored.json.accessToken,
    body: { profile: profiles.teacher },
  });
  assert.equal(back.status, 200);
  assert.equal(back.json.role, "teacher");
  const audited = await api.db.auditEvent.count({
    where: {
      action: "auth.switched_profile",
      userId: switched.json.user.id,
      schoolId: schools.a.id,
    },
  });
  assert.ok(audited >= 2, "switches are audited");
  sessions.teacher = { ...back.json, cookie: back.cookie };
});

test("removing one role keeps the other and its records", async (t) => {
  if (!seeded || !sessions.teacher) return t.skip("needs the sign-ins");
  const teacher = sessions.teacher.accessToken;
  const parent = sessions.parent.accessToken;
  const doc = await view(schools.a.admin);
  const record = doc.teachers.find((row) => row.id === ids.teacher);

  const off = await change(schools.a.admin, [
    { table: "teachers", record: { ...record, status: "Inactive" } },
  ]);
  assert.equal(off.status, 200, JSON.stringify(off.json));
  const after = off.json;
  assert.equal(
    after.teachers.find((row) => row.id === ids.teacher).status,
    "Inactive",
  );
  assert.ok(after.guardians.some((row) => row.id === ids.teacher));
  assert.ok(
    after.links.some(
      (row) => row.guardian === ids.teacher && row.student === ids.child,
    ),
    "their children stay linked",
  );
  assert.ok(after.allocations.some((row) => row.teacher === ids.teacher));
  assert.equal((await me(teacher)).status, 401, "Teacher profile closed");
  assert.equal((await me(parent)).status, 200, "Parent profile unaffected");
  const only = await login({
    schoolCode: schools.a.code,
    identifier: dual,
    password,
  });
  assert.equal(only.json.role, "parent", "the one profile left opens directly");
  const refused = await call("/auth/switch", {
    method: "POST",
    token: parent,
    body: { profile: profiles.teacher },
  });
  assert.equal(refused.status, 403);

  const on = await change(schools.a.admin, [
    { table: "teachers", record: { ...record, status: "Active" } },
  ]);
  assert.equal(on.status, 200);

  // And the other way round: unlinking their child leaves teaching alone.
  const link = on.json.links.find(
    (row) => row.guardian === ids.teacher && row.student === ids.child,
  );
  const unlinked = await change(schools.a.admin, [
    { table: "links", remove: link.id },
  ]);
  assert.equal(unlinked.status, 200);
  assert.equal(
    unlinked.json.teachers.find((row) => row.id === ids.teacher).status,
    "Active",
  );
  assert.ok(unlinked.json.allocations.some((r) => r.teacher === ids.teacher));
  // Their last child unlinked: the Parent profile closes (approved rule);
  // the teacher's records and profile are untouched.
  const kids = await call("/me/children", { token: parent });
  assert.equal(kids.status, 401, "Parent profile closed with no children");
  const relinked = await change(schools.a.admin, [
    { table: "links", record: { ...link, id: "relink" } },
  ]);
  assert.equal(relinked.status, 200);
});

test("shared records stay consistent across profiles", async (t) => {
  if (!seeded || !ids.pat) return t.skip("needs the paired person");
  const doc = await view(schools.a.admin);
  const record = doc.teachers.find((row) => row.id === ids.pat);
  const renamed = await change(schools.a.admin, [
    { table: "teachers", record: { ...record, name: "Pat Pair-Rao" } },
  ]);
  assert.equal(renamed.status, 200, JSON.stringify(renamed.json));
  assert.equal(
    renamed.json.guardians.find((row) => row.id === ids.pat).name,
    "Pat Pair-Rao",
    "one person, one name, in both lists",
  );
});

test("profiles span schools with strict isolation", async (t) => {
  if (!seeded) return t.skip("run npm run db:seed first");
  // School B links the same person as a guardian by email alone.
  const added = await change(schools.b.admin, [
    { table: "students", record: { id: "k", name: "Bea Kid", code: "B-1" } },
    { table: "guardians", record: { id: "g", name: "Dev Dual", email: dual } },
    {
      table: "links",
      record: {
        id: "l",
        guardian: "g",
        student: "k",
        relationship: "Parent",
        primary: "Yes",
      },
    },
  ]);
  assert.equal(added.status, 200, JSON.stringify(added.json));
  assert.equal(await api.db.user.count({ where: { email: dual } }), 1);

  // A matching email alone doesn't open the profile: the owner accepts it,
  // signed in with their own credentials.
  const before = await login({ identifier: dual, password });
  assert.ok(
    !before.json.options.some((o) => o.school.id === schools.b.id),
    "B's profile waits for the owner",
  );
  const pick = await call("/auth/select", {
    method: "POST",
    body: {
      selectionToken: before.json.selectionToken,
      profile: before.json.options[0].profile,
    },
  });
  const offers = await call("/auth/invitations", {
    token: pick.json.accessToken,
  });
  assert.equal(offers.json.length, 1);
  assert.equal(
    (
      await call("/auth/invitations/" + offers.json[0].id + "/accept", {
        method: "POST",
        token: pick.json.accessToken,
      })
    ).status,
    204,
  );

  const everywhere = await login({ identifier: dual, password });
  assert.equal(everywhere.json.chooseSchool, true);
  assert.deepEqual(
    everywhere.json.options.map((o) => o.school.code + ":" + o.role).sort(),
    [
      schools.a.code + ":parent",
      schools.a.code + ":teacher",
      schools.b.code + ":parent",
    ].sort(),
  );
  const inB = await call("/auth/select", {
    method: "POST",
    body: {
      selectionToken: everywhere.json.selectionToken,
      profile: everywhere.json.options.find((o) => o.school.id === schools.b.id)
        .profile,
    },
  });
  assert.equal(inB.status, 200);
  const bView = await view(inB.json.accessToken);
  assert.deepEqual(
    bView.students.map((row) => row.name),
    ["Bea Kid"],
  );

  // Timetable slots and announcements stay in their school.
  const aDoc = await view(schools.a.admin);
  const made = await change(schools.a.admin, [
    {
      table: "sessions",
      record: {
        id: "s",
        allocation: aDoc.allocations[0].id,
        day: "Monday",
        start: "09:00",
        end: "09:45",
        room: "R1",
      },
    },
    {
      table: "announcements",
      record: {
        id: "n",
        name: "A only",
        message: "For school A",
        audience: "All",
        section: "",
        status: "Published",
      },
    },
  ]);
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const notice = made.json.announcements.find((row) => row.name === "A only");
  const slot = made.json.sessions[0];
  const bAdmin = await view(schools.b.admin);
  assert.deepEqual(bAdmin.announcements, []);
  assert.deepEqual(bAdmin.sessions, []);
  const hijack = await change(schools.b.admin, [
    { table: "announcements", record: { ...notice, name: "Hijacked" } },
  ]);
  assert.equal(hijack.status, 409, "another school's ID can't be overwritten");
  const removal = await change(schools.b.admin, [
    { table: "sessions", remove: slot.id },
  ]);
  assert.equal(removal.status, 400);
  const kept = await api.db.announcement.findUnique({
    where: { id: notice.id },
  });
  assert.equal(kept.title, "A only");
  assert.equal(kept.schoolId, schools.a.id);
  assert.ok(
    await api.db.timetableSession.findUnique({ where: { id: slot.id } }),
  );
});
