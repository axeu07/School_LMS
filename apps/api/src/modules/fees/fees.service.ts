import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { AuditService } from "../../common/audit.service";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import { PrismaService } from "../../database/prisma.service";
import { Prisma } from "../../generated/prisma/client";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import { AcademicsService } from "../academics/academics.service";
import { schoolClock } from "../attendance/leave.service";
import {
  linkedStudents,
  type AcademicSchool,
  type AssignmentActor,
} from "../attendance/lms/academic";
import {
  cancelInvoice,
  captureGatewayPayment,
  feeReport,
  generateInvoices,
  markRefunded,
  recordPayment,
  removeFeeItem,
  saveFeeItem,
  sendReminders,
  invoiceFeeName,
  invoiceSummary,
  setConcession,
  type FeeItem,
  type FeeSchool,
  type FeeState,
  type Installment,
  type Invoice,
  type Payment,
  type Reminder,
} from "./lms/fee-model";

const day = (date: Date | null | undefined) =>
  date ? date.toISOString().slice(0, 10) : undefined;
const asDate = (value: string) => new Date(value + "T00:00:00Z");
const recordId = /^[A-Za-z0-9_-]{1,120}$/;

export type FeeChange = {
  table: "structure" | "invoices" | "payments" | "reminders" | "gateway";
  record: Record<string, unknown>;
  /** A structure row that was removed. */
  removed?: boolean;
};

export type ClientSchool = {
  id: string;
  slug: string;
  code: string;
  name: string;
  timeZone: string;
};

/**
 * Fees and payments for a client school, following the LMS fee model
 * (copied unchanged into ./lms by scripts/sync-lms-models.js). Changes arrive
 * as the records the web app changed and are turned back into the LMS
 * command each stands for, run here under a per-school lock with the
 * signed-in profile and the school's date. Demo schools keep their records
 * in the browser.
 */
