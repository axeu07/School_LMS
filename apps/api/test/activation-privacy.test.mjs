import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { codeIn, startApi } from "./helpers.mjs";

// Phase 3b: module dependencies, account activation (no shared default
// passwords), the Parent profile following linked children, bulk import,
// and consent and privacy requests. Onboards two throwaway client schools.
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");

let api;
let owner;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const password = "Activate2026x";
const email = (who) => who + "-" + suffix + "@example.test";
const mobile = () => "+9198" + String(randomInt(10_000_000, 99_999_999));
const parentPhone = mobile();
const otherPhone = mobile();
const schools = {};

const call = (path, options) => api.call(path, options);
const login = (body) => call("/auth/login", { method: "POST", body });
const post = (path, token, body) => call(path, { method: "POST", token, body });
const change = (token, changes) =>
  post("/school/academics/changes", token, { changes });
const view = async (token) => (await call("/school/academics", { token })).json;
const accounts = async (token) =>
  (await call("/school/accounts", { token })).json.people;
const privacy = async (token) => (await call("/school/privacy", { token })).json;
const lastTo = (channel, to) =>
  api.outbox.findLast((item) => item.channel === channel && item.to === to);
const setPassword = async (address) => {
  await api.db.user.update({
    where: { email: address },
    data: { passwordHash: await hashPassword(password) },
  });
};
const otp = async (code, phone) => {
  const sent = await post("/auth/otp/request", undefined, {
    schoolCode: code,
    phone,
  });
  assert.equal(sent.status, 202);
  const sms = lastTo("sms", phone);
  return post("/auth/otp/verify", undefined, {
    schoolCode: code,
    phone,
    code: codeIn(sms?.text ?? ""),
  });
};

async function onboard(key, label, modules) {
  const code = (label + suffix).toUpperCase();
  const adminEmail = email("admin-" + key);
  const made = await post("/platform/schools", owner, {
    name: "Activation " + label + " " + suffix,
    code,
    subdomain: "activation-" + key + "-" + suffix,
    status: "ACTIVE",
    adminName: "Admin " + label,
    adminEmail,
    ...(modules ? { modules } : {}),
  });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  await setPassword(adminEmail);
  const signed = await login({ schoolCode: code, identifier: adminEmail, password });
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  schools[key] = { id: made.json.school.id, code, admin: signed.json.accessToken };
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
  await onboard("a", "AA");
  await onboard("b", "AB");
  const built = await change(schools.a.admin, [
    {
      table: "years",
      record: { id: "y", name: "2026-27", start: "2026-06-01", end: "2027-03-31", status: "Active" },
    },
    {
      table: "sections",
      record: { id: "x", grade: "Grade 6", name: "A", year: "y", capacity: "30", coordinator: "", status: "Active" },
    },
    { table: "students", record: { id: "s1", name: "Ira One", code: "A-1" } },
    { table: "students", record: { id: "s2", name: "Ved Two", code: "A-2" } },
    { table: "enrollments", record: { id: "e1", student: "s1", section: "x", status: "Enrolled" } },
    { table: "enrollments", record: { id: "e2", student: "s2", section: "x", status: "Enrolled" } },
    {
      table: "teachers",
      record: { id: "t", name: "Tom Teach", email: email("teacher"), availability: "", status: "Active" },
    },
    {
      table: "guardians",
      record: { id: "g", name: "Gia Guard", email: email("guardian"), phone: parentPhone.slice(3) },
    },
    {
      table: "guardians",
      record: { id: "h", name: "Hal Other", email: email("other"), phone: otherPhone },
    },
    { table: "links", record: { id: "l1", guardian: "g", student: "s1", relationship: "Parent", primary: "Yes" } },
    { table: "links", record: { id: "l2", guardian: "h", student: "s2", relationship: "Parent", primary: "Yes" } },
  ]);
  assert.equal(built.status, 200, JSON.stringify(built.json));
});

