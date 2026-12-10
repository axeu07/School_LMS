import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { codeIn, startApi } from "./helpers.mjs";

// Phase 3e/3f: school calendar, PTM booking, teacher–parent messaging,
// in-app notifications and the anonymous doubt board on the server,
// following the LMS models. Onboards two throwaway client schools.
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");

let api;
let owner;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const password = "Talk2026pw";
const email = (who) => who + "-" + suffix + "@example.test";
const gPhone = "+9193" + String(randomInt(10_000_000, 99_999_999));
const schools = {};
const ids = {};
const tokens = {};

const call = (path, options) => api.call(path, options);
const post = (path, token, body) => call(path, { method: "POST", token, body });
const login = (body) => post("/auth/login", undefined, body);
const comm = async (token) => (await call("/school/communication", { token })).json;
const change = (token, changes) => post("/school/communication/changes", token, { changes });
const doubts = async (token) => (await call("/school/doubts", { token })).json;
const doubtChange = (token, record) => post("/school/doubts/changes", token, { changes: [{ record }] });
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
    name: "Talk " + label + " " + suffix,
    code,
    subdomain: "talk-" + key + "-" + suffix,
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
  await onboard("a", "CA");
  await onboard("b", "CB");
  const built = await post("/school/academics/changes", schools.a.admin, {
    changes: [
      { table: "years", record: { id: "y", name: "2026-27", start: "2026-06-01", end: "2027-03-31", status: "Active" } },
      { table: "subjects", record: { id: "m", name: "Maths", code: "MA" } },
      { table: "subjects", record: { id: "e", name: "English", code: "EN" } },
      { table: "teachers", record: { id: "t", name: "Tia Teach", email: email("tia"), availability: "", status: "Active" } },
      { table: "teachers", record: { id: "o", name: "Otto Other", email: email("otto"), availability: "", status: "Active" } },
      { table: "sections", record: { id: "x", grade: "Grade 8", name: "A", year: "y", capacity: "30", coordinator: "t", status: "Active" } },
      { table: "students", record: { id: "s1", name: "Ada One", code: "C-1" } },
      { table: "students", record: { id: "s2", name: "Bo Two", code: "C-2" } },
      { table: "enrollments", record: { id: "e1", student: "s1", section: "x", status: "Enrolled" } },
      { table: "enrollments", record: { id: "e2", student: "s2", section: "x", status: "Enrolled" } },
      { table: "allocations", record: { id: "am", teacher: "t", subject: "m", section: "x" } },
      { table: "allocations", record: { id: "ae", teacher: "o", subject: "e", section: "x" } },
      { table: "guardians", record: { id: "g", name: "Gia Guard", email: email("gia"), phone: gPhone } },
      { table: "guardians", record: { id: "h", name: "Otto Other", email: email("otto"), phone: "" } },
      { table: "links", record: { id: "l1", guardian: "g", student: "s1", relationship: "Parent", primary: "Yes" } },
      { table: "links", record: { id: "l2", guardian: "h", student: "s2", relationship: "Parent", primary: "Yes" } },
    ],
  });
  assert.equal(built.status, 200, JSON.stringify(built.json));
  const doc = built.json;
  const by = (table, field, value) => doc[table].find((row) => row[field] === value).id;
  Object.assign(ids, {
    year: doc.years[0].id,
    maths: by("subjects", "code", "MA"),
    x: doc.sections[0].id,
    t: by("teachers", "email", email("tia")),
    o: by("teachers", "email", email("otto")),
    s1: by("students", "code", "C-1"),
    s2: by("students", "code", "C-2"),
    gia: by("guardians", "email", email("gia")),
  });
  for (const who of ["tia", "otto"]) await setPassword({ email: email(who) });
  for (const number of ["C-1", "C-2"])
    await setPassword({ schoolMemberships: { some: { schoolId: schools.a.id, studentNumber: number } } });
  tokens.tia = await signIn(email("tia"), schools.a.code);
  tokens.otto = await signIn(email("otto"), schools.a.code);
  tokens.ottoParent = await signIn(email("otto"), schools.a.code, "parent");
  tokens.ada = await signIn("C-1", schools.a.code);
  tokens.bo = await signIn("C-2", schools.a.code);
  tokens.gia = await otp(schools.a.code, gPhone);
});

