import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { codeIn, startApi } from "./helpers.mjs";

// Phase 4B.3 health and 4B.5 emergency on the server: care models, record
// rules, privacy (no medical text in audit or notifications), notifications,
// isolation, the module switch and erasure. The notification kinds come
// from 20261212110000_preschool_care_notification_kinds. 4B.7 adds the
// coordinator scope and guardian erasure checks.
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");

let api;
let owner;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const password = "Health2026pw";
const email = (who) => "verify-health-" + who + "-" + suffix + "@example.test";
const gPhone = "+9197" + String(randomInt(10_000_000, 99_999_999));
const schools = {};
const ids = {};
const tokens = {};

const call = (path, options) => api.call(path, options);
const post = (path, token, body) => call(path, { method: "POST", token, body });
const put = (path, token, body) => call(path, { method: "PUT", token, body });
const get = (path, token) => call(path, { token });

async function onboard(key, productType) {
  const code = ("H" + key + suffix).toUpperCase();
  const adminEmail = email("admin-" + key);
  const made = await post("/platform/schools", owner, {
    name: "Verify health " + key + " " + suffix,
    code,
    subdomain: "verify-health-" + key + "-" + suffix,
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
  schools[key] = {
    id: made.json.school.id,
    code,
    admin: signed.json.accessToken,
  };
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
  await onboard("c", "school");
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
        table: "teachers",
        record: {
          id: "t",
          name: "Tara Teacher",
          email: email("teacher"),
          availability: "",
          status: "Active",
        },
      },
      {
        table: "sections",
        record: {
          id: "x",
          grade: "Nursery",
          name: "A",
          year: "y",
          capacity: "20",
          coordinator: "t",
          status: "Active",
        },
      },
      // 4B.7: a class teacher who coordinates B without teaching it.
      {
        table: "teachers",
        record: {
          id: "t2",
          name: "Cora Coordinator",
          email: email("coordinator"),
          availability: "",
          status: "Active",
        },
      },
      {
        table: "sections",
        record: {
          id: "z",
          grade: "Nursery",
          name: "B",
          year: "y",
          capacity: "20",
          coordinator: "t2",
          status: "Active",
        },
      },
      // Record access follows teaching allocations (AccessPolicyService).
      {
        table: "subjects",
        record: { id: "m", name: "Early Learning", code: "EL" },
      },
      {
        table: "allocations",
        record: { id: "al", teacher: "t", subject: "m", section: "x" },
      },
      {
        table: "students",
        record: { id: "s1", name: "Avery One", code: "VH-1" },
      },
      {
        table: "students",
        record: { id: "s2", name: "Bela Two", code: "VH-2" },
      },
      {
        table: "enrollments",
        record: { id: "e1", student: "s1", section: "x", status: "Enrolled" },
      },
      {
        table: "enrollments",
        record: { id: "e2", student: "s2", section: "z", status: "Enrolled" },
      },
      {
        table: "guardians",
        record: {
          id: "g",
          name: "Gita Guard",
          email: email("g"),
          phone: gPhone,
        },
      },
      {
        table: "links",
        record: {
          id: "l1",
          guardian: "g",
          student: "s1",
          relationship: "Parent",
          primary: "Yes",
        },
      },
    ],
  });
  assert.equal(built.status, 200, JSON.stringify(built.json));
  const doc = built.json;
  Object.assign(ids, {
    s1: doc.students.find((row) => row.code === "VH-1").id,
    s2: doc.students.find((row) => row.code === "VH-2").id,
    x: doc.sections.find((row) => row.name === "A").id,
    z: doc.sections.find((row) => row.name === "B").id,
    teacher: doc.teachers.find((row) => row.name === "Tara Teacher").id,
    guardian: doc.guardians[0].id,
  });
  await api.db.user.update({
    where: { email: email("teacher") },
    data: { passwordHash: await hashPassword(password) },
  });
  tokens.teacher = (
    await post("/auth/login", undefined, {
      schoolCode: schools.a.code,
      identifier: email("teacher"),
      password,
    })
  ).json.accessToken;
  await post("/auth/otp/request", undefined, {
    schoolCode: schools.a.code,
    phone: gPhone,
  });
  const sms = api.outbox.findLast(
    (m) => m.channel === "sms" && m.to === gPhone,
  );
  tokens.parent = (
    await post("/auth/otp/verify", undefined, {
      schoolCode: schools.a.code,
      phone: gPhone,
      code: codeIn(sms.text),
    })
  ).json.accessToken;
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
      // Incident reports are protected; a test school is removed with
      // triggers off for this one transaction (local superuser only).
      await db.$transaction([
        db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
        db.emergencyBroadcastRecipient.deleteMany({ where }),
        db.emergencyBroadcast.deleteMany({ where }),
        db.emergencyContact.deleteMany({ where }),
        db.emergencySettings.deleteMany({ where }),
        db.healthIncidentCorrection.deleteMany({ where }),
        db.healthIncident.deleteMany({ where }),
        db.healthAllergy.deleteMany({ where }),
        db.healthMedicine.deleteMany({ where }),
        db.healthVaccination.deleteMany({ where }),
        db.healthProfile.deleteMany({ where }),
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

/** A loaded profile as the web app sends it back (server-set fields left out). */
const asBody = ({ student, updatedAt, ...rest }) => (
  void student,
  void updatedAt,
  rest
);

const profile = {
  bloodGroup: "B+",
  conditions: "Mild asthma; inhaler in bag",
  allergies: [
    {
      id: "new-1",
      name: "Peanuts",
      severity: "Severe",
      reaction: "Hives",
      action: "Give the EpiPen and call us",
    },
  ],
  medicines: [
    {
      id: "new-2",
      name: "Salbutamol",
      dose: "2 puffs",
      time: "13:00",
      until: "2027-01-31",
      notes: "",
    },
  ],
  vaccinations: [{ id: "new-3", name: "MMR 2", due: "2027-02-01", given: "" }],
  doctor: { name: "Dr Mehra", clinic: "Doon Kids", phone: "0135 274 0211" },
};

test("health: parents keep the profile; teachers see care information only; cards are audited without content", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const saved = await put(
    "/school/health/profiles/" + ids.s1,
    tokens.parent,
    profile,
  );
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  const mine = saved.json.health.find((row) => row.student === ids.s1);
  assert.equal(mine.doctor.phone, "+911352740211", "stored in E.164");
  assert.equal(
    mine.medicines[0].authorisedAt,
    undefined,
    "entering is not authorising",
  );
  assert.equal(mine.vaccinations.length, 1);

  assert.equal(
    (await put("/school/health/profiles/" + ids.s1, tokens.teacher, profile))
      .status,
    403,
  );

  const staff = (await get("/school/health", tokens.teacher)).json;
  assert.deepEqual(
    staff.health.map((row) => row.student),
    [ids.s1],
    "own section only",
  );
  assert.equal(
    staff.health[0].vaccinations.length,
    0,
    "no vaccinations for teachers",
  );
  assert.equal(
    staff.health[0].conditions,
    "",
    "card details are read per child",
  );
  assert.equal(staff.health[0].allergies[0].name, "Peanuts");

  const card = await get("/school/health/cards/" + ids.s1, tokens.teacher);
  assert.equal(card.json.conditions, profile.conditions);
  assert.equal(card.json.vaccinations.length, 0);
  assert.equal(
    (await get("/school/health/cards/" + ids.s2, tokens.teacher)).status,
    404,
  );
  const viewed = await api.db.auditEvent.findFirst({
    where: { schoolId: schools.a.id, action: "health.card.viewed" },
  });
  assert.equal(viewed.detail.student, ids.s1);

  // The family's change reached the class teacher, without medical text.
  const notice = await api.db.inAppNotification.findFirst({
    where: {
      schoolId: schools.a.id,
      kind: "health",
      recipientMembershipId: ids.teacher,
    },
  });
  assert.ok(notice, "teacher notified");
  assert.doesNotMatch(notice.body, /Peanut|Salbutamol|asthma/i);

  // Explicit authorisation, cleared again when the medicine changes.
  const med = mine.medicines[0].id;
  assert.equal(
    (
      await post(
        "/school/health/profiles/" +
          ids.s1 +
          "/medicines/" +
          med +
          "/authorise",
        tokens.teacher,
      )
    ).status,
    403,
  );
  const ok = await post(
    "/school/health/profiles/" + ids.s1 + "/medicines/" + med + "/authorise",
    tokens.parent,
  );
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  const authorised = ok.json.health[0].medicines[0];
  assert.ok(authorised.authorisedAt);
  assert.equal(authorised.authorisedBy, "Gita Guard");
  const same = await put(
    "/school/health/profiles/" + ids.s1,
    tokens.parent,
    asBody(ok.json.health[0]),
  );
  assert.ok(
    same.json.health[0].medicines[0].authorisedAt,
    "unchanged medicine keeps it",
  );
  const changed = await put(
    "/school/health/profiles/" + ids.s1,
    tokens.parent,
    {
      ...asBody(same.json.health[0]),
      medicines: [{ ...same.json.health[0].medicines[0], dose: "3 puffs" }],
    },
  );
  assert.equal(
    changed.json.health[0].medicines[0].authorisedAt,
    undefined,
    "changed medicine needs it again",
  );

  // Medical values never reach the audit trail.
  const rows = await api.db.auditEvent.findMany({
    where: { schoolId: schools.a.id, action: { startsWith: "data.Health" } },
  });
  assert.ok(rows.length >= 4);
  const trail = JSON.stringify(rows.map((row) => row.detail));
  assert.doesNotMatch(trail, /Peanut|Salbutamol|asthma|Mehra|puffs|B\+/i);
  assert.match(trail, /\[private\]/);
});

test("incidents: staff report, parents are told and acknowledge once; reports never change, corrections are added", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const report = {
    student: ids.s1,
    time: "10:30",
    kind: "Minor injury",
    description: "Grazed knee on the slide steps during play.",
    action: "Cleaned and a plaster applied.",
  };
  assert.equal(
    (
      await post("/school/health/incidents", tokens.teacher, {
        ...report,
        student: ids.s2,
      })
    ).status,
    404,
  );
  const short = await post("/school/health/incidents", tokens.teacher, {
    ...report,
    description: "Fell",
  });
  assert.equal(
    short.json.message,
    "Describe what happened in at least 10 characters.",
  );
  const made = await post("/school/health/incidents", tokens.teacher, report);
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const incident = made.json.incidents[0];
  assert.equal(incident.reportedBy, "Tara Teacher");
  const told = await api.db.inAppNotification.findFirst({
    where: {
      schoolId: schools.a.id,
      kind: "health",
      contextId: incident.id,
      recipientMembershipId: ids.guardian,
    },
  });
  assert.ok(told);
  assert.doesNotMatch(told.body, /knee|plaster/i);

  const ack = await post(
    "/school/health/incidents/" + incident.id + "/acknowledge",
    tokens.parent,
    { note: "Thanks" },
  );
  assert.equal(ack.status, 200, JSON.stringify(ack.json));
  assert.equal(ack.json.incidents[0].status, "Acknowledged");
  const again = await post(
    "/school/health/incidents/" + incident.id + "/acknowledge",
    tokens.parent,
    { note: "" },
  );
  assert.equal(
    again.json.message,
    "You have already acknowledged this report.",
  );
  assert.ok(
    await api.db.inAppNotification.findFirst({
      where: {
        schoolId: schools.a.id,
        kind: "health",
        recipientMembershipId: ids.teacher,
        contextId: incident.id,
      },
    }),
    "reporter told",
  );

  const corrected = await post(
    "/school/health/incidents/" + incident.id + "/corrections",
    tokens.teacher,
    {
      note: "It was the left knee, not the right.",
    },
  );
  assert.equal(corrected.status, 201, JSON.stringify(corrected.json));
  const seen = (await get("/school/health", tokens.parent)).json.incidents[0];
  assert.equal(seen.corrections.length, 1);
  assert.equal(seen.description, report.description, "the report is unchanged");

  await assert.rejects(
    api.db.healthIncident.update({
      where: { id: incident.id },
      data: { description: "Changed text here" },
    }),
  );
  await assert.rejects(
    api.db.healthIncident.delete({ where: { id: incident.id } }),
  );
});