after(async () => {
  if (api && seeded) {
    const { db } = api;
    for (const { id: schoolId } of Object.values(schools)) {
      const where = { schoolId };
      await db.consentRecord.deleteMany({ where });
      await db.dataRequest.deleteMany({ where });
      await db.parentStudentRelationship.deleteMany({ where });
      await db.teacherAssignment.deleteMany({ where });
      await db.enrollment.deleteMany({ where });
      await db.section.deleteMany({ where });
      await db.class.deleteMany({ where });
      await db.academicYear.deleteMany({ where });
      const members = await db.schoolMembership.findMany({ where, select: { userId: true } });
      await db.schoolMembership.deleteMany({ where });
      await db.role.deleteMany({ where });
      await db.school.delete({ where: { id: schoolId } });
      await db.user.deleteMany({
        where: { id: { in: members.map((m) => m.userId) }, schoolMemberships: { none: {} } },
      });
    }
  }
  await api?.app.close();
});

const idOf = (doc, table, field, value) =>
  doc[table].find((row) => row[field] === value)?.id;

test("module dependencies: refused with the reason, never switched off silently", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const school = schools.b.id;
  const off = await call("/platform/schools/" + school, {
    method: "PATCH",
    token: owner,
    body: { modules: ["leave", "insights", "assignments"] },
  });
  assert.equal(off.status, 400);
  assert.match(off.json.message, /Attendance can't be switched off while Leave management is on/);
  const unchanged = (await call("/platform/schools", { token: owner })).json.schools.find((s) => s.id === school);
  assert.ok(unchanged.modules.includes("attendance") && unchanged.modules.includes("leave"));

  const needs = await call("/platform/schools/" + school, {
    method: "PATCH",
    token: owner,
    body: { modules: ["attendance", "insights"] },
  });
  assert.equal(needs.status, 400);
  assert.match(needs.json.message, /Assignments and homework can.t be switched off while Performance, marketing, leads and recruitment is on/);

  const fine = await call("/platform/schools/" + school, {
    method: "PATCH",
    token: owner,
    body: { modules: unchanged.modules.filter((key) => key !== "leave" && key !== "insights") },
  });
  assert.equal(fine.status, 200, JSON.stringify(fine.json));
  const created = await post("/platform/schools", owner, {
    name: "Bad modules " + suffix,
    code: ("BM" + suffix).toUpperCase(),
    subdomain: "bad-modules-" + suffix,
    status: "TRIAL",
    adminName: "Nobody",
    adminEmail: email("nobody"),
    modules: ["leave"],
  });
  assert.equal(created.status, 400);
  assert.match(created.json.message, /Leave management needs Attendance/);
  const catalog = (await call("/platform/catalog", { token: owner })).json;
  assert.deepEqual(catalog.modules.leave.requires, ["attendance"]);
});

test("teachers get an email invite and set their own password", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const address = email("teacher");
  const invite = lastTo("email", address);
  assert.match(invite.text, /Set up your account|setup=1/);
  const user = await api.db.user.findUnique({ where: { email: address } });
  assert.equal(user.passwordHash, null, "no default password");
  const doc = await view(schools.a.admin);
  const teacher = idOf(doc, "teachers", "email", address);
  let row = (await accounts(schools.a.admin)).find((item) => item.id === teacher);
  assert.equal(row.teacher.state, "invited");

  const setup = await post("/auth/account/setup", undefined, {
    schoolCode: schools.a.code,
    identifier: address,
    code: codeIn(invite.text),
    newPassword: "Teacher2026pw",
  });
  assert.equal(setup.status, 204, JSON.stringify(setup.json));
  row = (await accounts(schools.a.admin)).find((item) => item.id === teacher);
  assert.equal(row.teacher.state, "active");
  const again = await post("/school/accounts/invite", schools.a.admin, { kind: "teacher", ids: [teacher] });
  assert.equal(again.json.sent, 0);
  assert.equal(again.json.skipped[0].reason, "Already active.");
});

