import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { startApi } from "./helpers.mjs";

// Vendors: the Vendor sign-in and what it can't reach, orders whose status
// both sides move, the live chat (server-sent events), unread counts, and
// isolation between vendors and between schools.
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");
const {
  nextStatuses,
  orderStatuses,
} = require("../dist/modules/vendors/vendor-rules.js");

let api;
let base;
let owner;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const password = "Vendor2026pw";
const email = (who) => "verify-vendor-" + who + "-" + suffix + "@example.test";
const schools = {};
const vendors = {};
const tokens = {};
const call = (path, options) => api.call(path, options);
const get = (path, token) => call(path, { token });
const post = (path, token, body) => call(path, { method: "POST", token, body });
const put = (path, token, body) => call(path, { method: "PUT", token, body });
const login = (code, identifier) =>
  post("/auth/login", undefined, { schoolCode: code, identifier, password });
const setPassword = async (address) =>
  api.db.user.update({
    where: { email: address },
    data: { passwordHash: await hashPassword(password) },
  });

async function onboard(key) {
  const code = ("VV" + key + suffix).toUpperCase().slice(0, 8);
  const made = await post("/platform/schools", owner, {
    name: "Vendors " + key + " " + suffix,
    code,
    subdomain: "verify-vendor-" + key + "-" + suffix,
    status: "ACTIVE",
    adminName: "Admin " + key,
    adminEmail: email("admin-" + key),
    productType: "school",
  });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  await setPassword(email("admin-" + key));
  schools[key] = {
    id: made.json.school.id,
    code,
    admin: (await login(code, email("admin-" + key))).json.accessToken,
  };
}

const details = (who, company, extra = {}) => ({
  company,
  category: "Books",
  name: "Contact " + who,
  email: email(who),
  active: true,
  ...extra,
});

