import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { codeIn, startApi } from "./helpers.mjs";

// Phase 4B.2: the daily diary on the server (modules/diary), following the
// shared rules in care/diary-model.ts and the decisions in
// docs/phase-4b/daily-diary.md. Onboards throwaway client schools whose
// records start with verify-diary-.
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");

let api;
let owner;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const password = "Diary2026pw";
const email = (who) => "verify-diary-" + who + "-" + suffix + "@example.test";
const phone = () => "+9197" + String(randomInt(10_000_000, 99_999_999));
const phones = { g1: phone(), g2: phone() };
const schools = {};
const ids = {};
const tokens = {};

const call = (path, options) => api.call(path, options);
const post = (path, token, body) => call(path, { method: "POST", token, body });
const put = (token, body) =>
  call("/school/diary", { method: "PUT", token, body });
const view = (token, date) =>
  call("/school/diary" + (date ? "?date=" + date : ""), { token });
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
}).format(new Date());
const daysAgo = (n) => {
  const value = new Date(today + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() - n);
  return value.toISOString().slice(0, 10);
};
const entry = (student, date, extra = {}) => ({
  student,
  date,
  meals: { breakfast: "All", lunch: "Some", snack: "Most" },
  napStart: "12:00",
  napEnd: "12:45",
  mood: "happy",
  potty: 2,
  diaper: 0,
  activities: ["Painting"],
  note: "",
  ...extra,
});
const secretNote = "Ate all her lunch, secret-" + suffix;
const diaryNotes = (diary) =>
  api.db.inAppNotification.findMany({
    where: { kind: "diary", contextId: diary },
    orderBy: { id: "asc" },
  });