test("students activate with a school-issued code and choose a password", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const doc = await view(schools.a.admin);
  const student = idOf(doc, "students", "code", "A-1");
  let row = (await accounts(schools.a.admin)).find((item) => item.id === student);
  assert.equal(row.student.state, "pending");
  const issued = await post("/school/accounts/invite", schools.a.admin, { kind: "student", ids: [student] });
  assert.equal(issued.status, 200);
  assert.equal(issued.json.codes.length, 1);
  assert.equal(issued.json.codes[0].studentNumber, "A-1");
  const code = issued.json.codes[0].code;
  assert.match(code, /^\d{6}$/);
  const audit = await api.db.auditEvent.findFirst({
    where: { schoolId: schools.a.id, action: "people.activation_codes_issued" },
    orderBy: { createdAt: "desc" },
  });
  assert.ok(audit && !JSON.stringify(audit).includes(code), "codes are never stored");

  const wrongSchool = await post("/auth/account/setup", undefined, {
    schoolCode: schools.b.code,
    identifier: "A-1",
    code,
    newPassword: "Student2026pw",
  });
  assert.equal(wrongSchool.status, 400);
  const setup = await post("/auth/account/setup", undefined, {
    schoolCode: schools.a.code,
    identifier: "A-1",
    code,
    newPassword: "Student2026pw",
  });
  assert.equal(setup.status, 204, JSON.stringify(setup.json));
  const signed = await login({ schoolCode: schools.a.code, identifier: "A-1", password: "Student2026pw" });
  assert.equal(signed.status, 200);
  assert.equal(signed.json.role, "student");
  row = (await accounts(schools.a.admin)).find((item) => item.id === student);
  assert.equal(row.student.state, "active");
});

test("parents are invited by text and activate by verifying their mobile", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const sms = lastTo("sms", parentPhone);
  assert.match(sms.text, /parent or guardian/);
  const doc = await view(schools.a.admin);
  const guardian = idOf(doc, "guardians", "email", email("guardian"));
  assert.equal(doc.guardians.find((row) => row.id === guardian).phone, parentPhone);
  let row = (await accounts(schools.a.admin)).find((item) => item.id === guardian);
  assert.equal(row.parent.state, "invited");
  const signed = await otp(schools.a.code, parentPhone);
  assert.equal(signed.status, 200);
  row = (await accounts(schools.a.admin)).find((item) => item.id === guardian);
  assert.equal(row.parent.state, "active");

  const duplicate = await change(schools.a.admin, [
    { table: "guardians", record: { id: "dup", name: "Dup", email: email("dup"), phone: parentPhone } },
  ]);
  assert.equal(duplicate.status, 400);
  assert.equal(duplicate.json.message, "This mobile number is already in use.");
});

test("the last unlinked child closes only the Parent profile; a new link reopens it", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const doc = await view(schools.a.admin);
  const guardian = idOf(doc, "guardians", "email", email("guardian"));
  const link = doc.links.find((row) => row.guardian === guardian);
  const session = await otp(schools.a.code, parentPhone);
  assert.equal(session.status, 200);

  const unlinked = await change(schools.a.admin, [{ table: "links", remove: link.id }]);
  assert.equal(unlinked.status, 200);
  assert.ok(unlinked.json.guardians.some((row) => row.id === guardian), "guardian record kept");
  assert.equal((await call("/auth/me", { token: session.json.accessToken })).status, 401);
  const refused = await otp(schools.a.code, parentPhone);
  assert.equal(refused.status, 400);
  const row = (await accounts(schools.a.admin)).find((item) => item.id === guardian);
  assert.equal(row.parent.state, "closed");

  const relinked = await change(schools.a.admin, [
    { table: "links", record: { ...link, id: "again" } },
  ]);
  assert.equal(relinked.status, 200);
  const back = await otp(schools.a.code, parentPhone);
  assert.equal(back.status, 200);
  assert.equal(back.json.role, "parent");
});

