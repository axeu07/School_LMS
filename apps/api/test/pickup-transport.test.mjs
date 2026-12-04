import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomBytes, randomInt } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { codeIn, startApi } from "./helpers.mjs";

// Phase 4B.4 pickup and 4B.6 transport on the server: hashed single-use
// passes, the append-only gate log, scoped transport, module switches,
// school isolation, demo refusal and erasure.
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");
const { productModules } = require("../dist/modules/platform/modules.js");
const { TransportLocationService } = require("../dist/modules/transport/gps/location.js");

let api;
let owner;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const password = "Pickup2026pw";
const email = (who) => "verify-pickup-" + who + "-" + suffix + "@example.test";
const gPhone = "+9197" + String(randomInt(10_000_000, 99_999_999));
const schools = {};
const ids = {};
const tokens = {};
const call = (path, options) => api.call(path, options);
const post = (path, token, body) => call(path, { method: "POST", token, body });
const put = (path, token, body) => call(path, { method: "PUT", token, body });
const pickup = async (token, from = "") =>
  call("/school/pickup" + (from ? "?from=" + from : ""), { token });
const transport = async (token) => call("/school/transport", { token });
const clock = () => {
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
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return {
    today: parts.year + "-" + parts.month + "-" + parts.day,
    time: parts.hour + ":" + parts.minute,
  };
};

async function onboard(key, productType) {
  const code = ("VK" + key + suffix).toUpperCase().slice(0, 8);
  const adminEmail = email("admin-" + key);
  const made = await post("/platform/schools", owner, {
    name: "Pickup " + key + " " + suffix,
    code,
    subdomain: "verify-pickup-" + key + "-" + suffix,
    status: "ACTIVE",
    adminName: "Admin " + key,
    adminEmail,
    productType,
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
  schools[key] = { id: made.json.school.id, code, admin: signed.json.accessToken };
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
  await onboard("a", "preschool");
  await onboard("b", "preschool");
  const built = await post("/school/academics/changes", schools.a.admin, {
    changes: [
      { table: "years", record: { id: "y", name: "2026-27", start: "2026-06-01", end: "2027-03-31", status: "Active" } },
      { table: "subjects", record: { id: "m", name: "Play", code: "PL" } },
      { table: "teachers", record: { id: "t", name: "Tia Teacher", email: email("teacher"), availability: "", status: "Active" } },
      { table: "sections", record: { id: "x", grade: "Nursery", name: "A", year: "y", capacity: "20", coordinator: "t", status: "Active" } },
      { table: "sections", record: { id: "z", grade: "Nursery", name: "B", year: "y", capacity: "20", coordinator: "t", status: "Active" } },
      { table: "students", record: { id: "s1", name: "Ana One", code: "K-1" } },
      { table: "students", record: { id: "s2", name: "Ben Two", code: "K-2" } },
      { table: "enrollments", record: { id: "e1", student: "s1", section: "x", status: "Enrolled" } },
      { table: "enrollments", record: { id: "e2", student: "s2", section: "z", status: "Enrolled" } },
      { table: "allocations", record: { id: "al", teacher: "t", subject: "m", section: "x" } },
      { table: "guardians", record: { id: "g", name: "Gwen Guard", email: email("g"), phone: gPhone } },
      { table: "links", record: { id: "l1", guardian: "g", student: "s1", relationship: "Mother", primary: "Yes" } },
    ],
  });
  assert.equal(built.status, 200, JSON.stringify(built.json));
  const doc = built.json;
  Object.assign(ids, {
    s1: doc.students.find((r) => r.code === "K-1").id,
    s2: doc.students.find((r) => r.code === "K-2").id,
    g: doc.guardians.find((r) => r.name === "Gwen Guard").id,
  });
  await api.db.user.update({
    where: { email: email("teacher") },
    data: { passwordHash: await hashPassword(password) },
  });
  tokens.teacher = (
    await post("/auth/login", undefined, { schoolCode: schools.a.code, identifier: email("teacher"), password })
  ).json.accessToken;
  await post("/auth/otp/request", undefined, { schoolCode: schools.a.code, phone: gPhone });
  const sms = api.outbox.findLast((m) => m.channel === "sms" && m.to === gPhone);
  tokens.parent = (
    await post("/auth/otp/verify", undefined, { schoolCode: schools.a.code, phone: gPhone, code: codeIn(sms.text) })
  ).json.accessToken;
});

after(async () => {
  if (api && seeded) {
    const { db } = api;
    for (const { id: schoolId } of Object.values(schools)) {
      const where = { schoolId };
      const members = await db.schoolMembership.findMany({ where, select: { userId: true } });
      // The gate log is append-only; a test school is removed with
      // triggers off for this one transaction (local superuser only).
      await db.$transaction([
        db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
        db.transportTripEvent.deleteMany({ where }),
        db.transportRider.deleteMany({ where }),
        db.transportAlertPreference.deleteMany({ where }),
        db.transportVehicle.deleteMany({ where }),
        db.transportStop.deleteMany({ where }),
        db.transportRoute.deleteMany({ where }),
        db.gateEvent.deleteMany({ where }),
        db.pickupPassSecret.deleteMany({ where }),
        db.pickupPass.deleteMany({ where }),
        db.pickupPersonPhoto.deleteMany({ where }),
        db.pickupPerson.deleteMany({ where }),
        db.pickupSettings.deleteMany({ where }),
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
        where: { id: { in: members.map((m) => m.userId) }, schoolMemberships: { none: {} } },
      });
    }
  }
  await api?.app.close();
});

const png =
  "data:image/png;base64," +
  Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), randomBytes(40)]).toString("base64");

