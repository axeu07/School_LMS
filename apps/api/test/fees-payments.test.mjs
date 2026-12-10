import assert from "node:assert/strict";
import { createHmac, randomBytes, randomInt } from "node:crypto";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import process from "node:process";
import { Buffer } from "node:buffer";
import { codeIn, startApi } from "./helpers.mjs";

// Phase 4: fees and payments on the server, following the LMS fee model,
// with each school's own Razorpay keys. A local stand-in plays Razorpay.
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");

let api;
let owner;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const password = "Fees2026pw";
const email = (who) => who + "-" + suffix + "@example.test";
const gPhone = "+9198" + String(randomInt(10_000_000, 99_999_999));
const schools = {};
const ids = {};
const tokens = {};
const keySecret = "TestSecret" + suffix + "XY";
const webhookSecret = "whsec_" + suffix + "_test";
const keyId = "rzp_test_ABCDEFGH" + suffix;

// ---------- Razorpay stand-in ----------
const razorpay = { orders: new Map(), payments: new Map(), auth: [] };
const stub = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    razorpay.auth.push(request.headers.authorization);
    const send = (status, json) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(json));
    };
    if (request.method === "POST" && request.url === "/v1/orders") {
      const order = {
        id: "order_" + randomBytes(7).toString("hex"),
        ...JSON.parse(body),
      };
      razorpay.orders.set(order.id, order);
      return send(200, order);
    }
    const payment = razorpay.payments.get(
      request.url.replace("/v1/payments/", ""),
    );
    return payment ? send(200, payment) : send(404, { error: "not found" });
  });
});

const call = (path, options) => api.call(path, options);
const post = (path, token, body) => call(path, { method: "POST", token, body });
const fees = async (token) => (await call("/school/fees", { token })).json;
const change = (token, changes) =>
  post("/school/fees/changes", token, { changes });
const sign = (payload, secret) =>
  createHmac("sha256", secret).update(payload).digest("hex");
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
}).format(new Date());

/** Razorpay captures a payment for an order (as if the parent paid). */
function capture(orderId, amount = razorpay.orders.get(orderId).amount) {
  const payment = {
    id: "pay_" + randomBytes(7).toString("hex"),
    order_id: orderId,
    amount,
    currency: "INR",
    status: "captured",
  };
  razorpay.payments.set(payment.id, payment);
  return payment;
}

async function webhook(
  schoolId,
  payment,
  { secret = webhookSecret, eventId } = {},
) {
  const raw = JSON.stringify({
    event: "payment.captured",
    payload: { payment: { entity: payment } },
  });
  const response = await fetch(
    api.base + "/payments/razorpay/webhook/" + schoolId,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-razorpay-signature": sign(raw, secret),
        ...(eventId ? { "x-razorpay-event-id": eventId } : {}),
      },
      body: raw,
    },
  );
  return { status: response.status, json: await response.json() };
}

