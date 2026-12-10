import type { SchoolId } from "@/types/demo";
import {
  currentEnrollment,
  linkedStudents,
  requireRule,
  validDate,
  type AcademicSchool,
} from "./academic-model";
import type { AssignmentActor } from "./assignment-model";

/* ---------- Types ---------- */

/** One dated part of a fee that is paid in installments. */
export type Installment = {
  label: string;
  /** Whole rupees. */
  amount: number;
  due: string;
};
/** One charge in the fee structure, billed to every student in a grade. */
export type FeeItem = {
  id: string;
  year: string;
  /** A class / grade label from Classes & Sections, or "All". */
  grade: string;
  name: string;
  /** Whole rupees. */
  amount: number;
  /** With installments: the first installment's due date. */
  due: string;
  /**
   * An installment plan: 2–12 dated parts adding up to the amount. Each part
   * is billed as its own invoice. Absent for a fee paid in one go.
   */
  installments?: Installment[];
};
/** A fee manager's reduction of one invoice (sibling, scholarship…). */
export type Concession = {
  /** Whole rupees, taken off the invoice amount. */
  amount: number;
  reason: string;
  on: string;
};
export type Invoice = {
  id: string;
  number: string;
  student: string;
  fee: string;
  amount: number;
  issued: string;
  due: string;
  cancelled: boolean;
  /** The 1-based installment of the fee this invoice bills, if any. */
  installment?: number;
  concession?: Concession;
};
export const offlineMethods = [
  "Cash",
  "Cheque",
  "Bank transfer",
  "UPI",
] as const;
export type PaymentMethod = (typeof offlineMethods)[number] | "Online";
/**
 * Razorpay columns stay blank for offline and simulated payments. For a
 * gateway payment they hold the order ID, payment ID and checkout signature.
 */
export type GatewayColumns = {
  provider: "" | "razorpay";
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
};
export type Payment = {
  id: string;
  receipt: string;
  invoice: string;
  amount: number;
  method: PaymentMethod;
  paidOn: string;
  reference: string;
  /** "Simulated" marks demo online payments that never reached a gateway. */
  status: "Recorded" | "Simulated" | "Captured";
  gateway: GatewayColumns;
  /**
   * A gateway payment captured for more than the balance left (the front
   * office took a payment meanwhile): the excess, to refund by hand.
   */
  refundDue?: number;
  /** When the school recorded the excess as refunded. */
  refundedOn?: string;
  /** The refund recorded: always the full refund due. */
  refundedAmount?: number;
  /** The refund's transaction reference (e.g. Razorpay rfnd_…). */
  refundReference?: string;
};
export const reminderChannels = ["In-app", "Email", "SMS", "WhatsApp"] as const;
export type ReminderChannel = (typeof reminderChannels)[number];
export type Reminder = {
  id: string;
  invoice: string;
  sentOn: string;
  channel: ReminderChannel;
};
/**
 * Browser-safe gateway settings. Only the public Key ID belongs here; the key
 * secret and webhook secret are kept encrypted on the server, never sent to
 * the browser.
 */
export type GatewaySettings = {
  provider: "razorpay";
  enabled: boolean;
  mode: "test" | "live";
  keyId: string;
  /** From the server: whether the secrets are saved, and the webhook address. */
  server?: {
    keySecretSet: boolean;
    webhookSecretSet: boolean;
    webhookUrl: string;
  };
};
export type FeeSchool = {
  structure: FeeItem[];
  invoices: Invoice[];
  payments: Payment[];
  reminders: Reminder[];
  gateway: GatewaySettings;
  counters: { invoice: number; receipt: number };
  /** Invoice and receipt number code (a client school's code). */
  prefix?: string;
};
export type FeeState = { version: 1; schools: Record<SchoolId, FeeSchool> };

export const blankGateway: GatewayColumns = {
  provider: "",
  razorpayOrderId: "",
  razorpayPaymentId: "",
  razorpaySignature: "",
};

/* ---------- Numbering ---------- */

