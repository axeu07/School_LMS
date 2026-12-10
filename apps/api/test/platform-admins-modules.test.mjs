import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { startApi } from "./helpers.mjs";

// Custom client model: school-level module switches (always enforced) and
// Super Admin provisioning by the Platform Owner only.
const require = createRequire(import.meta.url);
const { PermissionsGuard } = require("../dist/modules/auth/guards.js");
const {
  REQUIRED_MODULE,
  REQUIRED_PERMISSIONS,
} = require("../dist/modules/auth/decorators.js");
const {
  accessibleModules,
  enabledModules,
  switchesFor,
} = require("../dist/modules/platform/modules.js");

let api;
let owner;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const adminEmail = "superadmin-" + suffix + "@example.test";
const ownerPassword = "Demo@1234";
let schoolId;

before(async () => {
  api = await startApi();
  const login = await api.call("/auth/login", {
    method: "POST",
    body: {
      identifier: "platform.owner@example.test",
      password: ownerPassword,
    },
  });
  seeded = login.status === 200;
  owner = login.json?.accessToken;
});

after(async () => {
  if (api) {
    const { db } = api;
    if (schoolId) {
      await db.schoolMembership.deleteMany({ where: { schoolId } });
      await db.role.deleteMany({ where: { schoolId } });
      await db.school.delete({ where: { id: schoolId } });
    }
    for (const email of [adminEmail, "modules-" + suffix + "@example.test"]) {
      const user = await db.user.findUnique({ where: { email } });
      if (user) {
        await db.authSession.deleteMany({ where: { userId: user.id } });
        await db.user.delete({ where: { id: user.id } });
      }
    }
    await api.app.close();
  }
});

function guardFor(metadata, auth) {
  const reflector = { getAllAndOverride: (key) => metadata[key] };
  const context = {
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({ getRequest: () => ({ auth }) }),
  };
  return () => new PermissionsGuard(reflector).canActivate(context);
}

test("module rules: foundation always on, custom choice exact", () => {
  const all = enabledModules(null);
  assert.ok(all.includes("fees") && all.includes("academics"));
  const chosen = enabledModules(switchesFor(["attendance", "fees"]));
  assert.ok(chosen.includes("academics"), "foundation modules stay on");
  assert.ok(chosen.includes("fees") && !chosen.includes("results"));
  assert.ok(enabledModules({ academics: false }).includes("academics"));
  // Plans narrow modules only when entitlements are enforced.
  const school = {
    moduleSwitches: null,
    plan: "STARTER",
    featureOverrides: {},
  };
  assert.ok(accessibleModules(school, false).includes("fees"));
  assert.ok(!accessibleModules(school, true).includes("fees"));
});