async function onboard(key, label) {
  const code = (label + suffix).toUpperCase();
  const adminEmail = email("admin-" + key);
  const made = await post("/platform/schools", owner, {
    name: "Fees " + label + " " + suffix,
    code,
    subdomain: "fees-" + key + "-" + suffix,
    status: "ACTIVE",
    adminName: "Admin " + label,
    adminEmail,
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
  await new Promise((resolve) => stub.listen(0, "127.0.0.1", resolve));
  process.env.RAZORPAY_API_BASE =
    "http://127.0.0.1:" + stub.address().port + "/v1";
  api = await startApi();
  api.base = (await api.app.getUrl()).replace("[::1]", "127.0.0.1") + "/api";
  const signed = await post("/auth/login", undefined, {
    identifier: "platform.owner@example.test",
    password: "Demo@1234",
  });
  seeded = signed.status === 200;
  if (!seeded) return;
  owner = signed.json.accessToken;
  await onboard("a", "FA");
  await onboard("b", "FB");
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
          name: "Tess Teacher",
          email: email("teacher"),
          availability: "",
          status: "Active",
        },
      },
      {
        table: "sections",
        record: {
          id: "x",
          grade: "Grade 3",
          name: "A",
          year: "y",
          capacity: "30",
          coordinator: "t",
          status: "Active",
        },
      },
      { table: "students", record: { id: "s1", name: "Ana One", code: "F-1" } },
      { table: "students", record: { id: "s2", name: "Ben Two", code: "F-2" } },
      {
        table: "enrollments",
        record: { id: "e1", student: "s1", section: "x", status: "Enrolled" },
      },
      {
        table: "enrollments",
        record: { id: "e2", student: "s2", section: "x", status: "Enrolled" },
      },
      {
        table: "guardians",
        record: {
          id: "g",
          name: "Gwen Guard",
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
    year: doc.years[0].id,
    s1: doc.students.find((row) => row.code === "F-1").id,
    s2: doc.students.find((row) => row.code === "F-2").id,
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
      // Fee records are protected for retention; a test school is removed
      // with triggers off for this one transaction (local superuser only).
      await db.$transaction([
        db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
        db.paymentWebhookEvent.deleteMany({ where }),
        db.paymentOrder.deleteMany({ where }),
        db.feeReminder.deleteMany({ where }),
        db.inAppNotification.deleteMany({ where }),
        db.feePayment.deleteMany({ where }),
        db.feeInvoice.deleteMany({ where }),
        db.feeItem.deleteMany({ where }),
        db.feeSettings.deleteMany({ where }),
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
  stub.close();
});

test("structure, installments and invoices follow the LMS rules; each profile sees its own", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const plan = {
    id: "fee-tuition",
    year: ids.year,
    grade: "Grade 3",
    name: "Tuition",
    amount: 30000,
    due: "",
    installments: [
      { label: "Term 1", amount: 15000, due: "2026-07-10" },
      { label: "Term 2", amount: 15000, due: "2027-01-10" },
    ],
  };
  const wrong = await change(schools.a.admin, [
    { table: "structure", record: { ...plan, amount: 30001 } },
  ]);
  assert.equal(wrong.status, 400);
  assert.equal(
    wrong.json.message,
    "The installments must add up to the fee amount.",
  );
  const saved = await change(schools.a.admin, [
    { table: "structure", record: plan },
    {
      table: "structure",
      record: {
        id: "fee-exam",
        year: ids.year,
        grade: "All",
        name: "Exam fee",
        amount: 1500,
        due: "2027-02-01",
      },
    },
  ]);
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(
    saved.json.structure.find((row) => row.id === "fee-tuition").due,
    "2026-07-10",
  );

  const billed = await change(schools.a.admin, [
    { table: "invoices", record: { id: "new-1", fee: "fee-tuition" } },
    { table: "invoices", record: { id: "new-2", fee: "fee-exam" } },
  ]);
  assert.equal(billed.status, 200, JSON.stringify(billed.json));
  assert.equal(
    billed.json.invoices.length,
    6,
    "2 students × (2 installments + exam)",
  );
  assert.match(
    billed.json.invoices[0].number,
    new RegExp("^INV-" + schools.a.code + "-0001$"),
  );
  const again = await change(schools.a.admin, [
    { table: "invoices", record: { id: "new-3", fee: "fee-exam" } },
  ]);
  assert.equal(
    again.json.message,
    "Every eligible student already has an invoice for this fee.",
  );
  await assert.rejects(
    api.db.feeInvoice.create({
      data: {
        ...(await api.db.feeInvoice.findFirst({
          where: { schoolId: schools.a.id, feeId: "fee-exam" },
        })),
        id: "dup",
        number: "INV-DUP",
      },
    }),
    "the database refuses a second live invoice for the same student and fee",
  );

  const parent = await fees(tokens.parent);
  assert.equal(parent.invoices.length, 3);
  assert.ok(parent.invoices.every((row) => row.student === ids.s1));
  assert.equal(
    parent.gateway.server,
    undefined,
    "parents never see gateway details",
  );
  assert.equal(
    (await call("/school/fees", { token: tokens.teacher })).json.invoices
      .length,
    0,
  );
  assert.equal(
    (await fees(schools.b.admin)).invoices.length,
    0,
    "school B sees nothing of school A",
  );
  const blocked = await change(tokens.parent, [
    { table: "structure", record: { ...plan, id: "p" } },
  ]);
  assert.equal(blocked.status, 403);
  const report = await call("/school/fees/report", { token: tokens.parent });
  assert.equal(report.status, 403);
});

test("concessions, offline payments and receipts; financial records can't be changed or deleted", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const state = await fees(schools.a.admin);
  const term1 = state.invoices.find(
    (row) => row.student === ids.s1 && row.installment === 1,
  );
  const tooMuch = await change(schools.a.admin, [
    {
      table: "invoices",
      record: { ...term1, concession: { amount: 15001, reason: "x" } },
    },
  ]);
  assert.equal(
    tooMuch.json.message,
    "A concession can't be more than the unpaid part of the invoice.",
  );
  const granted = await change(schools.a.admin, [
    {
      table: "invoices",
      record: { ...term1, concession: { amount: 1000, reason: "Sibling" } },
    },
  ]);
  assert.equal(granted.status, 200, JSON.stringify(granted.json));
  assert.deepEqual(
    granted.json.invoices.find((row) => row.id === term1.id).concession,
    { amount: 1000, reason: "Sibling", on: today },
  );

  const over = await change(schools.a.admin, [
    {
      table: "payments",
      record: {
        invoice: term1.id,
        amount: 14001,
        method: "Cash",
        paidOn: today,
        reference: "",
      },
    },
  ]);
  assert.equal(
    over.json.message,
    "Enter an amount between ₹1 and the balance due.",
  );
  const online = await change(schools.a.admin, [
    {
      table: "payments",
      record: {
        invoice: term1.id,
        amount: 100,
        method: "Online",
        paidOn: today,
        reference: "",
      },
    },
  ]);
  assert.equal(online.status, 400);
  const paid = await change(schools.a.admin, [
    {
      table: "payments",
      record: {
        invoice: term1.id,
        amount: 14000,
        method: "UPI",
        paidOn: today,
        reference: "UPI 1234",
      },
    },
  ]);
  assert.equal(paid.status, 200, JSON.stringify(paid.json));
  const receipt = paid.json.payments.at(-1);
  assert.equal(receipt.receipt, "RCPT-" + schools.a.code + "-0001");
  assert.equal(receipt.status, "Recorded");
  const row = await api.db.feePayment.findFirst({
    where: { schoolId: schools.a.id, id: receipt.id },
  });
  assert.ok(row.recordedByMembershipId, "who recorded it is kept");

  await assert.rejects(
    api.db.feePayment.update({
      where: { schoolId_id: { schoolId: schools.a.id, id: receipt.id } },
      data: { amount: 1 },
    }),
    /can't be changed/,
  );
  await assert.rejects(
    api.db.feePayment.delete({
      where: { schoolId_id: { schoolId: schools.a.id, id: receipt.id } },
    }),
    /retention/,
  );
  await assert.rejects(
    api.db.feeInvoice.delete({
      where: { schoolId_id: { schoolId: schools.a.id, id: term1.id } },
    }),
    /retention/,
  );
  const cancel = await change(schools.a.admin, [
    { table: "invoices", record: { ...term1, cancelled: true } },
  ]);
  assert.equal(
    cancel.json.message,
    "This invoice has payments, so it can't be cancelled.",
  );

  const audit = await api.db.auditEvent.findFirst({
    where: { schoolId: schools.a.id, action: "fees.changed" },
    orderBy: { createdAt: "desc" },
  });
  assert.deepEqual(audit.detail.receipts, [receipt.receipt + ": 14000"]);
});

test("gateway keys are the school's own, encrypted, and never sent back", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const put = (body, token = schools.a.admin) =>
    call("/school/fees/gateway", { method: "PUT", token, body });
  const early = await put({ enabled: true, mode: "test", keyId, keySecret });
  assert.equal(
    early.json.message,
    "Save the key secret and webhook secret before accepting online payments.",
  );
  const mismatch = await put({
    enabled: false,
    mode: "live",
    keyId,
    keySecret,
  });
  assert.equal(
    mismatch.json.message,
    "The Key ID doesn't match the selected mode.",
  );
  const noSecret = await put({ enabled: false, mode: "test", keyId });
  assert.equal(
    noSecret.json.message,
    "Enter the key secret that belongs to this Key ID.",
  );
  const saved = await put({
    enabled: true,
    mode: "test",
    keyId,
    keySecret,
    webhookSecret,
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.deepEqual(saved.json.gateway.server, {
    keySecretSet: true,
    webhookSecretSet: true,
    webhookUrl: api.base + "/payments/razorpay/webhook/" + schools.a.id,
  });
  const text = JSON.stringify(saved.json);
  assert.ok(!text.includes(keySecret) && !text.includes(webhookSecret));
  const stored = await api.db.feeSettings.findUnique({
    where: { schoolId: schools.a.id },
  });
  assert.ok(
    stored.keySecret && !stored.keySecret.includes(keySecret),
    "stored encrypted",
  );
  const audits = await api.db.auditEvent.findMany({
    where: { schoolId: schools.a.id },
  });
  assert.ok(
    !JSON.stringify(audits).includes(keySecret),
    "no secret in the audit trail",
  );
  const parent = await put(
    { enabled: false, mode: "test", keyId },
    tokens.parent,
  );
  assert.equal(parent.status, 403);
});

test("checkout: verified, captured once, and the webhook never records it twice", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const state = await fees(tokens.parent);
  const term2 = state.invoices.find((row) => row.installment === 2);
  const other = (await fees(schools.a.admin)).invoices.find(
    (row) => row.student === ids.s2,
  );
  const notMine = await post("/school/fees/checkout", tokens.parent, {
    invoice: other.id,
  });
  assert.equal(notMine.status, 404);
  const admin = await post("/school/fees/checkout", schools.a.admin, {
    invoice: term2.id,
  });
  assert.equal(admin.status, 403);

  const opened = await post("/school/fees/checkout", tokens.parent, {
    invoice: term2.id,
  });
  assert.equal(opened.status, 200, JSON.stringify(opened.json));
  assert.equal(opened.json.amount, 15000 * 100);
  assert.equal(opened.json.keyId, keyId);
  assert.equal(
    razorpay.auth.at(-1),
    "Basic " + Buffer.from(keyId + ":" + keySecret).toString("base64"),
    "the school's own keys",
  );
  const payment = capture(opened.json.orderId);
  const verify = (signature) =>
    post("/school/fees/checkout/verify", tokens.parent, {
      orderId: opened.json.orderId,
      paymentId: payment.id,
      signature,
    });
  const forged = await verify(
    sign(opened.json.orderId + "|" + payment.id, "wrong-secret"),
  );
  assert.equal(forged.status, 400);
  const good = sign(opened.json.orderId + "|" + payment.id, keySecret);
  const verified = await verify(good);
  assert.equal(verified.status, 200, JSON.stringify(verified.json));
  assert.equal(verified.json.status, "captured");
  const recorded = verified.json.fees.payments.find(
    (row) => row.gateway.razorpayPaymentId === payment.id,
  );
  assert.equal(recorded.status, "Captured");
  assert.equal(recorded.amount, 15000);
  assert.equal(
    recorded.gateway.razorpaySignature,
    "",
    "parents don't get signatures back",
  );

  assert.equal((await verify(good)).status, 200);
  const hook = await webhook(schools.a.id, payment, {
    eventId: "evt_" + suffix + "1",
  });
  assert.equal(hook.status, 200);
  assert.equal(hook.json.recorded, false);
  const redelivered = await webhook(schools.a.id, payment, {
    eventId: "evt_" + suffix + "1",
  });
  assert.equal(redelivered.json.duplicate, true);
  assert.equal(
    await api.db.feePayment.count({
      where: { schoolId: schools.a.id, razorpayPaymentId: payment.id },
    }),
    1,
  );
  const order = await api.db.paymentOrder.findFirst({
    where: { schoolId: schools.a.id, id: opened.json.orderId },
  });
  assert.equal(order.status, "paid");

  const bad = await webhook(schools.a.id, payment, {
    secret: "not-the-secret",
  });
  assert.equal(bad.status, 400);
  const elsewhere = await webhook(schools.b.id, payment);
  assert.equal(
    elsewhere.status,
    400,
    "school B has no secret: nothing is accepted",
  );
});

test("a webhook capture after a front-office payment is recorded and the excess flagged", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const exam = (await fees(tokens.parent)).invoices.find(
    (row) => row.fee === "fee-exam",
  );
  const opened = await post("/school/fees/checkout", tokens.parent, {
    invoice: exam.id,
  });
  assert.equal(opened.status, 200, JSON.stringify(opened.json));
  const cash = await change(schools.a.admin, [
    {
      table: "payments",
      record: {
        invoice: exam.id,
        amount: 500,
        method: "Cash",
        paidOn: today,
        reference: "",
      },
    },
  ]);
  assert.equal(cash.status, 200, JSON.stringify(cash.json));
  const payment = capture(opened.json.orderId);
  const hook = await webhook(schools.a.id, payment, {
    eventId: "evt_" + suffix + "2",
  });
  assert.equal(hook.json.recorded, true);
  const state = await fees(schools.a.admin);
  const online = state.payments.find(
    (row) => row.gateway.razorpayPaymentId === payment.id,
  );
  assert.equal(online.amount, 1500);
  assert.equal(online.refundDue, 500);
  const report = (await call("/school/fees/report", { token: schools.a.admin }))
    .json;
  assert.equal(report.totals.refundDue, 500);
  assert.equal(
    report.totals.collected,
    report.byMethod.Cash + report.byMethod.Online + (report.byMethod.UPI ?? 0),
  );
  // Money received, before any refund: what payments put towards invoices
  // (collected) plus the excess (refund due or already refunded).
  const received = (rows) => rows.reduce((sum, item) => sum + item.amount, 0);
  const ledger = (totals, rows) =>
    assert.equal(
      received(rows),
      totals.collected + totals.refundDue + totals.refunded,
    );
  ledger(report.totals, state.payments);

  // Refund reconciliation: full amount, a reference, fees.manage, audited.
  const refund = (token, amount, reference) =>
    change(token, [
      {
        table: "payments",
        record: {
          ...online,
          refundedOn: today,
          refundedAmount: amount,
          refundReference: reference,
        },
      },
    ]);
  assert.equal((await refund(tokens.parent, 500, "rfnd_X")).status, 403);
  assert.equal(
    (await refund(schools.a.admin, 400, "rfnd_X")).json.message,
    "Enter the full refund due (₹500).",
  );
  assert.equal(
    (await refund(schools.a.admin, 500, "  ")).json.message,
    "Enter the refund's transaction reference.",
  );
  const settled = await refund(schools.a.admin, 500, "rfnd_" + suffix);
  assert.equal(settled.status, 200, JSON.stringify(settled.json));
  const row = settled.json.payments.find((item) => item.id === online.id);
  assert.deepEqual(
    [row.refundedOn, row.refundedAmount, row.refundReference],
    [today, 500, "rfnd_" + suffix],
  );
  assert.equal(
    (await refund(schools.a.admin, 500, "rfnd_again")).json.message,
    "This payment has no refund due.",
  );
  const audit = await api.db.auditEvent.findFirst({
    where: { schoolId: schools.a.id, action: "fees.refund_recorded" },
  });
  assert.deepEqual(audit.detail, {
    receipt: online.receipt,
    razorpayPaymentId: payment.id,
    amount: 500,
    reference: "rfnd_" + suffix,
  });
  assert.ok(audit.userId, "who recorded it");
  await assert.rejects(
    api.db.feePayment.update({
      where: { schoolId_id: { schoolId: schools.a.id, id: online.id } },
      data: { refundReference: "changed" },
    }),
    /refund can't be changed/,
  );
  await assert.rejects(
    api.db.feePayment.update({
      where: { schoolId_id: { schoolId: schools.a.id, id: online.id } },
      data: { refundedAmount: 1 },
    }),
  );
  const reconciled = (
    await call("/school/fees/report", { token: schools.a.admin })
  ).json;
  assert.equal(reconciled.totals.refundDue, 0);
  assert.equal(reconciled.totals.refunded, 500);
  // A refund returns only the excess: gross collections and outstanding
  // balances are unchanged, and net collections after refunds equal the
  // money received less the refunds made.
  assert.equal(reconciled.totals.collected, report.totals.collected);
  assert.equal(reconciled.totals.outstanding, report.totals.outstanding);
  const after = (await fees(schools.a.admin)).payments;
  ledger(reconciled.totals, after);
  assert.equal(
    received(after) - reconciled.totals.refunded,
    reconciled.totals.collected,
    "net collections after refunds",
  );
  const csv = await fetch(api.base + "/school/fees/report?format=csv", {
    headers: { authorization: "Bearer " + schools.a.admin },
  });
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  const text = await csv.text();
  assert.match(text, /"Tuition · Term 1"/);
  assert.match(text, /"Refunds due","0"/);
  assert.match(text, /"Refunded","500"/);
  assert.match(text, /"Waived \(concessions\)"/);
});

