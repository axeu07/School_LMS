import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/"))
      return next(
        new URL("../src/" + specifier.slice(2) + ".ts", import.meta.url).href,
        context,
      );
    if (
      specifier.startsWith("./") &&
      !specifier.endsWith(".ts") &&
      context.parentURL?.endsWith(".ts")
    )
      return next(specifier + ".ts", context);
    return next(specifier, context);
  },
});

// 4B.3 health and 4B.5 emergency: the care models shared with the API.
const health = await import("../src/services/care/health-model.ts");
const emergency = await import("../src/services/care/emergency-model.ts");
const { buildPreschoolSeed } =
  await import("../src/services/preschool-seed.ts");
const { academicDemoSeed } = await import("../src/services/academic-seed.ts");

const W = "westfield";
const now = "2026-11-26T09:00:00.000Z";
const records = academicDemoSeed.schools.westfield;
const school = buildPreschoolSeed("2026-11-26").schools.westfield;
const avery = "westfield-student-0";
const parent = { school: W, role: "parent", person: "westfield-parent" };
const teacher = { school: W, role: "teacher", person: "westfield-teacher" };
const admin = { school: W, role: "school-admin", person: "westfield-admin" };

test("medicines need a parent's explicit authorisation, kept only while unchanged", () => {
  const added = health.saveHealth(
    school,
    records,
    parent,
    avery,
    (p) => ({
      ...p,
      medicines: [
        ...p.medicines,
        {
          id: "m1",
          name: "Syrup",
          dose: "5 ml",
          time: "12:00",
          until: "2026-12-01",
          notes: "",
          authorisedAt: now,
        },
      ],
    }),
    now,
  );
  const med = () =>
    health.healthOf(added, avery).medicines.find((m) => m.id === "m1");
  assert.equal(med().authorisedAt, undefined, "never taken from the change");
  assert.throws(
    () => health.authoriseMedicine(added, records, teacher, avery, "m1", now),
    /Only a parent linked/,
  );
  const ok = health.authoriseMedicine(added, records, parent, avery, "m1", now);
  const authorised = health
    .healthOf(ok, avery)
    .medicines.find((m) => m.id === "m1");
  assert.equal(authorised.authorisedAt, now);
  assert.ok(health.medicineAuthorised(authorised));
  const same = health.saveHealth(ok, records, parent, avery, (p) => p, now);
  assert.ok(
    health.healthOf(same, avery).medicines.find((m) => m.id === "m1")
      .authorisedAt,
  );
  const changed = health.saveHealth(
    ok,
    records,
    parent,
    avery,
    (p) => ({
      ...p,
      medicines: p.medicines.map((m) =>
        m.id === "m1" ? { ...m, dose: "10 ml" } : m,
      ),
    }),
    now,
  );
  assert.equal(
    health.healthOf(changed, avery).medicines.find((m) => m.id === "m1")
      .authorisedAt,
    undefined,
  );
});

test("teachers see care information without vaccinations; families and the office see them", () => {
  const forTeacher = health.healthView(school, records, teacher);
  assert.ok(forTeacher.health.length > 0);
  assert.ok(forTeacher.health.every((p) => p.vaccinations.length === 0));
  const forParent = health.healthView(school, records, parent);
  assert.ok(forParent.health.some((p) => p.vaccinations.length > 0));
  assert.ok(
    forParent.health.every((p) =>
      ["westfield-student-0", "westfield-student-1"].includes(p.student),
    ),
  );
  assert.equal(health.seesVaccinations(admin), true);
});

test("incident corrections are added as dated notes; the report stays as it was", () => {
  const report = school.incidents.find((i) => i.student === avery);
  assert.throws(
    () =>
      health.correctIncident(
        school,
        records,
        parent,
        report.id,
        "Left knee",
        now,
      ),
    /teachers or the school office/,
  );
  assert.throws(
    () => health.correctIncident(school, records, teacher, report.id, "x", now),
    /5 to 500/,
  );
  const next = health.correctIncident(
    school,
    records,
    teacher,
    report.id,
    "It was the left knee.",
    now,
  );
  const row = next.incidents.find((i) => i.id === report.id);
  assert.equal(row.description, report.description);
  assert.deepEqual(
    row.corrections.map((c) => c.note),
    ["It was the left knee."],
  );
});

test("contacts are stored in E.164 with India as the default country", () => {
  const next = emergency.saveContact(
    school,
    records,
    parent,
    {
      student: avery,
      name: "Uncle Ravi",
      relation: "Uncle",
      phone: "+44 20 7946 0958",
    },
    "c-uk",
  );
  assert.equal(
    next.contacts.find((c) => c.id === "c-uk").phone,
    "+442079460958",
  );
  const india = emergency.saveContact(
    school,
    records,
    parent,
    {
      student: avery,
      name: "Aunt Mira",
      relation: "Aunt",
      phone: "98200 11001",
    },
    "c-in",
  );
  assert.equal(
    india.contacts.find((c) => c.id === "c-in").phone,
    "+919820011001",
  );
  assert.equal(health.phoneLabel("+919820011001"), "+91 98200 11001");
  assert.throws(
    () =>
      emergency.saveContact(school, records, parent, {
        student: avery,
        name: "X Y",
        relation: "Friend",
        phone: "12",
      }),
    /valid phone/,
  );
});

test("broadcasts fix their families when sent, expire, and count acknowledgements from those families", () => {
  const sent = emergency.sendBroadcast(
    { contacts: [], broadcasts: [] },
    records,
    admin,
    {
      title: "Early closure",
      message: "School closes at noon today.",
      category: "Early closure",
      audience: "all",
      channels: ["SMS", "Fax"],
    },
    now,
    "b1",
    2,
  );
  const alert = sent.broadcasts[0];
  assert.deepEqual(alert.channels, ["App", "SMS"], "only known channels");
  assert.deepEqual(
    alert.recipients,
    emergency.broadcastFamilies(records, "all"),
  );
  assert.equal(Date.parse(alert.expiresAt) - Date.parse(now), 2 * 3_600_000);
  assert.ok(emergency.broadcastLive(alert, now));
  assert.ok(
    !emergency.broadcastLive(alert, "2026-11-26T11:00:01.000Z"),
    "expired",
  );
  // A family linked later is not on the fixed list.
  const later = {
    ...records,
    links: [
      ...records.links,
      {
        id: "l-new",
        guardian: "new-family",
        student: avery,
        relationship: "Parent",
        primary: "No",
      },
    ],
  };
  assert.ok(!emergency.recipientsOf(later, alert).includes("new-family"));
  const acked = emergency.acknowledgeBroadcast(sent, records, parent, "b1");
  assert.deepEqual(emergency.acknowledgedBy(records, acked.broadcasts[0]), [
    "westfield-parent",
  ]);
});

test("exports mask third parties: staff by role, contact numbers by their last digits", () => {
  const h = health.healthExport(school, avery);
  assert.ok(h.profile);
  assert.ok(h.incidents.every((i) => i.reportedBy === "School staff"));
  const e = emergency.emergencyExport(school, records, avery);
  assert.ok(e.contacts.length > 0);
  assert.ok(e.contacts.every((c) => /^•+ \d{4}$/.test(c.phone)));
});