test("the module guard refuses a switched-off module", () => {
  const auth = {
    schoolId: "s1",
    isSuperAdmin: false,
    permissions: new Set(["fees.read"]),
    modules: new Set(["academics"]),
  };
  const check = guardFor(
    { [REQUIRED_MODULE]: "fees", [REQUIRED_PERMISSIONS]: ["fees.read"] },
    auth,
  );
  assert.throws(check, /isn't switched on/);
  auth.modules = new Set(["academics", "fees"]);
  assert.equal(check(), true);
});

test("Super Admin switches a school's modules", async (t) => {
  if (!seeded) return t.skip("run npm run db:seed first");
  const made = await api.call("/platform/schools", {
    method: "POST",
    token: owner,
    body: {
      name: "Modules " + suffix,
      code: ("MD" + suffix).toUpperCase(),
      subdomain: "modules-" + suffix,
      status: "ACTIVE",
      modules: ["attendance", "announcements"],
      adminName: "Module Admin",
      adminEmail: "modules-" + suffix + "@example.test",
    },
  });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  schoolId = made.json.school.id;
  assert.ok(made.json.school.modules.includes("attendance"));
  assert.ok(!made.json.school.modules.includes("fees"));

  const bad = await api.call("/platform/schools/" + schoolId, {
    method: "PATCH",
    token: owner,
    body: { modules: ["teleport"] },
  });
  assert.equal(bad.status, 400);
  const changed = await api.call("/platform/schools/" + schoolId, {
    method: "PATCH",
    token: owner,
    body: { modules: ["attendance", "fees"], settings: { houseSystem: true } },
  });
  assert.equal(changed.status, 200);
  assert.ok(changed.json.school.modules.includes("fees"));
  assert.ok(!changed.json.school.modules.includes("announcements"));
  assert.deepEqual(changed.json.school.settings, { houseSystem: true });

  const support = await api.call("/platform/support", {
    method: "POST",
    token: owner,
    body: { schoolId, reason: "Checking the module set-up" },
  });
  assert.ok(support.json.modules.includes("fees"));
  assert.ok(!support.json.modules.includes("announcements"));
  const ended = await api.call("/auth/support/end", {
    method: "POST",
    token: support.json.accessToken,
  });
  owner = ended.json.accessToken;
});

test("only the Platform Owner adds and removes Super Admins", async (t) => {
  if (!seeded) return t.skip("run npm run db:seed first");
  const me = await api.call("/auth/me", { token: owner });
  assert.equal(me.json.isPlatformOwner, true);

  const wrong = await api.call("/platform/admins", {
    method: "POST",
    token: owner,
    body: { name: "New Admin", email: adminEmail, currentPassword: "nope" },
  });
  assert.equal(wrong.status, 403, "the owner's password is asked again");
  const failed = await api.db.auditEvent.findFirst({
    where: { action: "auth.reauth_failed", userId: me.json.user.id },
    orderBy: { createdAt: "desc" },
  });
  assert.ok(failed);

  const added = await api.call("/platform/admins", {
    method: "POST",
    token: owner,
    body: {
      name: "New Admin",
      email: adminEmail,
      currentPassword: ownerPassword,
    },
  });
  assert.equal(added.status, 201, JSON.stringify(added.json));
  assert.equal(added.json.invite, "invited");
  const invite = api.outbox.findLast((item) => item.to === adminEmail);
  const code = /the code (\d{6})/.exec(invite.text)[1];
  const setup = await api.call("/auth/account/setup", {
    method: "POST",
    body: { identifier: adminEmail, code, newPassword: "SuperAdmin2026" },
  });
  assert.equal(setup.status, 204);

  const admin = await api.call("/auth/login", {
    method: "POST",
    body: { identifier: adminEmail, password: "SuperAdmin2026" },
  });
  assert.equal(admin.status, 200);
  assert.equal(admin.json.role, "super-admin");
  assert.equal(admin.json.isPlatformOwner, false);
  assert.equal(
    (await api.call("/platform/schools", { token: admin.json.accessToken }))
      .status,
    200,
  );
  const notOwner = await api.call("/platform/admins", {
    method: "POST",
    token: admin.json.accessToken,
    body: {
      name: "Another",
      email: "x-" + adminEmail,
      currentPassword: "SuperAdmin2026",
    },
  });
  assert.equal(notOwner.status, 403, "a Super Admin can't add Super Admins");

  const removed = await api.call(
    "/platform/admins/" + added.json.id + "/remove",
    {
      method: "POST",
      token: owner,
      body: { currentPassword: ownerPassword },
    },
  );
  assert.equal(removed.status, 204);
  const after = await api.call("/auth/me", { token: admin.json.accessToken });
  assert.equal(after.status, 401, "removal ends their platform session");
  const ownerSelf = await api.call(
    "/platform/admins/" + me.json.user.id + "/remove",
    {
      method: "POST",
      token: owner,
      body: { currentPassword: ownerPassword },
    },
  );
  assert.equal(ownerSelf.status, 400);
  const actions = (
    await api.db.auditEvent.findMany({
      where: {
        action: { in: ["platform.admin_added", "platform.admin_removed"] },
      },
      select: { detail: true, action: true },
    })
  ).filter((event) => event.detail?.adminId === added.json.id);
  assert.equal(actions.length, 2);
});