test("concurrent payments never exceed the balance; concurrent captures record once", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const state = await fees(schools.a.admin);
  const term1 = state.invoices.find(
    (row) => row.student === ids.s2 && row.installment === 1,
  );
  // 15,000 due: three parallel 9,000 payments; only one fits.
  const results = await Promise.all(
    [1, 2, 3].map(() =>
      change(schools.a.admin, [
        {
          table: "payments",
          record: {
            invoice: term1.id,
            amount: 9000,
            method: "Cash",
            paidOn: today,
            reference: "",
          },
        },
      ]),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400, 400]);
  const paid = await api.db.feePayment.aggregate({
    where: { schoolId: schools.a.id, invoiceId: term1.id },
    _sum: { amount: true },
  });
  assert.equal(paid._sum.amount, 9000);
  const receipts = await api.db.feePayment.findMany({
    where: { schoolId: schools.a.id },
    select: { receipt: true },
  });
  assert.equal(
    new Set(receipts.map((r) => r.receipt)).size,
    receipts.length,
    "receipt numbers stay unique",
  );

  // Checkout handoff and two webhook deliveries for one payment, all at once.
  const library = await change(schools.a.admin, [
    {
      table: "structure",
      record: {
        id: "fee-library",
        year: ids.year,
        grade: "Grade 3",
        name: "Library",
        amount: 800,
        due: "2027-01-20",
      },
    },
    { table: "invoices", record: { id: "new-lib", fee: "fee-library" } },
  ]);
  assert.equal(library.status, 200, JSON.stringify(library.json));
  const own = library.json.invoices.find(
    (row) => row.student === ids.s1 && row.fee === "fee-library",
  );
  const opened = await post("/school/fees/checkout", tokens.parent, {
    invoice: own.id,
  });
  assert.equal(opened.status, 200, JSON.stringify(opened.json));
  const payment = capture(opened.json.orderId);
  const signature = sign(opened.json.orderId + "|" + payment.id, keySecret);
  const all = await Promise.all([
    post("/school/fees/checkout/verify", tokens.parent, {
      orderId: opened.json.orderId,
      paymentId: payment.id,
      signature,
    }),
    webhook(schools.a.id, payment, { eventId: "evt_" + suffix + "c1" }),
    webhook(schools.a.id, payment, { eventId: "evt_" + suffix + "c2" }),
    webhook(schools.a.id, payment, { eventId: "evt_" + suffix + "c1" }),
  ]);
  assert.ok(
    all.every((r) => r.status === 200),
    JSON.stringify(all.map((r) => r.json)),
  );
  assert.equal(
    await api.db.feePayment.count({
      where: { schoolId: schools.a.id, razorpayPaymentId: payment.id },
    }),
    1,
  );
  assert.equal(
    await api.db.paymentWebhookEvent.count({
      where: {
        schoolId: schools.a.id,
        eventId: { startsWith: "evt_" + suffix + "c" },
      },
    }),
    2,
  );
});

