import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { codeIn, startApi } from "./helpers.mjs";

// Phase 3c: attendance and leave on the server, following the LMS models.
// Onboards two throwaway client schools.
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");
const sync = require("../scripts/sync-lms-models.js");

let api;
let owner;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const password = "Leave2026pw";
const email = (who) => who + "-" + suffix + "@example.test";
const mobile = () => "+9197" + String(randomInt(10_000_000, 99_999_999));
const gPhone = mobile();
const schools = {};
const ids = {};
const tokens = {};

const call = (path, options) => api.call(path, options);
const post = (path, token, body) => call(path, { method: "POST", token, body });
const login = (body) => post("/auth/login", undefined, body);
const view = async (token) => (await call("/school/academics", { token })).json;
const leave = async (token) => (await call("/school/leave", { token })).json;
const changeLeave = (token, changes) => post("/school/leave/changes", token, { changes });
const mark = (token, section, date, marks) =>
  post("/school/attendance", token, { section, date, marks });
const signIn = async (address, schoolCode) => {
  const signed = await login({ schoolCode, identifier: address, password });
  if (signed.json.chooseSchool) {
    const teacher = signed.json.options.find((o) => o.role === "teacher");
    return (
      await post("/auth/select", undefined, {
        selectionToken: signed.json.selectionToken,
        profile: teacher.profile,
      })
    ).json.accessToken;
  }
  return signed.json.accessToken;
};
const otp = async (code, phone) => {
  await post("/auth/otp/request", undefined, { schoolCode: code, phone });
  const sms = api.outbox.findLast((m) => m.channel === "sms" && m.to === phone);
  return (await post("/auth/otp/verify", undefined, { schoolCode: code, phone, code: codeIn(sms.text) })).json
    .accessToken;
};

async function onboard(key, label) {
  const code = (label + suffix).toUpperCase();
  const adminEmail = email("admin-" + key);
  const made = await post("/platform/schools", owner, {
    name: "Leave " + label + " " + suffix,
    code,
    subdomain: "leave-" + key + "-" + suffix,
    status: "ACTIVE",
    adminName: "Admin " + label,
    adminEmail,
  });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  await api.db.user.update({ where: { email: adminEmail }, data: { passwordHash: await hashPassword(password) } });
  schools[key] = { id: made.json.school.id, code, admin: await signIn(adminEmail, code) };
}

before(async () => {
  api = await startApi();
  const signed = await login({ identifier: "platform.owner@example.test", password: "Demo@1234" });
  seeded = signed.status === 200;
  if (!seeded) return;
  owner = signed.json.accessToken;
  await onboard("a", "LA");
  await onboard("b", "LB");
  const built = await post("/school/academics/changes", schools.a.admin, {
    changes: [
      { table: "years", record: { id: "y", name: "2026-27", start: "2026-06-01", end: "2027-03-31", status: "Active" } },
      { table: "subjects", record: { id: "m", name: "Maths", code: "MA" } },
      { table: "teachers", record: { id: "t", name: "Cara Class", email: email("class"), availability: "", status: "Active" } },
      { table: "teachers", record: { id: "o", name: "Otto Other", email: email("other"), availability: "", status: "Active" } },
      { table: "sections", record: { id: "x", grade: "Grade 3", name: "A", year: "y", capacity: "30", coordinator: "t", status: "Active" } },
      { table: "sections", record: { id: "z", grade: "Grade 3", name: "B", year: "y", capacity: "30", coordinator: "o", status: "Active" } },
      { table: "students", record: { id: "s1", name: "Ana One", code: "L-1" } },
      { table: "students", record: { id: "s2", name: "Ben Two", code: "L-2" } },
      { table: "students", record: { id: "s3", name: "Cal Three", code: "L-3" } },
      { table: "enrollments", record: { id: "e1", student: "s1", section: "x", status: "Enrolled" } },
      { table: "enrollments", record: { id: "e2", student: "s2", section: "x", status: "Enrolled" } },
      { table: "enrollments", record: { id: "e3", student: "s3", section: "z", status: "Enrolled" } },
      { table: "allocations", record: { id: "al", teacher: "t", subject: "m", section: "x" } },
      { table: "allocations", record: { id: "a2", teacher: "o", subject: "m", section: "z" } },
      { table: "guardians", record: { id: "g", name: "Gwen Guard", email: email("g"), phone: gPhone } },
      // Otto, who teaches section B, is also Ben's parent.
      { table: "guardians", record: { id: "h", name: "Otto Other", email: email("other"), phone: "" } },
      { table: "links", record: { id: "l1", guardian: "g", student: "s1", relationship: "Parent", primary: "Yes" } },
      { table: "links", record: { id: "l2", guardian: "h", student: "s2", relationship: "Parent", primary: "Yes" } },
    ],
  });
  assert.equal(built.status, 200, JSON.stringify(built.json));
  const doc = built.json;
  const by = (table, field, value) => doc[table].find((row) => row[field] === value).id;
  Object.assign(ids, {
    x: doc.sections.find((s) => s.name === "A").id,
    z: doc.sections.find((s) => s.name === "B").id,
    s1: by("students", "code", "L-1"),
    s2: by("students", "code", "L-2"),
    s3: by("students", "code", "L-3"),
    t: by("teachers", "email", email("class")),
    o: by("teachers", "email", email("other")),
  });
  for (const who of ["class", "other"])
    await api.db.user.update({ where: { email: email(who) }, data: { passwordHash: await hashPassword(password) } });
  tokens.class = await signIn(email("class"), schools.a.code);
  tokens.other = await signIn(email("other"), schools.a.code);
  tokens.parent = await otp(schools.a.code, gPhone);
});

