import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { codeIn, startApi } from "./helpers.mjs";

// Phase 3d+: course content, question bank, online tests, exams and
// results on the server, following the LMS learning and results models
// (their copies are checked in attendance-leave.test). Onboards two
// throwaway client schools (time zone Asia/Kolkata, the default).
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");

let api;
let owner;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const password = "Learn2026pw";
const email = (who) => who + "-" + suffix + "@example.test";
const gPhone = "+9195" + String(randomInt(10_000_000, 99_999_999));
const schools = {};
const ids = {};
const tokens = {};

const call = (path, options) => api.call(path, options);
const post = (path, token, body) => call(path, { method: "POST", token, body });
const login = (body) => post("/auth/login", undefined, body);
const learning = async (token) => (await call("/school/learning", { token })).json;
const change = (token, changes) => post("/school/learning/changes", token, { changes });
/** The school's local "YYYY-MM-DDTHH:mm", `delta` minutes from now. */
const local = (delta) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(Date.now() + delta * 60_000))
      .map((part) => [part.type, part.value]),
  );
  return parts.year + "-" + parts.month + "-" + parts.day + "T" + parts.hour + ":" + parts.minute;
};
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
    name: "Learn " + label + " " + suffix,
    code,
    subdomain: "learn-" + key + "-" + suffix,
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
  await onboard("a", "RA");
  await onboard("b", "RB");
  const built = await post("/school/academics/changes", schools.a.admin, {
    changes: [
      { table: "years", record: { id: "y", name: "2026-27", start: "2026-06-01", end: "2027-03-31", status: "Active" } },
      { table: "subjects", record: { id: "m", name: "Maths", code: "MA" } },
      { table: "subjects", record: { id: "e", name: "English", code: "EN" } },
      { table: "teachers", record: { id: "t", name: "Tia Teach", email: email("tia"), availability: "", status: "Active" } },
      { table: "teachers", record: { id: "o", name: "Otto Other", email: email("otto"), availability: "", status: "Active" } },
      { table: "sections", record: { id: "x", grade: "Grade 7", name: "A", year: "y", capacity: "30", coordinator: "t", status: "Active" } },
      { table: "sections", record: { id: "z", grade: "Grade 7", name: "B", year: "y", capacity: "30", coordinator: "o", status: "Active" } },
      { table: "students", record: { id: "s1", name: "Ada One", code: "L-1" } },
      { table: "students", record: { id: "s2", name: "Bo Two", code: "L-2" } },
      { table: "students", record: { id: "s3", name: "Cy Three", code: "L-3" } },
      { table: "enrollments", record: { id: "e1", student: "s1", section: "x", status: "Enrolled" } },
      { table: "enrollments", record: { id: "e2", student: "s2", section: "x", status: "Enrolled" } },
      { table: "enrollments", record: { id: "e3", student: "s3", section: "z", status: "Enrolled" } },
      { table: "allocations", record: { id: "am", teacher: "t", subject: "m", section: "x" } },
      { table: "allocations", record: { id: "ae", teacher: "o", subject: "e", section: "x" } },
      { table: "allocations", record: { id: "az", teacher: "o", subject: "m", section: "z" } },
      { table: "guardians", record: { id: "g", name: "Gia Guard", email: email("gia"), phone: gPhone } },
      // Otto teaches English in Grade 7 A and is also Bo's parent.
      { table: "guardians", record: { id: "h", name: "Otto Other", email: email("otto"), phone: "" } },
      { table: "links", record: { id: "l1", guardian: "g", student: "s1", relationship: "Parent", primary: "Yes" } },
      { table: "links", record: { id: "l2", guardian: "h", student: "s2", relationship: "Parent", primary: "Yes" } },
    ],
  });
  assert.equal(built.status, 200, JSON.stringify(built.json));
  const doc = built.json;
  const by = (table, field, value) => doc[table].find((row) => row[field] === value).id;
  const x = doc.sections.find((s) => s.name === "A").id;
  const t = by("teachers", "email", email("tia"));
  const o = by("teachers", "email", email("otto"));
  Object.assign(ids, {
    year: doc.years[0].id,
    maths: by("subjects", "code", "MA"),
    english: by("subjects", "code", "EN"),
    x,
    t,
    o,
    s1: by("students", "code", "L-1"),
    s2: by("students", "code", "L-2"),
    s3: by("students", "code", "L-3"),
    am: doc.allocations.find((a) => a.teacher === t).id,
  });
  for (const who of ["tia", "otto"]) await setPassword({ email: email(who) });
  for (const number of ["L-1", "L-2", "L-3"])
    await setPassword({ schoolMemberships: { some: { schoolId: schools.a.id, studentNumber: number } } });
  tokens.tia = await signIn(email("tia"), schools.a.code);
  tokens.otto = await signIn(email("otto"), schools.a.code);
  tokens.ottoParent = await signIn(email("otto"), schools.a.code, "parent");
  tokens.ada = await signIn("L-1", schools.a.code);
  tokens.bo = await signIn("L-2", schools.a.code);
  tokens.cy = await signIn("L-3", schools.a.code);
  tokens.gia = await otp(schools.a.code, gPhone);
});

