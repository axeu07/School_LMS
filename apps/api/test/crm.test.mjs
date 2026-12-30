import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import process from "node:process";
import { after, before, test } from "node:test";

// CRM phase 1: the module switch, website keys, newsletter signup with
// double opt-in, confirm and unsubscribe links, the email queue (restart
// safety, no duplicates, consent re-checked at send time), soft-launch
// secrecy, draft wording, bounces, leads with their timeline, privacy
// export and erasure, and isolation between schools.
process.env.CRM_JOB_INTERVAL_MS = "0"; // the tests run the queue themselves
const { startApi } = await import("./helpers.mjs");
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");
const { CrmJobsService } = require("../dist/modules/crm/crm-jobs.service.js");
const rules = require("../dist/modules/crm/crm-rules.js");

let api;
let owner;
let jobs;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const password = "Crm2026pw";
const address = (who) => "verify-crm-" + who + "-" + suffix + "@example.test";
const schools = {};
const call = (path, options) => api.call(path, options);
const post = (path, token, body) => call(path, { method: "POST", token, body });
const put = (path, token, body) => call(path, { method: "PUT", token, body });
const patch = (path, token, body) => call(path, { method: "PATCH", token, body });
const get = (path, token) => call(path, { token });
const login = (code, identifier) =>
  post("/auth/login", undefined, { schoolCode: code, identifier, password });
const ip = () =>
  "10." + [1, 2, 3].map(() => Math.floor(Math.random() * 250) + 1).join(".");

/** A call from the website's server. */
const site = (path, key, body, headers = {}) =>
  call("/public/crm/" + path, {
    method: "POST",
    body,
    headers: { "x-site-key": key, "x-visitor-ip": ip(), ...headers },
  });
const signup = (key, email, extra = {}, headers = {}) =>
  site("subscribers", key, {
    email,
    firstName: "Asha",
    consent: "newsletter-v1",
    source: "welcome-page",
    website: "",
    ...extra,
  }, headers);

/** Runs the email queue until nothing is due. */
async function drain() {
  for (let i = 0; i < 5; i++) {
    await jobs.kick();
    if (!(await jobs.runOnce())) break;
  }
}
const sentTo = (email) =>
  api.outbox.filter((m) => m.channel === "email" && m.to === email);
const linkToken = (message, path) =>
  new RegExp("/newsletter/" + path + "\\?token=([A-Za-z0-9._-]+)").exec(
    message.text,
  )?.[1];

async function setCrm(key, on) {
  const school = await api.db.school.findUniqueOrThrow({
    where: { id: schools[key].id },
    select: { moduleSwitches: true },
  });
  await api.db.school.update({
    where: { id: schools[key].id },
    data: { moduleSwitches: { ...(school.moduleSwitches ?? {}), crm: on } },
  });
  schools[key].admin = (
    await login(schools[key].code, address("admin-" + key))
  ).json.accessToken;
}

async function onboard(key) {
  const code = ("CR" + key + suffix).toUpperCase().slice(0, 8);
  const made = await post("/platform/schools", owner, {
    name: "Verify " + key + " " + suffix,
    code,
    subdomain: "verify-crm-" + key + "-" + suffix,
    status: "ACTIVE",
    adminName: "Admin " + key,
    adminEmail: address("admin-" + key),
    productType: "preschool",
  });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  await api.db.user.update({
    where: { email: address("admin-" + key) },
    data: { passwordHash: await hashPassword(password) },
  });
  schools[key] = { id: made.json.school.id, code };
}

/** Website settings that let emails go out during a soft launch. */
const siteSettings = (key) => ({
  websiteUrl: "https://site-" + key + ".example",
  brandName: "Willow Lane",
  senderName: "Willow Lane",
  senderEmail: "hello@site-" + key + ".example",
  replyTo: "hello@site-" + key + ".example",
});

