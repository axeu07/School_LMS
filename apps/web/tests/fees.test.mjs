import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) {
      return next(
        new URL("../src/" + specifier.slice(2) + ".ts", import.meta.url).href,
        context,
      );
    }
    if (
      specifier.startsWith("./") &&
      !specifier.endsWith(".ts") &&
      context.parentURL?.endsWith(".ts")
    ) {
      return next(specifier + ".ts", context);
    }
    return next(specifier, context);
  },
});

const { academicSeed } = await import("../src/services/academic-seed.ts");
const { feeSeed, decodeFeeState } = await import("../src/services/fee-seed.ts");
const {
  invoiceSummary,
  invoicesFor,
  feeTotals,
  saveFeeItem,
  removeFeeItem,
  generateInvoices,
  cancelInvoice,
  recordPayment,
  payOnline,
  sendReminders,
  saveGateway,
} = await import("../src/services/fee-model.ts");

const school = academicSeed.schools.westfield;
const admin = {
  school: "westfield",
  role: "school-admin",
  person: "westfield-admin",
};
const teacher = {
  school: "westfield",
  role: "teacher",
  person: "westfield-teacher",
};
const parent = {
  school: "westfield",
  role: "parent",
  person: "westfield-parent",
  child: "westfield-student-0",
};
const today = "2026-11-23";
const fees = (state) => state.schools.westfield;
const invoiceFor = (state, fee, student = "westfield-student-0") =>
  fees(state).invoices.find(
    (item) => item.fee === fee && item.student === student,
  );

test("seed invoices show paid, part-paid and overdue balances", () => {
  const school0 = fees(feeSeed);
  const term2 = invoiceFor(feeSeed, "westfield-fee-t2-0");
  assert.deepEqual(invoiceSummary(school0, term2, today), {
    paid: 20000,
    balance: 22000,
    status: "Overdue",
  });
  assert.equal(
    invoiceSummary(school0, invoiceFor(feeSeed, "westfield-fee-dev-0"), today)
      .status,
    "Paid",
  );
  assert.equal(
    invoiceSummary(school0, term2, "2026-11-01").status,
    "Partly paid",
  );
  const totals = feeTotals(school0, school0.invoices, today);
  assert.equal(totals.billed, 8500 * 2 + 42000 * 2 + 38000 * 2);
  assert.equal(totals.outstanding, 22000 + 38000);
  assert.equal(totals.overdue, 60000);
  assert.ok(
    school0.payments.every(
      (item) =>
        item.gateway.razorpayOrderId === "" &&
        item.gateway.razorpayPaymentId === "" &&
        item.gateway.razorpaySignature === "",
    ),
    "Razorpay columns start blank",
  );
  assert.equal(school0.gateway.keyId, "");
  assert.deepEqual(decodeFeeState(JSON.stringify(feeSeed)), feeSeed);
  assert.equal(decodeFeeState("{"), feeSeed);
});

test("fee structure validates and locks invoiced amounts", () => {
  const item = {
    id: "fee-new",
    year: "westfield-year",
    grade: "Grade 8",
    name: "Sports fee",
    amount: 2500,
    due: "2027-01-15",
  };
  assert.throws(
    () => saveFeeItem(feeSeed, school, teacher, item),
    /administrator/,
  );
  assert.throws(
    () => saveFeeItem(feeSeed, school, admin, { ...item, grade: "Grade 12" }),
    /sections in this academic year/,
  );
  assert.throws(
    () => saveFeeItem(feeSeed, school, admin, { ...item, amount: 10.5 }),
    /whole rupees/,
  );
  assert.throws(
    () => saveFeeItem(feeSeed, school, admin, { ...item, due: "2028-01-01" }),
    /within the academic year/,
  );
  let state = saveFeeItem(feeSeed, school, admin, item);
  assert.throws(
    () =>
      saveFeeItem(state, school, admin, {
        ...item,
        id: "dup",
        name: "sports FEE",
      }),
    /already has a fee/,
  );
  assert.throws(
    () =>
      saveFeeItem(feeSeed, school, admin, {
        ...fees(feeSeed).structure[0],
        amount: 9000,
      }),
    /locked/,
  );
  assert.throws(
    () => removeFeeItem(feeSeed, admin, fees(feeSeed).structure[0].id),
    /Cancel them first/,
  );
  state = removeFeeItem(state, admin, "fee-new");
  assert.deepEqual(fees(state).structure, fees(feeSeed).structure);
});

