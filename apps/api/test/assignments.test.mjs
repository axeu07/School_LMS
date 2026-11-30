import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { codeIn, startApi } from "./helpers.mjs";

// Phase 3d: assignments, submissions and grading on the server, following
// the LMS assignment model (its copy is checked in attendance-leave.test).
// Onboards two throwaway client schools.
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");

let api;
let owner;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const password = "Work2026pw";
const email = (who) => who + "-" + suffix + "@example.test";
const gPhone = "+9197" + String(randomInt(10_000_000, 99_999_999));
const schools = {};
const ids = {};
const tokens = {};

const call = (path, options) => api.call(path, options);
const post = (path, token, body) => call(path, { method: "POST", token, body });
const login = (body) => post("/auth/login", undefined, body);
const view = async (token) => (await call("/school/academics", { token })).json;
const work = (token, changes) => post("/school/assignments/changes", token, { changes });
/** Signs in and opens the profile with this role. */
const signIn = async (identifier, schoolCode, role = "teacher") => {
  const signed = await login({ schoolCode, identifier, password });
  if (!signed.json.chooseSchool) return signed.json.accessToken;
  const option = signed.json.options.find((o) => o.role === role);
  return (
    await post("/auth/select", undefined, { selectionToken: signed.json.selectionToken, profile: option.profile })
  ).json.accessToken;
};
const otp = async (code, phone) => {
  await post("/auth/otp/request", undefined, { schoolCode: code, phone });
  const sms = api.outbox.findLast((m) => m.channel === "sms" && m.to === phone);
  return (await post("/auth/otp/verify", undefined, { schoolCode: code, phone, code: codeIn(sms.text) })).json
    .accessToken;
};
const setPassword = async (where) => {
  const user = await api.db.user.findFirstOrThrow({ where });
  await api.db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password) } });
};

async function onboard(key, label) {
  const code = (label + suffix).toUpperCase();
  const adminEmail = email("admin-" + key);
  const made = await post("/platform/schools", owner, {
    name: "Work " + label + " " + suffix,
    code,
    subdomain: "work-" + key + "-" + suffix,
    status: "ACTIVE",
    adminName: "Admin " + label,
    adminEmail,
  });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  await setPassword({ email: adminEmail });
  schools[key] = { id: made.json.school.id, code, admin: await signIn(adminEmail, code) };
}