after(async () => {
  if (api && seeded) {
    const { db } = api;
    for (const { id: schoolId } of Object.values(schools)) {
      const where = { schoolId };
      await db.leaveNotification.deleteMany({ where });
      await db.leaveRequest.deleteMany({ where });
      await db.attendanceMark.deleteMany({ where });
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

test("the API runs the web app's LMS models unchanged", () => {
  // The generated header is dropped; everything after the imports must match.
  const unheaded = (text) => text.replace(/^(\/\/ .*\r?\n){3}/, "");
  for (const [file, [from]] of Object.entries(sync.files)) {
    const web = sync.body(readFileSync(join(sync.src, from), "utf8"));
    const copy = sync.body(unheaded(readFileSync(join(sync.out, file), "utf8")));
    assert.equal(copy, web, file + " drifted: run node apps/api/scripts/sync-lms-models.js");
  }
});

test("attendance: the assigned teacher marks once per student and date; others can't", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const day = "2026-11-30";
  const marks = { [ids.s1]: "Absent", [ids.s2]: "Present" };
  const saved = await mark(tokens.class, ids.x, day, marks);
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.deepEqual(saved.json.attendance.find((r) => r.date === day).marks, marks);
  const again = await mark(tokens.class, ids.x, day, { [ids.s1]: "Absent", [ids.s2]: "Late" });
  assert.equal(again.status, 200);
  assert.equal(await api.db.attendanceMark.count({ where: { schoolId: schools.a.id } }), 2, "no duplicates");

  const notMine = await mark(tokens.other, ids.x, day, marks);
  assert.equal(notMine.status, 400);
  assert.equal(notMine.json.message, "Choose one of your assigned sections.");
  const admin = await mark(schools.a.admin, ids.x, day, marks);
  assert.equal(admin.status, 400, "the LMS lets only teachers mark");
  const future = await mark(tokens.class, ids.x, "2099-01-01", marks);
  assert.equal(future.status, 400);
  const partial = await mark(tokens.class, ids.x, "2026-11-27", { [ids.s1]: "Present" });
  assert.equal(partial.json.message, "Mark every student on the section roster.");
  const foreign = await mark(schools.b.admin, ids.x, day, marks);
  assert.ok([400, 403].includes(foreign.status), "another school can't mark it");
});

test("attendance views: each profile sees only its students' marks", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const parent = await view(tokens.parent);
  assert.deepEqual(parent.attendance.map((r) => Object.keys(r.marks)).flat(), [ids.s1]);
  const otherTeacher = await view(tokens.other);
  assert.equal(otherTeacher.attendance.length, 0, "another class's marks stay hidden");
  const school = await view(schools.a.admin);
  assert.equal(Object.keys(school.attendance[0].marks).length, 2);
  const bView = await view(schools.b.admin);
  assert.equal(bView.attendance.length, 0);
});

test("absence alerts: one per absence and guardian, resolved when corrected", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  let alerts = (await leave(tokens.parent)).notifications.filter((n) => n.kind === "absence");
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].state, "Active");
  await mark(tokens.class, ids.x, "2026-11-30", { [ids.s1]: "Absent", [ids.s2]: "Late" });
  assert.equal(await api.db.leaveNotification.count({ where: { schoolId: schools.a.id, kind: "absence" } }), 1);
  await mark(tokens.class, ids.x, "2026-11-30", { [ids.s1]: "Present", [ids.s2]: "Late" });
  alerts = (await leave(tokens.parent)).notifications.filter((n) => n.kind === "absence");
  assert.equal(alerts[0].state, "Resolved");
  assert.equal(alerts[0].title, "Attendance corrected");
  const read = await changeLeave(tokens.parent, [{ table: "notifications", record: { ...alerts[0], read: true } }]);
  assert.equal(read.json.notifications.find((n) => n.id === alerts[0].id).read, true);
});