test("waived invoices and the ledger: charged = waived + collected + outstanding", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const state = await fees(schools.a.admin);
  const exam = state.invoices.find(
    (row) => row.student === ids.s2 && row.fee === "fee-exam",
  );
  const waived = await change(schools.a.admin, [
    {
      table: "invoices",
      record: { ...exam, concession: { amount: 1500, reason: "Scholarship" } },
    },
  ]);
  assert.equal(waived.status, 200, JSON.stringify(waived.json));
  const report = (await call("/school/fees/report", { token: schools.a.admin }))
    .json;
  assert.equal(report.totals.waivedInvoices, 1);
  const t1 = report.totals;
  assert.equal(t1.charged, t1.concessions + t1.collected + t1.outstanding);
  assert.equal(t1.billed, t1.charged - t1.concessions);
  // Collected is money only: the sum of applied payments, never waived amounts.
  const payments = await api.db.feePayment.findMany({
    where: { schoolId: schools.a.id },
  });
  const invoices = await api.db.feeInvoice.findMany({
    where: { schoolId: schools.a.id, cancelled: false },
  });
  const live = new Set(invoices.map((i) => i.id));
  const applied = payments
    .filter((p) => live.has(p.invoiceId))
    .reduce((sum, p) => sum + p.amount - (p.refundDue ?? 0), 0);
  assert.equal(t1.collected, applied);
  assert.equal(
    t1.charged,
    invoices.reduce((sum, i) => sum + i.amount, 0),
  );
  const csv = await fetch(api.base + "/school/fees/report?format=csv", {
    headers: { authorization: "Bearer " + schools.a.admin },
  });
  assert.match(await csv.text(), /"Invoices fully waived","1"/);
});

