import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { startApi } from "./helpers.mjs";

// Geofenced check-in: staff and teachers check in on campus with a selfie,
// the server refuses everyone else, and the office sees the proof.
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");
const {
  campusVerdict,
  metresBetween,
} = require("../dist/modules/staff/lms/check-in-rules.js");

let api;
let owner;
const suffix = randomBytes(3).toString("hex");
const password = "CheckIn2026pw";
const email = (who) => "verify-checkin-" + who + "-" + suffix + "@example.test";
const schools = {};
const call = (path, options) => api.call(path, options);
const get = (path, token) => call(path, { token });
const send = (method) => (path, token, body) =>
  call(path, { method, token, body });
const post = send("POST");
const put = send("PUT");
const login = async (code, identifier) => {
  const result = await post("/auth/login", undefined, {
    schoolCode: code,
    identifier,
    password,
  });
  assert.equal(result.status, 200, JSON.stringify(result.json));
  return result.json.accessToken;
};
const setPassword = async (address) =>
  api.db.user.update({
    where: { email: address },
    data: { passwordHash: await hashPassword(password) },
  });

// A real 1×1 PNG.
const photo =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const gate = { latitude: 30.3165, longitude: 78.0322 };
/** A point this many metres north of the gate. */
const north = (metres) => ({
  latitude: gate.latitude + metres / 111_195,
  longitude: gate.longitude,
});
const punch = (token, action, extra) =>
  post("/school/check-in", token, { action, photo, accuracy: 10, ...extra });

async function onboard(key) {
  const code = ("CI" + key + suffix).toUpperCase().slice(0, 8);
  const made = await post("/platform/schools", owner, {
    name: "Check-in " + key + " " + suffix,
    code,
    subdomain: "verify-checkin-" + key + "-" + suffix,
    status: "ACTIVE",
    adminName: "Admin " + key,
    adminEmail: email("admin-" + key),
    productType: "school",
  });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  await setPassword(email("admin-" + key));
  const school = {
    id: made.json.school.id,
    code,
    admin: await login(code, email("admin-" + key)),
  };
  for (const who of ["guard", "guard2"]) {
    const added = await put("/school/staff/members", school.admin, {
      name: "Guard " + who,
      email: email(who + "-" + key),
      designation: "Security guard",
      active: true,
    });
    assert.equal(added.status, 200, JSON.stringify(added.json));
    await setPassword(email(who + "-" + key));
    school[who] = await login(code, email(who + "-" + key));
  }
  // A teacher, linked directly to the built-in role.
  const role = await api.db.role.findFirstOrThrow({
    where: { schoolId: school.id, code: "teacher" },
  });
  const user = await api.db.user.create({
    data: {
      email: email("teacher-" + key),
      displayName: "Teacher " + key,
      passwordHash: await hashPassword(password),
    },
  });
  const member = await api.db.schoolMembership.create({
    data: { schoolId: school.id, userId: user.id },
  });
  await api.db.membershipRole.create({
    data: { schoolId: school.id, membershipId: member.id, roleId: role.id },
  });
  school.teacherId = member.id;
  school.teacher = await login(code, email("teacher-" + key));
  schools[key] = school;
}

before(async () => {
  api = await startApi();
  await api.db.user.create({
    data: {
      email: email("owner"),
      displayName: "Owner",
      platformRole: "SUPER_ADMIN",
      passwordHash: await hashPassword(password),
    },
  });
  const signed = await post("/auth/login", undefined, {
    identifier: email("owner"),
    password,
  });
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  owner = signed.json.accessToken;
  await onboard("a");
  await onboard("b");
  await onboard("c");
});
after(async () => {
  if (!api) return;
  const { db } = api;
  for (const { id: schoolId } of Object.values(schools)) {
    const where = { schoolId };
    await db.$transaction([
      db.staffPunchPhoto.deleteMany({ where }),
      db.staffPunch.deleteMany({ where }),
      db.campus.deleteMany({ where }),
      db.checkInSettings.deleteMany({ where }),
      db.teacherHours.deleteMany({ where }),
      db.payslip.deleteMany({ where }),
      db.staffAttendance.deleteMany({ where }),
      db.staffProfile.deleteMany({ where }),
      db.membershipRole.deleteMany({ where }),
      db.authSession.deleteMany({ where }),
      db.oneTimeCode.deleteMany({ where }),
      db.schoolMembership.deleteMany({ where }),
      db.rolePermission.deleteMany({ where }),
      db.role.deleteMany({ where }),
      db.school.delete({ where: { id: schoolId } }),
    ]);
  }
  const mine = { email: { endsWith: "-" + suffix + "@example.test" } };
  await db.authSession.deleteMany({ where: { user: mine } });
  await db.user.deleteMany({ where: mine });
  await api.app.close();
});