const request = (overrides) => ({
  id: crypto.randomUUID(),
  status: "Pending Teacher",
  type: "Sick Leave",
  start: "2026-12-03",
  end: "2026-12-04",
  duration: "Full day",
  reason: "Fever and doctor's advice to rest.",
  contact: "",
  ...overrides,
});

test("student leave: parent applies, class teacher forwards, School Admin approves", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const notChild = await changeLeave(tokens.parent, [{ table: "requests", record: request({ subject: ids.s2 }) }]);
  assert.equal(notChild.status, 400);
  assert.equal(notChild.json.message, "Parents can only request leave for their linked children.");

  const made = await changeLeave(tokens.parent, [{ table: "requests", record: request({ subject: ids.s1 }) }]);
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const created = made.json.requests[0];
  assert.equal(created.status, "Pending Teacher");
  assert.equal(created.reviewer, ids.t);
  const overlap = await changeLeave(tokens.parent, [
    { table: "requests", record: request({ subject: ids.s1, start: "2026-12-04", end: "2026-12-05" }) },
  ]);
  assert.equal(overlap.status, 400);
  assert.match(overlap.json.message, /overlap/);

  const inbox = await leave(tokens.class);
  assert.ok(inbox.requests.some((r) => r.id === created.id));
  assert.ok(inbox.notifications.some((n) => n.request === created.id));
  assert.ok(!(await leave(tokens.other)).requests.some((r) => r.id === created.id), "other classes don't see it");

  const self = await changeLeave(tokens.parent, [
    { table: "requests", record: { ...created, status: "Approved", history: [...created.history, { note: "" }] } },
  ]);
  assert.equal(self.status, 403, "a parent can't decide");
  const forwarded = await changeLeave(tokens.class, [
    { table: "requests", record: { ...created, status: "Pending Admin", history: [...created.history, { note: "Long absence" }] } },
  ]);
  assert.equal(forwarded.status, 200, JSON.stringify(forwarded.json));
  const pending = (await leave(schools.a.admin)).requests.find((r) => r.id === created.id);
  assert.equal(pending.status, "Pending Admin");
  const approved = await changeLeave(schools.a.admin, [
    { table: "requests", record: { ...pending, status: "Approved", history: [...pending.history, { note: "Get well" }] } },
  ]);
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  const seen = (await leave(tokens.parent)).requests.find((r) => r.id === created.id);
  assert.equal(seen.status, "Approved");
  assert.deepEqual(seen.history.map((h) => h.action), ["Submitted", "Forwarded", "Approved"]);
  const cancel = await changeLeave(tokens.parent, [{ table: "requests", record: { ...seen, status: "Cancelled" } }]);
  assert.equal(cancel.status, 400, "approved leave can't be cancelled");
});

test("drafts: saved, edited and submitted by their author only", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const draft = request({ subject: ids.s1, status: "Draft", start: "2026-12-10", end: "2026-12-10" });
  const saved = await changeLeave(tokens.parent, [{ table: "requests", record: draft }]);
  const mine = saved.json.requests.find((r) => r.id === draft.id);
  assert.equal(mine.status, "Draft");
  assert.ok(!(await leave(schools.a.admin)).requests.some((r) => r.id === draft.id), "drafts stay private");
  const submitted = await changeLeave(tokens.parent, [
    { table: "requests", record: { ...mine, reason: "Family wedding out of town.", type: "Personal Leave", status: "Pending Teacher" } },
  ]);
  const sent = submitted.json.requests.find((r) => r.id === draft.id);
  assert.equal(sent.status, "Pending Teacher");
  assert.equal(sent.type, "Personal Leave");
  assert.deepEqual(sent.history.map((h) => h.action), ["Saved draft", "Edited draft", "Submitted"]);
  const cancelled = await changeLeave(tokens.parent, [{ table: "requests", record: { ...sent, status: "Cancelled" } }]);
  assert.equal(cancelled.json.requests.find((r) => r.id === draft.id).status, "Cancelled");
});