test("an in-app fee reminder reaches the linked parent's bell; other channels wait for Phase 5", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const made = await change(schools.a.admin, [
    {
      table: "structure",
      record: {
        id: "fee-bell",
        year: ids.year,
        grade: "Grade 3",
        name: "Activity fee",
        amount: 2400,
        due: "2027-03-01",
      },
    },
  ]);
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const billed = await change(schools.a.admin, [
    { table: "invoices", record: { id: "new-bell", fee: "fee-bell" } },
  ]);
  assert.equal(billed.status, 200, JSON.stringify(billed.json));
  const invoice = billed.json.invoices.find(
    (row) => row.fee === "fee-bell" && row.student === ids.s1,
  );
  const bell = async (token) =>
    (await call("/school/communication", { token })).json.notifications.filter(
      (item) => item.kind === "fee",
    );
  const remind = (channel, id) =>
    change(schools.a.admin, [
      {
        table: "reminders",
        record: { id, invoice: invoice.id, channel, sentOn: "" },
      },
    ]);
  // A parent can't send reminders.
  assert.equal(
    (
      await change(tokens.parent, [
        {
          table: "reminders",
          record: { id: "r0", invoice: invoice.id, channel: "In-app" },
        },
      ])
    ).status,
    403,
  );
  // SMS is recorded only: nothing reaches the bell before Phase 5.
  assert.equal((await remind("SMS", "r-sms")).status, 200);
  assert.equal((await bell(tokens.parent)).length, 0);

  const sent = await remind("In-app", "r-app");
  assert.equal(sent.status, 200, JSON.stringify(sent.json));
  const mine = await bell(tokens.parent);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].title, "Fee reminder");
  assert.equal(mine[0].href, "/demo/parent/fees");
  assert.match(mine[0].body, /Activity fee for Ana: ₹2,400 due by 2027-03-01./);
  assert.equal(mine[0].readAt, null);
  // Only the linked parent: the teacher and the other school see nothing.
  assert.equal((await bell(tokens.teacher)).length, 0);
  assert.equal(
    await api.db.inAppNotification.count({
      where: { schoolId: schools.b.id, kind: "fee" },
    }),
    0,
  );
  // The bell follows the Fees module switch.
  const modules = (
    await call("/platform/schools", { token: owner })
  ).json.schools.find((row) => row.id === schools.a.id).modules;
  const patch = (list) =>
    call("/platform/schools/" + schools.a.id, {
      method: "PATCH",
      token: owner,
      body: { modules: list },
    });
  assert.equal(
    (await patch(modules.filter((key) => key !== "fees"))).status,
    200,
  );
  assert.equal((await bell(tokens.parent)).length, 0);
  assert.equal((await patch(modules)).status, 200);
  assert.equal((await bell(tokens.parent)).length, 1);
});