const demoCodes: Record<string, string> = {
  westfield: "PD",
  harborview: "GP",
  cedar: "CG",
};
const code = (school: SchoolId, fees?: FeeSchool) =>
  fees?.prefix || demoCodes[school] || String(school).toUpperCase();
export const invoiceNumber = (school: SchoolId, n: number, fees?: FeeSchool) =>
  "INV-" + code(school, fees) + "-" + String(n).padStart(4, "0");
export const receiptNumber = (school: SchoolId, n: number, fees?: FeeSchool) =>
  "RCPT-" + code(school, fees) + "-" + String(n).padStart(4, "0");

/* ---------- Queries ---------- */

/**
 * "Waived": a concession covers the whole invoice and nothing was paid. An
 * invoice settled by payments and a concession together is "Paid"; reports
 * and receipts show the collected and waived amounts apart.
 */
export type InvoiceStatus =
  "Paid" | "Partly paid" | "Unpaid" | "Overdue" | "Cancelled" | "Waived";

/** What a payment puts towards its invoice (an excess to refund doesn't). */
export const appliedAmount = (payment: Payment) =>
  payment.amount - (payment.refundDue ?? 0);

export function invoiceSummary(
  fees: FeeSchool,
  invoice: Invoice,
  today: string,
) {
  const paid = fees.payments
    .filter((item) => item.invoice === invoice.id)
    .reduce((sum, item) => sum + appliedAmount(item), 0);
  const concession = invoice.concession?.amount ?? 0;
  const balance = invoice.cancelled
    ? 0
    : Math.max(0, invoice.amount - concession - paid);
  const status: InvoiceStatus = invoice.cancelled
    ? "Cancelled"
    : balance === 0
      ? paid === 0 && concession > 0
        ? "Waived"
        : "Paid"
      : invoice.due < today
        ? "Overdue"
        : paid > 0
          ? "Partly paid"
          : "Unpaid";
  return { paid, balance, status };
}

/** The fee's name, with the installment when the invoice bills one. */
export function invoiceFeeName(fees: FeeSchool, invoice?: Invoice) {
  const fee = fees.structure.find((item) => item.id === invoice?.fee);
  if (!fee) return undefined;
  const part = invoice?.installment
    ? fee.installments?.[invoice.installment - 1]
    : undefined;
  return part ? fee.name + " · " + part.label : fee.name;
}

/** Invoices the actor may see: all for admins, a linked child's for parents. */
export function invoicesFor(
  fees: FeeSchool,
  school: AcademicSchool,
  actor: AssignmentActor,
) {
  if (actor.role === "school-admin") return fees.invoices;
  const student =
    actor.role === "parent"
      ? linkedStudents(school, actor.person).find(
          (item) => item.id === actor.child,
        )?.id
      : actor.role === "student"
        ? actor.person
        : undefined;
  return fees.invoices.filter((item) => item.student === student);
}

/**
 * Charged is the invoices' full amount; concessions (waived) come off it to
 * give billed; collected counts only what payments put towards the invoices
 * (never waived amounts); refund due is gateway excess not yet refunded.
 * charged = concessions + collected + outstanding.
 */
export function feeTotals(fees: FeeSchool, invoices: Invoice[], today: string) {
  const live = invoices.filter((item) => !item.cancelled);
  const summaries = live.map((item) => ({
    invoice: item,
    ...invoiceSummary(fees, item, today),
  }));
  const concessions = live.reduce(
    (sum, item) => sum + (item.concession?.amount ?? 0),
    0,
  );
  const charged = live.reduce((sum, item) => sum + item.amount, 0);
  const billed = charged - concessions;
  const collected = summaries.reduce((sum, item) => sum + item.paid, 0);
  const ids = new Set(invoices.map((item) => item.id));
  return {
    charged,
    billed,
    collected,
    concessions,
    waivedInvoices: summaries.filter((item) => item.status === "Waived").length,
    outstanding: billed - collected,
    overdue: summaries
      .filter((item) => item.status === "Overdue")
      .reduce((sum, item) => sum + item.balance, 0),
    refundDue: fees.payments
      .filter((item) => ids.has(item.invoice) && !item.refundedOn)
      .reduce((sum, item) => sum + (item.refundDue ?? 0), 0),
    rate: billed ? Math.round((100 * collected) / billed) : undefined,
    summaries,
  };
}