test("bulk import: pending activation, invitations sent individually or in bulk", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const before = api.outbox.length;
  const imported = await post("/school/academics/import", schools.a.admin, {
    changes: [
      { table: "teachers", record: { id: "i1", name: "Imp One", email: email("imp1"), availability: "", status: "Active" } },
      { table: "teachers", record: { id: "i2", name: "Imp Two", email: email("imp2"), availability: "", status: "Active" } },
    ],
  });
  assert.equal(imported.status, 200, JSON.stringify(imported.json));
  assert.equal(api.outbox.length, before, "an import sends nothing");
  const ids = ["imp1", "imp2"].map((who) => idOf(imported.json, "teachers", "email", email(who)));
  const rows = await accounts(schools.a.admin);
  for (const id of ids) assert.equal(rows.find((item) => item.id === id).teacher.state, "pending");
  const users = await api.db.user.findMany({ where: { email: { in: [email("imp1"), email("imp2")] } } });
  assert.ok(users.every((user) => user.passwordHash === null), "no default passwords");

  const bulk = await post("/school/accounts/invite", schools.a.admin, { kind: "teacher", ids });
  assert.equal(bulk.json.sent, 2);
  assert.ok(lastTo("email", email("imp1")) && lastTo("email", email("imp2")));
  const audit = await api.db.auditEvent.findFirst({
    where: { schoolId: schools.a.id, action: "academics.imported" },
  });
  assert.ok(audit);

  // A duplicate in the file fails the import as a whole, by the LMS rule.
  const dup = await post("/school/academics/import", schools.a.admin, {
    changes: [{ table: "teachers", record: { id: "i3", name: "Again", email: email("imp1"), availability: "", status: "Active" } }],
  });
  assert.equal(dup.status, 400);
  assert.equal(dup.json.message, "This email is already in use.");
});

test("linking an account from another school needs a verified account and its owner's acceptance", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  // Imported in school A and never activated: school B can't take it over.
  const unverified = await change(schools.b.admin, [
    { table: "teachers", record: { id: "u", name: "Imp", email: email("imp1"), availability: "", status: "Active" } },
  ]);
  assert.equal(unverified.status, 400);
  assert.match(unverified.json.message, /hasn't been activated yet/);

  const address = email("teacher");
  const { passwordHash } = await api.db.user.findUnique({ where: { email: address } });
  const added = await change(schools.b.admin, [
    { table: "teachers", record: { id: "t", name: "Someone Else", email: address, availability: "", status: "Active" } },
  ]);
  assert.equal(added.status, 200, JSON.stringify(added.json));
  const note = lastTo("email", address);
  assert.match(note.text, /accept/);
  assert.equal(codeIn(note.text), undefined, "no setup code");
  const after = await api.db.user.findUnique({ where: { email: address } });
  assert.equal(after.passwordHash, passwordHash, "no password reset");
  assert.equal(await api.db.user.count({ where: { email: address } }), 1);
  const teacherId = idOf(added.json, "teachers", "email", address);
  const row = (await accounts(schools.b.admin)).find((item) => item.id === teacherId);
  assert.equal(row.teacher.state, "confirming");

  // Not openable in B until the owner accepts it.
  const offered = await login({ identifier: address, password: "Teacher2026pw" });
  const token = offered.json.accessToken;
  assert.ok(token, "only school A opens, directly");
  const invitations = (await call("/auth/invitations", { token })).json;
  assert.equal(invitations.length, 1);
  assert.equal(invitations[0].roleName, "Teacher");
  const stranger = (await otp(schools.a.code, parentPhone)).json.accessToken;
  assert.equal(
    (await post("/auth/invitations/" + invitations[0].id + "/accept", stranger)).status,
    404,
    "only the account owner can accept",
  );
  assert.equal((await post("/auth/invitations/" + invitations[0].id + "/accept", token)).status, 204);
  const both = await login({ identifier: address, password: "Teacher2026pw" });
  assert.equal(both.json.options.length, 2);
});