before(async () => {
  api = await startApi();
  jobs = api.app.get(CrmJobsService);
  const signed = await post("/auth/login", undefined, {
    identifier: "platform.owner@example.test",
    password: "Demo@1234",
  });
  seeded = signed.status === 200;
  if (!seeded) return;
  owner = signed.json.accessToken;
  for (const key of ["a", "b"]) {
    await onboard(key);
    await setCrm(key, true);
    const saved = await put("/school/crm/settings", schools[key].admin, siteSettings(key));
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    const made = await post("/school/crm/keys", schools[key].admin, { label: "Website" });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    schools[key].key = made.json.key;
    schools[key].keyId = made.json.id;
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
        db.crmJob.deleteMany({ where }),
        db.crmActivity.deleteMany({ where }),
        db.crmConsent.deleteMany({ where }),
        db.crmSubscriber.deleteMany({ where }),
        db.crmLead.deleteMany({ where }),
        db.crmContact.deleteMany({ where }),
        db.crmSiteKey.deleteMany({ where }),
        db.crmSettings.deleteMany({ where }),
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

test("rules: matching, secrecy words and signed unsubscribe tokens", () => {
  assert.equal(rules.cleanEmail("  Asha@Example.COM "), "asha@example.com");
  assert.equal(rules.cleanEmail("not-an-email"), null);
  assert.equal(rules.cleanPhone("098765 43210"), "919876543210");
  assert.equal(rules.cleanPhone("+91 98765-43210"), "919876543210");
  assert.equal(rules.cleanPhone("call me"), null);
  for (const word of ["Preschool", "nursery", "admissions", "programme", "fees", "Registration", "LessonBox", "LMS"])
    assert.ok(rules.revealingWord("Our " + word + " news"), word);
  assert.equal(rules.revealingWord("What helps us feel safe enough to be curious?"), null);
  const key = rules.newLinkKey();
  const school = "11111111-1111-4111-8111-111111111111";
  const subscriber = "22222222-2222-4222-8222-222222222222";
  const token = rules.unsubscribeToken(key, school, subscriber);
  assert.equal(rules.unsubscribeSubject(token), subscriber);
  assert.ok(rules.unsubscribeValid(token, key, school, subscriber));
  assert.ok(!rules.unsubscribeValid(token, rules.newLinkKey(), school, subscriber));
  assert.ok(!rules.unsubscribeValid(token, key, subscriber, subscriber));
});

test("the website key decides the school; bad or missing keys are refused", async (t) => {
  if (needsSeed(t)) return;
  const none = await call("/public/crm/subscribers", {
    method: "POST",
    body: { email: address("nokey") },
  });
  assert.equal(none.status, 401);
  assert.equal((await signup("sk_" + "x".repeat(32), address("badkey"))).status, 401);
  // A school ID in the body is refused, never used.
  const smuggled = await signup(schools.a.key, address("smuggle"), { schoolId: schools.b.id });
  assert.equal(smuggled.status, 400);
  // The settings page lists keys without the key itself.
  const settings = await get("/school/crm/settings", schools.a.admin);
  assert.equal(settings.status, 200);
  assert.ok(!JSON.stringify(settings.json).includes(schools.a.key));
  assert.equal(settings.json.keys[0].prefix, schools.a.key.slice(0, 7));
});

test("the CRM switch closes the staff pages and the website API", async (t) => {
  if (needsSeed(t)) return;
  await setCrm("a", false);
  assert.equal((await get("/school/crm/overview", schools.a.admin)).status, 403);
  const closed = await signup(schools.a.key, address("closed"));
  assert.equal(closed.status, 403);
  assert.equal(await api.db.crmSubscriber.count({ where: { email: address("closed") } }), 0);
  await setCrm("a", true);
  assert.equal((await get("/school/crm/overview", schools.a.admin)).status, 200);
});

test("one signup makes one pending subscriber and one confirmation email", async (t) => {
  if (needsSeed(t)) return;
  const email = address("parent1");
  const first = await signup(schools.a.key, email.toUpperCase());
  assert.equal(first.status, 202, JSON.stringify(first.json));
  assert.deepEqual(first.json, { status: "accepted" });
  await drain();
  const rows = await api.db.crmSubscriber.findMany({ where: { email } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "pending");
  assert.equal(rows[0].schoolId, schools.a.id);
  const mail = sentTo(email);
  assert.equal(mail.length, 1);
  assert.match(mail[0].subject, /Confirm your Willow Lane subscription/);
  assert.match(mail[0].from, /hello@site-a\.example/);
  // Links point at the school's website, never the LMS.
  assert.match(mail[0].text, /https:\/\/site-a\.example\/newsletter\/confirm\?token=/);
  assert.ok(mail[0].html.includes("site-a.example/newsletter/confirm"));
  // A repeat signup gives the same reply and makes nothing new.
  const again = await signup(schools.a.key, email);
  assert.equal(again.status, 202);
  assert.deepEqual(again.json, first.json);
  await drain();
  assert.equal(await api.db.crmSubscriber.count({ where: { email } }), 1);
  assert.equal(sentTo(email).length, 1);
  // An enquiry or signup never creates a lead.
  assert.equal(await api.db.crmLead.count({ where: { schoolId: schools.a.id } }), 0);
});

test("honeypot, bad addresses, rate limits and idempotency keys", async (t) => {
  if (needsSeed(t)) return;
  const bot = await signup(schools.a.key, address("bot"), { website: "http://spam.example" });
  assert.equal(bot.status, 202);
  assert.equal(await api.db.crmSubscriber.count({ where: { email: address("bot") } }), 0);
  assert.equal(await api.db.crmContact.count({ where: { email: address("bot") } }), 0);

  const bad = await signup(schools.a.key, "not-an-email");
  assert.equal(bad.status, 422);

  const sameKey = { "idempotency-key": "form-" + suffix };
  const one = await signup(schools.a.key, address("idem1"), {}, sameKey);
  const two = await site(
    "subscribers",
    schools.a.key,
    { email: address("idem2"), consent: "newsletter-v1", website: "" },
    sameKey,
  );
  assert.equal(one.status, 202);
  assert.equal(two.status, 202);
  assert.equal(await api.db.crmSubscriber.count({ where: { email: address("idem2") } }), 0);

  const visitor = { "x-visitor-ip": "10.99.99." + Math.floor(Math.random() * 200 + 1) };
  const statuses = [];
  for (let i = 0; i < 11; i++)
    statuses.push((await signup(schools.a.key, address("burst" + i), {}, visitor)).status);
  assert.ok(statuses.slice(0, 10).every((s) => s === 202), statuses.join());
  assert.equal(statuses[10], 429);
});

test("confirm works once; used, expired and invalid links each say so", async (t) => {
  if (needsSeed(t)) return;
  const email = address("parent1");
  const token = linkToken(sentTo(email)[0], "confirm");
  assert.ok(token);
  const done = await site("subscribers/confirm", schools.a.key, { token });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(done.json.status, "confirmed");
  const reused = await site("subscribers/confirm", schools.a.key, { token });
  assert.equal(reused.status, 409);
  assert.equal(reused.json.status, "already-used");
  const invalid = await site("subscribers/confirm", schools.a.key, { token: "x".repeat(43) });
  assert.equal(invalid.status, 400);
  // Another school's key can't use this school's link.
  const elsewhere = await site("subscribers/confirm", schools.b.key, { token });
  assert.equal(elsewhere.status, 400);

  const late = address("late");
  await signup(schools.a.key, late);
  await drain();
  const lateToken = linkToken(sentTo(late)[0], "confirm");
  await api.db.crmSubscriber.updateMany({
    where: { email: late },
    data: { confirmExpiresAt: new Date(Date.now() - 1000) },
  });
  const expired = await site("subscribers/confirm", schools.a.key, { token: lateToken });
  assert.equal(expired.status, 410);
  assert.equal(expired.json.status, "expired");

  const subscriber = await api.db.crmSubscriber.findFirstOrThrow({ where: { email } });
  assert.equal(subscriber.status, "confirmed");
  const consent = await api.db.crmConsent.findFirstOrThrow({ where: { contactId: subscriber.contactId } });
  assert.ok(consent.grantedAt);
  assert.equal(consent.version, "newsletter-v1");
});

test("confirmed: welcome now, later emails queued once each, Day 7 held in soft launch", async (t) => {
  if (needsSeed(t)) return;
  const email = address("parent1");
  await drain();
  const mail = sentTo(email);
  assert.equal(mail.length, 2);
  const welcome = mail[1];
  assert.match(welcome.subject, /You're on the Willow Lane list/);
  assert.match(welcome.headers["List-Unsubscribe"], /^<https:\/\/site-a\.example\/newsletter\/unsubscribe\?token=u1\./);
  assert.equal(welcome.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
  const subscriber = await api.db.crmSubscriber.findFirstOrThrow({ where: { email } });
  const queued = await api.db.crmJob.findMany({ where: { subscriberId: subscriber.id } });
  assert.deepEqual(
    queued.map((j) => j.template + ":" + j.status).sort(),
    ["confirm:sent", "day3:queued", "day7:queued", "welcome:sent"],
  );
  // Queuing the series again adds nothing (unique key per email).
  await jobs.queueSeries(schools.a.id, subscriber, new Date(), [
    { key: "welcome", afterDays: 0 },
    { key: "day3", afterDays: 3 },
  ]);
  assert.equal(await api.db.crmJob.count({ where: { subscriberId: subscriber.id } }), 4);
  // Day 7 comes due during the soft launch: it waits, it doesn't send.
  await api.db.crmJob.updateMany({
    where: { subscriberId: subscriber.id, template: "day7" },
    data: { dueAt: new Date(Date.now() - 1000) },
  });
  await drain();
  const day7 = await api.db.crmJob.findFirstOrThrow({ where: { subscriberId: subscriber.id, template: "day7" } });
  assert.equal(day7.status, "queued");
  assert.equal(day7.waitingFor, "Waiting for the reveal");
  assert.equal(sentTo(email).length, 2);
  const page = await get("/school/crm/newsletter", schools.a.admin);
  assert.ok(page.json.queue.some((j) => j.waitingFor === "Waiting for the reveal"));
  assert.equal(page.json.bounceTracking, "not-configured");
});

test("a restart neither loses nor repeats an email", async (t) => {
  if (needsSeed(t)) return;
  const subscriber = await api.db.crmSubscriber.findFirstOrThrow({ where: { email: address("parent1") } });
  const day3 = await api.db.crmJob.findFirstOrThrow({ where: { subscriberId: subscriber.id, template: "day3" } });
  // As if the API stopped halfway through sending it.
  await api.db.crmJob.update({
    where: { id: day3.id },
    data: { status: "sending", lockedUntil: new Date(Date.now() - 1000), dueAt: new Date(Date.now() - 5000) },
  });
  const before = sentTo(address("parent1")).length;
  await drain();
  const after = await api.db.crmJob.findUniqueOrThrow({ where: { id: day3.id } });
  assert.equal(after.status, "unknown");
  assert.equal(sentTo(address("parent1")).length, before);
  // Staff check and send it again.
  const retried = await post("/school/crm/jobs/" + day3.id, schools.a.admin, { action: "retry" });
  assert.equal(retried.status, 200, JSON.stringify(retried.json));
  await drain();
  assert.equal((await api.db.crmJob.findUniqueOrThrow({ where: { id: day3.id } })).status, "sent");
  assert.equal(sentTo(address("parent1")).length, before + 1);
  // A job still queued survives a restart too: it is a row, not a timer.
  assert.equal(
    (await api.db.crmJob.findFirstOrThrow({ where: { subscriberId: subscriber.id, template: "day7" } })).status,
    "queued",
  );
});

test("unsubscribing stops every later email, scheduled ones included", async (t) => {
  if (needsSeed(t)) return;
  const email = address("parent1");
  const welcome = sentTo(email)[1];
  const token = linkToken(welcome, "unsubscribe");
  const tampered = token.slice(0, -2) + (token.endsWith("A") ? "BB" : "AA");
  assert.equal((await site("subscribers/unsubscribe", schools.a.key, { token: tampered })).status, 400);
  assert.equal((await site("subscribers/unsubscribe", schools.b.key, { token })).status, 400);
  const out = await site("subscribers/unsubscribe", schools.a.key, { token, method: "one-click" });
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.equal(out.json.status, "unsubscribed");
  const again = await site("subscribers/unsubscribe", schools.a.key, { token });
  assert.equal(again.status, 200);
  const subscriber = await api.db.crmSubscriber.findFirstOrThrow({ where: { email } });
  assert.equal(subscriber.status, "unsubscribed");
  const day7 = await api.db.crmJob.findFirstOrThrow({ where: { subscriberId: subscriber.id, template: "day7" } });
  assert.equal(day7.status, "cancelled");
  const consent = await api.db.crmConsent.findFirstOrThrow({ where: { contactId: subscriber.contactId } });
  assert.equal(consent.withdrawnVia, "one-click");
  // Even a job that slipped back into the queue is checked at send time.
  await api.db.crmJob.update({ where: { id: day7.id }, data: { status: "queued", waitingFor: "", lockedUntil: null } });
  await api.db.crmSettings.updateMany({ where: { schoolId: schools.a.id }, data: { releaseStage: "revealed" } });
  const sent = sentTo(email).length;
  await drain();
  assert.equal(sentTo(email).length, sent);
  assert.equal((await api.db.crmJob.findUniqueOrThrow({ where: { id: day7.id } })).status, "cancelled");
  await api.db.crmSettings.updateMany({ where: { schoolId: schools.a.id }, data: { releaseStage: "soft-launch" } });
});

test("soft launch: nothing sent or replied names the school type or the LMS", async (t) => {
  if (needsSeed(t)) return;
  // Wording that gives the game away is held, not sent.
  const saved = await put("/school/crm/settings/emails/confirm", schools.b.admin, {
    subject: "Confirm your place at our preschool",
    body: "Hello{firstName}, confirm here: {link}",
    approved: true,
  });
  assert.equal(saved.status, 200);
  assert.ok(saved.json.emails.find((e) => e.key === "confirm").problem);
  const email = address("secret");
  await signup(schools.b.key, email);
  await drain();
  assert.equal(sentTo(email).length, 0);
  const job = await api.db.crmJob.findFirstOrThrow({ where: { schoolId: schools.b.id, template: "confirm" } });
  assert.equal(job.waitingFor, "Wording mentions the school before the reveal");
  // So is a sender that does.
  await put("/school/crm/settings/emails/confirm", schools.b.admin, {
    subject: "Confirm your {brand} subscription",
    body: "Hello{firstName}, confirm here: {link}",
    approved: true,
  });
  await put("/school/crm/settings", schools.b.admin, { senderName: "Willow Lane Nursery" });
  await api.db.crmJob.update({ where: { id: job.id }, data: { lockedUntil: null } });
  await drain();
  assert.equal(sentTo(email).length, 0, JSON.stringify(sentTo(email).map((m) => [m.from, m.subject])));
  await put("/school/crm/settings", schools.b.admin, { senderName: "Willow Lane" });
  await api.db.crmJob.update({ where: { id: job.id }, data: { lockedUntil: null } });
  await drain();
  assert.equal(sentTo(email).length, 1);

  // Every email and every website reply so far, checked word by word.
  const crmMail = api.outbox.filter(
    (m) => m.channel === "email" && m.to.startsWith("verify-crm-") && !m.to.startsWith("verify-crm-admin-"),
  );
  assert.ok(crmMail.length >= 4);
  for (const message of crmMail) {
    const visible = [message.from, message.replyTo, message.subject, message.text, message.html, JSON.stringify(message.headers ?? {})].join("\n");
    assert.equal(rules.revealingWord(visible), null, message.subject);
  }
  const replies = [
    await signup(schools.a.key, address("words")),
    await signup(schools.a.key, "bad"),
    await site("subscribers/resend", schools.a.key, { email: address("words") }),
    await site("subscribers/confirm", schools.a.key, { token: "y".repeat(43) }),
    await site("subscribers/unsubscribe", schools.a.key, { token: "u1.bad" }),
    await signup("sk_" + "z".repeat(32), address("words")),
  ];
  for (const reply of replies)
    assert.equal(rules.revealingWord(JSON.stringify(reply.json)), null, JSON.stringify(reply.json));
});

test("draft wording never goes to real recipients in production", async (t) => {
  if (needsSeed(t)) return;
  jobs.production = true;
  try {
    const email = address("draft");
    await signup(schools.a.key, email);
    await drain();
    assert.equal(sentTo(email).length, 0);
    const job = await api.db.crmJob.findFirstOrThrow({
      where: { schoolId: schools.a.id, template: "confirm", subscriber: { email } },
    });
    assert.equal(job.waitingFor, "Waiting for approved wording");
  } finally {
    jobs.production = false;
  }
});

test("bounces: a refused address stops; temporary failures retry", async (t) => {
  if (needsSeed(t)) return;
  const delivery = jobs.delivery;
  const original = delivery.deliverEmail;
  const email = address("bounce");
  try {
    delivery.deliverEmail = async () => ({ sent: false, logged: false, permanent: false, error: "SMTP 421: try later" });
    await signup(schools.a.key, email);
    await drain();
    let job = await api.db.crmJob.findFirstOrThrow({ where: { template: "confirm", subscriber: { email } } });
    assert.equal(job.status, "queued", job.lastError);
    assert.equal(job.attempts, 1, job.lastError);
    delivery.deliverEmail = async () => ({ sent: false, logged: false, permanent: true, error: "SMTP 550: no such user" });
    await api.db.crmJob.update({ where: { id: job.id }, data: { lockedUntil: null } });
    await drain();
    job = await api.db.crmJob.findUniqueOrThrow({ where: { id: job.id } });
    assert.equal(job.status, "failed");
    const subscriber = await api.db.crmSubscriber.findFirstOrThrow({ where: { email } });
    assert.equal(subscriber.status, "bounced");
  } finally {
    delivery.deliverEmail = original;
  }
  const page = await get("/school/crm/newsletter", schools.a.admin);
  assert.ok(page.json.queue.some((j) => j.status === "failed" && j.lastError.includes("550")));
});

test("leads: add, match, assign, move, note, timeline, export and erase", async (t) => {
  if (needsSeed(t)) return;
  const admin = schools.a.admin;
  const added = await post("/school/crm/leads", admin, {
    name: "Meera Rao",
    email: address("meera"),
    phone: "98765 43210",
    intent: "visit",
    source: "phone",
    ageBand: "2-3 years",
    note: "Called about a visit next week.",
  });
  assert.equal(added.status, 201, JSON.stringify(added.json));
  const leadId = added.json.lead;
  assert.equal(added.json.contact.phone, "919876543210");
  assert.equal(added.json.leads[0].stage, "New");

  const list = await get("/school/crm/leads", admin);
  const me = list.json.team[0];
  assert.ok(me, "the School Admin can take leads");
  const moved = await patch("/school/crm/leads/" + leadId, admin, {
    owner: me.id,
    stage: "Contacted",
    nextAction: "Confirm visit time",
    nextActionDue: new Date(Date.now() + 86_400_000).toISOString(),
  });
  assert.equal(moved.status, 200, JSON.stringify(moved.json));
  assert.equal(moved.json.leads[0].stage, "Contacted");
  assert.equal(moved.json.leads[0].owner, me.id);
  const noted = await post("/school/crm/leads/" + leadId + "/activities", admin, { kind: "call", body: "Spoke to Meera." });
  assert.equal(noted.status, 200);
  const kinds = noted.json.timeline.map((a) => a.kind);
  for (const kind of ["created", "note", "stage", "assigned", "call"]) assert.ok(kinds.includes(kind), kind);
  assert.equal((await patch("/school/crm/leads/" + leadId, admin, { stage: "Maybe" })).status, 400);
  for (const stage of ["Closed", "Waitlisted"])
    assert.equal((await patch("/school/crm/leads/" + leadId, admin, { stage })).status, 200);

  // Same phone, different email that belongs to someone else: flagged.
  await post("/school/crm/leads", admin, { name: "Ravi", email: address("ravi"), intent: "callback", source: "walk-in" });
  const clash = await post("/school/crm/leads", admin, {
    name: "Ravi",
    email: address("ravi"),
    phone: "+91 98765 43210",
    intent: "question",
    source: "phone",
  });
  assert.equal(clash.status, 201);
  assert.equal(clash.json.contact.needsReview, true);
  assert.equal(await api.db.crmContact.count({ where: { schoolId: schools.a.id, phone: "919876543210" } }), 1);
  const reviewed = await post("/school/crm/contacts/" + clash.json.contact.id + "/reviewed", admin, { note: "Different people." });
  assert.equal(reviewed.json.contact.needsReview, false);

  // Another school sees none of it.
  assert.equal((await get("/school/crm/leads/" + leadId, schools.b.admin)).status, 404);
  assert.equal((await get("/school/crm/leads", schools.b.admin)).json.leads.length, 0);

  const contactId = added.json.contact.id;
  const exported = await get("/school/crm/contacts/" + contactId + "/export", admin);
  assert.equal(exported.status, 200);
  assert.equal(exported.json.contact.email, address("meera"));
  assert.ok(exported.json.timeline.length >= 4);
  const erased = await call("/school/crm/contacts/" + contactId, { method: "DELETE", token: admin });
  assert.equal(erased.status, 200, JSON.stringify(erased.json));
  assert.equal(await api.db.crmContact.count({ where: { id: contactId } }), 0);
  assert.equal(await api.db.crmLead.count({ where: { contactId } }), 0);
  assert.equal(await api.db.crmActivity.count({ where: { contactId } }), 0);
  const overview = await get("/school/crm/overview", admin);
  assert.equal(overview.status, 200);
  assert.ok(overview.json.leads.byStage.length === 12);
});

test("revoked keys stop working", async (t) => {
  if (needsSeed(t)) return;
  const revoked = await post("/school/crm/keys/" + schools.b.keyId + "/revoke", schools.b.admin);
  assert.equal(revoked.status, 200);
  assert.equal((await signup(schools.b.key, address("after-revoke"))).status, 401);
});
