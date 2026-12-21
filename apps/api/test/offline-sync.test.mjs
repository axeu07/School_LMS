import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { startApi } from "./helpers.mjs";

// Changes made offline and sent later: each is saved once, at the time it
// was made, under the same permissions as any other change.
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");
const {
  offlineRoutes,
  isOfflineRoute,
} = require("../dist/common/offline/offline-routes.js");

let api;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const password = "Offline2026pw";
const email = (who) => "verify-offline-" + who + "-" + suffix + "@example.test";
const code = ("OF" + suffix).toUpperCase();
const ids = {};
const tokens = {};
let schoolId;
const post = (path, token, body, headers) =>
  api.call(path, { method: "POST", token, body, headers });
const view = async (token, path = "/school/academics") =>
  (await api.call(path, { token })).json;
/** As the device sends a waiting change. */
const late = (madeAt, id = randomUUID()) => ({
  "x-change-id": id,
  "x-made-at": madeAt.toISOString(),
});
const hour = 3_600_000;
const ago = (hours) => new Date(Date.now() - hours * hour);
const local = (date) => {
  const text = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kolkata",
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
  return { day: text.slice(0, 10), time: text.slice(11, 16) };
};
const signIn = async (identifier) => {
  const signed = await post("/auth/login", undefined, {
    schoolCode: code,
    identifier,
    password,
  });
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  return signed.json.accessToken;
};
const setPassword = async (where) => {
  const user = await api.db.user.findFirstOrThrow({ where });
  await api.db.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(password) },
  });
};

before(async () => {
  api = await startApi();
  const signed = await post("/auth/login", undefined, {
    identifier: "platform.owner@example.test",
    password: "Demo@1234",
  });
  seeded = signed.status === 200;
  if (!seeded) return;
  const made = await post("/platform/schools", signed.json.accessToken, {
    name: "Offline " + suffix,
    code,
    subdomain: "verify-offline-" + suffix,
    status: "ACTIVE",
    adminName: "Admin",
    adminEmail: email("admin"),
    productType: "custom",
    modules: ["attendance", "assignments", "pickup", "transport"],
  });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  schoolId = made.json.school.id;
  await setPassword({ email: email("admin") });
  tokens.admin = await signIn(email("admin"));
  const built = await post("/school/academics/changes", tokens.admin, {
    changes: [
      { table: "years", record: { id: "y", name: "2026-27", start: "2026-06-01", end: "2027-03-31", status: "Active" } },
      { table: "subjects", record: { id: "m", name: "Maths", code: "MA" } },
      { table: "teachers", record: { id: "t", name: "Tia Teacher", email: email("tia"), availability: "", status: "Active" } },
      { table: "sections", record: { id: "x", grade: "Grade 4", name: "A", year: "y", capacity: "30", coordinator: "t", status: "Active" } },
      { table: "students", record: { id: "s1", name: "Ada One", code: "O-1" } },
      { table: "enrollments", record: { id: "e1", student: "s1", section: "x", status: "Enrolled" } },
      { table: "allocations", record: { id: "am", teacher: "t", subject: "m", section: "x" } },
      { table: "guardians", record: { id: "g", name: "Gia Guard", email: email("gia"), phone: "" } },
      { table: "links", record: { id: "l1", guardian: "g", student: "s1", relationship: "Mother", primary: "Yes" } },
    ],
  });
  assert.equal(built.status, 200, JSON.stringify(built.json));
  Object.assign(ids, {
    x: built.json.sections[0].id,
    s1: built.json.students[0].id,
    am: built.json.allocations[0].id,
    g: built.json.guardians[0].id,
  });
  await setPassword({ email: email("tia") });
  await setPassword({
    schoolMemberships: { some: { schoolId, studentNumber: "O-1" } },
  });
  tokens.tia = await signIn(email("tia"));
  tokens.ada = await signIn("O-1");
});

after(async () => {
  if (api && schoolId) {
    const { db } = api;
    const where = { schoolId };
    const members = await db.schoolMembership.findMany({
      where,
      select: { userId: true },
    });
    // Append-only logs: a test school is removed with triggers off for this
    // one transaction (local superuser only).
    await db.$transaction([
      db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
      db.offlineChange.deleteMany({ where }),
      db.transportTripEvent.deleteMany({ where }),
      db.transportRider.deleteMany({ where }),
      db.transportVehicle.deleteMany({ where }),
      db.transportStop.deleteMany({ where }),
      db.transportRoute.deleteMany({ where }),
      db.gateEvent.deleteMany({ where }),
      db.pickupSettings.deleteMany({ where }),
      db.attendanceMark.deleteMany({ where }),
      db.submission.deleteMany({ where }),
      db.assignment.deleteMany({ where }),
      db.inAppNotification.deleteMany({ where }),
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
        id: { in: members.map((row) => row.userId) },
        schoolMemberships: { none: {} },
      },
    });
  }
  await api?.app.close();
});

