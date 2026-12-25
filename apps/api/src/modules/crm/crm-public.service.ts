import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { isIP } from "node:net";
import type { Request } from "express";
import type { ApiConfiguration } from "../../config/api.config";
import { PrismaService } from "../../database/prisma.service";
import { accessibleModules } from "../platform/modules";
import { CrmJobsService } from "./crm-jobs.service";
import {
  cleanEmail,
  confirmHours,
  newsletterSeries,
  sha256,
  unsubscribeSubject,
  unsubscribeValid,
} from "./crm-rules";

/**
 * Replies the website gets. Fixed and plain: before the reveal they must
 * not say what the school is or what runs it (see revealingWord).
 */
export const replies = {
  accepted: { status: "accepted" },
  confirmed: { status: "confirmed", message: "Your subscription is confirmed." },
  used: { status: "already-used", message: "This link has already been used." },
  expired: {
    status: "expired",
    message: "This link has expired. Please sign up again to get a new one.",
  },
  invalid: { status: "invalid", message: "This link isn't valid." },
  unsubscribed: {
    status: "unsubscribed",
    message: "You're unsubscribed. We won't email you again.",
  },
  badEmail: { status: "invalid-email", message: "Please enter a valid email address." },
  limited: { status: "rate-limited", message: "Too many requests. Please try again later." },
  badKey: { status: "unauthorized", message: "Invalid site key." },
  closed: { status: "unavailable", message: "This service is not available." },
} as const;

export type Site = { keyId: string; schoolId: string; visitor: string };

/** Counts in a sliding window, kept in memory (per API process). */
class Limiter {
  private readonly hits = new Map<string, number[]>();
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}
  /** Records a hit; false when over the limit. */
  take(key: string) {
    const now = Date.now();
    const recent = (this.hits.get(key) ?? []).filter(
      (at) => now - at < this.windowMs,
    );
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 50_000) this.hits.delete(this.hits.keys().next().value!);
    return true;
  }
}

const minute = 60_000;
/** How many confirmation emails one address may get in a day. */
const confirmPerDay = 3;
/** A repeat signup sends a new confirmation email only after this long. */
const resendGapMs = 2 * minute;

/**
 * The website side of the CRM: newsletter signups and the confirm and
 * unsubscribe pages. The website's server calls it with its site key; the
 * key, never the request body, decides the school.
 */