before(async () => {
  api = await startApi();
  const signed = await login({ identifier: "platform.owner@example.test", password: "Demo@1234" });
  seeded = signed.status === 200;
  if (!seeded) return;
  owner = signed.json.accessToken;
  await onboard("a", "WA");
  await onboard("b", "WB");
  const built = await post("/school/academics/changes", schools.a.admin, {
    changes: [
      { table: "years", record: { id: "y", name: "2026-27", start: "2026-06-01", end: "2027-03-31", status: "Active" } },
      { table: "subjects", record: { id: "m", name: "Maths", code: "MA" } },
      { table: "subjects", record: { id: "e", name: "English", code: "EN" } },
      { table: "teachers", record: { id: "t", name: "Tia Teach", email: email("tia"), availability: "", status: "Active" } },
      { table: "teachers", record: { id: "o", name: "Otto Other", email: email("otto"), availability: "", status: "Active" } },
      { table: "sections", record: { id: "x", grade: "Grade 4", name: "A", year: "y", capacity: "30", coordinator: "t", status: "Active" } },
      { table: "sections", record: { id: "z", grade: "Grade 4", name: "B", year: "y", capacity: "30", coordinator: "o", status: "Active" } },
      { table: "students", record: { id: "s1", name: "Ada One", code: "W-1" } },
      { table: "students", record: { id: "s2", name: "Bo Two", code: "W-2" } },
      { table: "students", record: { id: "s3", name: "Cy Three", code: "W-3" } },
      { table: "enrollments", record: { id: "e1", student: "s1", section: "x", status: "Enrolled" } },
      { table: "enrollments", record: { id: "e2", student: "s2", section: "x", status: "Enrolled" } },
      { table: "enrollments", record: { id: "e3", student: "s3", section: "z", status: "Enrolled" } },
      { table: "allocations", record: { id: "am", teacher: "t", subject: "m", section: "x" } },
      { table: "allocations", record: { id: "ae", teacher: "o", subject: "e", section: "x" } },
      { table: "allocations", record: { id: "az", teacher: "o", subject: "m", section: "z" } },
      { table: "guardians", record: { id: "g", name: "Gia Guard", email: email("gia"), phone: gPhone } },
      // Otto teaches English in Grade 4 A and is also Bo's parent.
      { table: "guardians", record: { id: "h", name: "Otto Other", email: email("otto"), phone: "" } },
      { table: "links", record: { id: "l1", guardian: "g", student: "s1", relationship: "Parent", primary: "Yes" } },
      { table: "links", record: { id: "l2", guardian: "h", student: "s2", relationship: "Parent", primary: "Yes" } },
    ],
  });
  assert.equal(built.status, 200, JSON.stringify(built.json));
  const doc = built.json;
  const by = (table, field, value) => doc[table].find((row) => row[field] === value).id;
  const x = doc.sections.find((s) => s.name === "A").id;
  const z = doc.sections.find((s) => s.name === "B").id;
  const t = by("teachers", "email", email("tia"));
  const o = by("teachers", "email", email("otto"));
  Object.assign(ids, {
    x,
    z,
    t,
    o,
    s1: by("students", "code", "W-1"),
    s2: by("students", "code", "W-2"),
    s3: by("students", "code", "W-3"),
    am: doc.allocations.find((a) => a.teacher === t).id,
    ae: doc.allocations.find((a) => a.teacher === o && a.section === x).id,
    az: doc.allocations.find((a) => a.teacher === o && a.section === z).id,
  });
  for (const who of ["tia", "otto"]) await setPassword({ email: email(who) });
  for (const number of ["W-1", "W-2", "W-3"])
    await setPassword({ schoolMemberships: { some: { schoolId: schools.a.id, studentNumber: number } } });
  tokens.tia = await signIn(email("tia"), schools.a.code);
  tokens.otto = await signIn(email("otto"), schools.a.code);
  tokens.ottoParent = await signIn(email("otto"), schools.a.code, "parent");
  tokens.ada = await signIn("W-1", schools.a.code);
  tokens.bo = await signIn("W-2", schools.a.code);
  tokens.cy = await signIn("W-3", schools.a.code);
  tokens.gia = await otp(schools.a.code, gPhone);
});

after(async () => {
  if (api && seeded) {
    const { db } = api;
    for (const { id: schoolId } of Object.values(schools)) {
      const where = { schoolId };
      await db.submission.deleteMany({ where });
      await db.assignment.deleteMany({ where });
      await db.consentRecord.deleteMany({ where });
      await db.dataRequest.deleteMany({ where });
      await db.parentStudentRelationship.deleteMany({ where });
      await db.teacherAssignment.deleteMany({ where });
      await db.enrollment.deleteMany({ where });
      await db.section.deleteMany({ where });
      await db.subject.deleteMany({ where });
      await db.class.deleteMany({ where });
      await db.academicYear.deleteMany({ where });
      const members = await db.schoolMembership.findMany({ where, select: { userId: true } });
      await db.schoolMembership.deleteMany({ where });
      await db.role.deleteMany({ where });
      await db.school.delete({ where: { id: schoolId } });
      await db.user.deleteMany({ where: { id: { in: members.map((m) => m.userId) }, schoolMemberships: { none: {} } } });
    }
  }
  await api?.app.close();
});

const assignment = (overrides) => ({
  id: crypto.randomUUID(),
  allocation: ids.am,
  title: "Fractions practice",
  instructions: "Solve questions 1 to 10.",
  due: "2027-03-01",
  maximum: 20,
  published: true,
  ...overrides,
});
const find = (doc, title) => doc.assignments.find((a) => a.title === title);
const mine = (doc, title, student) =>
  doc.submissions.find((s) => s.assignment === find(doc, title)?.id && s.student === student);