test("activation codes are single-use, replaced on reissue and expire", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const doc = await view(schools.a.admin);
  const student = idOf(doc, "students", "code", "A-2");
  const issue = async () =>
    (await post("/school/accounts/invite", schools.a.admin, { kind: "student", ids: [student] })).json.codes[0].code;
  const setup = (code) =>
    post("/auth/account/setup", undefined, {
      schoolCode: schools.a.code,
      identifier: "A-2",
      code,
      newPassword: "Student2026pw",
    });
  const first = await issue();
  const second = await issue();
  if (first !== second) assert.equal((await setup(first)).status, 400, "reissue cancels the old code");
  const user = await api.db.schoolMembership.findUnique({ where: { id: student }, select: { userId: true } });
  const stored = await api.db.oneTimeCode.findFirst({
    where: { userId: user.userId, consumedAt: null },
    select: { codeHash: true },
  });
  assert.ok(stored && !stored.codeHash.includes(second), "stored as a keyed hash only");
  await api.db.oneTimeCode.updateMany({
    where: { userId: user.userId, consumedAt: null },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  assert.equal((await setup(second)).status, 400, "an expired code is refused");
  const third = await issue();
  assert.equal((await setup(third)).status, 204);
  assert.equal((await setup(third)).status, 400, "a used code can't be used again");
});

test("consent: the school asks, a linked parent answers, rules hold", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const doc = await view(schools.a.admin);
  const ira = idOf(doc, "students", "code", "A-1");
  const ved = idOf(doc, "students", "code", "A-2");
  const asked = await post("/school/privacy/changes", schools.a.admin, {
    changes: [
      { table: "consents", record: { id: "c1", student: ira, status: "Pending" } },
      { table: "consents", record: { id: "c2", student: ved, status: "Pending" } },
    ],
  });
  assert.equal(asked.status, 200, JSON.stringify(asked.json));
  assert.equal(asked.json.consents.length, 2);
  const again = await post("/school/privacy/changes", schools.a.admin, {
    changes: [{ table: "consents", record: { id: "c3", student: ira, status: "Pending" } }],
  });
  assert.equal(again.status, 400);

  const parent = (await otp(schools.a.code, parentPhone)).json.accessToken;
  const mine = await privacy(parent);
  assert.deepEqual(mine.consents.map((row) => row.student), [ira]);
  const consent = mine.consents[0];
  const noRecords = await post("/school/privacy/changes", parent, {
    changes: [{ table: "consents", record: { ...consent, status: "Granted", purposes: { records: false, media: true } } }],
  });
  assert.equal(noRecords.status, 400);
  assert.match(noRecords.json.message, /Academic records consent is required/);
  const granted = await post("/school/privacy/changes", parent, {
    changes: [{ table: "consents", record: { ...consent, status: "Granted", purposes: { records: true, media: true }, history: [] } }],
  });
  assert.equal(granted.status, 200);
  const saved = granted.json.consents[0];
  assert.equal(saved.status, "Granted");
  assert.deepEqual(saved.history.map((item) => item.status), ["Pending", "Granted"], "history kept by the server");
  assert.equal(saved.history[1].by, "Gia Guard");

  const otherConsent = (await privacy(schools.a.admin)).consents.find((row) => row.student === ved);
  const notMine = await post("/school/privacy/changes", parent, {
    changes: [{ table: "consents", record: { ...otherConsent, status: "Declined" } }],
  });
  assert.equal(notMine.status, 400);
  assert.equal(notMine.json.message, "This consent request is unavailable.");
  const teacher = await login({ schoolCode: schools.a.code, identifier: email("teacher"), password: "Teacher2026pw" });
  assert.deepEqual(await privacy(teacher.json.accessToken), { consents: [], requests: [] });
  const withdrawn = await post("/school/privacy/changes", parent, {
    changes: [{ table: "consents", record: { ...saved, status: "Withdrawn" } }],
  });
  assert.equal(withdrawn.json.consents[0].status, "Withdrawn");
  assert.equal(withdrawn.json.consents[0].purposes.media, false);
});