/** Students in a fee item's grade with a current enrollment in its year. */
export function eligibleStudents(school: AcademicSchool, item: FeeItem) {
  return school.students.filter((student) => {
    const enrollment = currentEnrollment(school, student.id);
    const section = school.sections.find(
      (group) => group.id === enrollment?.section,
    );
    return (
      section?.year === item.year &&
      (item.grade === "All" || section.grade === item.grade)
    );
  });
}

/** The parts a fee is billed in: its installments, or the whole fee. */
export function feeParts(item: FeeItem) {
  return item.installments?.length
    ? item.installments.map((part, index) => ({ ...part, number: index + 1 }))
    : [{ label: "", amount: item.amount, due: item.due, number: 0 }];
}

/** Eligible students still missing an invoice for some part of the fee. */
export function studentsToBill(
  fees: FeeSchool,
  school: AcademicSchool,
  item: FeeItem,
) {
  const parts = feeParts(item);
  const billed = new Set(
    fees.invoices
      .filter((row) => row.fee === item.id && !row.cancelled)
      .map((row) => row.student + "#" + (row.installment ?? 0)),
  );
  return eligibleStudents(school, item).flatMap((student) => {
    const missing = parts.filter(
      (part) => !billed.has(student.id + "#" + part.number),
    );
    return missing.length ? [{ student, parts: missing }] : [];
  });
}

/** A collection report: one row per fee (and installment), then totals. */
export function feeReport(fees: FeeSchool, today: string) {
  const rows = fees.structure.flatMap((item) =>
    feeParts(item).flatMap((part) => {
      const invoices = fees.invoices.filter(
        (row) => row.fee === item.id && (row.installment ?? 0) === part.number,
      );
      if (!invoices.length) return [];
      const totals = feeTotals(fees, invoices, today);
      return [
        {
          fee: item.name + (part.label ? " · " + part.label : ""),
          grade: item.grade,
          year: item.year,
          due: part.due,
          invoices: invoices.filter((row) => !row.cancelled).length,
          charged: totals.charged,
          concessions: totals.concessions,
          billed: totals.billed,
          collected: totals.collected,
          outstanding: totals.outstanding,
          overdue: totals.overdue,
        },
      ];
    }),
  );
  const byMethod: Record<string, number> = {};
  for (const payment of fees.payments)
    byMethod[payment.method] =
      (byMethod[payment.method] ?? 0) + appliedAmount(payment);
  const all = feeTotals(fees, fees.invoices, today);
  const refunded = fees.payments.reduce(
    (sum, item) => sum + (item.refundedAmount ?? 0),
    0,
  );
  const totals = {
    charged: all.charged,
    concessions: all.concessions,
    waivedInvoices: all.waivedInvoices,
    billed: all.billed,
    collected: all.collected,
    outstanding: all.outstanding,
    overdue: all.overdue,
    refundDue: all.refundDue,
    refunded,
    rate: all.rate,
  };
  return { rows, byMethod, totals };
}

