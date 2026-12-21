import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

// Working offline: the rules, and the real API client and outbox against a
// pretend server and an in-memory device store.
const ts = createRequire(import.meta.url)("typescript");
const memory = `
const rows = { views: new Map(), changes: new Map() };
export const memory = rows;
export const canStore = async () => true;
export async function keep(table, id, owner, value) {
  rows[table].set(id, { id, owner, value: structuredClone(value), savedAt: Date.now() });
  return true;
}
export const find = async (table, id) => structuredClone(rows[table].get(id)) ?? null;
export const list = async (table) => [...rows[table].values()].map((row) => structuredClone(row));
export async function forget(table, match = () => true) {
  for (const row of [...rows[table].values()]) if (match(row)) rows[table].delete(row.id);
}
`;
registerHooks({
  load(url, context, next) {
    if (url.endsWith("/services/offline-vault.ts"))
      return { format: "module", source: memory, shortCircuit: true };
    if (!/\/services\/(api-client|offline-outbox)\.ts$/.test(url))
      return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(fileURLToPath(url), "utf8"),
      {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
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

process.env.NEXT_PUBLIC_API_URL = "http://api.test/api";
const kept = new Map();
globalThis.localStorage = {
  getItem: (key) => kept.get(key) ?? null,
  setItem: (key, value) => kept.set(key, String(value)),
  removeItem: (key) => kept.delete(key),
};
globalThis.window = Object.assign(new EventTarget(), {
  localStorage,
  location: { hostname: "school.test" },
});
const rules = await import("../src/services/offline-rules.ts");
const client = await import("../src/services/api-client.ts");
const outbox = await import("../src/services/offline-outbox.ts");
const { serverCommunication } = await import(
  "../src/services/server-communication.ts"
);
const { memory: device } = await import("../src/services/offline-vault.ts");

/* ---------- Rules ---------- */

test("what may wait: ordinary work, never codes, refunds or online tests", () => {
  const may = (path, changes) =>
    rules.isSavable("POST", path, changes && { changes });
  assert.ok(may("/school/attendance"));
  assert.ok(may("/school/pickup/gate/check-in"));
  assert.ok(!may("/school/pickup/gate/verify"));
  assert.ok(!may("/school/emergency/alerts"));
  const learning = "/school/learning/changes";
  assert.ok(may(learning, [{ table: "marks" }, { table: "topics" }]));
  assert.ok(!may(learning, [{ table: "marks" }, { table: "tests" }]));
  const fees = "/school/fees/changes";
  const pay = (record) => may(fees, [{ table: "payments", record }]);
  assert.ok(pay({ method: "Cash" }));
  assert.ok(!pay({ method: "Cash", refundedOn: "2026-12-21" }));
  assert.ok(!pay({ method: "Online" }));
  assert.ok(!may("/school/academics/changes", [{ table: "teachers" }]));
});

const waitingChange = (fields) => ({
  id: "1",
  owner: "u:s:p",
  order: 1,
  method: "POST",
  path: "/school/assignments/changes",
  madeAt: "2026-12-21T04:00:00.000Z",
  label: "",
  quiet: false,
  base: {},
  status: "waiting",
  tries: 0,
  ...fields,
});
const homework = (id, record, base = null, extra = {}) =>
  waitingChange({
    id,
    body: { changes: [{ table: "assignments", record: { id: "a", ...record } }] },
    base: { "assignments:a": base },
    ...extra,
  });

test("a second change replaces one that was never sent, and follows one that may have been", () => {
  const next = homework("2", { title: "New" });
  const merged = rules.addChange([homework("1", { title: "Old" })], next);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, "2");
  assert.equal(merged[0].body.changes[0].record.title, "New");
  for (const extra of [{ attempted: true }, { status: "sending" }])
    assert.deepEqual(
      rules
        .addChange([homework("1", { title: "Old" }, null, extra)], next)
        .map((item) => item.id),
      ["1", "2"],
    );
});

test("made and withdrawn offline: nothing is sent, unless it may have arrived", () => {
  const leave = (id, status, extra) =>
    waitingChange({
      id,
      path: "/school/leave/changes",
      body: { changes: [{ table: "requests", record: { id: "r", status } }] },
      base: { "requests:r": null },
      ...extra,
    });
  assert.deepEqual(
    rules.addChange([leave("1", "Pending")], leave("2", "Cancelled")),
    [],
  );
  assert.equal(
    rules.addChange(
      [leave("1", "Pending", { attempted: true })],
      leave("2", "Cancelled"),
    ).length,
    2,
  );
});

const register = (marks, base) =>
  waitingChange({
    path: "/school/attendance",
    body: { section: "x", date: "2026-12-21", marks },
    base: { marks: base },
  });
const school = (marks) => ({
  attendance: [{ section: "x", date: "2026-12-21", marks }],
});
const name = (id) => id.toUpperCase();

test("attendance: only a mark someone else changed differently is a conflict", () => {
  const clash = (mine, base, now) =>
    rules.conflictsWith(register(mine, base), school(now), name);
  assert.deepEqual(clash({ a: "Absent" }, null, { a: "Present" }), [
    "A: you marked Absent, the school has Present",
  ]);
  assert.deepEqual(clash({ a: "Absent" }, { a: "Present" }, { a: "Present" }), []);
  assert.deepEqual(clash({ a: "Absent" }, { a: "Present" }, { a: "Absent" }), []);
  assert.deepEqual(clash({ a: "Absent" }, null, { b: "Present" }), []);
});

test("saved records shown a day later don't call yesterday today", () => {
  const doc = {
    today: "2026-12-20",
    time: "09:00",
    timeZone: "Asia/Kolkata",
    todayMark: { in: "09:00" },
  };
  const now = rules.withToday(doc, new Date("2026-12-21T05:00:00Z"));
  assert.deepEqual([now.today, now.time, now.todayMark], ["2026-12-21", "10:30", null]);
  assert.deepEqual(rules.withToday([1], new Date()), [1]);
});

/* ---------- The client and the outbox ---------- */

/** A pretend server; `down` makes it unreachable. */
const server = { down: false, records: {}, seen: [], answer: null };
globalThis.fetch = async (url, init) => {
  if (server.down) throw new TypeError("fetch failed");
  const path = new URL(url).pathname.replace("/api", "");
  const call = { path, method: init.method, headers: init.headers, body: init.body && JSON.parse(init.body) };
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
  if (path === "/health") return reply({ ok: true });
  if (path === "/auth/refresh" || path === "/auth/logout")
    return reply({
      accessToken: "t",
      role: "teacher",
      profileId: "p",
      membershipId: "m",
      user: { id: server.user ?? "u" },
      school: { id: "s", isDemo: !!server.demo },
    });
  if (call.method !== "GET") {
    server.seen.push(call);
    if (server.answer) {
      const { status, message, lost } = server.answer;
      if (lost) throw new TypeError("connection lost");
      return reply({ message }, status);
    }
    return reply({ saved: true });
  }
  return reply(server.records[path] ?? {});
};
const settled = async () => {
  for (let i = 0; i < 40; i++) await new Promise((done) => setTimeout(done, 1));
  await outbox.sync();
};
const back = async () => {
  server.down = false;
  outbox.setConnected(true);
  await settled();
};
const mark = (value, base = null) =>
  client.api("/school/attendance", {
    method: "POST",
    body: { section: "x", date: "2026-12-21", marks: { a: value } },
    offline: { base: { marks: base } },
  });
const queued = (error) => error instanceof outbox.QueuedChange;
const list = () => outbox.outboxState().changes;

beforeEach(async () => {
  Object.assign(server, { down: false, seen: [], answer: null, demo: false, user: "u" });
  server.records = { "/school/academics": { ...school({}), students: [{ id: "a", name: "Ada" }] } };
  await outbox.endOffline(true);
  device.changes.clear();
  device.views.clear();
  kept.clear();
  await client.refresh();
  outbox.setConnected(true);
  await settled();
});

test("offline: records are read from the device and a change is sent once back", async () => {
  await client.api("/school/academics");
  await settled();
  server.down = true;
  const doc = await client.api("/school/academics");
  assert.equal(doc.students[0].name, "Ada");
  assert.ok(outbox.outboxState().shownAt);
  assert.equal(outbox.outboxState().connected, false);
  await assert.rejects(mark("Present"), queued);
  assert.deepEqual(list().map((item) => item.status), ["waiting"]);
  await back();
  assert.equal(server.seen.length, 1);
  assert.equal(server.seen[0].body.marks.a, "Present");
  assert.ok(server.seen[0].headers["x-made-at"]);
  assert.equal(list().length, 0);
});

test("offline: what needs the internet still says so", async () => {
  server.down = true;
  await assert.rejects(
    client.api("/school/pickup/gate/verify", { method: "POST", body: {} }),
    (error) => !queued(error) && error.status === 0,
  );
  assert.equal(list().length, 0);
});

test("the answer got lost: the same change ID is sent again", async () => {
  server.answer = { lost: true };
  await assert.rejects(mark("Present"), queued);
  server.answer = null;
  await back();
  const [first, second] = server.seen;
  assert.equal(server.seen.length, 2);
  assert.equal(first.headers["x-change-id"], second.headers["x-change-id"]);
});

test("changes are sent in the order they were made", async () => {
  server.down = true;
  await assert.rejects(mark("Present"), queued);
  for (const text of ["one", "two"])
    await assert.rejects(
      client.api("/school/vendors/threads/v", { method: "POST", body: { text } }),
      queued,
    );
  await back();
  assert.deepEqual(
    server.seen.map((call) => call.body.text ?? "attendance"),
    ["attendance", "one", "two"],
  );
});

test("a conflict asks; 'use mine' sends it and 'keep the school's' drops it", async () => {
  for (const mine of [true, false]) {
    server.down = true;
    server.seen = [];
    await assert.rejects(mark("Absent"), queued);
    server.records["/school/academics"].attendance = school({ a: "Present" }).attendance;
    await back();
    assert.equal(server.seen.length, 0);
    const [item] = list();
    assert.equal(item.status, "attention");
    assert.deepEqual(item.conflict, ["Ada: you marked Absent, the school has Present"]);
    if (mine) await outbox.retryChange(item.id, true);
    else await outbox.discardChange(item.id);
    assert.equal(server.seen.length, mine ? 1 : 0);
    assert.equal(list().length, 0);
  }
});

test("a refused change waits for the person and doesn't hold up the rest", async () => {
  server.down = true;
  await assert.rejects(mark("Present"), queued);
  await assert.rejects(
    client.api("/school/tasks/t/status", { method: "POST", body: { status: "Done" } }),
    queued,
  );
  server.answer = { status: 400, message: "Choose a school day." };
  await back();
  assert.deepEqual(
    list().map((item) => [item.status, item.problem]),
    [
      ["attention", "Choose a school day."],
      ["attention", "Choose a school day."],
    ],
  );
});

test("signing out offline forgets everything here; another person sees nothing", async () => {
  await client.api("/school/academics");
  await settled();
  server.down = true;
  await assert.rejects(mark("Present"), queued);
  assert.equal(outbox.unsentCount(), 1);
  await client.logout().catch(() => {});
  assert.equal(device.views.size, 0);
  assert.equal(device.changes.size, 0);
  await assert.rejects(client.api("/school/academics"));
});

test("a session the server ended keeps the changes for the same person only", async () => {
  server.down = true;
  await assert.rejects(mark("Present"), queued);
  await outbox.endOffline(false);
  assert.equal(device.changes.size, 1);
  server.down = false;
  server.user = "someone-else";
  await client.refresh();
  await settled();
  assert.equal(server.seen.length, 0);
  assert.equal(list().length, 0);
  server.user = "u";
  await client.refresh();
  await settled();
  assert.equal(server.seen.length, 1);
});

test("a demo school's records are never kept by this", async () => {
  server.demo = true;
  await client.refresh();
  await client.api("/school/academics");
  await settled();
  assert.equal(device.views.size, 0);
  server.down = true;
  await assert.rejects(mark("Present"), (error) => !queued(error));
});

test("offline access ends after a week without the server", async () => {
  await client.api("/school/academics");
  await settled();
  const access = JSON.parse(kept.get("lessonbox-offline-access"));
  access.seenAt -= 8 * 86_400_000;
  kept.set("lessonbox-offline-access", JSON.stringify(access));
  server.down = true;
  assert.equal(outbox.offlineAllowed(), false);
  await assert.rejects(client.api("/school/academics"));
  await assert.rejects(mark("Present"), (error) => !queued(error));
});

test("messages written offline carry no one else's notifications", async () => {
  const notice = (id, readAt = null, count = 1) => ({ id, readAt, count });
  const empty = { events: [], ptmSlots: [], ptmBookings: [], conversations: [], messages: [] };
  const first = { ...empty, notifications: [notice("mine"), notice("theirs")] };
  server.records["/school/communication"] = first;
  await serverCommunication.load("s");
  server.down = true;
  serverCommunication.save("s", {
    ...first,
    messages: [{ id: "m", messageBody: "Hello" }],
    // Theirs only counts the new message; mine was read.
    notifications: [notice("mine", "2026-12-21"), notice("theirs", null, 2)],
  });
  await settled();
  await back();
  assert.deepEqual(
    server.seen.flatMap((call) => call.body.changes.map((row) => row.record.id)),
    ["m", "mine"],
  );
});