test("data requests: a completed deletion erases the student and closes the guardian's Parent profile", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const doc = await view(schools.a.admin);
  const ved = idOf(doc, "students", "code", "A-2");
  const ira = idOf(doc, "students", "code", "A-1");
  const other = (await otp(schools.a.code, otherPhone)).json.accessToken;
  const foreign = await post("/school/privacy/changes", other, {
    changes: [{ table: "requests", record: { id: "r0", student: ira, kind: "Export", status: "Pending" } }],
  });
  assert.equal(foreign.status, 400);
  const asked = await post("/school/privacy/changes", other, {
    changes: [{ table: "requests", record: { id: "r1", student: ved, kind: "Deletion", status: "Pending" } }],
  });
  assert.equal(asked.status, 200, JSON.stringify(asked.json));
  const twice = await post("/school/privacy/changes", other, {
    changes: [{ table: "requests", record: { id: "r2", student: ved, kind: "Deletion", status: "Pending" } }],
  });
  assert.equal(twice.json.message, "You already have a pending deletion request for this child.");
  const request = asked.json.requests[0];
  const reject = await post("/school/privacy/changes", schools.a.admin, {
    changes: [{ table: "requests", record: { ...request, status: "Rejected", note: " " } }],
  });
  assert.equal(reject.json.message, "Explain why the request is rejected.");
  const done = await post("/school/privacy/changes", schools.a.admin, {
    changes: [{ table: "requests", record: { ...request, status: "Completed" } }],
  });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  const after = await view(schools.a.admin);
  const erased = after.students.find((row) => row.id === ved);
  assert.equal(erased.name, "Erased student");
  assert.match(erased.code, /^ERASED-/);
  assert.ok(!after.links.some((row) => row.student === ved));
  assert.equal(after.enrollments.find((row) => row.student === ved).status, "Withdrawn");
  assert.equal((await call("/auth/me", { token: other })).status, 401, "Hal had no other child");
  const user = await api.db.schoolMembership.findUnique({
    where: { id: ved },
    select: { erasedAt: true, user: { select: { displayName: true, passwordHash: true } } },
  });
  assert.ok(user.erasedAt);
  assert.equal(user.user.displayName, "Erased student");
  assert.equal(user.user.passwordHash, null);
  const audit = await api.db.auditEvent.findFirst({
    where: { schoolId: schools.a.id, action: "privacy.student_erased" },
  });
  assert.equal(audit.detail.studentMembershipId, ved);
  const consents = await api.db.consentRecord.count({ where: { studentMembershipId: ved } });
  assert.ok(consents >= 1, "consent history is retained");
});

test("erasing a student whose account is shared keeps the shared identity", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  // The teacher's account is also enrolled as a student in school A.
  const address = email("teacher");
  const teacher = await api.db.user.findUnique({ where: { email: address } });
  const member = await api.db.schoolMembership.findFirst({
    where: { schoolId: schools.a.id, userId: teacher.id },
  });
  const role = await api.db.role.findFirst({ where: { schoolId: schools.a.id, code: "student" } });
  await api.db.membershipRole.create({
    data: { schoolId: schools.a.id, membershipId: member.id, roleId: role.id },
  });
  await api.db.schoolMembership.update({ where: { id: member.id }, data: { studentNumber: "A-9" } });
  await api.db.parentStudentRelationship.create({
    data: {
      schoolId: schools.a.id,
      parentMembershipId: (await view(schools.a.admin)).guardians.find((g) => g.email === email("guardian")).id,
      studentMembershipId: member.id,
      relationship: "Parent",
    },
  });
  const parent = (await otp(schools.a.code, parentPhone)).json.accessToken;
  const asked = await post("/school/privacy/changes", parent, {
    changes: [{ table: "requests", record: { id: "rs", student: member.id, kind: "Deletion", status: "Pending" } }],
  });
  assert.equal(asked.status, 200, JSON.stringify(asked.json));
  const request = asked.json.requests.find((item) => item.student === member.id);
  const done = await post("/school/privacy/changes", schools.a.admin, {
    changes: [{ table: "requests", record: { ...request, status: "Completed" } }],
  });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  const kept = await api.db.user.findUnique({ where: { id: teacher.id } });
  assert.equal(kept.email, address);
  assert.equal(kept.passwordHash, teacher.passwordHash);
  assert.notEqual(kept.displayName, "Erased student");
  const doc = await view(schools.a.admin);
  assert.equal(doc.students.find((row) => row.id === member.id).name, "Erased student");
  assert.ok(doc.teachers.some((row) => row.id === member.id && row.status === "Active"), "teaching kept");
  const signed = await login({ schoolCode: schools.a.code, identifier: address, password: "Teacher2026pw" });
  assert.equal(signed.status, 200, "still signs in as a teacher");
});

test("client settings: the school's own profile and modules", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const profile = await call("/school/profile", { token: schools.a.admin });
  assert.equal(profile.status, 200);
  assert.equal(profile.json.code, schools.a.code);
  const school = await api.db.school.findUnique({ where: { id: schools.a.id } });
  assert.equal(school.timeZone, "Asia/Kolkata");
  assert.ok(profile.json.modules.some((item) => item.key === "people" && item.foundation));
  const me = await call("/auth/me", { token: schools.a.admin });
  assert.equal(me.json.customRole, false);
});