@Injectable()
export class CrmPublicService {
  private readonly entitlementsEnforced: boolean;
  private readonly perKey = new Limiter(600, 10 * minute);
  private readonly perVisitor = new Limiter(10, 10 * minute);
  private readonly perEmail = new Limiter(5, 60 * minute);
  private readonly perBadKey = new Limiter(30, 10 * minute);
  private readonly idempotent = new Map<string, { at: number; reply: unknown }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: CrmJobsService,
    config: ConfigService,
  ) {
    this.entitlementsEnforced =
      config.getOrThrow<ApiConfiguration>("api").entitlementsEnforced;
  }

  /** Checks the X-Site-Key header and the school's CRM switch. */
  async site(request: Request): Promise<Site> {
    const header = request.headers["x-site-key"];
    const key = typeof header === "string" ? header.trim() : "";
    const found =
      key.length >= 20 && key.length <= 100
        ? await this.prisma.db.crmSiteKey.findUnique({
            where: { keyHash: sha256(key) },
            select: { id: true, schoolId: true, revokedAt: true, lastUsedAt: true },
          })
        : null;
    if (!found || found.revokedAt) {
      if (!this.perBadKey.take("bad:" + (request.ip ?? ""))) throw this.tooMany();
      throw new UnauthorizedException(replies.badKey);
    }
    const school = await this.prisma.db.school.findUniqueOrThrow({
      where: { id: found.schoolId },
      select: {
        isDemo: true,
        moduleSwitches: true,
        productType: true,
        plan: true,
        featureOverrides: true,
      },
    });
    if (
      school.isDemo ||
      !accessibleModules(school, this.entitlementsEnforced).includes("crm")
    )
      throw new ForbiddenException(replies.closed);
    if (!this.perKey.take(found.id)) throw this.tooMany();
    if (!found.lastUsedAt || Date.now() - found.lastUsedAt.getTime() > 5 * minute)
      await this.prisma.db.crmSiteKey.update({
        where: { id: found.id },
        data: { lastUsedAt: new Date() },
      });
    // The visitor's address as the website saw it. Trusted only because the
    // key is valid; otherwise the website server's own address.
    const forwarded = request.headers["x-visitor-ip"];
    const visitor =
      typeof forwarded === "string" && isIP(forwarded.trim())
        ? forwarded.trim()
        : (request.ip ?? "unknown");
    return { keyId: found.id, schoolId: found.schoolId, visitor };
  }

  private tooMany() {
    return new HttpException(replies.limited, HttpStatus.TOO_MANY_REQUESTS);
  }

  /** Runs `act` once per Idempotency-Key (kept for a day). */
  async once<T>(site: Site, route: string, request: Request, act: () => Promise<T>) {
    const header = request.headers["idempotency-key"];
    const given = typeof header === "string" ? header.trim() : "";
    if (!given) return act();
    if (given.length > 100)
      throw new BadRequestException({
        status: "invalid",
        message: "Idempotency-Key is too long.",
      });
    const key = site.schoolId + ":" + route + ":" + sha256(given);
    const now = Date.now();
    const seen = this.idempotent.get(key);
    if (seen && now - seen.at < 86_400_000) return seen.reply as T;
    const reply = await act();
    this.idempotent.set(key, { at: now, reply });
    if (this.idempotent.size > 20_000)
      for (const [old, entry] of this.idempotent)
        if (now - entry.at >= 86_400_000 || this.idempotent.size > 20_000)
          this.idempotent.delete(old);
        else break;
    return reply;
  }

  // ---------- Signup ----------

  /**
   * A newsletter signup. The reply is the same whether the address is new,
   * pending, confirmed or unsubscribed, so it reveals nothing.
   */
  async subscribe(
    site: Site,
    input: {
      email: string;
      firstName?: string;
      consent?: string;
      source?: string;
      website?: string;
    },
  ) {
    if (!this.perVisitor.take(site.schoolId + ":" + site.visitor))
      throw this.tooMany();
    const email = cleanEmail(input.email);
    if (!email) throw new UnprocessableEntityException(replies.badEmail);
    // The hidden "website" field is left empty by people and filled by bots:
    // answer as usual and keep nothing.
    if (input.website?.trim()) return replies.accepted;
    if (!this.perEmail.take(site.schoolId + ":" + sha256(email)))
      throw this.tooMany();

    const firstName = (input.firstName ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    const version = (input.consent ?? "").trim().slice(0, 40) || "newsletter";
    const source = (input.source ?? "").trim().slice(0, 60);
    const settings = await this.jobs.settings(site.schoolId);
    const scoped = this.prisma.forSchool(site.schoolId);
    const schoolId = site.schoolId;

    const send = await scoped.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${schoolId + ":crm:" + email}, 0))`;
      let contact = await tx.crmContact.findFirst({
        where: { email },
        select: { id: true, name: true },
      });
      if (!contact)
        contact = await tx.crmContact.create({
          data: { schoolId, email, name: firstName },
          select: { id: true, name: true },
        });
      else if (!contact.name && firstName)
        await tx.crmContact.update({
          where: { id: contact.id },
          data: { name: firstName },
        });
      const existing = await tx.crmSubscriber.findFirst({ where: { email } });
      if (existing?.status === "confirmed") return null;
      const now = new Date();
      if (existing?.status === "pending") {
        const since = existing.confirmCountSince;
        const fresh = !since || now.getTime() - since.getTime() > 86_400_000;
        const sends = fresh ? 0 : existing.confirmSends;
        const last = existing.confirmSentAt ?? existing.updatedAt;
        if (sends >= confirmPerDay || now.getTime() - last.getTime() < resendGapMs)
          return null;
        return { id: existing.id, contactId: contact.id, sends, fresh };
      }
      // New, or coming back after unsubscribing or bouncing.
      const subscriber = existing
        ? await tx.crmSubscriber.update({
            where: { id: existing.id },
            data: {
              status: "pending",
              firstName: firstName || existing.firstName,
              source,
              noticeVersion: version,
              unsubscribedAt: null,
            },
          })
        : await tx.crmSubscriber.create({
            data: {
              schoolId,
              contactId: contact.id,
              email,
              firstName,
              source,
              noticeVersion: version,
            },
          });
      await tx.crmConsent.create({
        data: {
          schoolId,
          contactId: contact.id,
          purpose: "newsletter",
          version,
          source,
        },
      });
      await tx.crmActivity.create({
        data: {
          schoolId,
          contactId: contact.id,
          kind: "subscriber",
          body:
            "Signed up for the newsletter" +
            (source ? " (" + source + ")" : "") +
            ". Waiting for confirmation.",
        },
      });
      return {
        id: subscriber.id,
        contactId: contact.id,
        sends: existing?.confirmCountSince &&
          now.getTime() - existing.confirmCountSince.getTime() <= 86_400_000
          ? existing.confirmSends
          : 0,
        fresh: !existing?.confirmCountSince ||
          now.getTime() - existing.confirmCountSince.getTime() > 86_400_000,
      };
    });
    if (send) await this.sendConfirmation(schoolId, settings.linkKey, send);
    return replies.accepted;
  }

  /** "Send the email again": the same reply for any address. */
  async resend(site: Site, emailInput: string) {
    if (!this.perVisitor.take(site.schoolId + ":" + site.visitor))
      throw this.tooMany();
    const email = cleanEmail(emailInput);
    if (!email) throw new UnprocessableEntityException(replies.badEmail);
    if (!this.perEmail.take(site.schoolId + ":" + sha256(email)))
      throw this.tooMany();
    const scoped = this.prisma.forSchool(site.schoolId);
    const existing = await scoped.crmSubscriber.findFirst({ where: { email } });
    if (existing?.status !== "pending") return replies.accepted;
    const now = Date.now();
    const since = existing.confirmCountSince;
    const fresh = !since || now - since.getTime() > 86_400_000;
    const sends = fresh ? 0 : existing.confirmSends;
    const last = existing.confirmSentAt ?? existing.updatedAt;
    if (sends < confirmPerDay && now - last.getTime() >= resendGapMs) {
      const settings = await this.jobs.settings(site.schoolId);
      await this.sendConfirmation(site.schoolId, settings.linkKey, {
        id: existing.id,
        sends,
        fresh,
      });
    }
    return replies.accepted;
  }

  /** Queues a confirmation email; its link replaces every earlier one. */
  private async sendConfirmation(
    schoolId: string,
    linkKey: string,
    subscriber: { id: string; sends: number; fresh: boolean },
  ) {
    const token = await this.jobs.queueConfirmation(schoolId, subscriber.id, linkKey);
    const now = new Date();
    await this.prisma.forSchool(schoolId).crmSubscriber.update({
      where: { id: subscriber.id },
      data: {
        confirmTokenHash: sha256(token),
        confirmExpiresAt: new Date(now.getTime() + confirmHours * 3_600_000),
        confirmUsedAt: null,
        confirmSentAt: now,
        confirmSends: subscriber.sends + 1,
        ...(subscriber.fresh ? { confirmCountSince: now } : {}),
      },
    });
    void this.jobs.kick();
  }

  // ---------- Confirm and unsubscribe ----------

  /**
   * The confirm page posts the token from the email link. Works once; an
   * expired, used or unknown link each gets its own clear reply.
   */
  async confirm(site: Site, token: string) {
    if (!this.perVisitor.take(site.schoolId + ":" + site.visitor))
      throw this.tooMany();
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token))
      throw new BadRequestException(replies.invalid);
    const scoped = this.prisma.forSchool(site.schoolId);
    const hash = sha256(token);
    const now = new Date();
    const result = await scoped.$transaction(async (tx) => {
      const subscriber = await tx.crmSubscriber.findFirst({
        where: { confirmTokenHash: hash },
      });
      if (!subscriber) return "invalid" as const;
      if (subscriber.confirmUsedAt) return "used" as const;
      if (subscriber.status !== "pending") return "invalid" as const;
      if (!subscriber.confirmExpiresAt || subscriber.confirmExpiresAt <= now)
        return "expired" as const;
      // Only one request can claim the link.
      const claimed = await tx.crmSubscriber.updateMany({
        where: { id: subscriber.id, confirmUsedAt: null, status: "pending" },
        data: {
          status: "confirmed",
          confirmUsedAt: now,
          confirmedAt: now,
          series: { increment: 1 },
          unsubscribedAt: null,
          bouncedAt: null,
          bounceNote: "",
        },
      });
      if (!claimed.count) return "used" as const;
      const consent = await tx.crmConsent.findFirst({
        where: {
          contactId: subscriber.contactId,
          purpose: "newsletter",
          grantedAt: null,
          withdrawnAt: null,
        },
        orderBy: { requestedAt: "desc" },
        select: { id: true },
      });
      if (consent)
        await tx.crmConsent.update({
          where: { id: consent.id },
          data: { grantedAt: now },
        });
      else
        await tx.crmConsent.create({
          data: {
            schoolId: site.schoolId,
            contactId: subscriber.contactId,
            purpose: "newsletter",
            version: subscriber.noticeVersion || "newsletter",
            source: subscriber.source,
            requestedAt: now,
            grantedAt: now,
          },
        });
      await tx.crmActivity.create({
        data: {
          schoolId: site.schoolId,
          contactId: subscriber.contactId,
          kind: "subscriber",
          body: "Confirmed the newsletter subscription.",
        },
      });
      return { id: subscriber.id, series: subscriber.series + 1 };
    });
    if (result === "invalid") throw new BadRequestException(replies.invalid);
    if (result === "used") throw new ConflictException(replies.used);
    if (result === "expired") throw new GoneException(replies.expired);
    await this.jobs.queueSeries(site.schoolId, result, now, newsletterSeries);
    void this.jobs.kick();
    return replies.confirmed;
  }

  /**
   * The unsubscribe page, or a mail app's one-click request forwarded by the
   * website. Safe to repeat: the second time changes nothing.
   */
  async unsubscribe(site: Site, token: string, method: "link" | "one-click") {
    if (!this.perVisitor.take(site.schoolId + ":" + site.visitor))
      throw this.tooMany();
    const subscriberId = unsubscribeSubject(token);
    if (!subscriberId) throw new BadRequestException(replies.invalid);
    const settings = await this.jobs.settings(site.schoolId);
    if (!unsubscribeValid(token, settings.linkKey, site.schoolId, subscriberId))
      throw new BadRequestException(replies.invalid);
    const scoped = this.prisma.forSchool(site.schoolId);
    const subscriber = await scoped.crmSubscriber.findFirst({
      where: { id: subscriberId },
    });
    if (!subscriber) return replies.unsubscribed; // erased since: nothing to stop
    await this.unsubscribeNow(site.schoolId, subscriber, method);
    return replies.unsubscribed;
  }

  /** Stops every later email to this subscriber, scheduled ones included. */
  async unsubscribeNow(
    schoolId: string,
    subscriber: { id: string; contactId: string; status: string },
    via: "link" | "one-click" | "staff",
  ) {
    const scoped = this.prisma.forSchool(schoolId);
    const now = new Date();
    if (subscriber.status !== "unsubscribed" && subscriber.status !== "bounced") {
      await scoped.crmSubscriber.update({
        where: { id: subscriber.id },
        data: { status: "unsubscribed", unsubscribedAt: now },
      });
      await scoped.crmActivity.create({
        data: {
          schoolId,
          contactId: subscriber.contactId,
          kind: "subscriber",
          body:
            via === "staff"
              ? "Unsubscribed by staff."
              : "Unsubscribed from the newsletter (" +
                (via === "one-click" ? "mail app" : "email link") +
                ").",
        },
      });
    }
    await scoped.crmConsent.updateMany({
      where: { contactId: subscriber.contactId, purpose: "newsletter", withdrawnAt: null },
      data: { withdrawnAt: now, withdrawnVia: via },
    });
    await this.jobs.cancelPending(schoolId, subscriber.id, "Unsubscribed.");
  }
}