test("pickup people: parents add, the office approves; photos are validated and private", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const fake = await post("/school/pickup/people", tokens.parent, {
    student: ids.s1, name: "Raj Uncle", relation: "Uncle", phone: "9876543210",
    photo: "data:image/png;base64," + Buffer.from("<script>alert(1)</script>").toString("base64"),
  });
  assert.equal(fake.status, 400);
  assert.match(fake.json.message, /isn't the image type/);
  const added = await post("/school/pickup/people", tokens.parent, {
    student: ids.s1, name: "Raj Uncle", relation: "Uncle", phone: "9876543210", photo: png,
  });
  assert.equal(added.status, 200, JSON.stringify(added.json));
  const raj = added.json.pickupPeople.find((p) => p.name === "Raj Uncle");
  assert.equal(raj.status, "Pending approval");
  assert.equal(raj.photo, png);
  ids.raj = raj.id;
  // Another child's family can't add or see; the teacher can't approve.
  assert.equal((await post("/school/pickup/people", tokens.parent, { student: ids.s2, name: "X Y", relation: "Aunt", phone: "9876543211" })).status, 404);
  assert.equal((await post("/school/pickup/people/" + raj.id + "/approve", tokens.teacher)).status, 403);
  const approved = await post("/school/pickup/people/" + raj.id + "/approve", schools.a.admin);
  assert.equal(approved.json.pickupPeople.find((p) => p.id === raj.id).status, "Approved");
  // The photo never reaches the audit trail.
  const audit = await api.db.auditEvent.findMany({ where: { schoolId: schools.a.id, action: { startsWith: "data.Pickup" } } });
  assert.ok(audit.length > 0);
  assert.ok(audit.every((row) => !JSON.stringify(row.detail).includes("base64")));
});

