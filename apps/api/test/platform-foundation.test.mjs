import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { startApi } from "./helpers.mjs";

// Phase 1 (Core SaaS): onboarding, email sign-in with a school chooser,
// switching, support sessions, suspension, plans and school scoping.
// Uses the seeded platform owner; every school it creates is deleted after.
const require = createRequire(import.meta.url);
const {
  CrossSchoolError,
  forSchool,
  scopeArgs,
} = require("../dist/common/tenant/tenant-scope.js");

let api;
let owner;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const adminEmail = "onboard-" + suffix + "@example.test";
const newPassword = "Welcome2026x";
const created = [];

const school = (letter) => ({
  name: "Onboard " + letter + " " + suffix,
  code: ("OB" + letter + suffix).toUpperCase().slice(0, 8),
  subdomain: "onboard-" + letter.toLowerCase() + "-" + suffix,
  location: "Pune",
  plan: "PROFESSIONAL",
  status: "TRIAL",
  primary: "#185483",
  tagline: "A test school",
  welcome: "Welcome.",
  adminName: "Test Admin",
  adminEmail,
});

before(async () => {
  api = await startApi();
  const login = await api.call("/auth/login", {
    method: "POST",
    body: { identifier: "platform.owner@example.test", password: "Demo@1234" },
  });
  seeded = login.status === 200;
  owner = login.json?.accessToken;
});

after(async () => {
  if (api) {
    const { db } = api;
    for (const id of created) {
      await db.schoolMembership.deleteMany({ where: { schoolId: id } });
      await db.role.deleteMany({ where: { schoolId: id } });
      await db.school.delete({ where: { id } });
    }
    const user = await db.user.findUnique({ where: { email: adminEmail } });
    if (user) {
      await db.authSession.deleteMany({ where: { userId: user.id } });
      await db.user.delete({ where: { id: user.id } });
    }
    await api.app.close();
  }
});

const platform = (path, options = {}) =>
  api.call("/platform" + path, { token: owner, ...options });

test("tenant scope adds the school to every query", () => {
  const a = "11111111-1111-1111-1111-111111111111";
  assert.deepEqual(
    scopeArgs("Role", "findUnique", { where: { id: "r1" } }, a),
    { where: { id: "r1", schoolId: a } },
  );
  assert.deepEqual(
    scopeArgs("Subject", "createMany", { data: [{ code: "M" }] }, a),
    { data: [{ code: "M", schoolId: a }] },
  );
  assert.deepEqual(scopeArgs("User", "findMany", { where: {} }, a), {
    where: {},
  });
  assert.throws(
    () => scopeArgs("Class", "updateMany", { where: { schoolId: "x" } }, a),
    CrossSchoolError,
  );
});

test("Super Admin onboards a school and its admin sets a password", async (t) => {
  if (!seeded) return t.skip("run npm run db:seed first");
  const denied = await api.call("/platform/schools", {
    method: "POST",
    body: school("A"),
  });
  assert.equal(denied.status, 401);

  const tooLight = await platform("/schools", {
    method: "POST",
    body: { ...school("A"), primary: "#ffff00" },
  });
  assert.equal(tooLight.status, 400);
  assert.match(tooLight.json.message, /too light/);

  const made = await platform("/schools", {
    method: "POST",
    body: school("A"),
  });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  created.push(made.json.school.id);
  assert.equal(made.json.invite, "invited");
  assert.equal(made.json.school.branding.code, school("A").code);

  const clash = await platform("/schools", {
    method: "POST",
    body: { ...school("A"), subdomain: "other-" + suffix },
  });
  assert.equal(clash.status, 409, "school codes are unique");

  const invite = api.outbox.findLast((item) => item.to === adminEmail);
  assert.match(invite.text, /expires in 72 hours/);
  const setup = await api.call("/auth/account/setup", {
    method: "POST",
    body: {
      schoolCode: school("A").code,
      identifier: adminEmail,
      code: /the code (\d{6})/.exec(invite.text)[1],
      newPassword,
    },
  });
  assert.equal(setup.status, 204, JSON.stringify(setup.json));

  const admin = await api.call("/auth/login", {
    method: "POST",
    body: {
      schoolCode: school("A").code,
      identifier: adminEmail,
      password: newPassword,
    },
  });
  assert.equal(admin.status, 200);
  assert.equal(admin.json.role, "school-admin");
  assert.equal(admin.json.plan.code, "PROFESSIONAL");
  assert.ok(admin.json.features.includes("fees"));
  assert.equal(admin.json.entitlementsEnforced, false);

  const found = await api.call("/schools/lookup/" + school("A").subdomain);
  assert.equal(found.status, 200);
  assert.equal(found.json.primary, "#185483");

  const listed = await platform("/schools");
  const row = listed.json.schools.find((item) => item.id === created[0]);
  assert.deepEqual(
    row.admins.map((item) => item.invitePending),
    [false],
  );
});