test("the campus rule: radius, GPS allowance, nearest campus", () => {
  const campus = { id: "1", name: "Main", ...gate, radius: 100 };
  const at = (metres, accuracy) =>
    campusVerdict([campus], { ...north(metres), accuracy, mocked: false });
  assert.ok(Math.abs(metresBetween(gate, north(250)) - 250) < 1);
  assert.equal(at(99, 0).ok, true);
  assert.equal(at(120, 0).ok, false);
  assert.equal(at(120, 30).ok, true, "the phone's error reaches the campus");
  assert.equal(at(160, 3000).ok, false, "at most 50 m of allowance");
  assert.equal(campusVerdict([campus], null).reason, "no-location");
  assert.equal(campusVerdict([], null).ok, true);
  const far = { ...campus, id: "2", name: "Annexe", ...north(1000) };
  assert.equal(
    campusVerdict([campus, far], { ...north(990), accuracy: 5, mocked: false })
      .campus.name,
    "Annexe",
  );
});

test("only the office sets campuses, with valid values", async () => {
  const { admin, guard, teacher } = schools.a;
  const campus = { name: "Main campus", ...gate, radius: 100 };
  for (const token of [guard, teacher])
    assert.equal(
      (await put("/school/check-in/campuses", token, campus)).status,
      403,
    );
  for (const wrong of [{ radius: 5 }, { latitude: 99 }, { name: " " }])
    assert.equal(
      (await put("/school/check-in/campuses", admin, { ...campus, ...wrong }))
        .status,
      400,
    );
  const saved = await put("/school/check-in/campuses", admin, campus);
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.campuses.length, 1);
  const again = await put("/school/check-in/campuses", admin, {
    ...campus,
    id: saved.json.campuses[0].id,
    radius: 120,
  });
  assert.equal(again.json.campuses.length, 1);
  assert.equal(again.json.campuses[0].radius, 120);
});

test("check-in needs a selfie, a location and to be on campus", async () => {
  const { guard, teacher } = schools.a;
  for (const token of [guard, teacher]) {
    const none = await post("/school/check-in", token, {
      action: "in",
      ...gate,
    });
    assert.equal(none.status, 400);
    const fake = await punch(token, "in", {
      ...gate,
      photo: "data:text/html,x",
    });
    assert.equal(fake.status, 400);
    const blind = await punch(token, "in");
    assert.equal(blind.status, 400);
    assert.match(blind.json.message, /Turn on location/);
    const away = await punch(token, "in", north(400));
    assert.equal(away.status, 400);
    assert.match(away.json.message, /400 m from Main campus \(allowed 120 m\)/);
    const view = await get("/school/check-in", token);
    assert.equal(view.json.todayMark, null, "a refusal records nothing");
    assert.equal(view.json.punches.length, 0);
    assert.equal((await punch(token, "out", gate)).status, 400);
  }
});