test("a teacher sets work only for their own allocations; drafts stay theirs", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const other = await work(tokens.tia, [{ table: "assignments", record: assignment({ allocation: ids.ae }) }]);
  assert.equal(other.status, 400);
  assert.equal(other.json.message, "Choose one of your teaching allocations.");
  const asStudent = await work(tokens.ada, [{ table: "assignments", record: assignment() }]);
  assert.equal(asStudent.status, 403);

  const set = await work(tokens.tia, [
    { table: "assignments", record: assignment() },
    { table: "assignments", record: assignment({ title: "Unpublished draft", published: false }) },
  ]);
  assert.equal(set.status, 200, JSON.stringify(set.json));
  assert.ok(find(set.json, "Fractions practice"));
  assert.ok(find(set.json, "Unpublished draft"), "the teacher sees their own unpublished work");
  const adas = await view(tokens.ada);
  assert.ok(find(adas, "Fractions practice"));
  assert.ok(!find(adas, "Unpublished draft"), "students see published work only");
  assert.ok(!find(await view(tokens.gia), "Unpublished draft"));
  assert.ok(!find(await view(tokens.cy), "Fractions practice"), "another section doesn't see it");
  assert.ok(!find(await view(tokens.otto), "Unpublished draft"), "another teacher doesn't see the draft");
  assert.equal(await api.db.assignment.count({ where: { schoolId: schools.a.id } }), 2);

  const edited = await work(tokens.otto, [
    { table: "assignments", record: { ...find(set.json, "Fractions practice"), title: "Hijacked" } },
  ]);
  assert.equal(edited.status, 400, "another teacher can't edit it");
});

test("students save, submit once, and never duplicate a submission", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const id = find(await view(tokens.ada), "Fractions practice").id;
  const draft = await work(tokens.ada, [
    { table: "submissions", record: { assignment: id, student: ids.s1, text: "Half done", status: "Draft" } },
  ]);
  assert.equal(draft.status, 200, JSON.stringify(draft.json));
  assert.equal(mine(draft.json, "Fractions practice", ids.s1).status, "Draft");
  assert.ok(!mine(await view(tokens.tia), "Fractions practice", ids.s1), "the teacher doesn't see drafts");
  assert.ok(!mine(await view(tokens.gia), "Fractions practice", ids.s1), "nor do parents");

  const sent = await work(tokens.ada, [
    { table: "submissions", record: { assignment: id, student: ids.s1, text: "All ten answers", status: "Submitted" } },
  ]);
  assert.equal(sent.status, 200, JSON.stringify(sent.json));
  const again = await work(tokens.ada, [
    { table: "submissions", record: { assignment: id, student: ids.s1, text: "Changed", status: "Submitted" } },
  ]);
  assert.equal(again.status, 400);
  assert.equal(again.json.message, "This submission has already been sent for review.");
  assert.equal(await api.db.submission.count({ where: { assignmentId: id } }), 1);
  const row = await api.db.submission.findFirstOrThrow({ where: { assignmentId: id } });
  assert.equal(row.studentMembershipId, ids.s1);
  assert.ok(row.submittedAt);

  // A student acts only as themselves: a record naming another student is
  // still their own submission.
  await work(tokens.bo, [
    { table: "submissions", record: { assignment: id, student: ids.s1, text: "Bo's answers", status: "Submitted" } },
  ]);
  const ada = await api.db.submission.findFirstOrThrow({ where: { assignmentId: id, studentMembershipId: ids.s1 } });
  assert.equal(ada.text, "All ten answers");
  const notMine = await work(tokens.cy, [
    { table: "submissions", record: { assignment: id, student: ids.s3, text: "Not my class", status: "Submitted" } },
  ]);
  assert.equal(notMine.status, 400);
  assert.equal(notMine.json.message, "This assignment is unavailable for your section.");

  const late = await work(tokens.tia, [
    { table: "assignments", record: assignment({ title: "Past work", due: "2026-01-05" }) },
  ]);
  const pastId = find(late.json, "Past work").id;
  const closed = await work(tokens.ada, [
    { table: "submissions", record: { assignment: pastId, student: ids.s1, text: "Too late", status: "Submitted" } },
  ]);
  assert.equal(closed.status, 400);
  assert.equal(closed.json.message, "The submission deadline has passed.");
});