test("email sign-in offers a choice of schools, then switching", async (t) => {
  if (!seeded || !created[0]) return t.skip("needs the onboarded school");
  const second = await platform("/schools", {
    method: "POST",
    body: school("B"),
  });
  assert.equal(second.status, 201);
  created.push(second.json.school.id);
  assert.equal(second.json.invite, "added", "an existing account is added");

  const choose = await api.call("/auth/login", {
    method: "POST",
    body: { identifier: adminEmail, password: newPassword },
  });
  assert.equal(choose.status, 200);
  assert.equal(choose.json.chooseSchool, true);
  assert.equal(choose.cookie, undefined, "no session before choosing");
  assert.equal(choose.json.options.length, 2);

  const notMine = await api.call("/auth/select", {
    method: "POST",
    body: {
      selectionToken: choose.json.selectionToken,
      school: "platform",
    },
  });
  assert.equal(notMine.status, 403);

  const entered = await api.call("/auth/select", {
    method: "POST",
    body: { selectionToken: choose.json.selectionToken, school: created[1] },
  });
  assert.equal(entered.status, 200);
  assert.equal(entered.json.school.id, created[1]);

  const switched = await api.call("/auth/switch", {
    method: "POST",
    token: entered.json.accessToken,
    body: { school: created[0] },
  });
  assert.equal(switched.status, 200);
  assert.equal(switched.json.school.id, created[0]);
  const old = await api.call("/auth/me", { token: entered.json.accessToken });
  assert.equal(old.status, 401, "switching ends the previous session");
});

test("support sessions are time-limited, scoped and audited", async (t) => {
  if (!seeded || !created[0]) return t.skip("needs the onboarded school");
  const schoolRoute = await api.call("/school/branding", { token: owner });
  assert.equal(schoolRoute.status, 403, "a platform role isn't a school role");
  assert.equal((await api.call("/audit-events", { token: owner })).status, 200);

  const short = await platform("/support", {
    method: "POST",
    body: { schoolId: created[0], reason: "help" },
  });
  assert.equal(short.status, 400, "a reason is required");

  const support = await platform("/support", {
    method: "POST",
    body: { schoolId: created[0], reason: "Setting up the timetable together" },
  });
  assert.equal(support.status, 200);
  assert.equal(support.json.role, "school-admin");
  assert.equal(support.json.school.id, created[0]);
  assert.ok(new Date(support.json.support.endsAt) > new Date());
  const token = support.json.accessToken;

  // The web editor sends the branding fields without the slug.
  const branding = (await api.call("/school/branding", { token })).json;
  delete branding.slug;
  const saved = await api.call("/school/branding", {
    method: "PUT",
    token,
    body: { ...branding, tagline: "Updated during support" },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.tagline, "Updated during support");
  assert.equal(
    (await api.call("/platform/schools", { token })).status,
    403,
    "no platform console while supporting a school",
  );

  const events = await api.db.auditEvent.findMany({
    where: { schoolId: created[0], action: { startsWith: "platform.support" } },
  });
  assert.equal(events.length, 1);
  const edit = await api.db.auditEvent.findFirst({
    where: { schoolId: created[0], action: "school.branding_updated" },
  });
  assert.ok(edit.detail.supportSessionId, "support actions are marked");

  const ended = await api.call("/auth/support/end", { method: "POST", token });
  assert.equal(ended.status, 200);
  assert.equal(ended.json.role, "super-admin");
  assert.equal(ended.json.support, null);
  owner = ended.json.accessToken;
});

test("plans, feature switches and suspension", async (t) => {
  if (!seeded || !created[0]) return t.skip("needs the onboarded school");
  const id = created[0];
  const changed = await platform("/schools/" + id, {
    method: "PATCH",
    body: { plan: "STARTER", features: { fees: true } },
  });
  assert.equal(changed.status, 200);
  assert.ok(changed.json.school.features.includes("fees"));
  assert.ok(!changed.json.school.features.includes("online-tests"));
  const unknown = await platform("/schools/" + id, {
    method: "PATCH",
    body: { features: { teleport: true } },
  });
  assert.equal(unknown.status, 400);

  const admin = await api.call("/auth/login", {
    method: "POST",
    body: {
      schoolCode: school("A").code,
      identifier: adminEmail,
      password: newPassword,
    },
  });
  assert.equal(admin.status, 200);

  const suspended = await platform("/schools/" + id, {
    method: "PATCH",
    body: { isActive: false },
  });
  assert.equal(suspended.status, 200);
  const me = await api.call("/auth/me", { token: admin.json.accessToken });
  assert.equal(me.status, 401, "suspending a school ends its sessions");
  assert.equal(
    (await api.call("/schools/lookup/" + school("A").code)).status,
    404,
  );
  const support = await platform("/support", {
    method: "POST",
    body: { schoolId: id, reason: "Checking a suspended school" },
  });
  assert.equal(support.status, 400);
  await platform("/schools/" + id, {
    method: "PATCH",
    body: { isActive: true },
  });
});

test("school scope hides another school's rows", async (t) => {
  if (!seeded || created.length < 2) return t.skip("needs two schools");
  const [a, b] = created;
  const other = await api.db.schoolMembership.findFirst({
    where: { schoolId: b },
  });
  const scoped = forSchool(api.db, a);
  assert.equal(
    await scoped.schoolMembership.findUnique({ where: { id: other.id } }),
    null,
  );
  assert.equal(
    await scoped.schoolMembership.count({ where: { schoolId: a } }),
    1,
  );
  await assert.rejects(
    scoped.role.findMany({ where: { schoolId: b } }),
    CrossSchoolError,
  );
});

test("responses carry security headers", async () => {
  const response = await fetch(
    (await api.app.getUrl()).replace("[::1]", "127.0.0.1") + "/api/health",
  );
  assert.match(
    response.headers.get("content-security-policy") ?? "",
    /default-src 'none'/,
  );
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});