test("teacher leave: reviewed by the School Admin, never by the teacher or in Parent mode", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const mine = request({ subject: ids.o, status: "Pending Admin", start: "2026-12-07", end: "2026-12-07" });
  const made = await changeLeave(tokens.other, [{ table: "requests", record: mine }]);
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const created = made.json.requests.find((r) => r.id === mine.id);
  const own = await changeLeave(tokens.other, [{ table: "requests", record: { ...created, status: "Approved" } }]);
  assert.equal(own.status, 400);
  // Otto is also Ben's parent: in Parent mode he holds no approval rights.
  const signed = await login({ schoolCode: schools.a.code, identifier: email("other"), password });
  const asParent = (
    await post("/auth/select", undefined, {
      selectionToken: signed.json.selectionToken,
      profile: signed.json.options.find((o) => o.role === "parent").profile,
    })
  ).json.accessToken;
  const parentTry = await changeLeave(asParent, [{ table: "requests", record: { ...created, status: "Approved" } }]);
  assert.ok([400, 403].includes(parentTry.status));
  assert.ok(!(await leave(asParent)).requests.some((r) => r.id === created.id), "Parent mode sees only children's leave");
  const approved = await changeLeave(schools.a.admin, [{ table: "requests", record: { ...created, status: "Approved" } }]);
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  const audit = await api.db.auditEvent.findFirst({ where: { schoolId: schools.a.id, action: "leave.changed" } });
  assert.ok(audit);
});

test("tenant isolation and module switches", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  assert.deepEqual(await leave(schools.b.admin), { requests: [], notifications: [] });
  const any = (await leave(schools.a.admin)).requests[0];
  const hijack = await changeLeave(schools.b.admin, [{ table: "requests", record: { ...any, status: "Rejected" } }]);
  assert.ok([400, 409].includes(hijack.status), "another school's request can't be touched");
  assert.notEqual((await leave(schools.a.admin)).requests.find((r) => r.id === any.id).status, "Rejected");
  const off = await call("/platform/schools/" + schools.b.id, {
    method: "PATCH",
    token: owner,
    body: { modules: ["attendance", "assignments"] },
  });
  assert.equal(off.status, 200, JSON.stringify(off.json));
  const bAdmin = await signIn(email("admin-b"), schools.b.code);
  assert.equal((await call("/school/leave", { token: bAdmin })).status, 403);
});

test("other teachers of the class see leave without its reason, contact or notes", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const doc = await view(schools.a.admin);
  const subject = doc.subjects[0].id;
  const added = await post("/school/academics/changes", schools.a.admin, {
    changes: [{ table: "allocations", record: { id: "a3", teacher: ids.o, subject, section: ids.x } }],
  });
  assert.equal(added.status, 200, JSON.stringify(added.json));
  const full = (await leave(tokens.class)).requests.find((r) => r.subject === ids.s1 && r.history.some((h) => h.note === "Long absence"));
  assert.equal(full.reason, "Fever and doctor's advice to rest.", "the reviewer sees the reason");
  const other = (await leave(tokens.other)).requests.find((r) => r.id === full.id);
  assert.ok(other, "a teacher of the class still sees the leave");
  assert.equal(other.status, full.status);
  assert.equal(other.reason, "Visible to the reviewer only.");
  assert.equal(other.contact, "");
  assert.equal(other.attachment, undefined);
  assert.ok(other.history.every((h) => h.note === undefined));
});

test("deletion keeps anonymised attendance and leave (retention)", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const before = await api.db.attendanceMark.count({ where: { studentMembershipId: ids.s1 } });
  const asked = await post("/school/privacy/changes", tokens.parent, {
    changes: [{ table: "requests", record: { id: crypto.randomUUID(), student: ids.s1, kind: "Deletion", status: "Pending" } }],
  });
  const done = await post("/school/privacy/changes", schools.a.admin, {
    changes: [{ table: "requests", record: { ...asked.json.requests[0], status: "Completed" } }],
  });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(await api.db.attendanceMark.count({ where: { studentMembershipId: ids.s1 } }), before);
  assert.ok((await api.db.leaveRequest.count({ where: { subjectMembershipId: ids.s1 } })) >= 1);
  const doc = await view(schools.a.admin);
  assert.equal(doc.students.find((s) => s.id === ids.s1).name, "Erased student");
  const kept = await api.db.leaveRequest.findMany({ where: { subjectMembershipId: ids.s1 } });
  for (const row of kept) {
    assert.equal(row.reason, "Removed after a deletion request.");
    assert.equal(row.contact, "");
    assert.equal(row.attachment, null);
    assert.ok(row.history.every((h) => h.note === undefined));
    assert.ok(row.status, "status and dates stay");
  }
  const alerts = await api.db.leaveNotification.findMany({ where: { studentMembershipId: ids.s1 } });
  assert.ok(alerts.length >= 1);
  assert.ok(alerts.every((n) => !n.message.includes("Ana One")));
  const trail = await api.db.auditEvent.findMany({ where: { schoolId: schools.a.id, action: { startsWith: "data.LeaveRequest" } } });
  assert.ok(trail.length >= 1, "leave changes stay audited");
  assert.ok(!JSON.stringify(trail).includes("Fever"), "the audit trail never holds the reason");
});