test("invoices generate once per eligible student with sequential numbers", () => {
  let state = generateInvoices(
    feeSeed,
    school,
    admin,
    "westfield-fee-exam",
    today,
  );
  const created = fees(state).invoices.filter(
    (item) => item.fee === "westfield-fee-exam",
  );
  // Grade 8 · A, Grade 7 · B and the Class 10 demo student.
  assert.equal(created.length, 3);
  assert.deepEqual(
    created.map((item) => item.number),
    ["INV-WA-0007", "INV-WA-0008", "INV-WA-0009"],
  );
  assert.throws(
    () => generateInvoices(state, school, admin, "westfield-fee-exam", today),
    /already has an invoice/,
  );
  state = cancelInvoice(state, admin, created[0].id);
  assert.equal(
    invoiceSummary(
      fees(state),
      fees(state).invoices.find((i) => i.id === created[0].id),
      today,
    ).status,
    "Cancelled",
  );
  assert.throws(
    () =>
      cancelInvoice(state, admin, invoiceFor(state, "westfield-fee-dev-0").id),
    /has payments/,
  );
  state = generateInvoices(state, school, admin, "westfield-fee-exam", today);
  assert.equal(fees(state).counters.invoice, 10);
});

test("front-office payments validate amounts, methods and references", () => {
  const term2 = invoiceFor(feeSeed, "westfield-fee-t2-0");
  const payment = {
    amount: 5000,
    method: "Cheque",
    paidOn: today,
    reference: "CHQ 88123",
  };
  assert.throws(
    () =>
      recordPayment(
        feeSeed,
        admin,
        term2.id,
        { ...payment, amount: 22001 },
        today,
      ),
    /balance due/,
  );
  assert.throws(
    () =>
      recordPayment(
        feeSeed,
        admin,
        term2.id,
        { ...payment, reference: " " },
        today,
      ),
    /reference/,
  );
  assert.throws(
    () =>
      recordPayment(
        feeSeed,
        admin,
        term2.id,
        { ...payment, method: "Online" },
        today,
      ),
    /how the payment/,
  );
  assert.throws(
    () =>
      recordPayment(
        feeSeed,
        admin,
        term2.id,
        { ...payment, paidOn: "2026-11-30" },
        today,
      ),
    /up to today/,
  );
  const state = recordPayment(feeSeed, admin, term2.id, payment, today);
  const added = fees(state).payments.at(-1);
  assert.equal(added.receipt, "RCPT-WA-0006");
  assert.equal(added.status, "Recorded");
  assert.equal(invoiceSummary(fees(state), term2, today).balance, 17000);
  assert.throws(
    () =>
      recordPayment(
        feeSeed,
        admin,
        invoiceFor(feeSeed, "westfield-fee-dev-0").id,
        payment,
        today,
      ),
    /already paid/,
  );
});

test("parents pay only their linked child's invoices, as simulated online payments", () => {
  const mine = invoicesFor(fees(feeSeed), school, parent);
  assert.ok(mine.every((item) => item.student === "westfield-student-0"));
  const other = invoiceFor(
    feeSeed,
    "westfield-fee-t2-1",
    "westfield-student-1",
  );
  assert.throws(
    () => payOnline(feeSeed, school, parent, other.id, today),
    /unavailable for your child/,
  );
  assert.throws(
    () => payOnline(feeSeed, school, admin, other.id, today),
    /Only a parent/,
  );
  const term2 = invoiceFor(feeSeed, "westfield-fee-t2-0");
  const state = payOnline(feeSeed, school, parent, term2.id, today);
  const added = fees(state).payments.at(-1);
  assert.equal(added.amount, 22000);
  assert.equal(added.status, "Simulated");
  assert.equal(added.gateway.razorpayPaymentId, "");
  assert.equal(invoiceSummary(fees(state), term2, today).status, "Paid");
});