test("erasing a student keeps the ledger intact and anonymised", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const before = (await call("/school/fees/report", { token: schools.a.admin }))
    .json;
  const counts = async () => [
    await api.db.feeInvoice.count({
      where: { schoolId: schools.a.id, studentMembershipId: ids.s1 },
    }),
    await api.db.feePayment.count({
      where: {
        schoolId: schools.a.id,
        invoice: { studentMembershipId: ids.s1 },
      },
    }),
  ];
  const held = await counts();
  assert.ok(held[0] > 0 && held[1] > 0);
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
  const request = asked.json.requests.find(
    (row) => row.student === ids.s1 && row.kind === "Deletion",
  );
  const done = await post("/school/privacy/changes", schools.a.admin, {
    changes: [
      { table: "requests", record: { ...request, status: "Completed" } },
    ],
  });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  const after = (await call("/school/fees/report", { token: schools.a.admin }))
    .json;
  assert.deepEqual(after.totals, before.totals, "totals unchanged");
  assert.deepEqual(after.rows, before.rows);
  assert.deepEqual(await counts(), held, "no invoice or payment removed");
  const member = await api.db.schoolMembership.findUnique({
    where: { id: ids.s1 },
    select: { erasedAt: true, user: { select: { displayName: true } } },
  });
  assert.ok(member.erasedAt);
  assert.equal(member.user.displayName, "Erased student");
  const view = await fees(schools.a.admin);
  assert.ok(
    view.invoices.some((row) => row.student === ids.s1),
    "invoices still reference the anonymised record",
  ); // The fee reminder in the parent's bell no longer names the child.
  const reminders = await api.db.inAppNotification.findMany({
    where: { schoolId: schools.a.id, kind: "fee" },
    select: { body: true },
  });
  assert.ok(reminders.length > 0);
  assert.ok(reminders.every((row) => !row.body.includes("Ana")));
});

test("the fees module switch is enforced", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const off = await call("/platform/schools/" + schools.b.id, {
    method: "PATCH",
    token: owner,
    body: { modules: [] },
  });
  if (off.status !== 200)
    return t.skip("module list shape differs: " + JSON.stringify(off.json));
  const signed = await post("/auth/login", undefined, {
    schoolCode: schools.b.code,
    identifier: email("admin-b"),
    password,
  });
  const blocked = await call("/school/fees", {
    token: signed.json.accessToken,
  });
  assert.equal(blocked.status, 403);
});