after(async () => {
  if (api && seeded) {
    const { db } = api;
    for (const { id: schoolId } of Object.values(schools)) {
      const where = { schoolId };
      for (const table of ["doubt", "inAppNotification", "message", "conversation", "ptmBooking", "ptmSlot", "calendarEvent"])
        await db[table].deleteMany({ where });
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

const event = (overrides) => ({
  title: "Science fair",
  description: "",
  category: "school-event",
  year: ids.year,
  startDate: "2026-12-15",
  endDate: "2026-12-15",
  startTime: "",
  endTime: "",
  allDay: true,
  location: "Hall",
  meetingUrl: "",
  audience: ["teacher", "student", "parent"],
  sections: [],
  status: "Published",
  cancelReason: "",
  ...overrides,
});
const titles = (doc) => doc.events.map((e) => e.title).sort();

test("calendar: events reach their audience; proposals wait for the School Admin", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const made = await change(schools.a.admin, [
    { table: "events", record: event({ id: "fair-" + suffix }) },
    { table: "events", record: event({ id: "draft-" + suffix, title: "Planning draft", status: "Draft" }) },
  ]);
  assert.equal(made.status, 200, JSON.stringify(made.json));
  assert.deepEqual(titles(await comm(tokens.ada)), ["Science fair"]);
  assert.deepEqual(titles(await comm(tokens.gia)), ["Science fair"]);
  assert.deepEqual(titles(await comm(tokens.tia)), ["Science fair"], "drafts stay with the School Admin");
  assert.deepEqual((await comm(schools.b.admin)).events, [], "another school sees nothing");
  const byParent = await change(tokens.gia, [{ table: "events", record: event({ id: "p-" + suffix }) }]);
  assert.equal(byParent.status, 403);

  const proposal = event({ id: "trip-" + suffix, title: "Class trip", category: "class-activity", sections: [ids.x], status: "Proposed" });
  const proposed = await change(tokens.tia, [{ table: "events", record: proposal }]);
  assert.equal(proposed.status, 200, JSON.stringify(proposed.json));
  assert.ok(!titles(await comm(tokens.gia)).includes("Class trip"), "not published yet");
  const admin = await comm(schools.a.admin);
  assert.ok(admin.notifications.some((n) => n.kind === "approval"), "the School Admin is asked to approve");
  const approved = await change(schools.a.admin, [
    { table: "events", record: { ...admin.events.find((e) => e.title === "Class trip"), status: "Published" } },
  ]);
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  const gia = await comm(tokens.gia);
  assert.ok(titles(gia).includes("Class trip"));
  assert.ok(gia.notifications.some((n) => n.kind === "event"), "the parent is told in the app");
  const notice = gia.notifications.find((n) => n.kind === "event");
  const read = await change(tokens.gia, [{ table: "notifications", record: { ...notice, readAt: new Date().toISOString() } }]);
  assert.equal(read.status, 200);
  assert.ok(read.json.notifications.find((n) => n.id === notice.id).readAt);
});

test("PTM booking: one parent per slot; private notes stay with the teacher", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const ptm = event({
    id: "ptm-" + suffix,
    title: "Parent–teacher meetings",
    category: "ptm",
    startDate: "2026-12-20",
    endDate: "2026-12-20",
    startTime: "10:00",
    endTime: "11:00",
    allDay: false,
    audience: ["teacher", "parent"],
    ptm: { teachers: [ids.t], duration: 15 },
  });
  const made = await change(schools.a.admin, [{ table: "events", record: ptm }]);
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const gia = await comm(tokens.gia);
  assert.equal(gia.ptmSlots.length, 4);
  const slot = gia.ptmSlots[0];
  const booking = { id: "b-" + suffix, eventId: ptm.id, slotId: slot.id, teacherId: ids.t, parentId: ids.gia, studentId: ids.s1, status: "Confirmed", createdAt: "", updatedAt: "", notes: "" };
  const booked = await change(tokens.gia, [{ table: "ptmBookings", record: booking }]);
  assert.equal(booked.status, 200, JSON.stringify(booked.json));
  const clash = await change(tokens.ottoParent, [
    { table: "ptmBookings", record: { ...booking, id: "b2-" + suffix, parentId: ids.o, studentId: ids.s2 } },
  ]);
  assert.equal(clash.status, 400, "the slot is taken");
  const seenByOtto = (await comm(tokens.ottoParent)).ptmBookings;
  assert.deepEqual(seenByOtto.map((b) => [b.slotId, b.parentId, b.studentId]), [[slot.id, "", ""]], "taken, without who");

  const tia = await comm(tokens.tia);
  const mine = tia.ptmBookings.find((b) => b.id === booking.id);
  const noted = await change(tokens.tia, [{ table: "ptmBookings", record: { ...mine, notes: "Discuss fractions" } }]);
  assert.equal(noted.status, 200, JSON.stringify(noted.json));
  assert.equal((await comm(tokens.tia)).ptmBookings[0].notes, "Discuss fractions");
  assert.equal((await comm(tokens.gia)).ptmBookings[0].notes, "", "notes are the teacher's");
  assert.equal((await comm(schools.a.admin)).ptmBookings[0].notes, "");
});

test("messaging: private to the parent and teacher; the School Admin sees figures only", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const conversation = { id: "c-" + suffix, studentId: ids.s1, parentId: ids.gia, teacherId: ids.t, topic: "Homework", title: "Fractions homework", status: "Open" };
  const first = { id: "m1-" + suffix, conversationId: conversation.id, messageBody: "Could you explain question 4?" };
  const started = await change(tokens.gia, [
    { table: "conversations", record: conversation },
    { table: "messages", record: first },
  ]);
  assert.equal(started.status, 200, JSON.stringify(started.json));
  const tia = await comm(tokens.tia);
  assert.equal(tia.conversations[0].title, "Fractions homework");
  assert.equal(tia.messages[0].messageBody, "Could you explain question 4?");
  assert.ok(tia.notifications.some((n) => n.kind === "message"));
  const reply = await change(tokens.tia, [
    { table: "messages", record: { id: "m2-" + suffix, conversationId: conversation.id, messageBody: "Of course, see page 42." } },
  ]);
  assert.equal(reply.status, 200, JSON.stringify(reply.json));
  assert.equal((await comm(tokens.gia)).messages.length, 2);
  assert.deepEqual((await comm(tokens.otto)).conversations, [], "another teacher of the class doesn't see it");
  assert.deepEqual((await comm(tokens.ada)).conversations, [], "students see none");
  const admin = await comm(schools.a.admin);
  assert.equal(admin.conversations[0].title, "");
  assert.ok(admin.messages.every((m) => m.messageBody === ""));
  const asStudent = await change(tokens.ada, [{ table: "conversations", record: { ...conversation, id: "c2-" + suffix } }]);
  assert.equal(asStudent.status, 400, "students can't message");
  assert.equal(asStudent.json.message, "Only parents and teachers take part in these conversations.");
  const trail = await api.db.auditEvent.findMany({ where: { schoolId: schools.a.id, action: { startsWith: "data.Message" } } });
  assert.ok(trail.length >= 2);
  assert.ok(!JSON.stringify(trail).includes("question 4"), "the audit trail never holds message text");
});

test("doubts: anonymous to everyone; votes and answers follow the LMS rules", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const id = randomUUID();
  const posted = await doubtChange(tokens.ada, { id, section: ids.x, subject: ids.maths, text: "Why is a negative times a negative positive?" });
  assert.equal(posted.status, 200, JSON.stringify(posted.json));
  assert.equal(posted.json[0].author, ids.s1, "the author sees it's theirs");
  const bo = await doubts(tokens.bo);
  assert.equal(bo[0].author, "", "classmates don't see who asked");
  const own = await doubtChange(tokens.ada, { ...posted.json[0], votes: [ids.s1] });
  assert.equal(own.status, 400);
  assert.equal(own.json.message, "You can't upvote your own doubt.");
  const voted = await doubtChange(tokens.bo, { ...bo[0], votes: [ids.s2] });
  assert.equal(voted.status, 200, JSON.stringify(voted.json));
  const tia = await doubts(tokens.tia);
  assert.equal(tia[0].author, "");
  assert.deepEqual(tia[0].votes, ["anonymous-0"], "voters stay anonymous");
  const answered = await doubtChange(tokens.tia, { ...tia[0], reply: "Think of it as reversing direction twice.", status: "Answered" });
  assert.equal(answered.status, 200, JSON.stringify(answered.json));
  const byStudent = await doubtChange(tokens.bo, { ...bo[0], reply: "Me", status: "Answered" });
  assert.equal(byStudent.status, 403);
  const audit = await api.db.auditEvent.findMany({ where: { schoolId: schools.a.id, action: "doubts.changed" } });
  assert.ok(audit.some((row) => row.userId === null), "posts and votes are audited without the student");
  assert.deepEqual(await doubts(schools.b.admin), []);
});

