import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { startApi } from "./helpers.mjs";

// Product types: one platform sells the School LMS, the Preschool LMS and
// custom LMS builds. A product sets a school's defaults only; the Super Admin
// customises each school; modules and sign-in roles are enforced.
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");
const {
  enabledModules,
  moduleCatalog,
  productModules,
  readSwitches,
  switchesFor,
} = require("../dist/modules/platform/modules.js");
const {
  demoSchoolModulesOn,
  demoSchoolProducts,
} = require("../dist/modules/platform/lms/product-model.js");
const {
  effectiveExperience,
  productCatalog,
} = require("../dist/modules/platform/products.js");

let api;
let owner;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const password = "Product2026pw";
const schools = {};
const email = (name) =>
  "verify-product-" + name + "-" + suffix + "@example.test";
const call = (path, options) => api.call(path, options);
const post = (path, token, body) => call(path, { method: "POST", token, body });
const patch = (id, body) =>
  call("/platform/schools/" + id, { method: "PATCH", token: owner, body });
const summary = async (id) =>
  (await call("/platform/schools", { token: owner })).json.schools.find(
    (row) => row.id === id,
  );
const preschoolOff = [
  "assignments",
  "results",
  "online-tests",
  "courses",
  "doubt-board",
  "insights",
  "ai-tools",
];