test("reminders go only to invoices with a balance", () => {
  let n = 0;
  const id = () => "r" + ++n;
  const paid = invoiceFor(feeSeed, "westfield-fee-dev-0").id;
  const due = invoiceFor(feeSeed, "westfield-fee-t2-0").id;
  assert.throws(
    () => sendReminders(feeSeed, admin, [paid], "SMS", today, id),
    /balance due/,
  );
  const state = sendReminders(feeSeed, admin, [paid, due], "SMS", today, id);
  assert.deepEqual(fees(state).reminders.slice(-1), [
    { id: "r1", invoice: due, sentOn: today, channel: "SMS" },
  ]);
});

test("Razorpay settings keep only a public key ID and validate it", () => {
  const base = {
    provider: "razorpay",
    enabled: false,
    mode: "test",
    keyId: "",
  };
  assert.doesNotThrow(() => saveGateway(feeSeed, admin, base));
  assert.throws(
    () => saveGateway(feeSeed, admin, { ...base, enabled: true }),
    /before enabling/,
  );
  assert.throws(
    () => saveGateway(feeSeed, admin, { ...base, keyId: "secret123" }),
    /rzp_test_/,
  );
  assert.throws(
    () =>
      saveGateway(feeSeed, admin, { ...base, keyId: "rzp_live_ABCDEFGH12" }),
    /selected mode/,
  );
  const state = saveGateway(feeSeed, admin, {
    ...base,
    enabled: true,
    keyId: " rzp_test_ABCDEFGH12 ",
  });
  assert.equal(fees(state).gateway.keyId, "rzp_test_ABCDEFGH12");
  assert.equal(Object.keys(fees(state).gateway).includes("keySecret"), false);
  assert.throws(() => saveGateway(feeSeed, teacher, base), /administrator/);
});

// Phase 4 rules (approved): installment plans, per-invoice concessions,
// gateway capture recorded once with any excess flagged as a refund due.
const model = await import("../src/services/fee-model.ts");

test("installment plans validate and bill one invoice per installment", () => {
  const plan = {
    id: "fee-plan",
    year: "westfield-year",
    grade: "Grade 8",
    name: "Transport",
    amount: 9000,
    due: "",
    installments: [
      { label: "Part 1", amount: 3000, due: "2026-12-10" },
      { label: "Part 2", amount: 3000, due: "2027-01-10" },
      { label: "Part 3", amount: 3000, due: "2027-02-10" },
    ],
  };
  const bad = (change, message) =>
    assert.throws(
      () => saveFeeItem(feeSeed, school, admin, { ...plan, ...change }),
      message,
    );
  bad({ amount: 9001 }, /add up/);
  bad({ installments: plan.installments.slice(0, 1) }, /2 to 12/);
  bad(
    {
      installments: [
        plan.installments[1],
        plan.installments[0],
        plan.installments[2],
      ],
    },
    /due-date order/,
  );
  bad(
    {
      installments: plan.installments.map((part) => ({
        ...part,
        label: "Same",
      })),
    },
    /different name/,
  );
  let state = saveFeeItem(feeSeed, school, admin, plan);
  assert.equal(fees(state).structure.at(-1).due, "2026-12-10");
  state = generateInvoices(state, school, admin, "fee-plan", today);
  const billed = fees(state).invoices.filter((item) => item.fee === "fee-plan");
  const students = new Set(billed.map((item) => item.student));
  assert.equal(billed.length, students.size * 3);
  assert.deepEqual(
    billed
      .filter((item) => item.student === [...students][0])
      .map((item) => [item.installment, item.amount, item.due]),
    [
      [1, 3000, "2026-12-10"],
      [2, 3000, "2027-01-10"],
      [3, 3000, "2027-02-10"],
    ],
  );
  assert.equal(
    model.invoiceFeeName(fees(state), billed[1]),
    "Transport · Part 2",
  );
  assert.throws(
    () =>
      saveFeeItem(state, school, admin, {
        ...plan,
        installments: plan.installments.map((p, i) =>
          i ? p : { ...p, label: "First" },
        ),
      }),
    /locked/,
  );
  assert.throws(
    () => generateInvoices(state, school, admin, "fee-plan", today),
    /already has/,
  );
});

