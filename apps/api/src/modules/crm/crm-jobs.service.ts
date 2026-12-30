import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { DeliveryService } from "../notifications/delivery.service";
import {
  afterReveal,
  confirmPath,
  confirmToken,
  newLinkKey,
  renderEmail,
  revealingWord,
  sha256 as sha,
  unsubscribePath,
  unsubscribeToken,
  websiteLink,
  websiteOrigin,
  wordingOf,
  type EmailKey,
} from "./crm-rules";

/** Why a queued email is waiting (shown on the Newsletter page). */
export const waiting = {
  wording: "Waiting for approved wording",
  reveal: "Waiting for the reveal",
  website: "Waiting for the website address",
  sender: "Waiting for a sender address",
  secrecy: "Wording mentions the school before the reveal",
} as const;

const batchSize = 20;
/** How long one send may take before a restart counts it as unknown. */
const sendingLockMs = 2 * 60_000;
/** A held email is checked again after this long. */
const holdRecheckMs = 15 * 60_000;
/** Temporary failures are retried after these waits, then given up. */
const retryWaitsMs = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
/** A Day 7 email held this long past its day is dropped, not sent late. */
const lateLimitMs = 14 * 24 * 60 * 60_000;

type Settings = Awaited<ReturnType<CrmJobsService["settings"]>>;

/**
 * The CRM's email queue. Every email is a CrmJob row, so a restart loses
 * nothing: jobs are claimed with a lock, and a job found still "sending"
 * after a restart is marked "unknown" for staff to check, never resent on
 * its own. Each job has a unique key, so the same email is never queued
 * twice. Consent and unsubscribe status are checked again just before
 * sending.
 */