async function onboard(key, body) {
  const code = ("VD" + key + suffix).toUpperCase().slice(0, 8);
  const adminEmail = email("admin-" + key);
  const made = await post("/platform/schools", owner, {
    name: "Verify diary " + key + " " + suffix,
    code,
    subdomain: "verify-diary-" + key + "-" + suffix,
    status: "ACTIVE",
    adminName: "Admin " + key,
    adminEmail,
    ...body,
  });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  await api.db.user.update({
    where: { email: adminEmail },
    data: { passwordHash: await hashPassword(password) },
  });
  const signed = await post("/auth/login", undefined, {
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

async function staff(who) {
  await api.db.user.update({
    where: { email: email(who) },
    data: { passwordHash: await hashPassword(password) },
  });
  const signed = await post("/auth/login", undefined, {
    schoolCode: schools.a.code,
    identifier: email(who),
    password,
  });
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  return signed.json.accessToken;
}

async function guardian(number) {
  await post("/auth/otp/request", undefined, {
    schoolCode: schools.a.code,
    phone: number,
  });
  const sms = api.outbox.findLast(
    (m) => m.channel === "sms" && m.to === number,
  );
  const signed = await post("/auth/otp/verify", undefined, {
    schoolCode: schools.a.code,
    phone: number,
    code: codeIn(sms.text),
  });
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  return signed.json.accessToken;
}

before(async () => {
  api = await startApi();
  const signed = await post("/auth/login", undefined, {
    identifier: "platform.owner@example.test",
    password: "Demo@1234",
  });
  seeded = signed.status === 200;
  if (!seeded) return;
  owner = signed.json.accessToken;
  await onboard("a", { productType: "preschool" });
  await onboard("b", { productType: "preschool" });
  await onboard("c", {}); // a School LMS: no daily diary
  const teacher = (id, name) => ({
    table: "teachers",
    record: { id, name, email: email(id), availability: "", status: "Active" },
  });
  const built = await post("/school/academics/changes", schools.a.admin, {
    changes: [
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
      {
        table: "subjects",
        record: { id: "m", name: "Circle time", code: "CT" },
      },
      teacher("t1", "Tara One"),
      teacher("t2", "Theo Two"),
      {
        table: "sections",
        record: {
          id: "x",
          grade: "UKG",
          name: "Sunflower",
          year: "y",
          capacity: "20",
          coordinator: "t1",
          status: "Active",
        },
      },
      {
        table: "sections",
        record: {
          id: "z",
          grade: "LKG",
          name: "Daisy",
          year: "y",
          capacity: "20",
          coordinator: "t2",
          status: "Active",
        },
      },
      {
        table: "allocations",
        record: { id: "a1", teacher: "t1", subject: "m", section: "x" },
      },
      {
        table: "allocations",
        record: { id: "a2", teacher: "t2", subject: "m", section: "z" },
      },
      {
        table: "students",
        record: { id: "s1", name: "Asha Verify", code: "VD-1" },
      },
      {
        table: "students",
        record: { id: "s2", name: "Ben Verify", code: "VD-2" },
      },
      {
        table: "students",
        record: { id: "s3", name: "Cleo Verify", code: "VD-3" },
      },
      {
        table: "enrollments",
        record: { id: "e1", student: "s1", section: "x", status: "Enrolled" },
      },
      {
        table: "enrollments",
        record: { id: "e2", student: "s2", section: "x", status: "Enrolled" },
      },
      {
        table: "enrollments",
        record: { id: "e3", student: "s3", section: "z", status: "Enrolled" },
      },
      {
        table: "guardians",
        record: {
          id: "g1",
          name: "Gita First",
          email: email("g1"),
          phone: phones.g1,
        },
      },
      {
        table: "guardians",
        record: {
          id: "g2",
          name: "Gopal Second",
          email: email("g2"),
          phone: phones.g2,
        },
      },
      {
        table: "links",
        record: {
          id: "l1",
          guardian: "g1",
          student: "s1",
          relationship: "Mother",
          primary: "Yes",
        },
      },
      {
        table: "links",
        record: {
          id: "l2",
          guardian: "g2",
          student: "s1",
          relationship: "Father",
          primary: "No",
        },
      },
    ],
  });
  assert.equal(built.status, 200, JSON.stringify(built.json));
  const doc = built.json;
  const by = (table, field, value) =>
    doc[table].find((row) => row[field] === value).id;
  Object.assign(ids, {
    s1: by("students", "code", "VD-1"),
    s2: by("students", "code", "VD-2"),
    s3: by("students", "code", "VD-3"),
    x: by("sections", "name", "Sunflower"),
    z: by("sections", "name", "Daisy"),
    t1: by("teachers", "email", email("t1")),
    g1: by("guardians", "email", email("g1")),
    g2: by("guardians", "email", email("g2")),
  });
  ids.e1 = doc.enrollments.find((row) => row.student === ids.s1).id;
  tokens.t1 = await staff("t1");
  tokens.t2 = await staff("t2");
  tokens.g1 = await guardian(phones.g1);
  tokens.g2 = await guardian(phones.g2);
});

after(async () => {
  if (api && seeded) {
    const { db } = api;
    for (const { id: schoolId } of Object.values(schools)) {
      const where = { schoolId };
      const members = await db.schoolMembership.findMany({
        where,
        select: { userId: true },
      });
      await db.$transaction([
        db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
        db.diaryReceipt.deleteMany({ where }),
        db.diaryEntry.deleteMany({ where }),
        db.attendanceMark.deleteMany({ where }),
        db.inAppNotification.deleteMany({ where }),
        db.consentRecord.deleteMany({ where }),
        db.dataRequest.deleteMany({ where }),
        db.parentStudentRelationship.deleteMany({ where }),
        db.teacherAssignment.deleteMany({ where }),
        db.enrollment.deleteMany({ where }),
        db.section.deleteMany({ where }),
        db.subject.deleteMany({ where }),
        db.class.deleteMany({ where }),
        db.academicYear.deleteMany({ where }),
        db.membershipRole.deleteMany({ where }),
        db.schoolMembership.deleteMany({ where }),
        db.rolePermission.deleteMany({ where }),
        db.role.deleteMany({ where }),
        db.school.delete({ where: { id: schoolId } }),
      ]);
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

test("teachers write for their own classes within 7 days; the office back to the year's start", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const refuse = async (token, body, status, message) => {
    const res = await put(token, body);
    assert.equal(res.status, status, JSON.stringify(res.json));
    if (message) assert.match(res.json.message, message);
  };
  await refuse(tokens.t1, entry(ids.s3, today), 404); // another class
  await refuse(tokens.t1, entry(ids.s1, daysAgo(-1)), 400, /future/);
  await refuse(tokens.t1, entry(ids.s1, daysAgo(8)), 400, /last 7 days/);
  await refuse(tokens.t1, entry(ids.s1, "2026-05-31"), 400, /last 7 days/);
  await refuse(
    schools.a.admin,
    entry(ids.s1, "2026-05-31"),
    400,
    /academic year/,
  );
  await refuse(
    tokens.t1,
    entry(ids.s1, today, { napEnd: "11:00" }),
    400,
    /Nap must end/,
  );
  await refuse(
    tokens.t1,
    entry(ids.s1, today, { mood: "grumpy" }),
    400,
    /mood/,
  );
  await refuse(
    tokens.t1,
    { ...entry(ids.s1, today), send: true },
    400,
    /short note/,
  );
  await refuse(tokens.g1, entry(ids.s1, today), 403); // parents don't write
  const old = await put(schools.a.admin, entry(ids.s1, daysAgo(8)));
  assert.equal(old.status, 200, JSON.stringify(old.json));
  assert.equal(old.json.outcome, "draft");
  const week = await put(tokens.t1, entry(ids.s1, daysAgo(7)));
  assert.equal(week.status, 200, "7 days back is allowed");
  // Drafts can be deleted; the office's draft shows as the school office.
  const office = (await view(schools.a.admin, daysAgo(8))).json.diaries[0];
  assert.equal(office.author, "School office");
  assert.equal(
    (
      await call("/school/diary/" + office.id, {
        method: "DELETE",
        token: schools.a.admin,
      })
    ).status,
    200,
  );
});

test("send, retry, resend: each guardian reads and replies once; notifications never duplicate", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const draft = await put(
    tokens.t1,
    entry(ids.s1, today, { note: secretNote }),
  );
  assert.equal(draft.json.outcome, "draft");
  const id = draft.json.id;
  assert.equal(
    (await view(tokens.g1)).json.diaries.some((d) => d.id === id),
    false,
    "drafts are hidden from parents",
  );
  assert.equal((await diaryNotes(id)).length, 0);

  const sent = await put(tokens.t1, {
    ...entry(ids.s1, today, { note: secretNote }),
    send: true,
  });
  assert.equal(sent.json.outcome, "published", JSON.stringify(sent.json));
  let notes = await diaryNotes(id);
  assert.deepEqual(
    notes.map((n) => n.recipientMembershipId).sort(),
    [ids.g1, ids.g2].sort(),
  );
  assert.ok(
    notes.every(
      (n) => n.recipientRole === "parent" && !n.body.includes(secretNote),
    ),
  );
  // A retry (same content) changes nothing and notifies nobody again.
  const retry = await put(tokens.t1, {
    ...entry(ids.s1, today, { note: secretNote }),
    send: true,
  });
  assert.equal(retry.json.outcome, "unchanged");
  assert.equal((await diaryNotes(id)).length, 2);

  // Each guardian has their own receipt.
  assert.equal(
    (await post("/school/diary/" + id + "/read", tokens.g1)).status,
    200,
  );
  let staffView = (await view(tokens.t1)).json.diaries.find((d) => d.id === id);
  assert.ok(staffView.readAt);
  assert.deepEqual(
    staffView.receipts.map((r) => [r.guardian, !!r.readAt]),
    [[ids.g1, true]],
  );
  const reply = (token, text) =>
    post("/school/diary/" + id + "/reply", token, { reply: text });
  assert.equal((await reply(tokens.g1, "Thank you!")).status, 200);
  const twice = await reply(tokens.g1, "Again");
  assert.equal(twice.status, 400);
  assert.match(twice.json.message, /already replied/);
  assert.equal((await reply(tokens.g2, "Lovely, thanks")).status, 200);
  assert.equal((await reply(tokens.t1, "Hi")).status, 403);
  // The author hears about each reply; the reply text stays out of the bell.
  notes = await diaryNotes(id);
  const replies = notes.filter((n) => n.id.startsWith("diary-reply:"));
  assert.equal(replies.length, 2);
  assert.ok(
    replies.every(
      (n) =>
        n.recipientMembershipId === ids.t1 && n.recipientRole === "teacher",
    ),
  );
  assert.ok(replies.every((n) => !n.body.includes("Thank you")));
  // A guardian sees only their own reply.
  const mine = (await view(tokens.g1)).json.diaries.find((d) => d.id === id);
  assert.equal(mine.reply, "Thank you!");
  assert.deepEqual(
    mine.receipts.map((r) => r.reply),
    ["Thank you!"],
  );

  // A change is a new version: notified again, unread again, replies kept.
  const resent = await put(tokens.t1, {
    ...entry(ids.s1, today, { note: secretNote + " And a nap." }),
  });
  assert.equal(
    resent.json.outcome,
    "resent",
    "a sent diary that changes is resent",
  );
  notes = await diaryNotes(id);
  assert.equal(notes.filter((n) => n.id.includes(":v2:")).length, 2);
  staffView = (await view(tokens.t1)).json.diaries.find((d) => d.id === id);
  assert.equal(staffView.readAt, undefined);
  assert.deepEqual(staffView.receipts.map((r) => r.reply).sort(), [
    "Lovely, thanks",
    "Thank you!",
  ]);
  assert.equal(
    (await call("/school/diary/" + id, { method: "DELETE", token: tokens.t1 }))
      .json.message,
    "A sent diary can't be deleted.",
  );

  // Ready drafts go out together.
  const other = await put(
    tokens.t1,
    entry(ids.s2, today, { note: "Built a tall tower." }),
  );
  const bulk = await post("/school/diary/send", tokens.t1, {
    ids: [other.json.id],
  });
  assert.equal(bulk.status, 200, JSON.stringify(bulk.json));
  assert.equal(bulk.json.sent, 1);
});

test("a teacher sees only their current classes' diaries; a move doesn't carry history", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const ofS1 = (res) => res.json.diaries.filter((d) => d.student === ids.s1);
  assert.equal(ofS1(await view(tokens.t2)).length, 0);
  assert.equal((await put(tokens.t2, entry(ids.s1, today))).status, 404);
  const move = (section) =>
    post("/school/academics/changes", schools.a.admin, {
      changes: [
        {
          table: "enrollments",
          record: { id: ids.e1, student: ids.s1, section, status: "Enrolled" },
        },
      ],
    });
  assert.equal((await move(ids.z)).status, 200);
  try {
    assert.equal(
      ofS1(await view(tokens.t2)).length,
      0,
      "the new teacher doesn't get the old class's diary",
    );
    assert.equal(
      ofS1(await view(tokens.t1)).length,
      0,
      "the old teacher loses the child",
    );
    assert.equal(
      (await put(tokens.t2, entry(ids.s1, today))).status,
      404,
      "nor can overwrite it",
    );
    assert.equal(
      ofS1(await view(schools.a.admin)).length,
      1,
      "the office sees the whole school",
    );
  } finally {
    assert.equal((await move(ids.x)).status, 200);
  }
});

test("absent children are flagged, not blocked; the deadline is the school's setting", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  await api.db.attendanceMark.create({
    data: {
      schoolId: schools.a.id,
      sectionId: ids.x,
      date: new Date(today + "T00:00:00Z"),
      studentMembershipId: ids.s2,
      status: "Absent",
      markedByMembershipId: ids.t1,
    },
  });
  const day = (await view(tokens.t1)).json;
  assert.deepEqual(day.absent, [ids.s2]);
  assert.equal(day.deadline, "14:30");
  assert.equal(day.timeZone, "Asia/Kolkata");
  assert.equal(day.earliest, daysAgo(7));
  assert.equal((await view(schools.a.admin)).json.earliest, "2026-06-01");
  const set = (token, deadline) =>
    call("/school/diary/settings", {
      method: "PUT",
      token,
      body: { deadline },
    });
  assert.equal((await set(tokens.t1, "15:00")).status, 403);
  assert.equal((await set(schools.a.admin, "25:00")).status, 400);
  assert.equal((await set(schools.a.admin, "15:00")).status, 200);
  assert.equal((await view(tokens.g1)).json.deadline, "15:00");
});

test("school isolation, the module switch and demo schools", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const id = (await view(tokens.t1)).json.diaries[0].id;
  const b = await view(schools.b.admin);
  assert.equal(b.status, 200);
  assert.deepEqual(b.json.diaries, []);
  assert.equal(
    (
      await call("/school/diary/" + id, {
        method: "DELETE",
        token: schools.b.admin,
      })
    ).status,
    404,
  );
  assert.equal((await put(schools.b.admin, entry(ids.s1, today))).status, 404);
  assert.equal(
    (await call("/school/diary/export/" + ids.s1, { token: schools.b.admin }))
      .status,
    404,
  );
  // The module switch: off for a School LMS, and when switched off later.
  assert.equal((await view(schools.c.admin)).status, 403);
  const me = await call("/auth/me", { token: schools.a.admin });
  const modules = me.json.modules;
  assert.ok(modules.includes("daily-diary"), JSON.stringify(me.json.modules));
  const switchTo = (list) =>
    call("/platform/schools/" + schools.a.id, {
      method: "PATCH",
      token: owner,
      body: { modules: list },
    });
  const off = await switchTo(modules.filter((key) => key !== "daily-diary"));
  assert.equal(off.status, 200, JSON.stringify(off.json));
  try {
    assert.equal((await view(tokens.t1)).status, 403);
  } finally {
    assert.equal((await switchTo(modules)).status, 200);
  }
  assert.equal((await view(tokens.t1)).status, 200);
  // Demo schools keep their diaries in the browser.
  const demo = await post("/auth/login", undefined, {
    schoolCode: "PRE26",
    identifier: "preschool.family@example.test",
    password: "Demo@1234",
  });
  if (demo.status === 200)
    assert.equal((await view(demo.json.accessToken)).status, 409);
});

test("the audit trail and exports keep care content private", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const events = await api.db.auditEvent.findMany({
    where: { schoolId: schools.a.id, action: { startsWith: "data.Diary" } },
  });
  assert.ok(events.length > 0);
  const text = JSON.stringify(events);
  assert.ok(
    !text.includes(secretNote) && !text.includes("Thank you"),
    "no content in row audit",
  );
  const sent = events.find(
    (e) =>
      e.action === "data.DiaryEntry.update" && e.detail.after.status === "Sent",
  );
  assert.equal(sent.detail.after.note, "[private]");
  assert.equal(sent.detail.after.mood, "[private]");
  const api_ = await api.db.auditEvent.findMany({
    where: { schoolId: schools.a.id, action: { startsWith: "diary." } },
  });
  assert.ok(api_.some((e) => e.action === "diary.sent"));
  assert.ok(api_.some((e) => e.action === "diary.resent"));
  assert.ok(!JSON.stringify(api_).includes(secretNote));

  const exported = async (token) =>
    (await call("/school/diary/export/" + ids.s1, { token })).json.dailyDiary;
  await put(tokens.t1, entry(ids.s1, daysAgo(1), { note: "Draft only" }));
  const school = await exported(schools.a.admin);
  assert.deepEqual(school.map((d) => d.status).sort(), [
    "Draft",
    "Draft",
    "Sent",
  ]);
  assert.deepEqual(
    school
      .find((d) => d.status === "Sent")
      .replies.map((r) => r.from)
      .sort(),
    ["Gita First", "Gopal Second"],
  );
  const family = await exported(tokens.g1);
  assert.deepEqual(
    family.map((d) => d.status),
    ["Sent"],
  );
  assert.deepEqual(family[0].replies, [{ from: "You", reply: "Thank you!" }]);
  assert.equal(
    (await call("/school/diary/export/" + ids.s1, { token: tokens.t1 })).status,
    404,
  );
});

test("erasing a child deletes their diaries, receipts and diary notifications", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const asked = await post("/school/privacy/changes", tokens.g1, {
    changes: [
      {
        table: "requests",
        record: {
          id: "rd",
          student: ids.s1,
          kind: "Deletion",
          status: "Pending",
        },
      },
    ],
  });
  assert.equal(asked.status, 200, JSON.stringify(asked.json));
  const request = asked.json.requests.find((r) => r.student === ids.s1);
  const done = await post("/school/privacy/changes", schools.a.admin, {
    changes: [
      { table: "requests", record: { ...request, status: "Completed" } },
    ],
  });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  const where = { schoolId: schools.a.id, studentMembershipId: ids.s1 };
  assert.equal(await api.db.diaryEntry.count({ where }), 0);
  assert.equal(
    await api.db.diaryReceipt.count({
      where: { schoolId: schools.a.id, guardianMembershipId: ids.g1 },
    }),
    0,
  );
  const left = await api.db.inAppNotification.findMany({
    where: { schoolId: schools.a.id, kind: "diary" },
    select: { contextId: true },
  });
  const s2Diaries = await api.db.diaryEntry.findMany({
    where: { schoolId: schools.a.id, studentMembershipId: ids.s2 },
    select: { id: true },
  });
  assert.ok(
    left.every((n) => s2Diaries.some((d) => d.id === n.contextId)),
    "only other children's notifications stay",
  );
  const events = await api.db.auditEvent.findMany({
    where: { schoolId: schools.a.id, action: { startsWith: "data.Diary" } },
  });
  assert.ok(events.some((e) => e.action === "data.DiaryEntry.delete"));
  assert.ok(!JSON.stringify(events).includes(secretNote));
});