test("passes: secrets shown once, hashed at rest; ID check, single use, lock after five wrong codes", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const { today, time } = clock();
  const issue = (body = {}) =>
    post("/school/pickup/passes", tokens.parent, {
      student: ids.s1, date: today, time, name: "Anu Aunt", relation: "Aunt", phone: "9876500000", ...body,
    });
  assert.equal((await post("/school/pickup/passes", tokens.teacher, { student: ids.s1, date: today, time, name: "A B", relation: "Aunt", phone: "9876500000" })).status, 403);
  const made = await issue();
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const { issued } = made.json;
  assert.match(issued.otp, /^\d{6}$/);
  assert.match(issued.code, /^PK-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.ok(issued.qr.startsWith("AMXP1." + issued.pass + "."));
  assert.equal((await issue()).status, 409, "one live pass per day");
  // Never stored or shown again.
  const secret = await api.db.pickupPassSecret.findFirst({ where: { passId: issued.pass } });
  assert.match(secret.otpHash, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(secret).includes(issued.otp));
  const again = (await pickup(tokens.parent)).json.passes.find((p) => p.id === issued.pass);
  assert.equal(again.otp, "");
  assert.equal(again.code, "");
  // A reissue invalidates the old secrets.
  const re = await post("/school/pickup/passes/" + issued.pass + "/reissue", tokens.parent);
  assert.equal(re.status, 200);
  const fresh = re.json.issued;
  assert.notEqual(fresh.otp + fresh.code, issued.otp + issued.code);

  // Check in, then try to hand over.
  const inn = await post("/school/pickup/gate/check-in", tokens.teacher, { student: ids.s1, method: "Parent", collector: ids.g });
  assert.equal(inn.status, 200, JSON.stringify(inn.json));
  assert.equal((await post("/school/pickup/gate/check-in", tokens.teacher, { student: ids.s1, method: "Parent", collector: ids.g })).status, 400);
  const verify = (secretValue, idChecked = true, token = tokens.teacher) =>
    post("/school/pickup/gate/verify", token, { student: ids.s1, secret: secretValue, idChecked });
  const noId = await verify(fresh.otp, false);
  assert.equal(noId.status, 400);
  assert.match(noId.json.message, /photo ID/);
  assert.equal((await verify(issued.otp)).status, 409, "the old OTP stopped working");
  assert.equal((await verify(issued.qr)).status, 409, "the old QR stopped working");
  assert.equal((await verify(fresh.qr, true, tokens.parent)).status, 403, "parents can't verify");
  // Two staff scan at once: exactly one hand-over.
  const [first, second] = await Promise.all([verify(fresh.qr), verify(fresh.otp)]);
  assert.equal([first, second].filter((r) => r.status === 200).length, 1);
  const done = (await pickup(tokens.parent)).json;
  const used = done.passes.find((p) => p.id === issued.pass);
  assert.equal(used.status, "Used");
  assert.equal(await api.db.pickupPassSecret.count({ where: { passId: issued.pass } }), 0, "secrets gone after use");
  assert.equal(done.gate.filter((g) => g.student === ids.s1 && g.kind === "out").length, 1);
  // The parent's bell: arrival and departure, each once.
  const bell = await api.db.inAppNotification.findMany({ where: { schoolId: schools.a.id, kind: "pickup" } });
  assert.ok(bell.some((n) => n.title === "Arrived safely"));
  assert.equal(bell.filter((n) => n.title === "Picked up").length, 1);

  // Lockout: an office-issued pass for the other child; five wrong codes lock it.
  const s2Pass = await post("/school/pickup/passes", schools.a.admin, {
    student: ids.s2, date: today, time, name: "Office Issued", relation: "Driver", phone: "9876500001",
  });
  assert.equal(s2Pass.status, 200, "the office may issue a pass");
  await post("/school/pickup/gate/check-in", schools.a.admin, { student: ids.s2, method: "School bus" });
  for (let i = 0; i < 4; i++) {
    const wrong = await post("/school/pickup/gate/verify", schools.a.admin, { student: ids.s2, secret: "000000", idChecked: true });
    assert.equal(wrong.status, 409);
    assert.match(wrong.json.message, /tries left/);
  }
  const locked = await post("/school/pickup/gate/verify", schools.a.admin, { student: ids.s2, secret: "PK-AAAA-AAAA", idChecked: true });
  assert.match(locked.json.message, /locked/);
  const right = await post("/school/pickup/gate/verify", schools.a.admin, { student: ids.s2, secret: s2Pass.json.issued.otp, idChecked: true });
  assert.equal(right.status, 409, "a locked pass refuses even the right code");
  assert.ok(await api.db.auditEvent.findFirst({ where: { schoolId: schools.a.id, action: "pickup.pass_locked" } }));
  assert.equal((await post("/school/pickup/passes/" + s2Pass.json.issued.pass + "/unlock", schools.a.admin, { reason: "no" })).status, 400);
  const unlocked = await post("/school/pickup/passes/" + s2Pass.json.issued.pass + "/unlock", schools.a.admin, { reason: "Parent confirmed by phone" });
  assert.equal(unlocked.status, 200);
  const ok = await post("/school/pickup/gate/verify", schools.a.admin, { student: ids.s2, secret: s2Pass.json.issued.code, idChecked: true });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
});

test("gate log: append-only, corrected by the office with a reason", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const view = (await pickup(schools.a.admin)).json;
  const out = view.gate.find((g) => g.student === ids.s1 && g.kind === "out");
  await assert.rejects(
    api.db.gateEvent.updateMany({ where: { schoolId: schools.a.id, id: out.id }, data: { person: "x" } }),
    /correction/,
  );
  assert.equal((await post("/school/pickup/gate/" + out.id + "/correct", tokens.teacher, { reason: "Wrong time" })).status, 403);
  const fixed = await post("/school/pickup/gate/" + out.id + "/correct", schools.a.admin, { reason: "Clock was wrong", time: "13:05" });
  assert.equal(fixed.status, 200, JSON.stringify(fixed.json));
  const now = fixed.json.gate.find((g) => g.student === ids.s1 && g.kind === "out");
  assert.equal(now.time, "13:05");
  assert.equal(now.corrected, "Clock was wrong");
  assert.equal(fixed.json.corrections[0].original.id, out.id);
  assert.equal((await post("/school/pickup/gate/" + out.id + "/correct", schools.a.admin, { reason: "Again please" })).status, 400);
  // Retention reports without deleting unless asked.
  const report = await post("/school/pickup/retention", schools.a.admin, { apply: false });
  assert.equal(report.status, 200);
  assert.equal(report.json.applied, false);
  assert.equal(report.json.gateEvents, 0);
});