/** The collection report as CSV lines (the web download and the API share it). */
export function feeReportCsv(
  report: ReturnType<typeof feeReport>,
  school: string,
  today: string,
) {
  const cell = (value: string | number | undefined) => {
    const text = String(value ?? "");
    // Quote, and defuse spreadsheet formulas.
    const safe = /^[=+\-@]/.test(text) ? "'" + text : text;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  const row = (cells: (string | number | undefined)[]) =>
    cells.map(cell).join(",");
  const lines = [
    row([school, "Fee collection report", today]),
    row([
      "Fee",
      "Class",
      "Due",
      "Invoices",
      "Charged",
      "Waived (concessions)",
      "Billed",
      "Collected",
      "Outstanding",
      "Overdue",
    ]),
    ...report.rows.map((item) =>
      row([
        item.fee,
        item.grade,
        item.due,
        item.invoices,
        item.charged,
        item.concessions,
        item.billed,
        item.collected,
        item.outstanding,
        item.overdue,
      ]),
    ),
    row([
      "Total",
      "",
      "",
      "",
      report.totals.charged,
      report.totals.concessions,
      report.totals.billed,
      report.totals.collected,
      report.totals.outstanding,
      report.totals.overdue,
    ]),
    "",
    row(["Collected by method", "Amount"]),
    ...Object.entries(report.byMethod).map(([method, amount]) =>
      row([method, amount]),
    ),
    row(["Invoices fully waived", report.totals.waivedInvoices]),
    row(["Refunds due", report.totals.refundDue]),
    row(["Refunded", report.totals.refunded]),
  ];
  return "﻿" + lines.join("\r\n") + "\r\n";
}

/* ---------- Rules ---------- */

function requireAdmin(actor: AssignmentActor) {
  requireRule(
    actor.role === "school-admin",
    "Only the school administrator can manage fees.",
  );
}

function replace(
  state: FeeState,
  actor: AssignmentActor,
  fees: FeeSchool,
): FeeState {
  return { ...state, schools: { ...state.schools, [actor.school]: fees } };
}

const wholeRupees = (value: number) =>
  Number.isInteger(value) && value > 0 && value <= 10_000_000;

function checkInstallments(
  parts: Installment[],
  amount: number,
  year: { start: string; end: string },
) {
  requireRule(
    parts.length >= 2 && parts.length <= 12,
    "An installment plan has 2 to 12 installments.",
  );
  const labels = new Set<string>();
  parts.forEach((part, index) => {
    requireRule(part.label, "Name every installment.");
    requireRule(
      !labels.has(part.label.toLowerCase()),
      "Each installment needs a different name.",
    );
    labels.add(part.label.toLowerCase());
    requireRule(
      wholeRupees(part.amount),
      "Enter each installment in whole rupees.",
    );
    requireRule(
      validDate(part.due) && part.due >= year.start && part.due <= year.end,
      "Choose installment due dates within the academic year.",
    );
    requireRule(
      index === 0 || part.due > parts[index - 1].due,
      "List installments in due-date order, each due after the one before.",
    );
  });
  requireRule(
    parts.reduce((sum, part) => sum + part.amount, 0) === amount,
    "The installments must add up to the fee amount.",
  );
}

export function saveFeeItem(
  state: FeeState,
  school: AcademicSchool,
  actor: AssignmentActor,
  value: FeeItem,
) {
  requireAdmin(actor);
  const fees = state.schools[actor.school];
  const name = value.name.trim();
  requireRule(name, "Enter a fee name.");
  requireRule(wholeRupees(value.amount), "Enter an amount in whole rupees.");
  const year = school.years.find((item) => item.id === value.year);
  requireRule(
    year && year.status !== "Archived",
    "Choose an open academic year.",
  );
  requireRule(
    value.grade === "All" ||
      school.sections.some(
        (item) => item.year === value.year && item.grade === value.grade,
      ),
    "Choose a class that has sections in this academic year.",
  );
  const installments = value.installments?.length
    ? value.installments.map((part) => ({ ...part, label: part.label.trim() }))
    : undefined;
  if (installments) checkInstallments(installments, value.amount, year);
  const due = installments ? installments[0].due : value.due;
  requireRule(
    validDate(due) && due >= year.start && due <= year.end,
    "Choose a due date within the academic year.",
  );
  requireRule(
    !fees.structure.some(
      (item) =>
        item.id !== value.id &&
        item.year === value.year &&
        item.grade === value.grade &&
        item.name.toLowerCase() === name.toLowerCase(),
    ),
    "This class already has a fee with that name.",
  );
  const existing = fees.structure.find((item) => item.id === value.id);
  const invoiced = fees.invoices.some((item) => item.fee === value.id);
  requireRule(
    !invoiced ||
      (existing!.amount === value.amount &&
        existing!.grade === value.grade &&
        existing!.year === value.year &&
        JSON.stringify(existing!.installments ?? []) ===
          JSON.stringify(installments ?? [])),
    "Invoices exist for this fee, so its amount, installments, class and year are locked.",
  );
  const item: FeeItem = {
    id: value.id,
    year: value.year,
    grade: value.grade,
    name,
    amount: value.amount,
    due,
    ...(installments ? { installments } : {}),
  };
  return replace(state, actor, {
    ...fees,
    structure: existing
      ? fees.structure.map((row) => (row.id === value.id ? item : row))
      : [...fees.structure, item],
  });
}

export function removeFeeItem(
  state: FeeState,
  actor: AssignmentActor,
  id: string,
) {
  requireAdmin(actor);
  const fees = state.schools[actor.school];
  requireRule(
    !fees.invoices.some((item) => item.fee === id),
    "Invoices exist for this fee. Cancel them first.",
  );
  return replace(state, actor, {
    ...fees,
    structure: fees.structure.filter((item) => item.id !== id),
  });
}

/**
 * Bills every eligible student who doesn't already have an invoice for the
 * fee: one invoice per installment when the fee has a plan.
 */
export function generateInvoices(
  state: FeeState,
  school: AcademicSchool,
  actor: AssignmentActor,
  feeId: string,
  today: string,
) {
  requireAdmin(actor);
  const fees = state.schools[actor.school];
  const item = fees.structure.find((row) => row.id === feeId);
  requireRule(item, "Choose a fee from the structure.");
  const pending = studentsToBill(fees, school, item);
  requireRule(
    pending.length,
    "Every eligible student already has an invoice for this fee.",
  );
  let counter = fees.counters.invoice;
  const invoices = pending.flatMap(({ student, parts }) =>
    parts.map((part) => {
      counter += 1;
      return {
        id: actor.school + "-inv-" + counter,
        number: invoiceNumber(actor.school, counter, fees),
        student: student.id,
        fee: item.id,
        amount: part.amount,
        issued: today,
        due: part.due,
        cancelled: false,
        ...(part.number ? { installment: part.number } : {}),
      };
    }),
  );
  return replace(state, actor, {
    ...fees,
    invoices: [...fees.invoices, ...invoices],
    counters: { ...fees.counters, invoice: counter },
  });
}

export function cancelInvoice(
  state: FeeState,
  actor: AssignmentActor,
  id: string,
) {
  requireAdmin(actor);
  const fees = state.schools[actor.school];
  requireRule(
    fees.invoices.some((item) => item.id === id),
    "This invoice is unavailable.",
  );
  requireRule(
    !fees.payments.some((item) => item.invoice === id),
    "This invoice has payments, so it can't be cancelled.",
  );
  return replace(state, actor, {
    ...fees,
    invoices: fees.invoices.map((item) =>
      item.id === id ? { ...item, cancelled: true } : item,
    ),
  });
}

/**
 * Grants, changes or (with 0) removes a concession on one invoice. It can't
 * take off more than the part of the invoice that is still unpaid.
 */
export function setConcession(
  state: FeeState,
  actor: AssignmentActor,
  invoiceId: string,
  value: { amount: number; reason: string },
  today: string,
) {
  requireAdmin(actor);
  const fees = state.schools[actor.school];
  const invoice = fees.invoices.find((item) => item.id === invoiceId);
  requireRule(invoice, "This invoice is unavailable.");
  requireRule(!invoice.cancelled, "This invoice is cancelled.");
  const reason = value.reason.trim();
  requireRule(
    Number.isInteger(value.amount) && value.amount >= 0,
    "Enter the concession in whole rupees.",
  );
  const { paid } = invoiceSummary(fees, invoice, today);
  requireRule(
    value.amount <= invoice.amount - paid,
    "A concession can't be more than the unpaid part of the invoice.",
  );
  requireRule(
    !value.amount || (reason && reason.length <= 200),
    "Enter the reason for the concession (up to 200 characters).",
  );
  const next: Invoice = { ...invoice };
  delete next.concession;
  if (value.amount)
    next.concession = { amount: value.amount, reason, on: today };
  return replace(state, actor, {
    ...fees,
    invoices: fees.invoices.map((item) =>
      item.id === invoiceId ? next : item,
    ),
  });
}

function appendPayment(
  state: FeeState,
  actor: AssignmentActor,
  payment: Omit<Payment, "id" | "receipt">,
) {
  const fees = state.schools[actor.school];
  const counter = fees.counters.receipt + 1;
  return replace(state, actor, {
    ...fees,
    payments: [
      ...fees.payments,
      {
        ...payment,
        id: actor.school + "-pay-" + counter,
        receipt: receiptNumber(actor.school, counter, fees),
      },
    ],
    counters: { ...fees.counters, receipt: counter },
  });
}

function addPayment(
  state: FeeState,
  actor: AssignmentActor,
  invoice: Invoice,
  payment: Omit<Payment, "id" | "receipt">,
  today: string,
) {
  const fees = state.schools[actor.school];
  const { balance } = invoiceSummary(fees, invoice, today);
  requireRule(!invoice.cancelled, "This invoice is cancelled.");
  requireRule(balance > 0, "This invoice is already paid.");
  requireRule(
    Number.isInteger(payment.amount) &&
      payment.amount > 0 &&
      payment.amount <= balance,
    "Enter an amount between ₹1 and the balance due.",
  );
  return appendPayment(state, actor, payment);
}

/** Records a cash, cheque, bank transfer or UPI payment at the front office. */
export function recordPayment(
  state: FeeState,
  actor: AssignmentActor,
  invoiceId: string,
  value: {
    amount: number;
    method: string;
    paidOn: string;
    reference: string;
  },
  today: string,
) {
  requireAdmin(actor);
  const invoice = state.schools[actor.school].invoices.find(
    (item) => item.id === invoiceId,
  );
  requireRule(invoice, "This invoice is unavailable.");
  requireRule(
    (offlineMethods as readonly string[]).includes(value.method),
    "Choose how the payment was made.",
  );
  requireRule(
    validDate(value.paidOn) && value.paidOn <= today,
    "Enter a payment date up to today.",
  );
  requireRule(
    value.method === "Cash" || value.reference.trim(),
    "Enter the cheque, transfer or UPI reference.",
  );
  return addPayment(
    state,
    actor,
    invoice,
    {
      invoice: invoice.id,
      amount: value.amount,
      method: value.method as PaymentMethod,
      paidOn: value.paidOn,
      reference: value.reference.trim() || "Front office",
      status: "Recorded",
      gateway: blankGateway,
    },
    today,
  );
}

/**
 * A parent pays the full balance online. In the browser demo this is a
 * simulated payment with blank gateway columns; client schools pay through
 * Razorpay on the server (captureGatewayPayment).
 */
export function payOnline(
  state: FeeState,
  school: AcademicSchool,
  actor: AssignmentActor,
  invoiceId: string,
  today: string,
) {
  requireRule(actor.role === "parent", "Only a parent can pay fees online.");
  const fees = state.schools[actor.school];
  const invoice = invoicesFor(fees, school, actor).find(
    (item) => item.id === invoiceId,
  );
  requireRule(invoice, "This invoice is unavailable for your child.");
  const { balance } = invoiceSummary(fees, invoice, today);
  return addPayment(
    state,
    actor,
    invoice,
    {
      invoice: invoice.id,
      amount: balance,
      method: "Online",
      paidOn: today,
      reference: "Demo checkout",
      status: "Simulated",
      gateway: blankGateway,
    },
    today,
  );
}

/**
 * Records a payment Razorpay captured. Money has moved, so it is always
 * recorded, once per Razorpay payment ID: a repeat (checkout and webhook
 * both report it) changes nothing. Anything above the balance left is
 * flagged as a refund due.
 */
export function captureGatewayPayment(
  state: FeeState,
  actor: AssignmentActor,
  invoiceId: string,
  value: {
    amount: number;
    orderId: string;
    paymentId: string;
    signature: string;
    paidOn: string;
  },
) {
  const fees = state.schools[actor.school];
  if (
    fees.payments.some(
      (item) => item.gateway.razorpayPaymentId === value.paymentId,
    )
  )
    return state;
  const invoice = fees.invoices.find((item) => item.id === invoiceId);
  requireRule(invoice, "This invoice is unavailable.");
  requireRule(
    Number.isInteger(value.amount) && value.amount > 0 && value.paymentId,
    "This payment is incomplete.",
  );
  const { balance } = invoiceSummary(fees, invoice, value.paidOn);
  const excess = Math.max(0, value.amount - balance);
  return appendPayment(state, actor, {
    invoice: invoice.id,
    amount: value.amount,
    method: "Online",
    paidOn: value.paidOn,
    reference: "Razorpay checkout",
    status: "Captured",
    gateway: {
      provider: "razorpay",
      razorpayOrderId: value.orderId,
      razorpayPaymentId: value.paymentId,
      razorpaySignature: value.signature,
    },
    ...(excess ? { refundDue: excess } : {}),
  });
}

/**
 * Records that the school refunded a gateway excess by hand (in Razorpay):
 * the amount must be the full refund due, with the refund's transaction
 * reference. Once recorded it can't be changed.
 */
export function markRefunded(
  state: FeeState,
  actor: AssignmentActor,
  paymentId: string,
  value: { amount: number; reference: string },
  today: string,
) {
  requireAdmin(actor);
  const fees = state.schools[actor.school];
  const payment = fees.payments.find((item) => item.id === paymentId);
  requireRule(payment, "This payment is unavailable.");
  requireRule(
    (payment.refundDue ?? 0) > 0 && !payment.refundedOn,
    "This payment has no refund due.",
  );
  requireRule(
    value.amount === payment.refundDue,
    "Enter the full refund due (₹" + payment.refundDue + ").",
  );
  const reference = value.reference.trim();
  requireRule(
    reference && reference.length <= 100,
    "Enter the refund's transaction reference.",
  );
  return replace(state, actor, {
    ...fees,
    payments: fees.payments.map((item) =>
      item.id === paymentId
        ? {
            ...item,
            refundedOn: today,
            refundedAmount: value.amount,
            refundReference: reference,
          }
        : item,
    ),
  });
}

export function sendReminders(
  state: FeeState,
  actor: AssignmentActor,
  invoiceIds: string[],
  channel: string,
  today: string,
  makeId: () => string,
) {
  requireAdmin(actor);
  requireRule(
    (reminderChannels as readonly string[]).includes(channel),
    "Choose a reminder channel.",
  );
  const fees = state.schools[actor.school];
  const due = fees.invoices.filter(
    (item) =>
      invoiceIds.includes(item.id) &&
      invoiceSummary(fees, item, today).balance > 0,
  );
  requireRule(due.length, "Choose invoices with a balance due.");
  return replace(state, actor, {
    ...fees,
    reminders: [
      ...fees.reminders,
      ...due.map((item) => ({
        id: makeId(),
        invoice: item.id,
        sentOn: today,
        channel: channel as ReminderChannel,
      })),
    ],
  });
}

export const razorpayKeyPattern = /^rzp_(test|live)_[A-Za-z0-9]{8,}$/;

export function saveGateway(
  state: FeeState,
  actor: AssignmentActor,
  value: GatewaySettings,
) {
  requireAdmin(actor);
  const keyId = value.keyId.trim();
  requireRule(
    !keyId || razorpayKeyPattern.test(keyId),
    "A Razorpay Key ID looks like rzp_test_… or rzp_live_….",
  );
  requireRule(
    !keyId || keyId.startsWith("rzp_" + value.mode + "_"),
    "The Key ID doesn't match the selected mode.",
  );
  requireRule(
    !value.enabled || keyId,
    "Add the Razorpay Key ID before enabling online payments.",
  );
  const fees = state.schools[actor.school];
  return replace(state, actor, {
    ...fees,
    gateway: { ...value, provider: "razorpay", keyId },
  });
}