test("the web app and the server allow the same offline changes", () => {
  const source = readFileSync(
    new URL("../../web/src/services/offline-rules.ts", import.meta.url),
    "utf8",
  );
  const list = /const savable[^=]*= \[([\s\S]*?)\n\];/.exec(source)[1];
  const web = [...list.matchAll(/\["(\w+)", \/(.+)\/\],/g)].map(
    ([, method, pattern]) => method + " " + pattern,
  );
  assert.ok(web.length > 10);
  assert.deepEqual(
    web,
    offlineRoutes.map(([method, pattern]) => method + " " + pattern.source),
  );
  for (const path of [
    "/school/pickup/gate/verify",
    "/school/emergency/alerts",
    "/school/fees/checkout",
    "/school/staff/members",
    "/auth/login",
  ])
    assert.equal(isOfflineRoute("POST", path), false, path);
});

test("sent twice, saved once: homework keeps the device's ID", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const record = {
    id: randomUUID(),
    allocation: ids.am,
    title: "Fractions",
    instructions: "Questions 1 to 10.",
    due: local(ago(24)).day,
    maximum: 20,
    published: true,
  };
  const body = { changes: [{ table: "assignments", record }] };
  const headers = late(ago(30));
  const first = await post("/school/assignments/changes", tokens.tia, body, headers);
  assert.equal(first.status, 200, JSON.stringify(first.json));
  const again = await post("/school/assignments/changes", tokens.tia, body, headers);
  assert.deepEqual(again.json, { alreadySaved: true });
  // Even without the ID of the change, the record isn't doubled.
  const edited = { changes: [{ table: "assignments", record: { ...record, title: "Fractions 2" } }] };
  await post("/school/assignments/changes", tokens.tia, edited, late(ago(29)));
  const rows = (await view(tokens.tia)).assignments;
  assert.deepEqual(rows.map((row) => [row.id, row.title]), [[record.id, "Fractions 2"]]);
  ids.work = record.id;
});

test("two sends at once: one is saved, the other waits or is told so", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const id = randomUUID();
  const record = {
    id,
    allocation: ids.am,
    title: "Twice at once",
    instructions: "Read.",
    due: "2027-03-01",
    maximum: 5,
    published: false,
  };
  const headers = late(ago(1));
  const both = await Promise.all(
    [1, 2].map(() =>
      post("/school/assignments/changes", tokens.tia, { changes: [{ table: "assignments", record }] }, headers),
    ),
  );
  assert.ok(both.some((one) => one.status === 200 && !one.json.alreadySaved));
  assert.ok(
    both.every((one) => one.status === 200 || one.status === 425),
    JSON.stringify(both.map((one) => one.status)),
  );
  assert.equal(await api.db.assignment.count({ where: { schoolId, title: "Twice at once" } }), 1);
});

test("homework written offline before the due date counts, and shows both times", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const record = { assignment: ids.work, student: ids.s1, text: "My answers", status: "Submitted" };
  const body = { changes: [{ table: "submissions", record }] };
  const refused = await post("/school/assignments/changes", tokens.ada, body);
  assert.notEqual(refused.status, 200, "past the due date now");
  const written = ago(26);
  const sent = await post("/school/assignments/changes", tokens.ada, body, late(written));
  assert.equal(sent.status, 200, JSON.stringify(sent.json));
  const saved = (await view(tokens.tia)).submissions.find((row) => row.student === ids.s1);
  assert.equal(saved.status, "Submitted");
  assert.equal(saved.offline.written, written.toISOString());
  assert.ok(new Date(saved.offline.received) > ago(1));
});

test("attendance: marked offline yesterday, saved for yesterday", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const { day } = local(ago(24));
  const body = { section: ids.x, date: day, marks: { [ids.s1]: "Present" } };
  const headers = late(ago(24));
  const saved = await post("/school/attendance", tokens.tia, body, headers);
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.deepEqual((await post("/school/attendance", tokens.tia, body, headers)).json, { alreadySaved: true });
  const row = (await view(tokens.tia)).attendance.find((item) => item.date === day);
  assert.equal(row.marks[ids.s1], "Present");
});

