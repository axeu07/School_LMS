import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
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
} from "../attendance/lms/academic";
import { FeesService } from "./fees.service";
import { invoiceFeeName, invoiceSummary, saveGateway } from "./lms/fee-model";
import {
  PaymentCredentials,
  RazorpayClient,
  validSignature,
  type RazorpayPayment,
} from "./razorpay";

export type GatewayInput = {
  enabled: boolean;
  mode: "test" | "live";
  keyId: string;
  /** Omitted: keep the saved secret. "": remove it. */
  keySecret?: string;
  webhookSecret?: string;
};

/**
 * Razorpay for a client school, with the school's own keys (StudioDeck's
 * per-tenant pattern): settings and encrypted secrets, a checkout order for
 * an invoice balance, the checkout handoff and server-to-server webhooks.
 * Every captured payment goes through FeesService.captureGateway, which
 * records it once per Razorpay payment ID.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly academics: AcademicsService,
    private readonly fees: FeesService,
    private readonly credentials: PaymentCredentials,
    private readonly razorpay: RazorpayClient,
  ) {}

  private async keys(schoolId: string) {
    const settings = await this.prisma
      .forSchool(schoolId)
      .feeSettings.findUnique({ where: { schoolId } });
    if (
      !settings?.gatewayEnabled ||
      !settings.keyId ||
      !settings.keySecret ||
      !settings.webhookSecret
    )
      throw new BadRequestException(
        "The school doesn't accept online payments yet.",
      );
    return {
      keyId: settings.keyId,
      keySecret: this.credentials.decrypt(settings.keySecret),
    };
  }

  // ---------- Settings (fees.manage) ----------

  async saveGateway(
    auth: AuthContext,
    input: GatewayInput,
    meta: RequestMeta,
    webhookUrl: string,
  ) {
    const school = await this.fees.school(auth.schoolId!);
    const actor = this.fees.actor(auth, school.slug);
    const scoped = this.prisma.forRequest(auth);
    const changed: string[] = [];
    await scoped.$transaction(async (tx) => {
      const db = tx as unknown as SchoolDb;
      await this.fees.lock(db, school.id);
      const before = await this.fees.read(db, school);
      const next = this.fees.rules(
        () =>
          saveGateway(
            { version: 1, schools: { [school.slug]: before } },
            actor,
            {
              provider: "razorpay",
              enabled: input.enabled,
              mode: input.mode,
              keyId: input.keyId,
            },
          ).schools[school.slug].gateway,
      );
      const current = await db.feeSettings.findUnique({
        where: { schoolId: school.id },
      });
      const secret = (value: string | undefined, saved: string | null) =>
        value === undefined
          ? saved
          : value === ""
            ? null
            : this.credentials.encrypt(value);
      if (
        next.keyId !== (current?.keyId ?? "") &&
        next.keyId &&
        !input.keySecret
      )
        throw new BadRequestException(
          "Enter the key secret that belongs to this Key ID.",
        );
      const keySecret = secret(input.keySecret, current?.keySecret ?? null);
      const webhookSecret = secret(
        input.webhookSecret,
        current?.webhookSecret ?? null,
      );
      if (next.enabled && (!keySecret || !webhookSecret))
        throw new BadRequestException(
          "Save the key secret and webhook secret before accepting online payments.",
        );
      if (input.keySecret !== undefined) changed.push("keySecret");
      if (input.webhookSecret !== undefined) changed.push("webhookSecret");
      const data = {
        gatewayEnabled: next.enabled,
        gatewayMode: next.mode,
        keyId: next.keyId,
        keySecret,
        webhookSecret,
      };
      await db.feeSettings.upsert({
        where: { schoolId: school.id },
        create: { schoolId: school.id, ...data },
        update: data,
      });
    });
    // Never the secrets themselves: only which ones changed.
    await this.audit.record({
      action: "fees.gateway_saved",
      ...auditActor(auth, meta),
      detail: {
        enabled: input.enabled,
        mode: input.mode,
        keyId: input.keyId,
        secretsChanged: changed,
      },
    });
    return this.fees.view(auth, webhookUrl);
  }

  // ---------- Checkout (a parent, fees.pay) ----------

  /** The invoice, if it bills a child linked to this parent profile. */
  private async parentInvoice(auth: AuthContext, invoiceId: string) {
    if (auth.role !== "parent")
      throw new ForbiddenException("Only a parent can pay fees online.");
    const school = await this.fees.school(auth.schoolId!);
    const scoped = this.prisma.forRequest(auth);
    const [doc, fees] = await Promise.all([
      this.academics.load(scoped),
      this.fees.read(scoped, school),
    ]);
    const children = new Set(
      linkedStudents(doc as AcademicSchool, auth.membershipId ?? "").map(
        (item) => item.id,
      ),
    );
    const invoice = fees.invoices.find(
      (item) => item.id === invoiceId && children.has(item.student),
    );
    if (!invoice)
      throw new NotFoundException(
        "This invoice is unavailable for your child.",
      );
    return { school, fees, invoice };
  }

  async checkout(auth: AuthContext, invoiceId: string, meta: RequestMeta) {
    const { school, fees, invoice } = await this.parentInvoice(auth, invoiceId);
    const today = schoolClock(school.timeZone).date;
    const { balance } = invoiceSummary(fees, invoice, today);
    if (invoice.cancelled || balance <= 0)
      throw new BadRequestException("This invoice is already paid.");
    const keys = await this.keys(school.id);
    const order = await this.razorpay.createOrder(keys, {
      amount: balance * 100,
      receipt: invoice.number,
      notes: { school: school.id, invoice: invoice.id },
    });
    if (order.amount !== balance * 100)
      throw new BadRequestException("Razorpay returned a different amount.");
    await this.prisma.forRequest(auth).paymentOrder.create({
      data: {
        schoolId: school.id,
        id: order.id,
        invoiceId: invoice.id,
        amount: balance,
        keyId: keys.keyId,
        createdByMembershipId: auth.membershipId!,
      },
    });
    await this.audit.record({
      action: "fees.checkout_started",
      ...auditActor(auth, meta),
      detail: { invoice: invoice.number, amount: balance, orderId: order.id },
    });
    return {
      keyId: keys.keyId,
      orderId: order.id,
      amount: order.amount,
      currency: "INR",
      name: school.name,
      description:
        (invoiceFeeName(fees, invoice) ?? "School fee") +
        " · " +
        invoice.number,
    };
  }

  /**
   * The checkout handoff: the signature proves Razorpay issued this payment
   * for our order; the payment is then fetched from Razorpay so only a
   * captured payment of the order's amount is recorded. An authorised but
   * not yet captured payment is left to the webhook.
   */
  async verify(
    auth: AuthContext,
    input: { orderId: string; paymentId: string; signature: string },
    webhookUrl: string,
  ) {
    if (auth.role !== "parent")
      throw new ForbiddenException("Only a parent can pay fees online.");
    const schoolId = auth.schoolId!;
    const order = await this.prisma.forRequest(auth).paymentOrder.findUnique({
      where: { schoolId_id: { schoolId, id: input.orderId } },
    });
    if (!order || order.createdByMembershipId !== auth.membershipId)
      throw new NotFoundException("This payment is unavailable.");
    await this.parentInvoice(auth, order.invoiceId);
    const keys = await this.keys(schoolId);
    if (
      !validSignature(
        order.id + "|" + input.paymentId,
        input.signature,
        keys.keySecret,
      )
    )
      throw new BadRequestException("This payment couldn't be verified.");
    const payment = await this.razorpay.fetchPayment(keys, input.paymentId);
    if (!matches(payment, order))
      throw new BadRequestException("This payment couldn't be verified.");
    const status = payment.status === "captured" ? "captured" : "pending";
    if (status === "captured")
      await this.fees.captureGateway(
        schoolId,
        order,
        {
          id: payment.id,
          amount: payment.amount / 100,
          signature: input.signature,
        },
        "checkout",
      );
    return { status, fees: await this.fees.view(auth, webhookUrl) };
  }

  // ---------- Webhook (public, signed with the school's webhook secret) ----------

  async webhook(
    schoolId: string,
    raw: Buffer,
    signature: string,
    eventId: string | undefined,
  ) {
    const school = await this.prisma.db.school.findUnique({
      where: { id: schoolId },
      select: { isDemo: true },
    });
    const settings = school?.isDemo
      ? null
      : await this.prisma
          .forSchool(schoolId)
          .feeSettings.findUnique({ where: { schoolId } });
    if (
      !settings?.webhookSecret ||
      !validSignature(
        raw,
        signature,
        this.credentials.decrypt(settings.webhookSecret),
      )
    )
      throw new BadRequestException("Invalid signature.");
    let body: {
      event?: string;
      payload?: { payment?: { entity?: RazorpayPayment } };
    };
    try {
      body = JSON.parse(raw.toString("utf8"));
    } catch {
      throw new BadRequestException("Invalid payload.");
    }
    const event = String(body.event ?? "").slice(0, 40);
    const id = (
      eventId || createHash("sha256").update(raw).digest("hex")
    ).slice(0, 64);
    const scoped = this.prisma.forSchool(schoolId);
    if (
      await scoped.paymentWebhookEvent.findUnique({
        where: { schoolId_eventId: { schoolId, eventId: id } },
      })
    )
      return { ok: true, duplicate: true };
    const payment = body.payload?.payment?.entity;
    let recorded = false;
    if (
      (event === "payment.captured" || event === "order.paid") &&
      payment?.order_id &&
      payment.status === "captured"
    ) {
      const order = await scoped.paymentOrder.findUnique({
        where: { schoolId_id: { schoolId, id: payment.order_id } },
      });
      if (order && matches(payment, order))
        recorded = (
          await this.fees.captureGateway(
            schoolId,
            order,
            { id: payment.id, amount: payment.amount / 100, signature: "" },
            "webhook",
          )
        ).recorded;
    }
    // Marked handled only after the payment is saved, so a failure is retried.
    try {
      await scoped.paymentWebhookEvent.create({
        data: { schoolId, eventId: id, event },
      });
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2002"
      )
        throw error;
    }
    return { ok: true, recorded };
  }
}

/** A captured Razorpay payment that pays exactly this order, in rupees. */
function matches(
  payment: RazorpayPayment,
  order: { id: string; amount: number },
) {
  return (
    payment.order_id === order.id &&
    payment.currency === "INR" &&
    Number.isInteger(payment.amount) &&
    payment.amount === order.amount * 100
  );
}