/** Opens the live stream; `next(type)` waits for the next matching event. */
async function listen(token) {
  const stop = new AbortController();
  const response = await fetch(base + "/school/vendors/stream", {
    headers: { authorization: "Bearer " + token },
    signal: stop.signal,
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/event-stream/);
  const events = [];
  const waiting = [];
  let ended = false;
  const done = (async () => {
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let cut;
      while ((cut = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        const name = /^event: (.*)$/m.exec(block)?.[1];
        const data = /^data: (.*)$/m.exec(block)?.[1];
        if (!name) continue;
        events.push({ name, ...JSON.parse(data ?? "{}") });
        waiting.splice(0).forEach((wake) => wake());
      }
    }
  })()
    .catch(() => {})
    .finally(() => {
      ended = true;
      waiting.splice(0).forEach((wake) => wake());
    });
  const until = async (match) => {
    const limit = Date.now() + 5_000;
    for (;;) {
      const index = events.findIndex(match);
      if (index >= 0) return events.splice(index, 1)[0];
      assert.ok(Date.now() < limit, "no live event arrived");
      await new Promise((wake) => {
        const timer = setTimeout(wake, 250);
        waiting.push(() => {
          clearTimeout(timer);
          wake();
        });
      });
    }
  };
  await until((item) => item.name === "ready");
  return {
    events,
    next: (type) => until((item) => item.type === type),
    async ended() {
      await Promise.race([done, new Promise((r) => setTimeout(r, 5_000))]);
      return ended;
    },
    close: () => stop.abort(),
  };
}

before(async () => {
  api = await startApi();
  base = (await api.app.getUrl()).replace("[::1]", "127.0.0.1") + "/api";
  const signed = await post("/auth/login", undefined, {
    identifier: "platform.owner@example.test",
    password: "Demo@1234",
  });
  seeded = signed.status === 200;
  if (!seeded) return;
  owner = signed.json.accessToken;
  await onboard("a");
  await onboard("b");
  for (const [who, company] of [
    ["books", "Sharma Book Depot"],
    ["uniforms", "Smart Uniforms"],
  ]) {
    const saved = await put(
      "/school/vendors/members",
      schools.a.admin,
      details(who, company),
    );
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    vendors[who] = saved.json.vendors.find((v) => v.company === company).id;
    await setPassword(email(who));
    const entered = await login(schools.a.code, email(who));
    assert.equal(entered.json.role, "vendor", JSON.stringify(entered.json));
    tokens[who] = entered.json.accessToken;
  }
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
        db.vendorMessage.deleteMany({ where }),
        db.vendorOrderEvent.deleteMany({ where }),
        db.vendorOrderItem.deleteMany({ where }),
        db.vendorOrder.deleteMany({ where }),
        db.vendorProfile.deleteMany({ where }),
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

const needsSeed = (t) => !seeded && t.skip("Run db:seed first.");
const order = (vendor, extra = {}) => ({
  vendor,
  title: "Books for Class 1",
  category: "Books",
  forClass: "Class 1",
  items: [
    { name: "English reader", quantity: 40, unit: "pcs", unitPrice: 150 },
    { name: "Maths workbook", quantity: 40, unitPrice: 120 },
  ],
  ...extra,
});
async function placed(vendor = vendors.books, extra) {
  const made = await post(
    "/school/vendors/orders",
    schools.a.admin,
    order(vendor, extra),
  );
  assert.equal(made.status, 200, JSON.stringify(made.json));
  return made.json.orders.reduce((a, b) => (a.number > b.number ? a : b));
}
const move = (id, token, status, note) =>
  post("/school/vendors/orders/" + id + "/status", token, { status, note });

test("status rules: each side moves only its own part, and never back", () => {
  assert.deepEqual(nextStatuses("Packed", "vendor"), [
    "Dispatched",
    "Out for delivery",
    "Delivered",
  ]);
  assert.ok(nextStatuses("Placed", "vendor").includes("Declined"));
  assert.ok(!nextStatuses("Accepted", "vendor").includes("Declined"));
  assert.deepEqual(nextStatuses("Delivered", "school"), [
    "Received",
    "Refunded",
  ]);
  assert.deepEqual(nextStatuses("Cancelled", "school"), ["Refunded"]);
  for (const status of orderStatuses) {
    assert.ok(!nextStatuses(status, "vendor").includes("Cancelled"));
    assert.ok(!nextStatuses(status, "school").includes("Dispatched"));
    assert.ok(!nextStatuses(status, "vendor").includes(status));
  }
});

test("adding a vendor invites them, and checks the details", async (t) => {
  if (needsSeed(t)) return;
  const { admin } = schools.a;
  assert.ok(
    api.outbox.some((m) => m.channel === "email" && m.to === email("books")),
  );
  const save = (body) => put("/school/vendors/members", admin, body);
  assert.equal((await save(details("x", "X Co", { email: "" }))).status, 400);
  assert.equal(
    (await save(details("x", "X Co", { gstin: "WRONG" }))).status,
    400,
  );
  // The same email can't become a second company over the first.
  const again = await save(details("books", "Other Company"));
  assert.equal(again.status, 400);
  assert.match(again.json.message, /already on your list/);
  const list = (await get("/school/vendors", admin)).json.vendors;
  assert.ok(list.some((v) => v.company === "Sharma Book Depot"));
});

test("a vendor reaches its own pages and nothing else of the school", async (t) => {
  if (needsSeed(t)) return;
  const token = tokens.books;
  for (const path of [
    "/school/academics",
    "/school/communication",
    "/school/staff",
    "/school/tasks",
    "/school/leave",
    "/school/fees",
    "/school/profile",
    "/school/accounts",
    "/school/roles",
  ])
    assert.ok(
      [403, 404].includes((await get(path, token)).status),
      path + " must refuse a vendor",
    );
  assert.equal((await get("/school/branding", token)).status, 200);
  const view = (await get("/school/vendors", token)).json;
  assert.equal(view.side, "vendor");
  assert.equal(view.me.company, "Sharma Book Depot");
  assert.deepEqual(view.vendors, [], "no other vendor is listed");
  assert.equal(
    (await put("/school/vendors/members", token, details("y", "Y"))).status,
    403,
  );
  assert.equal(
    (await post("/school/vendors/orders", token, order(vendors.books))).status,
    403,
  );
});

test("an order moves from Placed to Received, with its history", async (t) => {
  if (needsSeed(t)) return;
  const { admin } = schools.a;
  const { id, number, total } = await placed();
  assert.match(number, /^PO-\d{4}$/);
  assert.equal(total, 40 * 150 + 40 * 120);
  const alerts = (await get("/school/vendors/alerts", tokens.books)).json;
  assert.ok(alerts.orders.some((o) => o.id === id));

  assert.equal((await move(id, tokens.books, "Accepted")).status, 200);
  assert.equal((await move(id, tokens.books, "Packed", "2 boxes")).status, 200);
  assert.equal((await move(id, tokens.books, "Accepted")).status, 400);
  assert.equal((await move(id, tokens.books, "Received")).status, 400);
  assert.equal((await move(id, admin, "Dispatched")).status, 400);
  assert.equal((await move(id, admin, "Shipped")).status, 400);
  for (const status of ["Dispatched", "Out for delivery", "Delivered"])
    assert.equal((await move(id, tokens.books, status)).status, 200, status);

  const bell = (await get("/school/vendors/alerts", admin)).json;
  assert.ok(bell.orders.some((o) => o.id === id && o.status === "Delivered"));
  await post("/school/vendors/orders/" + id + "/seen", admin);
  const after = (await get("/school/vendors/alerts", admin)).json;
  assert.ok(!after.orders.some((o) => o.id === id));

  assert.equal((await move(id, admin, "Cancelled")).status, 400);
  assert.equal((await move(id, admin, "Received")).status, 200);
  const done = (await move(id, admin, "Refunded", "Torn pages")).json;
  assert.deepEqual(done.next, []);
  assert.deepEqual(
    done.events.map((e) => [e.status, e.byVendor]),
    [
      ["Placed", false],
      ["Accepted", true],
      ["Packed", true],
      ["Dispatched", true],
      ["Out for delivery", true],
      ["Delivered", true],
      ["Received", false],
      ["Refunded", false],
    ],
  );
  assert.equal(done.events[2].note, "2 boxes");
});

test("two people moving one order at once: one wins", async (t) => {
  if (needsSeed(t)) return;
  const { id } = await placed();
  const results = await Promise.all([
    move(id, schools.a.admin, "Cancelled"),
    move(id, tokens.books, "Declined"),
  ]);
  assert.deepEqual(
    results.map((r) => r.status === 200).sort(),
    [false, true],
    JSON.stringify(results.map((r) => r.json)),
  );
});

test("orders placed at once get their own numbers; bad orders are refused", async (t) => {
  if (needsSeed(t)) return;
  const { admin } = schools.a;
  const before = (await get("/school/vendors", admin)).json.orders.length;
  await Promise.all(
    [1, 2, 3, 4].map(() =>
      post("/school/vendors/orders", admin, order(vendors.uniforms)),
    ),
  );
  const rows = (await get("/school/vendors", admin)).json.orders;
  assert.equal(rows.length, before + 4);
  assert.equal(new Set(rows.map((o) => o.number)).size, rows.length);
  for (const bad of [
    { items: [] },
    { items: [{ name: "Pens", quantity: 0 }] },
    { items: [{ name: "Gold", quantity: 1_000_000, unitPrice: 10_000_000 }] },
    { expectedOn: "2020-01-01" },
    { expectedOn: "2099-02-31" },
    { title: "x" },
  ])
    assert.equal(
      (
        await post(
          "/school/vendors/orders",
          admin,
          order(vendors.books, bad),
        )
      ).status,
      400,
      JSON.stringify(bad),
    );
});

test("messages reach the other side live, with unread counts and ticks", async (t) => {
  if (needsSeed(t)) return;
  const { admin } = schools.a;
  const { id } = await placed();
  const thread = "/school/vendors/threads/" + vendors.books;
  const office = await listen(admin);
  const vendor = await listen(tokens.books);
  const other = await listen(tokens.uniforms);
  try {
    const sent = await post(thread, admin, {
      body: "  When will the books come?  ",
      order: id,
    });
    assert.equal(sent.status, 200, JSON.stringify(sent.json));
    const heard = await vendor.next("message");
    assert.equal(heard.message.body, "When will the books come?");
    assert.equal(heard.message.order.id, id);
    assert.equal(heard.message.fromVendor, false);

    let alerts = (await get("/school/vendors/alerts", tokens.books)).json;
    assert.equal(alerts.messages[0].unread, 1);
    assert.equal((await post(thread + "/read", tokens.books)).status, 204);
    assert.equal((await office.next("read")).byVendor, true);
    alerts = (await get("/school/vendors/alerts", tokens.books)).json;
    assert.equal(alerts.messages.length, 0);

    await post(thread, tokens.books, { body: "Tomorrow by 11 am." });
    const reply = await office.next("message");
    // The office's own message is echoed to its other tabs first.
    const answer = reply.message.fromVendor
      ? reply
      : await office.next("message");
    assert.equal(answer.message.body, "Tomorrow by 11 am.");
    assert.equal(answer.vendor, vendors.books);

    await move(id, tokens.books, "Packed");
    assert.equal((await office.next("order")).order, id);

    const page = (await get(thread, admin)).json;
    assert.deepEqual(
      page.messages.slice(-2).map((m) => [m.fromVendor, !!m.readAt]),
      [
        [false, true],
        [true, false],
      ],
    );
    assert.deepEqual(
      other.events.filter((e) => e.name === "update"),
      [],
      "another vendor hears nothing",
    );
  } finally {
    office.close();
    vendor.close();
    other.close();
  }
  assert.equal((await post(thread, admin, { body: "   " })).status, 400);
  assert.equal(
    (await post(thread, admin, { body: "x".repeat(2001) })).status,
    400,
  );
});

test("a long conversation opens page by page", async (t) => {
  if (needsSeed(t)) return;
  const thread = "/school/vendors/threads/" + vendors.uniforms;
  const schoolId = schools.a.id;
  const membership = await api.db.vendorProfile.findFirst({
    where: { schoolId, membershipId: vendors.uniforms },
  });
  await api.db.vendorMessage.createMany({
    data: Array.from({ length: 60 }, (_, i) => ({
      schoolId,
      vendorMembershipId: membership.membershipId,
      senderMembershipId: membership.membershipId,
      fromVendor: true,
      body: "Message " + i,
    })),
  });
  const last = (await get(thread, schools.a.admin)).json;
  assert.equal(last.messages.length, 50);
  assert.equal(last.more, true);
  assert.equal(last.messages.at(-1).body, "Message 59");
  const earlier = (
    await get(thread + "?before=" + last.messages[0].seq, schools.a.admin)
  ).json;
  assert.equal(earlier.messages.length, 10);
  assert.equal(earlier.more, false);
});

test("vendors can't see each other, nor another school's records", async (t) => {
  if (needsSeed(t)) return;
  const { id } = await placed();
  for (const token of [tokens.uniforms, schools.b.admin]) {
    assert.equal((await get("/school/vendors/orders/" + id, token)).status, 404);
    assert.equal((await move(id, token, "Received")).status, 404);
    assert.equal((await move(id, token, "Accepted")).status, 404);
    const view = (await get("/school/vendors", token)).json;
    assert.ok(!view.orders.some((o) => o.id === id));
  }
  const thread = "/school/vendors/threads/" + vendors.books;
  assert.equal((await get(thread, tokens.uniforms)).status, 404);
  assert.equal(
    (await post(thread, tokens.uniforms, { body: "Hello" })).status,
    404,
  );
  assert.equal((await get(thread, schools.b.admin)).json.messages.length, 0);
  assert.equal(
    (await post(thread, schools.b.admin, { body: "Hello" })).status,
    404,
  );
  assert.equal(
    (await post("/school/vendors/orders", schools.b.admin, order(vendors.books)))
      .status,
    404,
  );
  // An order can be attached only to its own vendor's conversation.
  assert.equal(
    (
      await post(
        "/school/vendors/threads/" + vendors.uniforms,
        schools.a.admin,
        { body: "About this", order: id },
      )
    ).status,
    400,
  );
});

test("switching a vendor off ends its sign-in and its live stream", async (t) => {
  if (needsSeed(t)) return;
  const { admin } = schools.a;
  const stream = await listen(tokens.uniforms);
  const off = await put(
    "/school/vendors/members",
    admin,
    details("uniforms", "Smart Uniforms", {
      id: vendors.uniforms,
      active: false,
    }),
  );
  assert.equal(off.status, 200, JSON.stringify(off.json));
  assert.equal(await stream.ended(), true);
  assert.equal((await get("/school/vendors", tokens.uniforms)).status, 401);
  const thread = "/school/vendors/threads/" + vendors.uniforms;
  assert.equal((await post(thread, admin, { body: "Hello" })).status, 400);
  assert.equal(
    (await post("/school/vendors/orders", admin, order(vendors.uniforms)))
      .status,
    400,
  );
  // Its records stay.
  assert.ok((await get(thread, admin)).json.messages.length > 0);
});

test("a support session reads orders but never the conversation", async (t) => {
  if (needsSeed(t)) return;
  const support = await post("/platform/support", owner, {
    schoolId: schools.a.id,
    reason: "Checking vendor orders",
  });
  const token = support.json.accessToken;
  const view = (await get("/school/vendors", token)).json;
  assert.equal(view.canManage, false);
  assert.ok(view.orders.length > 0);
  assert.ok(view.vendors.every((v) => v.lastMessage === ""));
  const thread = "/school/vendors/threads/" + vendors.books;
  assert.equal((await get(thread, token)).status, 403);
  assert.equal((await post(thread, token, { body: "Hi" })).status, 403);
  assert.equal((await get("/school/vendors/stream", token)).status, 403);
  assert.equal((await move(view.orders[0].id, token, "Received")).status, 403);
});