test("gate and bus: the log has the real time, and the family is told it is late", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const madeAt = ago(25);
  const at = local(madeAt);
  const inn = await post(
    "/school/pickup/gate/check-in",
    tokens.tia,
    { student: ids.s1, method: "Parent", collector: ids.g },
    late(madeAt),
  );
  assert.equal(inn.status, 200, JSON.stringify(inn.json));
  const gate = (await view(tokens.admin, "/school/pickup?from=" + at.day)).gate;
  assert.deepEqual(gate.map((row) => [row.date, row.time]), [[at.day, at.time]]);
  // It didn't fill today's place: the child can be checked in today.
  const today = await post("/school/pickup/gate/check-in", tokens.tia, {
    student: ids.s1,
    method: "Parent",
    collector: ids.g,
  });
  assert.equal(today.status, 200, JSON.stringify(today.json));
  const route = await post("/school/transport/routes", tokens.admin, { name: "North loop", minutes: 35 });
  const routeId = route.json.routes[0].id;
  const stop = await post("/school/transport/stops", tokens.admin, { route: routeId, name: "Clock Tower", am: "07:45", pm: "13:40" });
  const vehicle = await post("/school/transport/vehicles", tokens.admin, {
    number: "UK07PA1234", label: "Bus 1", kind: "Bus", capacity: 9, driver: "Dev Driver",
    driverPhone: "9876511111", attendant: "Asha", attendantPhone: "9876522222", route: routeId,
  });
  assert.equal(vehicle.status, 200, JSON.stringify(vehicle.json));
  const rider = await post("/school/transport/riders", tokens.admin, {
    student: ids.s1,
    vehicle: vehicle.json.vehicles[0].id,
    stop: stop.json.routes[0].stops[0].id,
  });
  assert.equal(rider.status, 200, JSON.stringify(rider.json));
  const trip = await post("/school/transport/trips", tokens.tia, { student: ids.s1, kind: "Boarded" }, late(madeAt));
  assert.equal(trip.status, 200, JSON.stringify(trip.json));
  const [event] = await api.db.transportTripEvent.findMany({ where: { schoolId } });
  assert.ok(JSON.stringify(event).includes(at.day), "kept on the day it happened");
  const told = await api.db.inAppNotification.findMany({
    where: { schoolId, kind: { in: ["pickup", "transport"] } },
  });
  const lateOnes = told.filter((row) => row.body.includes("Recorded offline"));
  assert.deepEqual(lateOnes.map((row) => row.kind).sort(), ["pickup", "transport"]);
});

test("the made-at time: too old, unreadable and future times", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const mark = (date, headers) =>
    post("/school/attendance", tokens.tia, { section: ids.x, date, marks: { [ids.s1]: "Late" } }, headers);
  const today = local(new Date()).day;
  const old = await mark(today, late(ago(15 * 24)));
  assert.equal(old.status, 400);
  assert.match(old.json.message, /more than 14 days ago/);
  assert.equal((await mark(today, { "x-change-id": randomUUID(), "x-made-at": "soon" })).status, 400);
  assert.equal((await mark(today, { "x-change-id": "1" })).status, 400);
  // A clock set forward doesn't open tomorrow's register.
  const future = local(ago(-24)).day;
  assert.equal((await mark(future, late(ago(-24)))).status, 400);
  assert.equal((await mark(today, late(ago(-24)))).status, 200);
});

test("another person's change ID, a refused change, and access", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const day = local(ago(48)).day;
  const body = { section: ids.x, date: day, marks: { [ids.s1]: "Present" } };
  const headers = late(ago(48));
  // Offline gives no extra access.
  assert.equal((await post("/school/attendance", tokens.ada, body, headers)).status, 403);
  // Nothing was saved, so the same ID still works.
  const bad = await post("/school/attendance", tokens.tia, { ...body, date: "2020-01-01" }, headers);
  assert.equal(bad.status, 400);
  assert.equal((await post("/school/attendance", tokens.tia, body, headers)).status, 200);
  const other = await post("/school/attendance", tokens.admin, body, headers);
  assert.equal(other.status, 409);
  // Still running when the server stopped: the person is asked to check.
  const id = randomUUID();
  await api.db.offlineChange.create({
    data: {
      schoolId,
      id,
      membershipId: (await api.db.offlineChange.findFirstOrThrow({ where: { schoolId, id: headers["x-change-id"] } })).membershipId,
      route: "/school/attendance",
      createdAt: ago(1),
    },
  });
  const unsure = await post("/school/attendance", tokens.tia, body, late(ago(48), id));
  assert.equal(unsure.status, 409);
  assert.match(unsure.json.message, /may already have been saved/);
});