test("transport: office manages the fleet; teachers and parents see only their children's vehicle", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const route = await post("/school/transport/routes", schools.a.admin, { name: "North loop", minutes: 35 });
  const routeId = route.json.routes[0].id;
  const stop = await post("/school/transport/stops", schools.a.admin, { route: routeId, name: "Clock Tower", am: "07:45", pm: "13:40", latitude: 30.3165, longitude: 78.0322 });
  assert.equal(stop.status, 200, JSON.stringify(stop.json));
  assert.equal((await post("/school/transport/stops", schools.a.admin, { route: routeId, name: "Half", am: "07:50", pm: "13:45", latitude: 30.1 })).status, 400);
  const stopId = stop.json.routes[0].stops[0].id;
  const vehicle = await post("/school/transport/vehicles", schools.a.admin, {
    number: "UK 07 PA 1234", label: "Bus 1", kind: "Bus", capacity: 1, driver: "Dev Driver",
    driverPhone: "9876511111", attendant: "Asha", attendantPhone: "9876522222", route: routeId,
    trackerProvider: "device", trackerId: "imei-" + suffix,
  });
  assert.equal(vehicle.status, 200, JSON.stringify(vehicle.json));
  const bus = vehicle.json.vehicles[0];
  assert.equal(bus.tracking.label, "Tracker mapped · no position received yet");
  await post("/school/transport/vehicles", schools.a.admin, {
    number: "UK07PA9999", label: "Van 2", kind: "Van", capacity: 8, driver: "Val Driver", driverPhone: "9876533333", route: routeId,
  });
  const dup = await post("/school/transport/vehicles", schools.b.admin, {
    number: "UK07PA0001", label: "Bus B", kind: "Bus", capacity: 8, driver: "B Driver", driverPhone: "9876544444",
    trackerProvider: "device", trackerId: "imei-" + suffix,
  });
  assert.equal(dup.status, 409, "a tracker feeds one vehicle platform-wide");
  assert.equal((await post("/school/transport/riders", schools.a.admin, { student: ids.s1, vehicle: bus.id, stop: stopId })).status, 200);
  assert.equal((await post("/school/transport/riders", schools.a.admin, { student: ids.s2, vehicle: bus.id, stop: stopId })).json.message, "This vehicle is full.");
  assert.equal((await post("/school/transport/riders", tokens.teacher, { student: ids.s1, vehicle: bus.id, stop: stopId })).status, 403);
  // Scoped views.
  const parent = (await transport(tokens.parent)).json;
  assert.deepEqual(parent.vehicles.map((v) => v.number), ["UK 07 PA 1234"]);
  assert.equal(parent.vehicles[0].driverPhone, "+91 98765 11111");
  assert.equal(parent.vehicles[0].tracker, "");
  assert.equal(parent.vehicles[0].trackerId, undefined);
  const teacher = (await transport(tokens.teacher)).json;
  assert.deepEqual(teacher.vehicles.map((v) => v.label), ["Bus 1"]);
  assert.equal((await transport(schools.a.admin)).json.vehicles.length, 2);
  // Trips: recorded once, notify parents, never check the child in.
  const gateBefore = await api.db.gateEvent.count({ where: { schoolId: schools.a.id } });
  const board = await post("/school/transport/trips", tokens.teacher, { student: ids.s1, kind: "Boarded" });
  assert.equal(board.status, 200, JSON.stringify(board.json));
  assert.equal((await post("/school/transport/trips", tokens.teacher, { student: ids.s1, kind: "Boarded" })).status, 409);
  assert.equal((await post("/school/transport/trips", tokens.parent, { student: ids.s1, kind: "Dropped at stop" })).status, 403);
  await post("/school/transport/trips", tokens.teacher, { student: ids.s1, kind: "Reached school" });
  assert.equal(await api.db.gateEvent.count({ where: { schoolId: schools.a.id } }), gateBefore);
  assert.equal(await api.db.inAppNotification.count({ where: { schoolId: schools.a.id, kind: "transport" } }), 1);
  // Muted by the parent: no drop-off notice.
  assert.equal((await put("/school/transport/preferences", tokens.parent, { boardDrop: false })).json.preferences.boardDrop, false);
  await post("/school/transport/trips", tokens.teacher, { student: ids.s1, kind: "Dropped at stop" });
  assert.equal(await api.db.inAppNotification.count({ where: { schoolId: schools.a.id, kind: "transport" } }), 1);
  // A real fix is stored only through the internal location service.
  const gps = api.app.get(TransportLocationService);
  assert.equal(await gps.record("device", "imei-" + suffix, { latitude: 999, longitude: 0, recordedAt: new Date().toISOString() }), "ignored");
  assert.equal(await gps.record("device", "imei-" + suffix, { latitude: 30.3, longitude: 78.0, speedKmh: 22, recordedAt: new Date().toISOString() }), "stored");
  assert.equal((await transport(schools.a.admin)).json.vehicles.find((v) => v.id === bus.id).tracking.status, "live");
  assert.equal(await gps.record("device", "unknown-" + suffix, { latitude: 1, longitude: 1, recordedAt: new Date().toISOString() }), "unknown tracker");
});