@Injectable()
export class FeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly academics: AcademicsService,
  ) {}

  async school(schoolId: string): Promise<ClientSchool> {
    const school = await this.prisma.db.school.findUniqueOrThrow({
      where: { id: schoolId },
      select: {
        id: true,
        slug: true,
        code: true,
        name: true,
        isDemo: true,
        timeZone: true,
      },
    });
    if (school.isDemo)
      throw new ConflictException(
        "Demo schools keep their records in the browser demo.",
      );
    return school;
  }

  /** An LMS rule failed: its message, as a 400. */
  rules<T>(run: () => T): T {
    try {
      return run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof Error) throw new BadRequestException(error.message);
      throw error;
    }
  }

  actor(auth: AuthContext, slug: string): AssignmentActor {
    return {
      role: auth.support ? "school-admin" : auth.role,
      school: slug,
      person: auth.membershipId ?? slug + "-admin",
    } as AssignmentActor;
  }

  lock(scoped: SchoolDb, schoolId: string) {
    return scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${schoolId + ":fees"}, 0))`;
  }

  // ---------- Records in the LMS shape ----------

  async read(scoped: SchoolDb, school: ClientSchool): Promise<FeeSchool> {
    const [settings, items, invoices, payments, reminders] = await Promise.all([
      scoped.feeSettings.findUnique({ where: { schoolId: school.id } }),
      scoped.feeItem.findMany({ orderBy: { createdAt: "asc" } }),
      scoped.feeInvoice.findMany({ orderBy: { createdAt: "asc" } }),
      scoped.feePayment.findMany({ orderBy: { createdAt: "asc" } }),
      scoped.feeReminder.findMany({ orderBy: { createdAt: "asc" } }),
    ]);
    return {
      structure: items.map((row): FeeItem => ({
        id: row.id,
        year: row.academicYearId,
        grade: row.grade,
        name: row.name,
        amount: row.amount,
        due: day(row.dueOn)!,
        ...(row.installments
          ? { installments: row.installments as Installment[] }
          : {}),
      })),
      invoices: invoices.map((row): Invoice => ({
        id: row.id,
        number: row.number,
        student: row.studentMembershipId,
        fee: row.feeId,
        amount: row.amount,
        issued: day(row.issuedOn)!,
        due: day(row.dueOn)!,
        cancelled: row.cancelled,
        ...(row.installment ? { installment: row.installment } : {}),
        ...(row.concessionAmount
          ? {
              concession: {
                amount: row.concessionAmount,
                reason: row.concessionReason ?? "",
                on: day(row.concessionOn)!,
              },
            }
          : {}),
      })),
      payments: payments.map((row): Payment => ({
        id: row.id,
        receipt: row.receipt,
        invoice: row.invoiceId,
        amount: row.amount,
        method: row.method as Payment["method"],
        paidOn: day(row.paidOn)!,
        reference: row.reference,
        status: row.status as Payment["status"],
        gateway: {
          provider: row.provider as Payment["gateway"]["provider"],
          razorpayOrderId: row.razorpayOrderId,
          razorpayPaymentId: row.razorpayPaymentId ?? "",
          razorpaySignature: row.razorpaySignature,
        },
        ...(row.refundDue ? { refundDue: row.refundDue } : {}),
        ...(row.refundedOn ? { refundedOn: day(row.refundedOn) } : {}),
        ...(row.refundedAmount ? { refundedAmount: row.refundedAmount } : {}),
        ...(row.refundReference
          ? { refundReference: row.refundReference }
          : {}),
      })),
      reminders: reminders.map((row): Reminder => ({
        id: row.id,
        invoice: row.invoiceId,
        sentOn: day(row.sentOn)!,
        channel: row.channel as Reminder["channel"],
      })),
      gateway: {
        provider: "razorpay",
        enabled: settings?.gatewayEnabled ?? false,
        mode: (settings?.gatewayMode ?? "test") as "test" | "live",
        keyId: settings?.keyId ?? "",
        server: {
          keySecretSet: !!settings?.keySecret,
          webhookSecretSet: !!settings?.webhookSecret,
          webhookUrl: "",
        },
      },
      counters: {
        invoice: settings?.invoiceCounter ?? 0,
        receipt: settings?.receiptCounter ?? 0,
      },
      prefix: school.code,
    };
  }

  /** Writes what changed between two LMS states (records are never deleted, except unbilled fees). */
  async persist(
    scoped: SchoolDb,
    schoolId: string,
    before: FeeSchool,
    after: FeeSchool,
    recordedBy: string | null,
  ) {
    const same = (a: unknown, b: unknown) =>
      JSON.stringify(a) === JSON.stringify(b);
    // Only the numbering: gateway settings are saved with their secrets
    // (PaymentsService.saveGateway).
    const settings = {
      invoiceCounter: after.counters.invoice,
      receiptCounter: after.counters.receipt,
    };
    if (!same(before.counters, after.counters))
      await scoped.feeSettings.upsert({
        where: { schoolId },
        create: { schoolId, ...settings },
        update: settings,
      });
    for (const item of after.structure) {
      const old = before.structure.find((row) => row.id === item.id);
      if (old && same(old, item)) continue;
      const data = {
        academicYearId: item.year,
        grade: item.grade,
        name: item.name,
        amount: item.amount,
        dueOn: asDate(item.due),
        installments: item.installments
          ? (item.installments as unknown as Prisma.InputJsonArray)
          : Prisma.DbNull,
      };
      if (old)
        await scoped.feeItem.update({
          where: { schoolId_id: { schoolId, id: item.id } },
          data,
        });
      else
        await scoped.feeItem.create({
          data: { schoolId, id: item.id, ...data },
        });
    }
    for (const invoice of after.invoices) {
      const old = before.invoices.find((row) => row.id === invoice.id);
      if (old && same(old, invoice)) continue;
      const concession = {
        concessionAmount: invoice.concession?.amount ?? null,
        concessionReason: invoice.concession?.reason ?? null,
        concessionOn: invoice.concession ? asDate(invoice.concession.on) : null,
      };
      if (old)
        await scoped.feeInvoice.update({
          where: { schoolId_id: { schoolId, id: invoice.id } },
          data: { cancelled: invoice.cancelled, ...concession },
        });
      else
        await scoped.feeInvoice.create({
          data: {
            schoolId,
            id: invoice.id,
            number: invoice.number,
            studentMembershipId: invoice.student,
            feeId: invoice.fee,
            installment: invoice.installment ?? null,
            amount: invoice.amount,
            issuedOn: asDate(invoice.issued),
            dueOn: asDate(invoice.due),
            cancelled: invoice.cancelled,
            ...concession,
          },
        });
    }
    for (const payment of after.payments) {
      const old = before.payments.find((row) => row.id === payment.id);
      if (old && same(old, payment)) continue;
      if (old) {
        await scoped.feePayment.update({
          where: { schoolId_id: { schoolId, id: payment.id } },
          data: {
            refundedOn: payment.refundedOn ? asDate(payment.refundedOn) : null,
            refundedAmount: payment.refundedAmount ?? null,
            refundReference: payment.refundReference ?? null,
          },
        });
        continue;
      }
      const online = payment.status === "Captured";
      await scoped.feePayment.create({
        data: {
          schoolId,
          id: payment.id,
          receipt: payment.receipt,
          invoiceId: payment.invoice,
          amount: payment.amount,
          method: payment.method,
          paidOn: asDate(payment.paidOn),
          reference: payment.reference,
          status: payment.status,
          provider: payment.gateway.provider,
          razorpayOrderId: payment.gateway.razorpayOrderId,
          razorpayPaymentId: payment.gateway.razorpayPaymentId || null,
          razorpaySignature: payment.gateway.razorpaySignature,
          refundDue: payment.refundDue ?? null,
          recordedByMembershipId: online ? null : recordedBy,
        },
      });
    }
    for (const reminder of after.reminders) {
      if (before.reminders.some((row) => row.id === reminder.id)) continue;
      await scoped.feeReminder.create({
        data: {
          schoolId,
          id: reminder.id,
          invoiceId: reminder.invoice,
          sentOn: asDate(reminder.sentOn),
          channel: reminder.channel,
        },
      });
      // In-app reminders reach each linked parent's notification bell.
      // Email, SMS and WhatsApp are recorded and wait for Phase 5 delivery.
      if (reminder.channel === "In-app")
        await this.notifyParents(scoped, schoolId, after, reminder);
    }
    for (const item of before.structure)
      if (!after.structure.some((row) => row.id === item.id))
        await scoped.feeItem.delete({
          where: { schoolId_id: { schoolId, id: item.id } },
        });
  }

  /**
   * One bell notification per linked parent for an in-app fee reminder
   * (kind "fee", shown while the Fees module is on). The invoice is the
   * context, so erasing the student also blanks the text.
   */
  private async notifyParents(
    scoped: SchoolDb,
    schoolId: string,
    fees: FeeSchool,
    reminder: Reminder,
  ) {
    const invoice = fees.invoices.find((item) => item.id === reminder.invoice);
    if (!invoice) return;
    const [student, links] = await Promise.all([
      scoped.schoolMembership.findUnique({
        where: { schoolId_id: { schoolId, id: invoice.student } },
        select: { user: { select: { displayName: true } } },
      }),
      scoped.parentStudentRelationship.findMany({
        where: { studentMembershipId: invoice.student },
        select: { parentMembershipId: true },
      }),
    ]);
    const { balance } = invoiceSummary(fees, invoice, reminder.sentOn);
    const name = invoiceFeeName(fees, invoice) ?? "School fees";
    const child = student?.user.displayName.split(" ")[0] ?? "your child";
    const body =
      name +
      " for " +
      child +
      ": ₹" +
      balance.toLocaleString("en-IN") +
      " due by " +
      invoice.due +
      ".";
    const created = new Date();
    for (const { parentMembershipId } of links)
      await scoped.inAppNotification.create({
        data: {
          schoolId,
          id: "fee-reminder:" + reminder.id + ":" + parentMembershipId,
          recipientMembershipId: parentMembershipId,
          recipientRole: "parent",
          kind: "fee",
          title: "Fee reminder",
          body: body.slice(0, 1000),
          href: "/demo/parent/fees",
          contextId: invoice.id,
          dedupeKey: "fee-reminder:" + reminder.id,
          created,
          count: 1,
        },
      });
  }

  // ---------- Reading ----------

  private managesAll(auth: AuthContext) {
    return (
      auth.support ||
      (auth.role === "school-admin" &&
        (auth.permissions.has("fees.read") ||
          auth.permissions.has("fees.manage")))
    );
  }

  /**
   * What this profile may see (invoicesFor): the School Admin every record;
   * a parent their linked children's invoices, payments and reminders, the
   * fees those invoices bill, and only the public gateway settings; anyone
   * else nothing.
   */
  visible(
    auth: AuthContext,
    doc: AcademicSchool,
    fees: FeeSchool,
    webhookUrl: string,
  ): FeeSchool {
    if (this.managesAll(auth)) {
      const manage = auth.support || auth.permissions.has("fees.manage");
      return {
        ...fees,
        gateway: manage
          ? { ...fees.gateway, server: { ...fees.gateway.server!, webhookUrl } }
          : { ...fees.gateway, server: undefined },
      };
    }
    const children =
      auth.role === "parent" && auth.permissions.has("fees.read")
        ? new Set(linkedStudents(doc, auth.membershipId ?? "").map((s) => s.id))
        : new Set<string>();
    const invoices = fees.invoices.filter((item) => children.has(item.student));
    const ids = new Set(invoices.map((item) => item.id));
    return {
      structure: fees.structure.filter((item) =>
        invoices.some((invoice) => invoice.fee === item.id),
      ),
      invoices,
      payments: fees.payments
        .filter((item) => ids.has(item.invoice))
        .map((item) => ({
          ...item,
          gateway: { ...item.gateway, razorpaySignature: "" },
        })),
      reminders: fees.reminders.filter((item) => ids.has(item.invoice)),
      gateway: {
        provider: "razorpay",
        enabled: fees.gateway.enabled,
        mode: fees.gateway.mode,
        keyId: fees.gateway.keyId,
      },
      counters: { invoice: 0, receipt: 0 },
      prefix: fees.prefix,
    };
  }

  async view(auth: AuthContext, webhookUrl: string) {
    const school = await this.school(auth.schoolId!);
    const scoped = this.prisma.forRequest(auth);
    const [doc, fees] = await Promise.all([
      this.academics.load(scoped),
      this.read(scoped, school),
    ]);
    return this.visible(auth, doc as AcademicSchool, fees, webhookUrl);
  }

  /** The collection report (feeReport), for staff who see every invoice. */
  async report(auth: AuthContext) {
    if (!this.managesAll(auth))
      throw new ForbiddenException("You don't have access to this.");
    const school = await this.school(auth.schoolId!);
    const fees = await this.read(this.prisma.forRequest(auth), school);
    const today = schoolClock(school.timeZone).date;
    return { school: school.name, date: today, ...feeReport(fees, today) };
  }

  // ---------- Fee commands ----------

  async apply(
    auth: AuthContext,
    changes: FeeChange[],
    meta: RequestMeta,
    webhookUrl: string,
  ) {
    const school = await this.school(auth.schoolId!);
    if (!changes.length) throw new BadRequestException("Nothing to save.");
    if (!auth.support && !auth.permissions.has("fees.manage"))
      throw new ForbiddenException("You don't have access to this.");
    const today = schoolClock(school.timeZone).date;
    const actor = this.actor(auth, school.slug);
    const actions: string[] = [];
    const refunds: {
      receipt: string;
      razorpayPaymentId: string;
      amount: number;
      reference: string;
    }[] = [];
    const detail: Record<string, string[]> = {};
    const note = (key: string, value: string) =>
      (detail[key] ??= []).push(value);
    await this.prisma.forRequest(auth).$transaction(
      async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        await this.lock(scoped, school.id);
        const doc = (await this.academics.load(scoped)) as AcademicSchool;
        const before = await this.read(scoped, school);
        let state: FeeState = {
          version: 1,
          schools: { [school.slug]: before },
        };
        const fees = () => state.schools[school.slug];
        const billed = new Set<string>();
        const reminders = new Map<string, string[]>();
        for (const change of changes) {
          const record = (change.record ?? {}) as Record<string, unknown>;
          const id = String(record.id ?? "");
          if (change.table === "structure") {
            if (change.removed) {
              state = this.rules(() => removeFeeItem(state, actor, id));
              actions.push("fee_removed");
              continue;
            }
            const value = feeInput(
              record,
              recordId.test(id) ? id : randomUUID(),
            );
            state = this.rules(() => saveFeeItem(state, doc, actor, value));
            actions.push("fee_saved");
          } else if (change.table === "invoices") {
            const existing = fees().invoices.find((item) => item.id === id);
            if (!existing) {
              const fee = String(record.fee ?? "");
              if (billed.has(fee)) continue;
              billed.add(fee);
              state = this.rules(() =>
                generateInvoices(state, doc, actor, fee, today),
              );
              actions.push("invoices_generated");
              continue;
            }
            if (record.cancelled === true && !existing.cancelled) {
              state = this.rules(() => cancelInvoice(state, actor, id));
              actions.push("invoice_cancelled");
              note("cancelled", existing.number);
              continue;
            }
            const wanted = record.concession as
              { amount?: unknown; reason?: unknown } | undefined;
            const amount = Number(wanted?.amount ?? 0);
            if (
              amount !== (existing.concession?.amount ?? 0) ||
              String(wanted?.reason ?? "") !==
                (existing.concession?.reason ?? "")
            ) {
              state = this.rules(() =>
                setConcession(
                  state,
                  actor,
                  id,
                  { amount, reason: String(wanted?.reason ?? "") },
                  today,
                ),
              );
              actions.push(amount ? "concession_set" : "concession_removed");
              note("concessions", existing.number + ": " + amount);
            }
          } else if (change.table === "payments") {
            const existing = fees().payments.find((item) => item.id === id);
            if (existing) {
              // A new refund, or a different one on a refunded payment
              // (refused by the rule); an identical resend changes nothing.
              if (
                record.refundedOn &&
                (!existing.refundedOn ||
                  record.refundReference !== existing.refundReference ||
                  Number(record.refundedAmount) !== existing.refundedAmount)
              ) {
                const refund = {
                  amount: Number(record.refundedAmount),
                  reference: String(record.refundReference ?? "").slice(0, 100),
                };
                state = this.rules(() =>
                  markRefunded(state, actor, id, refund, today),
                );
                actions.push("refund_recorded");
                refunds.push({
                  receipt: existing.receipt,
                  razorpayPaymentId: existing.gateway.razorpayPaymentId,
                  amount: refund.amount,
                  reference: refund.reference.trim(),
                });
              }
              continue;
            }
            if (record.method === "Online")
              throw new BadRequestException(
                "Online payments are taken through Razorpay Checkout.",
              );
            state = this.rules(() =>
              recordPayment(
                state,
                actor,
                String(record.invoice ?? ""),
                {
                  amount: Number(record.amount),
                  method: String(record.method ?? ""),
                  paidOn: String(record.paidOn ?? ""),
                  reference: String(record.reference ?? "").slice(0, 200),
                },
                today,
              ),
            );
            const receipt = fees().payments.at(-1)!;
            actions.push("payment_recorded");
            note("receipts", receipt.receipt + ": " + receipt.amount);
          } else if (change.table === "reminders") {
            if (fees().reminders.some((item) => item.id === id)) continue;
            const channel = String(record.channel ?? "");
            reminders.set(channel, [
              ...(reminders.get(channel) ?? []),
              String(record.invoice ?? ""),
            ]);
          } else if (change.table === "gateway") {
            throw new BadRequestException(
              "Gateway settings are saved with their secrets (PUT /school/fees/gateway).",
            );
          } else throw new BadRequestException("Unknown record type.");
        }
        for (const [channel, invoices] of reminders) {
          state = this.rules(() =>
            sendReminders(state, actor, invoices, channel, today, randomUUID),
          );
          actions.push("reminders_sent");
        }
        await this.persist(
          scoped,
          school.id,
          before,
          fees(),
          auth.membershipId,
        );
      },
      { timeout: 30_000 },
    );
    if (actions.length)
      await this.audit.record({
        action: "fees.changed",
        ...auditActor(auth, meta),
        detail: { actions: [...new Set(actions)], ...detail },
      });
    for (const refund of refunds)
      await this.audit.record({
        action: "fees.refund_recorded",
        ...auditActor(auth, meta),
        detail: refund,
      });
    return this.view(auth, webhookUrl);
  }

  /**
   * Records a payment Razorpay captured (checkout or webhook), once per
   * Razorpay payment ID, and marks its order paid.
   */
  async captureGateway(
    schoolId: string,
    order: { id: string; invoiceId: string },
    payment: { id: string; amount: number; signature: string },
    via: "checkout" | "webhook",
  ) {
    const school = await this.school(schoolId);
    const paidOn = schoolClock(school.timeZone).date;
    let recorded: Payment | undefined;
    await this.prisma.forSchool(schoolId).$transaction(
      async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        await this.lock(scoped, schoolId);
        const before = await this.read(scoped, school);
        const actor = {
          role: "school-admin",
          school: school.slug,
          person: "razorpay",
        } as AssignmentActor;
        const state = this.rules(() =>
          captureGatewayPayment(
            { version: 1, schools: { [school.slug]: before } },
            actor,
            order.invoiceId,
            {
              amount: payment.amount,
              orderId: order.id,
              paymentId: payment.id,
              signature: payment.signature,
              paidOn,
            },
          ),
        );
        const after = state.schools[school.slug];
        if (after === before) return;
        recorded = after.payments.at(-1);
        await this.persist(scoped, schoolId, before, after, null);
        await scoped.paymentOrder.update({
          where: { schoolId_id: { schoolId, id: order.id } },
          data: { status: "paid" },
        });
      },
      { timeout: 30_000 },
    );
    if (recorded)
      await this.audit.record({
        action: "fees.payment_captured",
        schoolId,
        detail: {
          via,
          receipt: recorded.receipt,
          amount: recorded.amount,
          razorpayPaymentId: payment.id,
          ...(recorded.refundDue ? { refundDue: recorded.refundDue } : {}),
        },
      });
    return { recorded: !!recorded };
  }
}

function feeInput(record: Record<string, unknown>, id: string): FeeItem {
  const parts = Array.isArray(record.installments)
    ? (record.installments as Record<string, unknown>[]).slice(0, 13)
    : [];
  return {
    id,
    year: String(record.year ?? ""),
    grade: String(record.grade ?? "").slice(0, 80),
    name: String(record.name ?? "").slice(0, 160),
    amount: Number(record.amount),
    due: String(record.due ?? ""),
    ...(parts.length
      ? {
          installments: parts.map((part) => ({
            label: String(part.label ?? "").slice(0, 60),
            amount: Number(part.amount),
            due: String(part.due ?? ""),
          })),
        }
      : {}),
  };
}