@Injectable()
export class CrmJobsService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger("CrmJobs");
  private timer?: NodeJS.Timeout;
  private running?: Promise<number>;
  /** Draft wording never goes to real recipients in production. */
  production = process.env.NODE_ENV === "production";

  constructor(
    private readonly prisma: PrismaService,
    private readonly delivery: DeliveryService,
  ) {}

  onApplicationBootstrap() {
    const interval = Number(process.env.CRM_JOB_INTERVAL_MS ?? 30_000);
    if (!Number.isFinite(interval) || interval <= 0) return;
    this.timer = setInterval(() => void this.kick(), interval);
    this.timer.unref();
    void this.kick();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Runs the queue now unless a run is already going. */
  kick(): Promise<number> {
    this.running ??= this.runOnce()
      .catch((error: unknown) => {
        this.logger.error(
          "The email queue run failed.",
          error instanceof Error ? error.message : undefined,
        );
        return 0;
      })
      .finally(() => (this.running = undefined));
    return this.running;
  }

  /** One pass over the queue; returns how many jobs it looked at. */
  async runOnce(): Promise<number> {
    const db = this.prisma.db;
    // Sends interrupted by a stop or crash: the email may or may not have
    // gone, so staff decide.
    await db.crmJob.updateMany({
      where: { status: "sending", lockedUntil: { lt: new Date() } },
      data: {
        status: "unknown",
        lockedUntil: null,
        lastError: "The server stopped while sending. Check before retrying.",
      },
    });
    // Times come from here, not the database's now(): they must be written
    // and compared the same way Prisma writes every other time.
    const now = new Date();
    const lock = new Date(now.getTime() + sendingLockMs);
    const claimed = await db.$queryRaw<{ id: string }[]>`
      UPDATE "CrmJob" SET "status" = 'sending',
        "lockedUntil" = ${lock}, "updatedAt" = ${now}
      WHERE "id" IN (
        SELECT "id" FROM "CrmJob"
        WHERE "status" = 'queued' AND "dueAt" <= ${now}
          AND ("lockedUntil" IS NULL OR "lockedUntil" <= ${now})
        ORDER BY "dueAt" LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED)
      RETURNING "id"`;
    for (const { id } of claimed) {
      try {
        await this.process(id);
      } catch (error) {
        // Leave it "sending": its lock runs out and it becomes "unknown".
        this.logger.error(
          "Email job " + id + " failed unexpectedly.",
          error instanceof Error ? error.message : undefined,
        );
      }
    }
    return claimed.length;
  }

  /** The school's CRM settings, created on first use. */
  async settings(schoolId: string) {
    const scoped = this.prisma.forSchool(schoolId);
    const found = await scoped.crmSettings.findFirst({ where: {} });
    if (found) return found;
    await scoped.crmSettings
      .createMany({
        data: [{ schoolId, linkKey: newLinkKey() }],
        skipDuplicates: true,
      })
      .catch(() => undefined);
    return scoped.crmSettings.findFirstOrThrow({ where: {} });
  }

  /** The name emails go out under. */
  async brand(schoolId: string, settings: Settings) {
    if (settings.brandName) return settings.brandName;
    const school = await this.prisma.db.school.findUniqueOrThrow({
      where: { id: schoolId },
      select: { name: true },
    });
    return school.name;
  }

  /** Queues the newsletter emails for a newly confirmed subscriber. */
  async queueSeries(
    schoolId: string,
    subscriber: { id: string; series: number },
    confirmedAt: Date,
    series: readonly { key: EmailKey; afterDays: number }[],
  ) {
    await this.prisma.forSchool(schoolId).crmJob.createMany({
      data: series.map((step) => ({
        schoolId,
        subscriberId: subscriber.id,
        template: step.key,
        uniqueKey:
          "sub:" + subscriber.id + ":s" + subscriber.series + ":" + step.key,
        dueAt: new Date(confirmedAt.getTime() + step.afterDays * 86_400_000),
      })),
      skipDuplicates: true,
    });
  }

  /** Queues one confirmation email; returns the hash its link will carry. */
  async queueConfirmation(
    schoolId: string,
    subscriberId: string,
    linkKey: string,
  ) {
    const id = randomUUID();
    await this.prisma.forSchool(schoolId).crmJob.create({
      data: {
        id,
        schoolId,
        subscriberId,
        template: "confirm",
        uniqueKey: "confirm:" + id,
        dueAt: new Date(),
      },
    });
    return confirmToken(linkKey, schoolId, subscriberId, id);
  }

  private async process(id: string) {
    const db = this.prisma.db;
    const job = await db.crmJob.findUniqueOrThrow({
      where: { id },
      include: { subscriber: true },
    });
    const scoped = this.prisma.forSchool(job.schoolId);
    const finish = (data: Record<string, unknown>) =>
      scoped.crmJob.update({
        where: { id },
        data: { lockedUntil: null, ...data },
      });
    const hold = (reason: string) =>
      finish({
        status: "queued",
        waitingFor: reason,
        lockedUntil: new Date(Date.now() + holdRecheckMs),
      });

    const subscriber = job.subscriber;
    const template = job.template as EmailKey;
    // Checked again now: nothing goes to anyone who has left the list.
    if (!subscriber)
      return finish({ status: "cancelled", lastError: "No subscriber." });
    if (template === "confirm") {
      if (subscriber.status !== "pending")
        return finish({ status: "cancelled", lastError: "No longer pending." });
    } else {
      const consent = await scoped.crmConsent.findFirst({
        where: {
          contactId: subscriber.contactId,
          purpose: "newsletter",
          grantedAt: { not: null },
          withdrawnAt: null,
        },
        select: { id: true },
      });
      if (subscriber.status !== "confirmed" || !consent)
        return finish({ status: "cancelled", lastError: "Not subscribed." });
    }

    const settings = await this.settings(job.schoolId);
    const softLaunch = settings.releaseStage === "soft-launch";
    if (softLaunch && afterReveal.includes(template))
      return hold(waiting.reveal);
    if (afterReveal.includes(template) && Date.now() - job.dueAt.getTime() > lateLimitMs)
      return finish({
        status: "cancelled",
        lastError: "Held past its day for too long; not sent late.",
      });
    const site = websiteOrigin(settings.websiteUrl);
    if (!site) return hold(waiting.website);
    const wording = wordingOf(settings.emails)[template];
    if (!wording.approved && this.production) return hold(waiting.wording);

    const brand = await this.brand(job.schoolId, settings);
    const unsubscribe =
      template === "confirm"
        ? null
        : websiteLink(
            settings.websiteUrl,
            unsubscribePath,
            unsubscribeToken(settings.linkKey, job.schoolId, subscriber.id),
          );
    let link = "";
    if (template === "confirm") {
      const token = confirmToken(
        settings.linkKey,
        job.schoolId,
        subscriber.id,
        job.id,
      );
      link = websiteLink(settings.websiteUrl, confirmPath, token);
      // Only the newest confirmation email works.
      const current = await scoped.crmSubscriber.count({
        where: { id: subscriber.id, confirmTokenHash: sha(token) },
      });
      if (!current)
        return finish({
          status: "cancelled",
          lastError: "A newer confirmation email replaced this one.",
        });
    }
    const email = renderEmail(wording, {
      brand,
      firstName: subscriber.firstName,
      link,
      websiteHost: site.host,
      unsubscribeLink: unsubscribe,
    });
    const senderName = settings.senderName || brand;
    const from = settings.senderEmail
      ? '"' + senderName.replace(/["\\]/g, "") + '" <' + settings.senderEmail + ">"
      : process.env.CRM_MAIL_FROM?.trim() || "";
    // The default sender names the LMS, so a soft launch needs its own.
    if ((this.production || softLaunch) && !from) return hold(waiting.sender);
    if (softLaunch) {
      const visible = [
        from,
        settings.replyTo,
        email.subject,
        email.text,
      ].join("\n");
      if (revealingWord(visible)) return hold(waiting.secrecy);
    }

    const result = await this.delivery.deliverEmail({
      to: subscriber.email,
      from: from || undefined,
      replyTo: settings.replyTo || undefined,
      subject: email.subject,
      text: email.text,
      html: email.html,
      headers: unsubscribe
        ? {
            "List-Unsubscribe": "<" + unsubscribe + ">",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          }
        : undefined,
    });
    const attempts = job.attempts + 1;
    if (result.sent) {
      await finish({
        status: "sent",
        sentAt: new Date(),
        attempts,
        logged: result.logged,
        waitingFor: "",
        lastError: "",
      });
      if (template === "confirm")
        await scoped.crmSubscriber.update({
          where: { id: subscriber.id },
          data: { confirmSentAt: new Date() },
        });
      return;
    }
    const error = (result.error ?? "Not sent.").slice(0, 300);
    if (result.permanent) {
      await finish({ status: "failed", attempts, lastError: error, waitingFor: "" });
      await this.markBounced(job.schoolId, subscriber.id, error, "bounce");
      return;
    }
    if (attempts > retryWaitsMs.length)
      return finish({ status: "failed", attempts, lastError: error, waitingFor: "" });
    await finish({
      status: "queued",
      attempts,
      lastError: error,
      waitingFor: "",
      lockedUntil: new Date(Date.now() + retryWaitsMs[attempts - 1]),
    });
  }

  /** Stops all mail to an address the mail server refused for good. */
  async markBounced(
    schoolId: string,
    subscriberId: string,
    note: string,
    via: "bounce" | "staff",
  ) {
    const scoped = this.prisma.forSchool(schoolId);
    const now = new Date();
    const subscriber = await scoped.crmSubscriber.update({
      where: { id: subscriberId },
      data: {
        status: "bounced",
        bouncedAt: now,
        bounceNote: note.slice(0, 300),
      },
    });
    await scoped.crmConsent.updateMany({
      where: { contactId: subscriber.contactId, withdrawnAt: null },
      data: { withdrawnAt: now, withdrawnVia: via === "staff" ? "staff" : "bounce" },
    });
    await this.cancelPending(schoolId, subscriberId, "The address bounced.");
    await scoped.crmActivity.create({
      data: {
        schoolId,
        contactId: subscriber.contactId,
        kind: "subscriber",
        body:
          via === "staff"
            ? "Email address marked as bounced by staff."
            : "The mail server refused this address. Newsletter stopped.",
      },
    });
  }

  /** Cancels every email still waiting for this subscriber. */
  cancelPending(schoolId: string, subscriberId: string, reason: string) {
    return this.prisma.forSchool(schoolId).crmJob.updateMany({
      where: { subscriberId, status: "queued" },
      data: { status: "cancelled", lastError: reason, lockedUntil: null },
    });
  }
}