after(async () => {
  if (api && seeded) {
    const { db } = api;
    for (const { id: schoolId } of Object.values(schools)) {
      const where = { schoolId };
      for (const table of ["examMark", "exam", "testAttempt", "onlineTest", "question", "material", "topic", "chapter"])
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

const key = { chapter: randomUUID(), topic: randomUUID(), q1: randomUUID(), q2: randomUUID(), q3: randomUUID() };
const question = (id, text, answer) => ({
  table: "questions",
  record: { id, subject: ids.maths, topic: key.topic, text, options: ["1", "2", "3", "4"], answer, difficulty: "Easy" },
});

test("course content and the question bank belong to the subject's teachers", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  // courses.manage: built-in Teacher and School Admin roles only.
  const granted = await api.db.rolePermission.findMany({
    where: { schoolId: schools.a.id, permission: { code: "courses.manage" } },
    select: { role: { select: { code: true } } },
  });
  assert.deepEqual(granted.map((row) => row.role.code).sort(), ["school-admin", "teacher"]);
  const notTaught = await change(tokens.tia, [
    { table: "chapters", record: { id: randomUUID(), subject: ids.english, title: "Grammar", order: 1 } },
  ]);
  assert.equal(notTaught.status, 400);
  assert.equal(notTaught.json.message, "Choose one of the subjects you teach.");
  const student = await change(tokens.ada, [
    { table: "chapters", record: { id: randomUUID(), subject: ids.maths, title: "Mine", order: 1 } },
  ]);
  assert.equal(student.status, 403);

  // Records made together refer to each other by the browser's IDs.
  const made = await change(tokens.tia, [
    { table: "chapters", record: { id: key.chapter, subject: ids.maths, title: "Integers", order: 1 } },
    { table: "topics", record: { id: key.topic, chapter: key.chapter, title: "Negative numbers" } },
    { table: "materials", record: { id: randomUUID(), topic: key.topic, kind: "Notes", title: "Rules", body: "Same signs give a positive.", url: "" } },
    question(key.q1, "2 − 1 = ?", 0),
    question(key.q2, "1 + 1 = ?", 1),
    question(key.q3, "1 + 2 = ?", 2),
  ]);
  assert.equal(made.status, 200, JSON.stringify(made.json));
  assert.equal(made.json.questions.length, 3);
  assert.equal(made.json.questions.find((q) => q.id === key.q1).answer, 0, "the teacher sees the key");
  const duplicate = await change(tokens.tia, [
    { table: "chapters", record: { id: randomUUID(), subject: ids.maths, title: "integers", order: 2 } },
  ]);
  assert.equal(duplicate.status, 400);
  assert.equal(duplicate.json.message, "This subject already has a chapter with that title.");
  const removeTopic = await change(tokens.tia, [{ table: "topics", remove: key.topic }]);
  assert.equal(removeTopic.status, 400);
  assert.equal(removeTopic.json.message, "Remove the topic's materials and questions first.");
});

test("online tests: students never get answer keys before every test using them closes", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  key.open = randomUUID();
  key.later = randomUUID();
  const made = await change(tokens.tia, [
    {
      table: "tests",
      record: { id: key.open, allocation: ids.am, title: "Quick check", questions: [key.q1, key.q2], duration: 30, opens: local(-60), closes: local(120), published: true },
    },
    {
      table: "tests",
      record: { id: key.later, allocation: ids.am, title: "Next week", questions: [key.q3], duration: 30, opens: local(60 * 24), closes: local(60 * 25), published: true },
    },
  ]);
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const ada = await learning(tokens.ada);
  assert.deepEqual(ada.tests.map((x) => x.title).sort(), ["Next week", "Quick check"]);
  assert.deepEqual(
    ada.questions.map((q) => [q.id, q.answer]).sort(),
    [[key.q1, -1], [key.q2, -1]].sort(),
    "open-test questions without keys; the upcoming test's question not at all",
  );
  const gia = await learning(tokens.gia);
  assert.ok(gia.questions.every((q) => q.answer === -1));
  assert.deepEqual((await learning(tokens.cy)).tests, [], "another section sees nothing");
  const otto = await learning(tokens.otto);
  assert.equal(otto.questions.find((q) => q.id === key.q1).answer, 0, "a teacher of the class sees keys");
});

test("attempts: server-timed, one per student, answers saved until time is up", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const attempt = (extra) => ({ table: "attempts", record: { test: key.open, student: ids.s1, answers: {}, started: "", submitted: "", ...extra } });
  const start = await change(tokens.ada, [attempt({ started: "2020-01-01T00:00:00.000Z" })]);
  assert.equal(start.status, 200, JSON.stringify(start.json));
  const mine = start.json.attempts.find((a) => a.test === key.open && a.student === ids.s1);
  assert.ok(Date.now() - new Date(mine.started).getTime() < 60_000, "the server's start time, not the browser's");
  const again = await change(tokens.ada, [attempt()]);
  assert.equal(again.status, 200);
  assert.equal(await api.db.testAttempt.count({ where: { testId: key.open } }), 1, "no duplicate attempt");

  const answered = await change(tokens.ada, [attempt({ answers: { [key.q1]: 0, [key.q2]: 3 } })]);
  assert.equal(answered.status, 200, JSON.stringify(answered.json));
  const stray = await change(tokens.ada, [attempt({ answers: { [key.q1]: 0, [key.q2]: 3, [key.q3]: 1 } })]);
  assert.equal(stray.status, 400);
  assert.equal(stray.json.message, "This question is not part of the test.");
  const upcoming = await change(tokens.ada, [{ table: "attempts", record: { test: key.later, student: ids.s1, answers: {}, started: "", submitted: "" } }]);
  assert.equal(upcoming.status, 400);
  assert.equal(upcoming.json.message, "This test is not open.");

  // Bo's time runs out on the server: later answers are refused.
  const bo = await change(tokens.bo, [{ table: "attempts", record: { test: key.open, student: ids.s1, answers: {}, started: "", submitted: "" } }]);
  assert.equal(bo.status, 200);
  assert.ok(bo.json.attempts.every((a) => a.student === ids.s2), "a student only ever acts as themselves");
  await api.db.testAttempt.updateMany({
    where: { testId: key.open, studentMembershipId: ids.s2 },
    data: { startedAt: new Date(Date.now() - 31 * 60_000) },
  });
  const late = await change(tokens.bo, [{ table: "attempts", record: { test: key.open, student: ids.s2, answers: { [key.q1]: 0 }, started: "", submitted: "" } }]);
  assert.equal(late.status, 400);
  assert.equal(late.json.message, "Time is up for this test.");

  const submitted = await change(tokens.ada, [attempt({ answers: { [key.q1]: 0, [key.q2]: 3 }, submitted: "x" })]);
  assert.equal(submitted.status, 200);
  const after = await change(tokens.ada, [attempt({ answers: { [key.q1]: 0, [key.q2]: 1 }, submitted: "x" })]);
  assert.equal(after.status, 400, "no changes after submitting");
  assert.equal((await learning(tokens.ada)).questions.find((q) => q.id === key.q1).answer, -1, "still hidden while open");
  const asParent = await change(tokens.ottoParent, [attempt()]);
  assert.equal(asParent.status, 403, "parents can't take tests");

  // The teacher closes the test now: keys and scores are released.
  const open = (await learning(tokens.tia)).tests.find((x) => x.id === key.open);
  const closed = await change(tokens.tia, [{ table: "tests", record: { ...open, closes: local(0) } }]);
  assert.equal(closed.status, 200, JSON.stringify(closed.json));
  const released = await learning(tokens.ada);
  assert.equal(released.questions.find((q) => q.id === key.q1).answer, 0);
  const row = await api.db.testAttempt.findFirstOrThrow({ where: { testId: key.open, studentMembershipId: ids.s1 } });
  assert.deepEqual(row.answers, { [key.q1]: 0, [key.q2]: 3 });
  assert.ok(row.submittedAt);
  const locked = await change(tokens.tia, [{ table: "tests", record: { ...open, questions: [key.q1], closes: local(500) } }]);
  assert.equal(locked.status, 400);
  assert.equal(locked.json.message, "Students have started this test, so its class and questions are locked and it must stay published.");
});

test("exams: the School Admin sets them, teachers enter their marks, results stay hidden until published", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  key.exam = randomUUID();
  const exam = { id: key.exam, year: ids.year, name: "Mid-term", date: "2026-11-20", maximum: 100, published: false };
  const byTeacher = await change(tokens.tia, [{ table: "exams", record: exam }]);
  assert.equal(byTeacher.status, 400);
  assert.equal(byTeacher.json.message, "Only the school administrator can set up exams.");
  const set = await change(schools.a.admin, [{ table: "exams", record: exam }]);
  assert.equal(set.status, 200, JSON.stringify(set.json));

  const mark = (student, marks) => ({ table: "marks", record: { exam: key.exam, student, subject: ids.maths, marks } });
  const partial = await change(tokens.tia, [mark(ids.s1, 80)]);
  assert.equal(partial.status, 400);
  assert.equal(partial.json.message, "Enter marks or AB for every student.");
  const over = await change(tokens.tia, [mark(ids.s1, 120), mark(ids.s2, null)]);
  assert.equal(over.status, 400);
  assert.equal(over.json.message, "Marks must be between 0 and 100.");
  const notMine = await change(tokens.otto, [mark(ids.s1, 50), mark(ids.s2, 50)]);
  assert.equal(notMine.status, 400, "Otto doesn't teach Maths in Grade 7 A");
  const asParent = await change(tokens.ottoParent, [mark(ids.s1, 50), mark(ids.s2, 50)]);
  assert.equal(asParent.status, 403);
  const saved = await change(tokens.tia, [mark(ids.s1, 80), mark(ids.s2, null)]);
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(await api.db.examMark.count({ where: { examId: key.exam } }), 2);

  assert.deepEqual((await learning(tokens.ada)).marks, [], "unpublished: hidden from the student");
  assert.deepEqual((await learning(tokens.gia)).marks, [], "and from the parent");
  assert.deepEqual((await learning(tokens.otto)).marks, [], "and from another subject's teacher");
  assert.equal((await learning(tokens.tia)).marks.length, 2, "the subject teacher sees their sheet");

  // Otto enters English for Grade 7 A; Tia, its class teacher, reads every
  // subject's marks before publication but can't change them.
  const englishMark = (student, marks) => ({ table: "marks", record: { exam: key.exam, student, subject: ids.english, marks } });
  const english = await change(tokens.otto, [englishMark(ids.s1, 70), englishMark(ids.s2, 60)]);
  assert.equal(english.status, 200, JSON.stringify(english.json));
  assert.equal((await learning(tokens.tia)).marks.length, 4, "the class teacher reads all subjects");
  assert.ok((await learning(tokens.otto)).marks.every((m) => m.subject === ids.english), "Otto still sees only English");
  const readOnly = await change(tokens.tia, [englishMark(ids.s1, 99), englishMark(ids.s2, 99)]);
  assert.equal(readOnly.status, 400);
  assert.equal(readOnly.json.message, "Choose one of your teaching allocations.");

  const published = await change(schools.a.admin, [{ table: "exams", record: { ...exam, published: true } }]);
  assert.equal(published.status, 200);
  const sorted = (rows) => rows.map((m) => [m.student, m.marks]).sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  assert.deepEqual(sorted((await learning(tokens.ada)).marks), [[ids.s1, 70], [ids.s1, 80]]);
  assert.deepEqual(sorted((await learning(tokens.gia)).marks), [[ids.s1, 70], [ids.s1, 80]]);
  assert.deepEqual(sorted((await learning(tokens.ottoParent)).marks), [[ids.s2, 60], [ids.s2, null]]);
  const lockedMarks = await change(tokens.tia, [mark(ids.s1, 90), mark(ids.s2, 10)]);
  assert.equal(lockedMarks.status, 400);
  assert.equal(lockedMarks.json.message, "Results are published, so marks are locked.");
  assert.ok(await api.db.auditEvent.findFirst({ where: { schoolId: schools.a.id, action: "learning.changed" } }));
  assert.ok(await api.db.auditEvent.findFirst({ where: { schoolId: schools.a.id, action: "data.ExamMark.insert" } }));
});