test("deletion erases conversation text and meeting notes; module switches hide records", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const asked = await post("/school/privacy/changes", tokens.gia, {
    changes: [{ table: "requests", record: { id: randomUUID(), student: ids.s1, kind: "Deletion", status: "Pending" } }],
  });
  assert.equal(asked.status, 200, JSON.stringify(asked.json));
  const done = await post("/school/privacy/changes", schools.a.admin, {
    changes: [{ table: "requests", record: { ...asked.json.requests[0], status: "Completed" } }],
  });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  const conversation = await api.db.conversation.findFirstOrThrow({ where: { studentMembershipId: ids.s1 } });
  assert.equal(conversation.title, "Removed after a deletion request.");
  const messages = await api.db.message.findMany({ where: { conversationId: conversation.id } });
  assert.ok(messages.every((m) => m.body === "[Erased]"));
  assert.equal((await api.db.ptmBooking.findFirstOrThrow({ where: { studentMembershipId: ids.s1 } })).notes, "");

  const off = await call("/platform/schools/" + schools.a.id, {
    method: "PATCH",
    token: owner,
    body: { modules: ["attendance", "assignments", "calendar"] },
  });
  assert.equal(off.status, 200, JSON.stringify(off.json));
  const admin = await signIn(email("admin-a"), schools.a.code);
  const view = await comm(admin);
  assert.deepEqual(view.conversations, []);
  assert.ok(view.events.length > 0);
  assert.equal((await call("/school/doubts", { token: admin })).status, 403);
});