async function onboard(key, body) {
  const code = ("VP" + key + suffix).toUpperCase().slice(0, 8);
  const adminEmail = email("admin-" + key);
  const made = await post("/platform/schools", owner, {
    name: "Product " + key + " " + suffix,
    code,
    subdomain: "verify-product-" + key + "-" + suffix,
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
    created: made.json.school,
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
  await onboard("p", { productType: "preschool" });
  await onboard("c", {
    productType: "custom",
    modules: ["attendance", "fees"],
  });
  await onboard("s", {});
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

test("product rules: the School LMS is exactly the previous behaviour; others set defaults only", () => {
  const standard = Object.entries(moduleCatalog)
    .filter(([, info]) => info.foundation || !info.custom)
    .map(([key]) => key);
  assert.deepEqual(enabledModules(null), standard, "no product: as before");
  assert.deepEqual(productModules("school"), standard);
  assert.deepEqual(
    enabledModules({ fees: false }, "school"),
    enabledModules({ fees: false }),
  );
  // Phase 4C: the Custom LMS starts with alumni off (approved default).
  assert.deepEqual(
    productModules("custom"),
    standard.filter((key) => key !== "alumni"),
  );
  const preschool = productModules("preschool");
  for (const key of preschoolOff) assert.ok(!preschool.includes(key), key);
  for (const key of [
    "academics",
    "people",
    "privacy",
    "audit",
    "attendance",
    "fees",
    "calendar",
    "messages",
    "leave",
  ])
    assert.ok(preschool.includes(key), key);
  // Switches are differences from the product's defaults.
  assert.deepEqual(switchesFor(preschool, "preschool"), {});
  assert.deepEqual(switchesFor([...preschool, "results"], "preschool"), {
    results: true,
  });
  assert.ok(enabledModules({ results: true }, "preschool").includes("results"));
  // Unknown products fall back to the School LMS.
  assert.deepEqual(productModules("nonsense"), standard);
  assert.deepEqual(effectiveExperience("preschool", null), {
    signInRoles: ["teacher", "parent"],
    dashboard: "preschool",
  });
  assert.deepEqual(effectiveExperience("school", { signInRoles: ["parent"] }), {
    signInRoles: ["parent"],
    dashboard: "standard",
  });
  assert.deepEqual(Object.keys(productCatalog), [
    "school",
    "preschool",
    "custom",
  ]);
});

test("care modules: on for the Preschool LMS, available to any product, flagged until on the server", () => {
  const care = ["daily-diary", "pickup", "health", "transport", "emergency"];
  // Care modules whose server backend is built (no longer pending).
  const serverBacked = new Set([
    // 4B.2 daily diary
    "daily-diary",
    // 4B.3 health and 4B.5 emergency
    "health",
    "emergency",
    // 4B.4 pickup and 4B.6 transport
    "pickup",
    "transport",
  ]);
  for (const key of care) {
    assert.equal(moduleCatalog[key].custom, true, key);
    assert.equal(
      !!moduleCatalog[key].pending,
      !serverBacked.has(key),
      key +
        (serverBacked.has(key) ? " is server-backed" : " has no backend yet"),
    );
    assert.ok(productModules("preschool").includes(key), key);
    assert.ok(!productModules("school").includes(key), key);
    assert.ok(!productModules("custom").includes(key), key);
  }
  // Sold independently: a School LMS can add one care module on its own.
  const withBus = enabledModules({ transport: true }, "school");
  assert.ok(withBus.includes("transport"));
  assert.ok(!withBus.includes("daily-diary"));
  assert.deepEqual(switchesFor(withBus, "school"), { transport: true });
  // A preschool can drop one, keeping the rest.
  assert.deepEqual(
    switchesFor(
      productModules("preschool").filter((key) => key !== "health"),
      "preschool",
    ),
    { health: false },
  );
  // No other module claims to be unbuilt.
  assert.deepEqual(
    Object.entries(moduleCatalog)
      .filter(([, info]) => info.pending)
      .map(([key]) => key),
    care.filter((key) => !serverBacked.has(key)),
  );
});

test("demo sign-ins follow each demo school's product", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const demo = (schoolCode, identifier) =>
    post("/auth/login", undefined, {
      schoolCode,
      identifier,
      password: "Demo@1234",
    });
  // The preschool demo: children don't sign in; parents get care modules.
  assert.equal((await demo("PRE26", "ST-1")).status, 401);
  const parent = await demo("PRE26", "preschool.family@example.test");
  assert.equal(parent.status, 200, JSON.stringify(parent.json));
  assert.equal(parent.json.school.name, "Oak & Ivy Demo");
  assert.equal(parent.json.product, "preschool");
  assert.ok(parent.json.modules.includes("daily-diary"));
  assert.ok(!parent.json.modules.includes("assignments"));
  // The K-12 demo: students sign in; no care modules unless switched on.
  const student = await demo("SSD26", "ST-1");
  assert.equal(student.status, 200, JSON.stringify(student.json));
  assert.equal(student.json.product, "school");
  assert.ok(student.json.modules.includes("assignments"));
  assert.ok(!student.json.modules.includes("daily-diary"));
});

test("demo schools run as the product the browser demo shows", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const demo = await api.db.school.findMany({
    where: { isDemo: true },
    select: {
      slug: true,
      productType: true,
      experience: true,
      moduleSwitches: true,
    },
  });
  assert.ok(demo.length >= 3);
  for (const school of demo) {
    // Same product as services/product-model.ts in the web app, and no
    // stored choices: the product's defaults, as the demo shows them, plus
    // any module the demo shows samples of (the Oak & Ivy Demo's CRM).
    assert.equal(school.productType, demoSchoolProducts[school.slug]);
    assert.equal(school.experience, null);
    const extra = demoSchoolModulesOn[school.slug] ?? [];
    assert.deepEqual(
      [...enabledModules(school.moduleSwitches, school.productType)].sort(),
      [...new Set([...productModules(school.productType), ...extra])].sort(),
    );
  }
  // The K-12 demo schools keep exactly the School LMS's previous defaults.
  for (const school of demo.filter((row) => row.productType === "school"))
    assert.deepEqual(
      enabledModules(school.moduleSwitches, "school"),
      enabledModules(school.moduleSwitches),
    );
  assert.ok(demo.some((row) => row.productType === "preschool"));
});

test("onboarding: the product fills in the defaults; choices are stored as differences", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const p = schools.p.created;
  assert.equal(p.productType, "preschool");
  assert.equal(p.productName, "Preschool LMS");
  assert.deepEqual(p.modules, productModules("preschool"));
  assert.deepEqual(p.moduleSwitches, {});
  assert.deepEqual(p.experience, {
    signInRoles: ["teacher", "parent"],
    dashboard: "preschool",
  });
  assert.deepEqual(p.experienceChoices, {});

  const c = schools.c.created;
  assert.equal(c.productType, "custom");
  assert.deepEqual(c.modules, [
    "academics",
    "people",
    "privacy",
    "audit",
    "attendance",
    "fees",
  ]);

  const s = schools.s.created;
  assert.equal(s.productType, "school");
  assert.deepEqual(s.modules, productModules("school"));
  assert.deepEqual(s.experience.signInRoles, ["teacher", "student", "parent"]);

  const audit = await api.db.auditEvent.findFirst({
    where: { schoolId: schools.p.id, action: "platform.school_created" },
  });
  assert.equal(audit.detail.productType, "preschool");
  assert.deepEqual(audit.detail.modules, productModules("preschool"));

  const catalog = await call("/platform/catalog", { token: owner });
  assert.deepEqual(
    catalog.json.products.preschool.modules,
    productModules("preschool"),
  );
  assert.equal(catalog.json.dashboards.preschool.available, true);
  const unknown = await post("/platform/schools", owner, {
    name: "Product x " + suffix,
    code: ("VPX" + suffix).toUpperCase().slice(0, 8),
    subdomain: "verify-product-x-" + suffix,
    status: "ACTIVE",
    adminName: "Admin x",
    adminEmail: email("admin-x"),
    productType: "gym",
  });
  assert.equal(unknown.status, 400);
  assert.match(JSON.stringify(unknown.json.message), /productType/);
});

test("modules: a preschool's switched-off modules are refused; its own work", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const me = await call("/auth/me", { token: schools.p.admin });
  assert.equal(me.json.product, "preschool");
  assert.deepEqual(me.json.experience.signInRoles, ["teacher", "parent"]);
  assert.ok(!me.json.modules.includes("assignments"));
  const blocked = await post("/school/assignments/changes", schools.p.admin, {
    changes: [],
  });
  assert.equal(blocked.status, 403);
  assert.equal(
    (await call("/school/fees", { token: schools.p.admin })).status,
    200,
  );
  assert.equal(
    (await call("/school/academics", { token: schools.p.admin })).status,
    200,
  );
  // The School LMS school, same build: assignments open.
  assert.notEqual(
    (
      await post("/school/assignments/changes", schools.s.admin, {
        changes: [],
      })
    ).status,
    403,
  );
});