test("tenant isolation and module switches", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const b = await learning(schools.b.admin);
  assert.deepEqual(Object.values(b).flat(), []);
  const all = await learning(schools.a.admin);
  const hijack = await change(schools.b.admin, [{ table: "exams", record: { ...all.exams[0], name: "Taken" } }]);
  assert.equal(hijack.status, 400, "another school's exam isn't found there");
  assert.equal((await api.db.exam.findUnique({ where: { id: key.exam } })).name, "Mid-term");
  const off = await call("/platform/schools/" + schools.a.id, {
    method: "PATCH",
    token: owner,
    body: { modules: ["attendance", "assignments", "courses", "results"] },
  });
  assert.equal(off.status, 200, JSON.stringify(off.json));
  const admin = await signIn(email("admin-a"), schools.a.code);
  const view = await learning(admin);
  assert.deepEqual([view.tests, view.questions, view.attempts], [[], [], []]);
  assert.ok(view.exams.length && view.chapters.length);
  const refused = await change(admin, [{ table: "questions", remove: key.q3 }]);
  assert.equal(refused.status, 403);
});

test("deletion keeps anonymised attempts and marks (retention)", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const asked = await post("/school/privacy/changes", tokens.gia, {
    changes: [{ table: "requests", record: { id: randomUUID(), student: ids.s1, kind: "Deletion", status: "Pending" } }],
  });
  assert.equal(asked.status, 200, JSON.stringify(asked.json));
  const admin = await signIn(email("admin-a"), schools.a.code);
  const done = await post("/school/privacy/changes", admin, {
    changes: [{ table: "requests", record: { ...asked.json.requests[0], status: "Completed" } }],
  });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(await api.db.testAttempt.count({ where: { studentMembershipId: ids.s1 } }), 1);
  assert.equal((await api.db.examMark.findFirstOrThrow({ where: { studentMembershipId: ids.s1 } })).marks, 80);
});