test("emergency: contacts in E.164 and order; alerts reach a fixed list, expire, and teachers reach own classes", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const add = (body) =>
    put("/school/emergency/contacts", tokens.parent, {
      student: ids.s1,
      ...body,
    });
  const first = await add({
    name: "Gita Guard",
    relation: "Mother",
    phone: "98200 11001",
  });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  const second = await add({
    name: "Uncle Ravi",
    relation: "Uncle",
    phone: "+44 20 7946 0958",
  });
  const contacts = second.json.contacts;
  assert.deepEqual(
    contacts.map((row) => row.phone),
    ["+919820011001", "+442079460958"],
  );
  const up = await post(
    "/school/emergency/contacts/" + contacts[1].id,
    tokens.parent,
    { change: "up" },
  );
  assert.deepEqual(
    up.json.contacts
      .sort((a, b) => a.priority - b.priority)
      .map((row) => row.name),
    ["Uncle Ravi", "Gita Guard"],
  );
  assert.equal(
    (await add({ name: "X Y", relation: "Friend", phone: "12" })).status,
    400,
  );
  await post("/school/emergency/contacts/" + contacts[0].id, tokens.parent, {
    change: "remove",
  });
  const last = await post(
    "/school/emergency/contacts/" + contacts[1].id,
    tokens.parent,
    { change: "remove" },
  );
  assert.equal(last.json.message, "Keep at least one emergency contact.");
  assert.equal(
    (
      await put("/school/emergency/contacts", tokens.teacher, {
        student: ids.s1,
        name: "A B",
        relation: "Aunt",
        phone: "9820011002",
      })
    ).status,
    403,
  );
  await put("/school/emergency/contacts", schools.a.admin, {
    student: ids.s2,
    name: "Office Kin",
    relation: "Aunt",
    phone: "9820011003",
  });
  const teacherView = (await get("/school/emergency", tokens.teacher)).json;
  assert.ok(
    teacherView.contacts.every((row) => row.student === ids.s1),
    "own sections only",
  );

  const alert = {
    title: "Early dismissal",
    message: "School closes at 12:30 today due to rain.",
    category: "Rain / weather",
  };
  assert.equal(
    (
      await post("/school/emergency/broadcasts", tokens.teacher, {
        ...alert,
        audience: ids.z,
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await post("/school/emergency/broadcasts", tokens.teacher, {
        ...alert,
        audience: "all",
      })
    ).status,
    400,
  );
  const sent = await post("/school/emergency/broadcasts", tokens.teacher, {
    ...alert,
    audience: ids.x,
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.json));
  const broadcast = sent.json.broadcasts[0];
  assert.deepEqual(broadcast.recipients, [ids.guardian]);
  assert.deepEqual(broadcast.channels, ["App"], "in-app only until Phase 5");
  assert.equal(
    Date.parse(broadcast.expiresAt) - Date.parse(broadcast.sentAt),
    24 * 3_600_000,
  );
  assert.ok(
    await api.db.inAppNotification.findFirst({
      where: {
        schoolId: schools.a.id,
        kind: "emergency",
        recipientMembershipId: null,
        contextId: broadcast.id,
      },
    }),
    "School Admin told of a teacher's alert",
  );
  const parentView = (await get("/school/emergency", tokens.parent)).json;
  assert.equal(parentView.broadcasts.length, 1);
  await post(
    "/school/emergency/broadcasts/" + broadcast.id + "/acknowledge",
    tokens.parent,
  );
  const counted = (await get("/school/emergency", tokens.teacher)).json
    .broadcasts[0];
  assert.deepEqual(counted.acks, [ids.guardian]);

  assert.equal(
    (
      await put("/school/emergency/settings", tokens.teacher, {
        broadcastExpiryHours: 2,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await put("/school/emergency/settings", schools.a.admin, {
        broadcastExpiryHours: 2,
      })
    ).status,
    200,
  );
  const office = await post("/school/emergency/broadcasts", schools.a.admin, {
    ...alert,
    audience: "all",
  });
  const short = office.json.broadcasts[0];
  assert.equal(
    Date.parse(short.expiresAt) - Date.parse(short.sentAt),
    2 * 3_600_000,
  );
  assert.equal(
    (
      await post(
        "/school/emergency/broadcasts/" + short.id + "/close",
        tokens.teacher,
      )
    ).status,
    400,
  );
  const closed = await post(
    "/school/emergency/broadcasts/" + short.id + "/close",
    schools.a.admin,
  );
  assert.equal(
    closed.json.broadcasts.find((row) => row.id === short.id).active,
    false,
  );
});

test("care modules: school isolation and the module switch", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  assert.equal(
    (await get("/school/health", schools.c.admin)).status,
    403,
    "School LMS: health is off",
  );
  assert.equal((await get("/school/emergency", schools.c.admin)).status, 403);
  assert.equal(
    (await get("/school/health/cards/" + ids.s1, schools.b.admin)).status,
    404,
  );
  assert.equal(
    (await put("/school/health/profiles/" + ids.s1, schools.b.admin, profile))
      .status,
    404,
  );
  assert.deepEqual(
    (await get("/school/health", schools.b.admin)).json.health,
    [],
  );
  assert.deepEqual(
    (await get("/school/emergency", schools.b.admin)).json.contacts,
    [],
  );
});

test("export and erasure: masked third parties; profile and contacts deleted, incidents anonymised", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const health = (await get("/school/health/export/" + ids.s1, tokens.parent))
    .json;
  assert.equal(health.profile.bloodGroup, "B+");
  assert.equal(health.incidents[0].reportedBy, "School staff");
  const emergency = (
    await get("/school/emergency/export/" + ids.s1, tokens.parent)
  ).json;
  assert.match(emergency.contacts[0].phone, /^•+ \d{4}$/);
  assert.equal(
    (await get("/school/health/export/" + ids.s1, tokens.teacher)).status,
    404,
  );

  assert.ok(
    (await api.db.emergencyBroadcastRecipient.count({
      where: { schoolId: schools.a.id, guardianMembershipId: ids.guardian },
    })) > 0,
    "the guardian was an alert recipient before erasure",
  );
  const asked = await post("/school/privacy/changes", tokens.parent, {
    changes: [
      {
        table: "requests",
        record: {
          id: "r1",
          student: ids.s1,
          kind: "Deletion",
          status: "Pending",
        },
      },
    ],
  });
  assert.equal(asked.status, 200, JSON.stringify(asked.json));
  const request = asked.json.requests[0];
  const done = await post("/school/privacy/changes", schools.a.admin, {
    changes: [
      { table: "requests", record: { ...request, status: "Completed" } },
    ],
  });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  const where = { schoolId: schools.a.id };
  // 4B.7 guardian erasure: s1 was Gita's only child, so her own care
  // records (alert acknowledgements and alert notifications) go too.
  assert.equal(
    await api.db.emergencyBroadcastRecipient.count({
      where: { ...where, guardianMembershipId: ids.guardian },
    }),
    0,
  );
  assert.equal(
    await api.db.inAppNotification.count({
      where: {
        ...where,
        recipientMembershipId: ids.guardian,
        kind: "emergency",
      },
    }),
    0,
  );
  assert.equal(
    await api.db.healthProfile.count({
      where: { ...where, studentMembershipId: ids.s1 },
    }),
    0,
  );
  assert.equal(await api.db.healthMedicine.count({ where }), 0);
  assert.equal(
    await api.db.emergencyContact.count({
      where: { ...where, studentMembershipId: ids.s1 },
    }),
    0,
  );
  const kept = await api.db.healthIncident.findMany({ where });
  assert.equal(kept.length, 1);
  assert.equal(kept[0].studentMembershipId, null);
  assert.equal(kept[0].description, "");
  assert.equal(kept[0].parentNote, null);
  assert.ok(kept[0].anonymisedAt);
  assert.equal(kept[0].kind, "Minor injury");
  assert.equal(await api.db.healthIncidentCorrection.count({ where }), 0);
});

test("4B.7: a class teacher who only coordinates a section sees its children", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  await api.db.user.update({
    where: { email: email("coordinator") },
    data: { passwordHash: await hashPassword(password) },
  });
  const coordinator = (
    await post("/auth/login", undefined, {
      schoolCode: schools.a.code,
      identifier: email("coordinator"),
      password,
    })
  ).json.accessToken;
  const added = await put("/school/emergency/contacts", schools.a.admin, {
    student: ids.s2,
    name: "Bina Two",
    relation: "Mother",
    phone: "98200 22002",
  });
  assert.equal(added.status, 200, JSON.stringify(added.json));
  const seen = (await get("/school/emergency", coordinator)).json;
  assert.ok(
    seen.contacts.some((row) => row.student === ids.s2),
    "the coordinated section's child is in scope",
  );
  const other = (await get("/school/emergency", tokens.teacher)).json;
  assert.ok(
    other.contacts.every((row) => row.student !== ids.s2),
    "a teacher of another section still can't see them",
  );
});