test("concessions reduce the balance up to the unpaid part", () => {
  const term2 = invoiceFor(feeSeed, "westfield-fee-t2-0"); // 42,000, 20,000 paid
  assert.throws(
    () =>
      model.setConcession(
        feeSeed,
        teacher,
        term2.id,
        { amount: 100, reason: "x" },
        today,
      ),
    /administrator/,
  );
  assert.throws(
    () =>
      model.setConcession(
        feeSeed,
        admin,
        term2.id,
        { amount: 22_001, reason: "Sibling" },
        today,
      ),
    /unpaid part/,
  );
  assert.throws(
    () =>
      model.setConcession(
        feeSeed,
        admin,
        term2.id,
        { amount: 2000, reason: " " },
        today,
      ),
    /reason/,
  );
  let state = model.setConcession(
    feeSeed,
    admin,
    term2.id,
    { amount: 2000, reason: "Sibling" },
    today,
  );
  const invoice = invoiceFor(state, "westfield-fee-t2-0");
  assert.deepEqual(invoice.concession, {
    amount: 2000,
    reason: "Sibling",
    on: today,
  });
  assert.equal(invoiceSummary(fees(state), invoice, today).balance, 20_000);
  const totals = feeTotals(fees(state), fees(state).invoices, today);
  assert.equal(totals.concessions, 2000);
  assert.equal(
    totals.billed,
    feeTotals(fees(feeSeed), fees(feeSeed).invoices, today).billed - 2000,
  );
  state = model.setConcession(
    state,
    admin,
    term2.id,
    { amount: 0, reason: "" },
    today,
  );
  assert.equal(invoiceFor(state, "westfield-fee-t2-0").concession, undefined);
});

test("gateway captures are recorded once and flag any excess", () => {
  const term2 = invoiceFor(feeSeed, "westfield-fee-t2-0"); // balance 22,000
  const capture = (state, paymentId, amount) =>
    model.captureGatewayPayment(state, admin, term2.id, {
      amount,
      orderId: "order_1",
      paymentId,
      signature: "sig",
      paidOn: today,
    });
  // The front office took 5,000 while the parent paid the full 22,000 online.
  let state = recordPayment(
    feeSeed,
    admin,
    term2.id,
    { amount: 5000, method: "Cash", paidOn: today, reference: "" },
    today,
  );
  state = capture(state, "pay_1", 22_000);
  assert.equal(
    capture(state, "pay_1", 22_000),
    state,
    "a repeat changes nothing",
  );
  const online = fees(state).payments.at(-1);
  assert.equal(online.status, "Captured");
  assert.equal(online.refundDue, 5000);
  assert.equal(online.gateway.razorpayPaymentId, "pay_1");
  const summary = invoiceSummary(
    fees(state),
    invoiceFor(state, "westfield-fee-t2-0"),
    today,
  );
  assert.equal(summary.balance, 0);
  assert.equal(summary.paid, 42_000);
  assert.equal(
    feeTotals(fees(state), fees(state).invoices, today).refundDue,
    5000,
  );
  assert.throws(
    () =>
      model.markRefunded(
        state,
        parent,
        online.id,
        { amount: 5000, reference: "rfnd_1" },
        today,
      ),
    /administrator/,
  );
  assert.throws(
    () =>
      model.markRefunded(
        state,
        admin,
        online.id,
        { amount: 4000, reference: "rfnd_1" },
        today,
      ),
    /full refund due/,
  );
  assert.throws(
    () =>
      model.markRefunded(
        state,
        admin,
        online.id,
        { amount: 5000, reference: " " },
        today,
      ),
    /transaction reference/,
  );
  state = model.markRefunded(
    state,
    admin,
    online.id,
    { amount: 5000, reference: "rfnd_1" },
    today,
  );
  assert.equal(
    fees(state).payments.find((p) => p.id === online.id).refundReference,
    "rfnd_1",
  );
  assert.equal(model.feeReport(fees(state), today).totals.refunded, 5000);
  assert.equal(
    feeTotals(fees(state), fees(state).invoices, today).refundDue,
    0,
  );
  assert.throws(
    () =>
      model.markRefunded(
        state,
        admin,
        online.id,
        { amount: 5000, reference: "rfnd_2" },
        today,
      ),
    /no refund due/,
  );
  const report = model.feeReport(fees(state), today);
  assert.ok(report.rows.some((row) => row.fee === "Tuition · Term 2"));
  assert.equal(
    report.totals.collected,
    feeTotals(fees(state), fees(state).invoices, today).collected,
  );
});