test("grading: the allocation's teacher grades or asks for a revision", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const doc = await view(tokens.tia);
  const id = find(doc, "Fractions practice").id;
  const submitted = mine(doc, "Fractions practice", ids.s1);
  assert.equal(submitted.status, "Submitted");
  const review = (token, extra) =>
    work(token, [{ table: "submissions", record: { ...submitted, ...extra } }]);

  const tooMany = await review(tokens.tia, { status: "Graded", marks: 25, feedback: "Good" });
  assert.equal(tooMany.status, 400);
  assert.equal(tooMany.json.message, "Marks must be between zero and the maximum.");
  const notTheirs = await review(tokens.otto, { status: "Graded", marks: 10, feedback: "Good" });
  assert.equal(notTheirs.status, 400);
  assert.equal(notTheirs.json.message, "This assignment is unavailable for review.");
  const asParent = await review(tokens.ottoParent, { status: "Graded", marks: 10, feedback: "Good" });
  assert.equal(asParent.status, 403, "a teacher in Parent mode can't grade");
  const asStudent = await review(tokens.ada, { status: "Graded", marks: 20, feedback: "Me" });
  assert.equal(asStudent.status, 400, "a student can't grade their own work");

  const revise = await review(tokens.tia, { status: "Revision required", feedback: "Show your working." });
  assert.equal(revise.status, 200, JSON.stringify(revise.json));
  const back = await work(tokens.ada, [
    { table: "submissions", record: { assignment: id, student: ids.s1, text: "With working", status: "Submitted" } },
  ]);
  assert.equal(back.status, 200, JSON.stringify(back.json));
  const graded = await work(tokens.tia, [
    {
      table: "submissions",
      record: { ...mine(back.json, "Fractions practice", ids.s1) ?? submitted, status: "Graded", marks: 18, feedback: "Well done" },
    },
  ]);
  assert.equal(graded.status, 200, JSON.stringify(graded.json));
  const row = await api.db.submission.findFirstOrThrow({ where: { assignmentId: id, studentMembershipId: ids.s1 } });
  assert.equal(row.status, "Graded");
  assert.equal(row.marks, 18);
  assert.equal(row.reviewedByMembershipId, ids.t);

  const parent = mine(await view(tokens.gia), "Fractions practice", ids.s1);
  assert.equal(parent.marks, 18);
  assert.equal(parent.feedback, "Well done");
  // Otto teaches Ada English: as a teacher of her class he sees her graded work.
  assert.equal(mine(await view(tokens.otto), "Fractions practice", ids.s1).marks, 18);
  // As Bo's parent he sees Bo's work only.
  const asBosParent = await view(tokens.ottoParent);
  assert.ok(asBosParent.submissions.every((s) => s.student === ids.s2));

  const locked = await work(tokens.tia, [
    { table: "assignments", record: { ...find(doc, "Fractions practice"), maximum: 50 } },
  ]);
  assert.equal(locked.status, 400);
  assert.equal(locked.json.message, "Keep the class, maximum marks and publication status once students have started work.");
  assert.ok(await api.db.auditEvent.findFirst({ where: { schoolId: schools.a.id, action: "assignments.changed" } }));
});

test("tenant isolation and the module switch", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const doc = await view(schools.a.admin);
  assert.ok(doc.assignments.length >= 1, "the School Admin sees the school's work");
  const b = await view(schools.b.admin);
  assert.deepEqual([b.assignments, b.submissions], [[], []]);
  const hijack = await work(schools.b.admin, [{ table: "assignments", record: doc.assignments[0] }]);
  assert.ok([400, 403].includes(hijack.status), "another school's admin can't set work");
  const off = await call("/platform/schools/" + schools.b.id, {
    method: "PATCH",
    token: owner,
    body: { modules: ["attendance"] },
  });
  assert.equal(off.status, 200, JSON.stringify(off.json));
  const bAdmin = await signIn(email("admin-b"), schools.b.code);
  assert.equal((await work(bAdmin, [{ table: "assignments", record: {} }])).status, 403);
});

test("deletion erases the work's text and feedback and keeps marks (retention)", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const asked = await post("/school/privacy/changes", tokens.gia, {
    changes: [{ table: "requests", record: { id: crypto.randomUUID(), student: ids.s1, kind: "Deletion", status: "Pending" } }],
  });
  assert.equal(asked.status, 200, JSON.stringify(asked.json));
  const done = await post("/school/privacy/changes", schools.a.admin, {
    changes: [{ table: "requests", record: { ...asked.json.requests[0], status: "Completed" } }],
  });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  const rows = await api.db.submission.findMany({ where: { studentMembershipId: ids.s1 } });
  assert.ok(rows.length >= 1);
  for (const row of rows) assert.equal(row.text, "[Erased]");
  for (const row of rows) assert.equal(row.feedback, null, "written feedback is erased");
  assert.ok(rows.some((row) => row.marks === 18), "marks stay");
  const trail = await api.db.auditEvent.findMany({ where: { schoolId: schools.a.id, action: { startsWith: "data.Submission" } } });
  assert.ok(trail.length >= 1, "submission changes stay audited");
  assert.ok(!JSON.stringify(trail).includes("With working"), "the audit trail never holds the work's text");
});