test("staff and teachers check in and out on campus", async () => {
  for (const token of [schools.a.guard, schools.a.teacher]) {
    const first = await punch(token, "in", north(40));
    assert.equal(first.status, 200, JSON.stringify(first.json));
    assert.equal(first.json.scope, "self");
    assert.equal(first.json.todayMark.status, "Present");
    assert.match(first.json.todayMark.checkIn, /^\d\d:\d\d$/);
    assert.equal(first.json.punches[0].distance, 40);
    assert.equal(first.json.punches[0].photo, true);
    assert.equal((await punch(token, "in", gate)).status, 409);
    assert.equal((await punch(token, "out", north(500))).status, 400);
    const out = await punch(token, "out", gate);
    assert.equal(out.status, 200, JSON.stringify(out.json));
    assert.match(out.json.todayMark.checkOut, /^\d\d:\d\d$/);
    assert.equal((await punch(token, "out", gate)).status, 400);
  }
});

test("two taps at once record one check-in; weak and fake GPS are flagged", async () => {
  const { guard2, admin } = schools.a;
  const both = await Promise.all([
    punch(guard2, "in", { ...gate, accuracy: 300, mocked: true }),
    punch(guard2, "in", { ...gate, accuracy: 300, mocked: true }),
  ]);
  assert.deepEqual(both.map((item) => item.status).sort(), [200, 409]);
  const office = await get("/school/check-in", admin);
  const flagged = office.json.punches.filter((item) => item.mocked);
  assert.equal(flagged.length, 1);
  assert.equal(flagged[0].weak, true);
});

test("the old check-in without a location is gone", async () => {
  const old = await post("/school/staff/check-in", schools.a.guard2, {
    action: "out",
  });
  assert.equal(old.status, 404);
});

test("the office sees proof and selfies; others only their own", async () => {
  const { admin, guard, teacher } = schools.a;
  const office = await get("/school/check-in", admin);
  assert.equal(office.json.scope, "office");
  assert.equal(office.json.punches.length, 5);
  assert.equal(office.json.teachers.length, 1);
  assert.equal(office.json.marks[0].status, "Present");
  assert.ok(!JSON.stringify(office.json).includes("base64"), "no photos in it");
  const own = (await get("/school/check-in", guard)).json.punches[0].id;
  const path = "/school/check-in/photos/" + own;
  assert.equal((await get(path, admin)).json.photo, photo);
  assert.equal((await get(path, guard)).json.photo, photo);
  assert.equal((await get(path, teacher)).status, 404);
  assert.equal((await get(path, schools.b.admin)).status, 404);
  // The support staff page still shows the times payroll uses.
  const staff = await get("/school/staff", admin);
  assert.equal(staff.json.day.filter((item) => item.checkIn).length, 2);
});

test("the office marks teachers by hand", async () => {
  const { admin, teacher, teacherId } = schools.b;
  const marks = [{ member: teacherId, status: "On leave" }];
  const { today } = (await get("/school/check-in", admin)).json;
  const body = { date: today, marks };
  assert.equal(
    (await post("/school/check-in/teachers", teacher, body)).status,
    403,
  );
  assert.equal(
    (await post("/school/check-in/teachers", schools.a.admin, body)).status,
    400,
    "another school's teacher",
  );
  const saved = await post("/school/check-in/teachers", admin, body);
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.marks[0].status, "On leave");
  // School b has no campus: the location isn't checked, but leave still is.
  const refused = await punch(teacher, "in");
  assert.equal(refused.status, 400);
  assert.match(refused.json.message, /on leave/);
  // With no campus, a selfie alone is enough.
  assert.equal((await punch(schools.b.guard, "in")).status, 200);
});

test("selfies are deleted after 90 days; the record stays", async () => {
  const { guard, admin } = schools.b;
  const row = (await get("/school/check-in", guard)).json.punches[0];
  await api.db.staffPunchPhoto.updateMany({
    where: { punchId: row.id },
    data: { createdAt: new Date(Date.now() - 91 * 86_400_000) },
  });
  assert.equal((await punch(guard, "out")).status, 200);
  const punches = (await get("/school/check-in", admin)).json.punches;
  assert.equal(punches.find((item) => item.id === row.id).photo, false);
  assert.equal(
    (await get("/school/check-in/photos/" + row.id, admin)).status,
    404,
  );
});

/* ---------- Attendance rules and people's hours (school c) ---------- */