test("a client school's prefix numbers its invoices and receipts", () => {
  const state = {
    version: 1,
    schools: { westfield: { ...fees(feeSeed), prefix: "SPS26" } },
  };
  const paid = recordPayment(
    state,
    admin,
    invoiceFor(feeSeed, "westfield-fee-t2-1", "westfield-student-1").id,
    { amount: 100, method: "Cash", paidOn: today, reference: "" },
    today,
  );
  assert.match(fees(paid).payments.at(-1).receipt, /^RCPT-SPS26-\d{4}$/);
});

test("a fully waived invoice shows Waived; mixed settlement keeps collected and waived apart", () => {
  const term2 = invoiceFor(
    feeSeed,
    "westfield-fee-t2-1",
    "westfield-student-1",
  ); // unpaid
  let state = model.setConcession(
    feeSeed,
    admin,
    term2.id,
    { amount: term2.amount, reason: "Scholarship" },
    today,
  );
  const waived = invoiceSummary(
    fees(state),
    invoiceFor(state, "westfield-fee-t2-1", "westfield-student-1"),
    today,
  );
  assert.deepEqual(waived, { paid: 0, balance: 0, status: "Waived" });
  // Paid 20,000 of 42,000, then 22,000 waived: Paid, not Waived.
  const mixed = invoiceFor(feeSeed, "westfield-fee-t2-0");
  state = model.setConcession(
    state,
    admin,
    mixed.id,
    { amount: 22_000, reason: "Hardship" },
    today,
  );
  assert.equal(
    invoiceSummary(fees(state), invoiceFor(state, "westfield-fee-t2-0"), today)
      .status,
    "Paid",
  );
  const totals = feeTotals(fees(state), fees(state).invoices, today);
  assert.equal(totals.waivedInvoices, 1);
  assert.equal(
    totals.charged,
    totals.concessions + totals.collected + totals.outstanding,
  );
  assert.equal(
    totals.collected,
    feeTotals(fees(feeSeed), fees(feeSeed).invoices, today).collected,
    "waiving never counts as collected",
  );
  const csv = model.feeReportCsv(
    model.feeReport(fees(state), today),
    "Westfield",
    today,
  );
  assert.match(csv, /"Waived \(concessions\)"/);
  assert.match(csv, /"Invoices fully waived","1"/);
  const unsafe = model.feeReportCsv(
    {
      rows: [{ fee: "=cmd()", grade: "", due: "", invoices: 0 }],
      byMethod: {},
      totals: {},
    },
    "S",
    today,
  );
  assert.ok(unsafe.includes('"\'=cmd()"'), "spreadsheet formulas are defused");
});