test("isolation, module switches and demo schools", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const other = (await pickup(schools.b.admin)).json;
  assert.equal(other.passes.length + other.pickupPeople.length + other.gate.length, 0);
  assert.equal((await post("/school/pickup/people/" + ids.raj + "/approve", schools.b.admin)).status, 404);
  assert.equal((await transport(schools.b.admin)).json.vehicles.filter((v) => v.label !== "Bus B").length, 0);
  // Switch pickup off for school B: refused; transport stays.
  const off = await call("/platform/schools/" + schools.b.id, {
    method: "PATCH", token: owner, body: { modules: productModules("preschool").filter((k) => k !== "pickup") },
  });
  assert.equal(off.status, 200, JSON.stringify(off.json));
  assert.equal((await pickup(schools.b.admin)).status, 403);
  assert.equal((await transport(schools.b.admin)).status, 200);
  // Privacy export: the linked parent and the office; never secrets, photos or trackers.
  const exp = (kind, token, student = ids.s1) => call("/school/" + kind + "/export/" + student, { token });
  const mine = await exp("pickup", tokens.parent);
  assert.equal(mine.status, 200, JSON.stringify(mine.json));
  assert.ok(mine.json.gateLog.length > 0 && mine.json.pickupPasses.length > 0);
  assert.doesNotMatch(JSON.stringify(mine.json), /"(otp|code|codeHash|qr|photo)"|base64/);
  const ride = await exp("transport", schools.a.admin);
  assert.equal(ride.json.transport.vehicle, "Bus 1 (UK 07 PA 1234)");
  assert.doesNotMatch(JSON.stringify(ride.json), /imei|tracker/i);
  assert.equal((await exp("pickup", tokens.teacher)).status, 403);
  assert.equal((await exp("pickup", tokens.parent, ids.s2)).status, 404);
  assert.equal((await exp("transport", schools.b.admin)).status, 404);
  // Demo schools keep their records in the browser.
  const demo = await post("/auth/login", undefined, { schoolCode: "PRE26", identifier: "preschool.family@example.test", password: "Demo@1234" });
  assert.equal(demo.status, 200);
  assert.equal((await pickup(demo.json.accessToken)).status, 409);
  assert.equal((await transport(demo.json.accessToken)).status, 409);
});

test("erasure: pickup people, photos and passes go; gate and trip records stay anonymised", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const asked = await post("/school/privacy/changes", tokens.parent, {
    changes: [{ table: "requests", record: { id: "del", student: ids.s1, kind: "Deletion", status: "Pending" } }],
  });
  assert.equal(asked.status, 200, JSON.stringify(asked.json));
  const done = await post("/school/privacy/changes", schools.a.admin, {
    changes: [{ table: "requests", record: { ...asked.json.requests[0], status: "Completed" } }],
  });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  const where = { schoolId: schools.a.id, studentMembershipId: ids.s1 };
  assert.equal(await api.db.pickupPerson.count({ where }), 0);
  assert.equal(await api.db.pickupPersonPhoto.count({ where: { schoolId: schools.a.id } }), 0);
  assert.equal(await api.db.pickupPass.count({ where }), 0);
  assert.equal(await api.db.transportRider.count({ where }), 0);
  const gate = await api.db.gateEvent.findMany({ where });
  assert.ok(gate.length >= 3);
  assert.ok(gate.every((g) => g.person === "[Erased]" && g.collectorId === null));
  const trips = await api.db.transportTripEvent.findMany({ where });
  assert.ok(trips.length && trips.every((row) => row.stopName === "[Erased]"));
  const bell = await api.db.inAppNotification.findMany({ where: { schoolId: schools.a.id, contextId: ids.s1 } });
  assert.ok(bell.length && bell.every((n) => n.body === "[Erased]"));
});