/** The school's clock, this many minutes from now, as HH:mm. */
const clock = (shift) =>
  new Date(Date.now() + shift * 60_000).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
const cutRules = {
  on: true,
  start: "09:00",
  end: "17:00",
  late: {
    on: true,
    grace: 15,
    action: "cut",
    amount: 50,
    every: 15,
    absentAfter: 0,
  },
};
const crew = {};

test("only the office sets rules and hours, and only valid ones", async () => {
  const { admin, guard, teacher } = schools.c;
  const view = (await get("/school/check-in", admin)).json;
  assert.equal(view.rules.on, false, "rules start off");
  assert.equal(view.people.length, 3);
  assert.ok(!JSON.stringify(view.people).includes("alary"), "no salaries");
  for (const item of view.people)
    crew[item.name.split(" ").at(-1).replace(/^c$/, "teacher")] = item;
  const { guard: one, teacher: other } = crew;
  const hours = { members: [one.id], start: "08:00", end: "16:00" };
  const day = { member: one.id, date: view.today };
  const month = { month: view.today.slice(0, 7), apply: false };
  for (const token of [guard, teacher])
    for (const [verb, path, body] of [
      [put, "rules", { rules: cutRules }],
      [put, "hours", hours],
      [post, "recalculate", month],
      [post, "waive", day],
    ])
      assert.equal(
        (await verb("/school/check-in/" + path, token, body)).status,
        403,
        path,
      );
  // Another school's office can't reach these people.
  const outside = schools.b.admin;
  assert.equal(
    (await put("/school/check-in/hours", outside, hours)).status,
    400,
  );
  assert.equal(
    (await post("/school/check-in/waive", outside, day)).status,
    404,
  );
  const rules = (extra) =>
    put("/school/check-in/rules", admin, { rules: { ...cutRules, ...extra } });
  assert.equal((await rules({ start: "8 am" })).status, 400);
  assert.equal((await rules({ absencesPerDayOff: 99 })).status, 400);
  const saved = await rules({ stray: "x" });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.rules.late.amount, 50);
  assert.equal(saved.json.rules.stray, undefined);
  assert.equal(
    (await put("/school/check-in/hours", admin, { ...hours, end: "" })).status,
    400,
  );
  // Several people at once: support staff and teachers together.
  const many = await put("/school/check-in/hours", admin, {
    ...hours,
    members: [one.id, other.id],
  });
  assert.equal(many.status, 200, JSON.stringify(many.json));
  assert.deepEqual(
    many.json.people.filter((item) => item.start === "08:00").length,
    2,
  );
  assert.equal((await get("/school/check-in", teacher)).json.startsAt, "08:00");
  const staff = (await get("/school/staff", admin)).json.staff;
  assert.equal(staff.find((item) => item.id === one.id).shiftEnd, "16:00");
  // Editing a staff member without times keeps them.
  await put("/school/staff/members", admin, {
    id: one.id,
    name: "Guard guard",
    email: email("guard-c"),
    designation: "Security guard",
    monthlySalary: 31000,
    active: true,
  });
  await put("/school/check-in/hours", admin, {
    members: [other.id],
    start: "",
    end: "",
  });
  assert.equal((await get("/school/check-in", teacher)).json.startsAt, "09:00");
  assert.equal((await get("/school/check-in", guard)).json.startsAt, "08:00");
});

