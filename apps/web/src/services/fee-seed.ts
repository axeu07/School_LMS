import { academicRecords } from "@/mocks/academics";
import type { SchoolId } from "@/types/demo";
import {
  blankGateway,
  invoiceNumber,
  offlineMethods,
  receiptNumber,
  reminderChannels,
  type FeeItem,
  type FeeSchool,
  type FeeState,
  type Invoice,
  type Payment,
  type PaymentMethod,
} from "./fee-model";

/* Demo fee records for the three demo schools, and the browser-store decoder. */

function seedSchool(prefix: SchoolId, offset: number): FeeSchool {
  const source = academicRecords.find((item) => item.schoolId === prefix)!;
  const year = prefix + "-year";
  const grades = source.classes.map((item) => item.label.split(" · ")[0]);
  const tuition = [42_000, 38_000].map((value) => value - offset * 1_000);
  const structure: FeeItem[] = [
    ...grades.flatMap((grade, index) => [
      {
        id: prefix + "-fee-dev-" + index,
        year,
        grade,
        name: "Annual development fee",
        amount: 8_500,
        due: "2026-06-30",
      },
      {
        id: prefix + "-fee-t1-" + index,
        year,
        grade,
        name: "Tuition · Term 1",
        amount: tuition[index],
        due: "2026-07-10",
      },
      {
        id: prefix + "-fee-t2-" + index,
        year,
        grade,
        name: "Tuition · Term 2",
        amount: tuition[index],
        due: "2026-11-10",
      },
    ]),
    {
      id: prefix + "-fee-exam",
      year,
      grade: "All",
      name: "Examination fee",
      amount: 1_500,
      due: "2026-12-05",
    },
  ];
  const invoices: Invoice[] = [];
  const payments: Payment[] = [];
  let invoiceCount = 0;
  let receiptCount = 0;
  const bill = (student: string, fee: FeeItem) => {
    invoiceCount += 1;
    const invoice: Invoice = {
      id: prefix + "-inv-" + invoiceCount,
      number: invoiceNumber(prefix, invoiceCount),
      student,
      fee: fee.id,
      amount: fee.amount,
      issued: "2026-06-01",
      due: fee.due,
      cancelled: false,
    };
    invoices.push(invoice);
    return invoice;
  };
  const pay = (
    invoice: Invoice,
    amount: number,
    method: PaymentMethod,
    paidOn: string,
    reference: string,
  ) => {
    receiptCount += 1;
    payments.push({
      id: prefix + "-pay-" + receiptCount,
      receipt: receiptNumber(prefix, receiptCount),
      invoice: invoice.id,
      amount,
      method,
      paidOn,
      reference,
      status: method === "Online" ? "Simulated" : "Recorded",
      gateway: blankGateway,
    });
  };
  source.learners.forEach((learner, index) => {
    const own = (kind: string) =>
      structure.find(
        (item) => item.id === prefix + "-fee-" + kind + "-" + index,
      )!;
    const development = bill(learner.id, own("dev"));
    const term1 = bill(learner.id, own("t1"));
    const term2 = bill(learner.id, own("t2"));
    pay(development, development.amount, "Cash", "2026-06-24", "Front office");
    pay(
      term1,
      term1.amount,
      index ? "Bank transfer" : "Online",
      "2026-07-08",
      index ? "NEFT 7718203" : "Demo checkout",
    );
    // Student 0 has part-paid Term 2; student 1 has not paid it yet.
    if (index === 0) pay(term2, 20_000, "UPI", "2026-11-05", "UPI ref 552019");
  });
  return {
    structure,
    invoices,
    payments,
    reminders: [
      {
        id: prefix + "-reminder-0",
        invoice: invoices.find((item) => item.fee === prefix + "-fee-t2-1")!.id,
        sentOn: "2026-11-15",
        channel: "WhatsApp",
      },
    ],
    gateway: { provider: "razorpay", enabled: false, mode: "test", keyId: "" },
    counters: { invoice: invoiceCount, receipt: receiptCount },
  };
}

export const feeSeed: FeeState = {
  version: 1,
  schools: {
    westfield: seedSchool("westfield", 0),
    harborview: seedSchool("harborview", 4),
    cedar: seedSchool("cedar", 9),
  },
};

const isString = (value: unknown) => typeof value === "string";
const isAmount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

export function decodeFeeState(raw: string | null): FeeState {
  if (!raw) return feeSeed;
  try {
    const data = JSON.parse(raw) as FeeState;
    if (data?.version !== 1 || !data.schools) return feeSeed;
    const valid = Object.keys(feeSeed.schools).every((id) => {
      const school = data.schools[id as SchoolId];
      return (
        !!school &&
        Array.isArray(school.structure) &&
        school.structure.every(
          (row) =>
            [row.id, row.year, row.grade, row.name, row.due].every(isString) &&
            isAmount(row.amount),
        ) &&
        Array.isArray(school.invoices) &&
        school.invoices.every(
          (row) =>
            [
              row.id,
              row.number,
              row.student,
              row.fee,
              row.issued,
              row.due,
            ].every(isString) &&
            isAmount(row.amount) &&
            typeof row.cancelled === "boolean",
        ) &&
        Array.isArray(school.payments) &&
        school.payments.every(
          (row) =>
            [row.id, row.receipt, row.invoice, row.paidOn, row.reference].every(
              isString,
            ) &&
            isAmount(row.amount) &&
            [...offlineMethods, "Online"].includes(row.method) &&
            ["Recorded", "Simulated", "Captured"].includes(row.status) &&
            !!row.gateway &&
            [
              row.gateway.provider,
              row.gateway.razorpayOrderId,
              row.gateway.razorpayPaymentId,
              row.gateway.razorpaySignature,
            ].every(isString),
        ) &&
        Array.isArray(school.reminders) &&
        school.reminders.every(
          (row) =>
            [row.id, row.invoice, row.sentOn].every(isString) &&
            reminderChannels.includes(row.channel),
        ) &&
        !!school.gateway &&
        isString(school.gateway.keyId) &&
        typeof school.gateway.enabled === "boolean" &&
        ["test", "live"].includes(school.gateway.mode) &&
        !!school.counters &&
        isAmount(school.counters.invoice) &&
        isAmount(school.counters.receipt)
      );
    });
    return valid ? data : feeSeed;
  } catch {
    return feeSeed;
  }
}