test("sign-in roles: children don't sign in at a preschool until the Super Admin allows it", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const built = await post("/school/academics/changes", schools.p.admin, {
    changes: [
      {
        table: "students",
        record: { id: "kid", name: "Kiran Kid", code: "K-1" },
      },
    ],
  });
  assert.equal(built.status, 200, JSON.stringify(built.json));
  const kid = built.json.students.find((row) => row.code === "K-1");
  const member = await api.db.schoolMembership.findUnique({
    where: { id: kid.id },
    select: { userId: true },
  });
  await api.db.user.update({
    where: { id: member.userId },
    data: { passwordHash: await hashPassword(password) },
  });
  const login = () =>
    post("/auth/login", undefined, {
      schoolCode: schools.p.code,
      identifier: "K-1",
      password,
    });
  assert.equal((await login()).status, 401, "not offered");
  const codes = await post("/school/accounts/invite", schools.p.admin, {
    kind: "student",
    ids: [kid.id],
  });
  assert.equal(codes.status, 400);
  assert.match(codes.json.message, /Students don't sign in at this school/);

  // The Super Admin lets students sign in at this school only.
  let changed = await patch(schools.p.id, {
    signInRoles: ["teacher", "student", "parent"],
  });
  assert.equal(changed.status, 200, JSON.stringify(changed.json));
  assert.deepEqual(changed.json.school.experienceChoices, {
    signInRoles: ["teacher", "student", "parent"],
  });
  const opened = await login();
  assert.equal(opened.status, 200, JSON.stringify(opened.json));
  const token = opened.json.accessToken;
  assert.equal((await call("/auth/me", { token })).status, 200);

  // Switched off again: the open session stops at its next request.
  changed = await patch(schools.p.id, { signInRoles: ["teacher", "parent"] });
  assert.equal(changed.status, 200);
  assert.deepEqual(changed.json.school.experienceChoices, {});
  assert.equal((await call("/auth/me", { token })).status, 401);
  assert.equal((await login()).status, 401);
});

test("changing product keeps the school's setup; applying defaults replaces it", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const id = schools.p.id;
  const before = await summary(id);
  let changed = await patch(id, { productType: "school" });
  assert.equal(changed.status, 200, JSON.stringify(changed.json));
  let school = changed.json.school;
  assert.equal(school.productType, "school");
  assert.deepEqual(school.modules, before.modules, "modules kept");
  assert.deepEqual(
    school.experience,
    before.experience,
    "sign-in and dashboard kept",
  );
  assert.deepEqual(school.experienceChoices, {
    signInRoles: ["teacher", "parent"],
    dashboard: "preschool",
  });
  const kept = await call("/auth/me", { token: schools.p.admin });
  assert.equal(kept.status, 200, "the School Admin stays signed in");

  changed = await patch(id, { applyDefaults: true });
  school = changed.json.school;
  assert.equal(changed.status, 200);
  assert.deepEqual(school.modules, productModules("school"));
  assert.deepEqual(school.moduleSwitches, {});
  assert.deepEqual(school.experienceChoices, {});
  assert.equal(school.experience.dashboard, "standard");

  // Back to a preschool with its defaults; dependencies are still checked.
  changed = await patch(id, { productType: "preschool", applyDefaults: true });
  assert.equal(changed.status, 200);
  assert.deepEqual(changed.json.school.modules, productModules("preschool"));
  const broken = await patch(id, {
    modules: productModules("preschool").filter((key) => key !== "attendance"),
  });
  assert.equal(broken.status, 400);
  assert.match(
    broken.json.message,
    /Attendance can't be switched off while Leave management is on/,
  );

  const audit = await api.db.auditEvent.findMany({
    where: { schoolId: id, action: "platform.school_updated" },
    orderBy: { createdAt: "asc" },
  });
  assert.ok(audit.some((row) => row.detail.changed.includes("productType")));
  assert.ok(audit.some((row) => row.detail.changed.includes("experience")));
});

test("only Super Admins change products; schools stay isolated", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const asAdmin = await call("/platform/schools/" + schools.p.id, {
    method: "PATCH",
    token: schools.p.admin,
    body: { productType: "school" },
  });
  assert.equal(asAdmin.status, 403);
  assert.equal(
    (await call("/platform/catalog", { token: schools.p.admin })).status,
    403,
  );
  // Each school's audit trail holds only its own events.
  const events = await call("/audit-events?limit=200", {
    token: schools.p.admin,
  });
  assert.equal(events.status, 200);
  assert.ok(events.json.events.length > 0);
  assert.ok(events.json.events.every((row) => row.schoolId === schools.p.id));
  // A preschool's change never touches another school's configuration.
  const other = await summary(schools.c.id);
  assert.equal(other.productType, "custom");
  assert.deepEqual(other.modules, [
    "academics",
    "people",
    "privacy",
    "audit",
    "attendance",
    "fees",
  ]);
  assert.deepEqual(readSwitches(other.moduleSwitches), other.moduleSwitches);
});