test("a late check-in is cut; recalculate previews, applies and keeps", async () => {
  const { admin, guard, guard2, teacher } = schools.c;
  // Everyone started 40 minutes ago: two started blocks past the grace.
  await put("/school/check-in/hours", admin, {
    members: Object.values(crew).map((item) => item.id),
    start: clock(-40),
    end: clock(400),
  });
  const late = await punch(guard, "in");
  assert.equal(late.status, 200, JSON.stringify(late.json));
  assert.equal(late.json.todayMark.status, "Late");
  assert.equal(late.json.todayMark.lateCut, 100);
  assert.match(late.json.todayMark.reason, /min after .*₹100 cut/);
  assert.equal((await punch(teacher, "in")).json.todayMark.lateCut, 100);
  const { today } = late.json;
  // The office decides guard2's day; their check-in only adds the time.
  await post("/school/staff/attendance", admin, {
    date: today,
    marks: [{ member: crew.guard2.id, status: "Present" }],
  });
  const decided = (await punch(guard2, "in")).json.todayMark;
  assert.deepEqual(
    [decided.status, decided.lateCut, !!decided.checkIn],
    ["Present", 0, true],
  );
  await put("/school/check-in/rules", admin, {
    rules: { ...cutRules, late: { ...cutRules.late, action: "half" } },
  });
  const month = today.slice(0, 7);
  const recalculate = (apply) =>
    post("/school/check-in/recalculate", admin, { month, apply });
  const preview = (await recalculate(false)).json;
  assert.deepEqual(
    [preview.changes.length, preview.kept, preview.applied],
    [2, 1, false],
  );
  const own = async () => (await get("/school/check-in", guard)).json.todayMark;
  assert.equal((await own()).status, "Late", "a preview saves nothing");
  assert.equal((await recalculate(true)).json.changes.length, 2);
  assert.equal((await own()).status, "Half day");
  assert.equal((await recalculate(false)).json.changes.length, 0);
  await put("/school/check-in/rules", admin, { rules: cutRules });
  await recalculate(true);
  assert.equal((await own()).lateCut, 100);
});

test("the month's log: everyone's check-ins, for this school's office only", async () => {
  const { admin, guard, teacher } = schools.c;
  const month = (await get("/school/check-in", admin)).json.today.slice(0, 7);
  const path = "/school/check-in/log?month=" + month;
  for (const token of [guard, teacher])
    assert.equal((await get(path, token)).status, 403);
  assert.equal((await get("/school/check-in/log", admin)).status, 400);
  const { marks, punches } = (await get(path, admin)).json;
  const everyone = Object.values(crew)
    .map((item) => item.id)
    .sort();
  assert.deepEqual(marks.map((item) => item.member).sort(), everyone);
  assert.deepEqual(punches.map((item) => item.member).sort(), everyone);
  assert.ok(!JSON.stringify(punches).includes("base64"), "no photos in it");
  const other = (await get(path, schools.b.admin)).json;
  assert.ok(!other.marks.some((item) => everyone.includes(item.member)));
  assert.deepEqual(
    (await get("/school/check-in/log?month=2020-01", admin)).json,
    { marks: [], punches: [] },
  );
});

test("cuts reach the payslip; waiving stays; paid months are kept", async () => {
  const { admin, guard } = schools.c;
  const { today } = (await get("/school/check-in", admin)).json;
  const month = today.slice(0, 7);
  const slip = async () => {
    const made = await post("/school/staff/payroll", admin, { month });
    assert.equal(made.status, 200, JSON.stringify(made.json));
    return made.json.payslips.find((item) => item.member === crew.guard.id);
  };
  const first = await slip();
  assert.deepEqual([first.cuts, first.deductions], [100, 100]);
  assert.equal(first.net, 30900);
  const waive = () =>
    post("/school/check-in/waive", admin, {
      member: crew.guard.id,
      date: today,
    });
  assert.equal((await waive()).status, 200);
  assert.equal((await waive()).status, 400, "nothing left to waive");
  const mark = (await get("/school/check-in", guard)).json.todayMark;
  assert.match(mark.reason, /₹100 cut waived/);
  assert.equal((await slip()).net, 31000);
  // The teacher's day is judged by the rules again until payday; the
  // guard's paid month is not, even for a day they made themselves.
  await api.db.staffAttendance.updateMany({
    where: { membershipId: crew.guard.id },
    data: { markedByMembershipId: crew.guard.id },
  });
  const paid = await post("/school/staff/payroll/pay", admin, {
    ids: [(await slip()).id],
  });
  assert.equal(paid.status, 200, JSON.stringify(paid.json));
  const after = await post("/school/check-in/recalculate", admin, {
    month,
    apply: true,
  });
  assert.equal(after.json.changes.length, 0);
  assert.equal(after.json.kept, 2);
});
