import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AuditService } from "../../common/audit.service";
import { PrismaService } from "../../database/prisma.service";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import { CrmJobsService, waiting } from "./crm-jobs.service";
import { CrmPublicService } from "./crm-public.service";
import {
  afterReveal,
  channels,
  cleanEmail,
  cleanPhone,
  emailKeys,
  emailLabels,
  leadIntents,
  leadSources,
  leadStages,
  newSiteKey,
  releaseStages,
  renderEmail,
  revealingWord,
  wordingOf,
  type EmailKey,
} from "./crm-rules";

export type LeadInput = {
  name: string;
  email?: string;
  phone?: string;
  preferredChannel?: string;
  intent: string;
  source: string;
  programme?: string;
  ageBand?: string;
  page?: string;
  campaign?: string;
  note?: string;
  owner?: string;
};
export type LeadChange = {
  stage?: string;
  owner?: string | null;
  nextAction?: string;
  nextActionDue?: string | null;
  programme?: string;
  ageBand?: string;
  note?: string;
};
export type SettingsInput = {
  websiteUrl?: string;
  releaseStage?: string;
  intakeOpen?: boolean;
  contactHours?: string;
  brandName?: string;
  senderName?: string;
  senderEmail?: string;
  replyTo?: string;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (value: Date | null | undefined) => value?.toISOString() ?? "";
function rule(valid: unknown, message: string): asserts valid {
  if (!valid) throw new BadRequestException(message);
}
const text = (value: string | undefined, max: number) =>
  (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * The school office side of the CRM: leads, contacts and their timeline,
 * newsletter subscribers and emails, and the website settings and keys.
 * Demo schools keep sample records in the browser; support sessions only
 * look.
 */
@Injectable()
export class CrmService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly jobs: CrmJobsService,
    private readonly site: CrmPublicService,
  ) {}

  /** Refuses changes in demo schools and support sessions. */
  private async writable(auth: AuthContext) {
    if (auth.support)
      throw new ForbiddenException("Support sessions can look but not change CRM records.");
    const school = await this.prisma.db.school.findUniqueOrThrow({
      where: { id: auth.schoolId! },
      select: { isDemo: true },
    });
    if (school.isDemo)
      throw new ConflictException("Demo schools keep their records in the browser demo.");
    return auth.schoolId!;
  }

  /** People who can work leads (hold crm.manage), by membership. */
  private async team(schoolId: string) {
    return this.prisma.db.$queryRaw<{ id: string; name: string }[]>`
      SELECT DISTINCT m."id", u."displayName" AS "name"
      FROM "SchoolMembership" m
      JOIN "User" u ON u."id" = m."userId"
      JOIN "MembershipRole" mr ON mr."membershipId" = m."id" AND mr."schoolId" = m."schoolId" AND mr."isActive"
      JOIN "Role" r ON r."id" = mr."roleId" AND r."isActive"
      JOIN "RolePermission" rp ON rp."roleId" = r."id"
      JOIN "Permission" p ON p."id" = rp."permissionId" AND p."code" = 'crm.manage'
      WHERE m."schoolId" = ${schoolId}::uuid AND m."isActive" AND u."isActive"
      ORDER BY 2`;
  }

  private async owner(schoolId: string, id: string | null | undefined) {
    if (!id) return null;
    rule(uuid.test(id), "Choose someone from the list.");
    const found = (await this.team(schoolId)).some((person) => person.id === id);
    rule(found, "That person can't take CRM leads.");
    return id;
  }

  // ---------- Overview ----------

  async overview(auth: AuthContext) {
    const schoolId = auth.schoolId!;
    const scoped = this.prisma.forRequest(auth);
    const now = new Date();
    const week = new Date(now.getTime() - 7 * 86_400_000);
    const [stages, newThisWeek, due, unassigned, review, subscribers, held, failed, settings, keys] =
      await Promise.all([
        scoped.crmLead.groupBy({ by: ["stage"], _count: { _all: true } }),
        scoped.crmLead.count({ where: { createdAt: { gte: week } } }),
        scoped.crmLead.count({
          where: {
            nextActionDue: { lte: now },
            stage: { notIn: ["Closed", "Paid"] },
          },
        }),
        scoped.crmLead.count({
          where: { ownerMembershipId: null, stage: { notIn: ["Closed", "Paid"] } },
        }),
        scoped.crmContact.count({ where: { needsReview: true } }),
        scoped.crmSubscriber.groupBy({ by: ["status"], _count: { _all: true } }),
        scoped.crmJob.count({ where: { status: "queued", waitingFor: { not: "" } } }),
        scoped.crmJob.count({ where: { status: { in: ["failed", "unknown"] } } }),
        this.jobs.settings(schoolId),
        scoped.crmSiteKey.count({ where: { revokedAt: null } }),
      ]);
    const byStage = Object.fromEntries(stages.map((row) => [row.stage, row._count._all]));
    const byStatus = Object.fromEntries(subscribers.map((row) => [row.status, row._count._all]));
    return {
      releaseStage: settings.releaseStage,
      websiteUrl: settings.websiteUrl,
      siteKeys: keys,
      leads: {
        total: stages.reduce((sum, row) => sum + row._count._all, 0),
        newThisWeek,
        followUpsDue: due,
        unassigned,
        byStage: leadStages.map((stage) => ({ stage, count: byStage[stage] ?? 0 })),
      },
      contactsToReview: review,
      subscribers: {
        pending: byStatus.pending ?? 0,
        confirmed: byStatus.confirmed ?? 0,
        unsubscribed: byStatus.unsubscribed ?? 0,
        bounced: byStatus.bounced ?? 0,
      },
      emails: { waiting: held, needAttention: failed },
    };
  }

  // ---------- Leads ----------

  async leads(auth: AuthContext) {
    const scoped = this.prisma.forRequest(auth);
    const [rows, team] = await Promise.all([
      scoped.crmLead.findMany({
        orderBy: [{ lastActivityAt: "desc" }],
        take: 500,
        include: {
          contact: {
            select: { id: true, name: true, email: true, phone: true, needsReview: true },
          },
        },
      }),
      this.team(auth.schoolId!),
    ]);
    const names = new Map(team.map((person) => [person.id, person.name]));
    return {
      leads: rows.map((lead) => ({
        id: lead.id,
        contactId: lead.contactId,
        name: lead.contact.name,
        email: lead.contact.email ?? "",
        phone: lead.contact.phone ?? "",
        needsReview: lead.contact.needsReview,
        intent: lead.intent,
        source: lead.source,
        programme: lead.programme,
        ageBand: lead.ageBand,
        stage: lead.stage,
        owner: lead.ownerMembershipId ?? "",
        ownerName: lead.ownerMembershipId ? (names.get(lead.ownerMembershipId) ?? "Former staff") : "",
        nextAction: lead.nextAction,
        nextActionDue: iso(lead.nextActionDue),
        createdAt: iso(lead.createdAt),
        lastActivityAt: iso(lead.lastActivityAt),
      })),
      team,
      stages: leadStages,
      intents: leadIntents,
      sources: leadSources,
      channels,
    };
  }

  async lead(auth: AuthContext, id: string) {
    rule(uuid.test(id), "Lead not found.");
    const scoped = this.prisma.forRequest(auth);
    const lead = await scoped.crmLead.findFirst({ where: { id } });
    if (!lead) throw new NotFoundException("Lead not found.");
    return this.contactView(auth, lead.contactId, lead.id);
  }

  /** A contact with their leads, newsletter status and timeline. */
  async contactView(auth: AuthContext, contactId: string, leadId?: string) {
    rule(uuid.test(contactId), "Contact not found.");
    const scoped = this.prisma.forRequest(auth);
    const contact = await scoped.crmContact.findFirst({ where: { id: contactId } });
    if (!contact) throw new NotFoundException("Contact not found.");
    const [leads, subscriber, activities, team] = await Promise.all([
      scoped.crmLead.findMany({ where: { contactId }, orderBy: { createdAt: "desc" } }),
      scoped.crmSubscriber.findFirst({ where: { contactId } }),
      scoped.crmActivity.findMany({
        where: { contactId },
        orderBy: { seq: "desc" },
        take: 200,
      }),
      this.team(auth.schoolId!),
    ]);
    const names = new Map(team.map((person) => [person.id, person.name]));
    return {
      lead: leadId ?? leads[0]?.id ?? null,
      contact: {
        id: contact.id,
        name: contact.name,
        email: contact.email ?? "",
        phone: contact.phone ?? "",
        preferredChannel: contact.preferredChannel,
        needsReview: contact.needsReview,
        reviewNote: contact.reviewNote,
      },
      leads: leads.map((lead) => ({
        id: lead.id,
        intent: lead.intent,
        source: lead.source,
        programme: lead.programme,
        ageBand: lead.ageBand,
        page: lead.page,
        campaign: lead.campaign,
        stage: lead.stage,
        owner: lead.ownerMembershipId ?? "",
        nextAction: lead.nextAction,
        nextActionDue: iso(lead.nextActionDue),
        createdAt: iso(lead.createdAt),
      })),
      subscriber: subscriber
        ? { id: subscriber.id, status: subscriber.status, confirmedAt: iso(subscriber.confirmedAt) }
        : null,
      timeline: activities.map((activity) => ({
        id: activity.id,
        kind: activity.kind,
        body: activity.body,
        lead: activity.leadId ?? "",
        by: activity.authorMembershipId ? (names.get(activity.authorMembershipId) ?? "Staff") : "",
        at: iso(activity.createdAt),
      })),
      team,
    };
  }

  /**
   * Adds a lead. The contact is found by email or phone; when those point
   * to two different people the lead goes on the email's contact and is
   * flagged for staff to check: contacts are never merged on their own.
   */
  async addLead(auth: AuthContext, input: LeadInput, meta: RequestMeta) {
    const schoolId = await this.writable(auth);
    const name = text(input.name, 120);
    rule(name, "Enter the person's name.");
    const email = input.email?.trim() ? cleanEmail(input.email) : null;
    rule(!input.email?.trim() || email, "Enter a valid email address.");
    const phone = input.phone?.trim() ? cleanPhone(input.phone) : null;
    rule(!input.phone?.trim() || phone, "Enter a valid phone number.");
    rule(email || phone, "Enter an email address or a phone number.");
    rule((leadIntents as readonly string[]).includes(input.intent), "Choose what they asked for.");
    rule((leadSources as readonly string[]).includes(input.source), "Choose where the lead came from.");
    const channel = input.preferredChannel ?? (email ? "email" : "phone");
    rule((channels as readonly string[]).includes(channel), "Choose how to contact them.");
    const owner = await this.owner(schoolId, input.owner);
    const me = auth.membershipId;
    const scoped = this.prisma.forRequest(auth);

    const lead = await scoped.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${schoolId + ":crm:contacts"}, 0))`;
      const byEmail = email
        ? await tx.crmContact.findFirst({ where: { email } })
        : null;
      const byPhone = phone
        ? await tx.crmContact.findFirst({ where: { phone }, orderBy: { createdAt: "asc" } })
        : null;
      let contact = byEmail ?? byPhone;
      const clash = byEmail && byPhone && byEmail.id !== byPhone.id;
      if (!contact)
        contact = await tx.crmContact.create({
          data: { schoolId, name, email, phone, preferredChannel: channel },
        });
      else {
        const fill: Record<string, unknown> = {};
        if (!contact.name) fill.name = name;
        if (!contact.email && email) fill.email = email;
        if (!contact.phone && phone && !clash) fill.phone = phone;
        if (clash) {
          fill.needsReview = true;
          fill.reviewNote = ("Phone " + phone + " also belongs to " + (byPhone!.name || "another contact") + ". Check whether they are the same person.").slice(0, 300);
        }
        if (Object.keys(fill).length)
          contact = await tx.crmContact.update({ where: { id: contact.id }, data: fill });
      }
      const created = await tx.crmLead.create({
        data: {
          schoolId,
          contactId: contact.id,
          intent: input.intent,
          source: input.source,
          programme: text(input.programme, 80),
          ageBand: text(input.ageBand, 30),
          page: text(input.page, 200),
          campaign: text(input.campaign, 80),
          stage: owner ? "Assigned" : "New",
          ownerMembershipId: owner,
          createdByMembershipId: me,
        },
      });
      await tx.crmActivity.create({
        data: {
          schoolId,
          contactId: contact.id,
          leadId: created.id,
          kind: "created",
          body: "Lead added (" + input.source + ", " + input.intent + ").",
          authorMembershipId: me,
        },
      });
      if (clash)
        await tx.crmActivity.create({
          data: {
            schoolId,
            contactId: contact.id,
            leadId: created.id,
            kind: "review",
            body: "Email and phone match two different contacts. Flagged for review.",
            authorMembershipId: me,
          },
        });
      const note = (input.note ?? "").trim().slice(0, 2000);
      if (note)
        await tx.crmActivity.create({
          data: { schoolId, contactId: contact.id, leadId: created.id, kind: "note", body: note, authorMembershipId: me },
        });
      return created;
    });
    await this.audit.record({
      action: "crm.lead.added",
      ...auditActor(auth, meta),
      detail: { lead: lead.id, source: input.source },
    });
    return this.lead(auth, lead.id);
  }

  /** Moves, assigns or updates a lead; every change goes on the timeline. */
  async changeLead(auth: AuthContext, id: string, input: LeadChange, meta: RequestMeta) {
    const schoolId = await this.writable(auth);
    rule(uuid.test(id), "Lead not found.");
    const scoped = this.prisma.forRequest(auth);
    const lead = await scoped.crmLead.findFirst({ where: { id } });
    if (!lead) throw new NotFoundException("Lead not found.");
    const me = auth.membershipId;
    const data: Record<string, unknown> = {};
    const notes: { kind: string; body: string }[] = [];
    if (input.stage !== undefined && input.stage !== lead.stage) {
      rule((leadStages as readonly string[]).includes(input.stage), "Choose a stage from the list.");
      data.stage = input.stage;
      notes.push({ kind: "stage", body: "Stage: " + lead.stage + " → " + input.stage + "." });
    }
    if (input.owner !== undefined && (input.owner || null) !== lead.ownerMembershipId) {
      const owner = await this.owner(schoolId, input.owner);
      data.ownerMembershipId = owner;
      const team = await this.team(schoolId);
      const who = team.find((person) => person.id === owner)?.name;
      notes.push({ kind: "assigned", body: owner ? "Assigned to " + who + "." : "Unassigned." });
      if (owner && lead.stage === "New" && !data.stage) data.stage = "Assigned";
    }
    if (input.nextAction !== undefined) data.nextAction = text(input.nextAction, 200);
    if (input.nextActionDue !== undefined) {
      if (input.nextActionDue) {
        const due = new Date(input.nextActionDue);
        rule(!Number.isNaN(due.getTime()), "Enter a valid follow-up date.");
        data.nextActionDue = due;
      } else data.nextActionDue = null;
    }
    if (input.programme !== undefined) data.programme = text(input.programme, 80);
    if (input.ageBand !== undefined) data.ageBand = text(input.ageBand, 30);
    if (data.nextAction !== undefined && data.nextAction !== lead.nextAction && data.nextAction)
      notes.push({ kind: "note", body: "Next step: " + String(data.nextAction) });
    const note = (input.note ?? "").trim().slice(0, 2000);
    if (note) notes.push({ kind: "note", body: note });
    const now = new Date();
    await scoped.$transaction(async (tx) => {
      await tx.crmLead.update({ where: { id }, data: { ...data, lastActivityAt: now } });
      for (const entry of notes)
        await tx.crmActivity.create({
          data: { schoolId, contactId: lead.contactId, leadId: id, kind: entry.kind, body: entry.body, authorMembershipId: me },
        });
    });
    if (data.stage || data.ownerMembershipId !== undefined)
      await this.audit.record({
        action: "crm.lead.changed",
        ...auditActor(auth, meta),
        detail: { lead: id, stage: data.stage ?? lead.stage },
      });
    return this.lead(auth, id);
  }

  /** A note or a logged call on the timeline. */
  async addActivity(
    auth: AuthContext,
    id: string,
    input: { kind: "note" | "call"; body: string },
  ) {
    const schoolId = await this.writable(auth);
    rule(uuid.test(id), "Lead not found.");
    const scoped = this.prisma.forRequest(auth);
    const lead = await scoped.crmLead.findFirst({ where: { id } });
    if (!lead) throw new NotFoundException("Lead not found.");
    const body = input.body.trim().slice(0, 2000);
    rule(body, input.kind === "call" ? "Say how the call went." : "Write the note.");
    await scoped.$transaction([
      scoped.crmActivity.create({
        data: { schoolId, contactId: lead.contactId, leadId: id, kind: input.kind, body, authorMembershipId: auth.membershipId },
      }),
      scoped.crmLead.update({ where: { id }, data: { lastActivityAt: new Date() } }),
    ]);
    return this.lead(auth, id);
  }

  /** Staff have checked a flagged contact. */
  async reviewed(auth: AuthContext, contactId: string, note: string, meta: RequestMeta) {
    const schoolId = await this.writable(auth);
    rule(uuid.test(contactId), "Contact not found.");
    const scoped = this.prisma.forRequest(auth);
    const contact = await scoped.crmContact.findFirst({ where: { id: contactId } });
    if (!contact) throw new NotFoundException("Contact not found.");
    await scoped.crmContact.update({
      where: { id: contactId },
      data: { needsReview: false, reviewNote: "" },
    });
    await scoped.crmActivity.create({
      data: {
        schoolId,
        contactId,
        kind: "review",
        body: "Checked by staff." + (note.trim() ? " " + note.trim().slice(0, 500) : ""),
        authorMembershipId: auth.membershipId,
      },
    });
    await this.audit.record({ action: "crm.contact.reviewed", ...auditActor(auth, meta), detail: { contact: contactId } });
    return this.contactView(auth, contactId);
  }

  // ---------- Privacy ----------

  /** Everything the CRM holds about one person (a data access request). */
  async exportContact(auth: AuthContext, contactId: string, meta: RequestMeta) {
    rule(uuid.test(contactId), "Contact not found.");
    if (auth.support) throw new ForbiddenException("Support sessions can't export personal data.");
    const scoped = this.prisma.forRequest(auth);
    const contact = await scoped.crmContact.findFirst({ where: { id: contactId } });
    if (!contact) throw new NotFoundException("Contact not found.");
    const [leads, activities, consents, subscriber] = await Promise.all([
      scoped.crmLead.findMany({ where: { contactId }, orderBy: { createdAt: "asc" } }),
      scoped.crmActivity.findMany({ where: { contactId }, orderBy: { seq: "asc" } }),
      scoped.crmConsent.findMany({ where: { contactId }, orderBy: { requestedAt: "asc" } }),
      scoped.crmSubscriber.findFirst({ where: { contactId } }),
    ]);
    const jobs = subscriber
      ? await scoped.crmJob.findMany({ where: { subscriberId: subscriber.id }, orderBy: { dueAt: "asc" } })
      : [];
    await this.audit.record({ action: "crm.contact.exported", ...auditActor(auth, meta), detail: { contact: contactId } });
    return {
      exportedAt: new Date().toISOString(),
      contact: {
        name: contact.name,
        email: contact.email,
        phone: contact.phone,
        preferredChannel: contact.preferredChannel,
        createdAt: iso(contact.createdAt),
      },
      enquiries: leads.map((lead) => ({
        intent: lead.intent,
        programme: lead.programme,
        ageBand: lead.ageBand,
        page: lead.page,
        source: lead.source,
        campaign: lead.campaign,
        stage: lead.stage,
        createdAt: iso(lead.createdAt),
      })),
      timeline: activities.map((activity) => ({ kind: activity.kind, body: activity.body, at: iso(activity.createdAt) })),
      consents: consents.map((consent) => ({
        purpose: consent.purpose,
        channel: consent.channel,
        version: consent.version,
        source: consent.source,
        requestedAt: iso(consent.requestedAt),
        grantedAt: iso(consent.grantedAt),
        withdrawnAt: iso(consent.withdrawnAt),
        withdrawnVia: consent.withdrawnVia,
      })),
      newsletter: subscriber
        ? {
            email: subscriber.email,
            firstName: subscriber.firstName,
            status: subscriber.status,
            source: subscriber.source,
            confirmedAt: iso(subscriber.confirmedAt),
            unsubscribedAt: iso(subscriber.unsubscribedAt),
            emails: jobs.map((job) => ({ email: emailLabels[job.template as EmailKey] ?? job.template, status: job.status, sentAt: iso(job.sentAt) })),
          }
        : null,
    };
  }

  /** Erases a person: their contact, enquiries, timeline, consent and emails. */
  async eraseContact(auth: AuthContext, contactId: string, meta: RequestMeta) {
    await this.writable(auth);
    rule(uuid.test(contactId), "Contact not found.");
    const scoped = this.prisma.forRequest(auth);
    const contact = await scoped.crmContact.findFirst({ where: { id: contactId } });
    if (!contact) throw new NotFoundException("Contact not found.");
    const leads = await scoped.crmLead.count({ where: { contactId } });
    await scoped.$transaction(async (tx) => {
      const subscriber = await tx.crmSubscriber.findFirst({ where: { contactId }, select: { id: true } });
      await tx.crmActivity.deleteMany({ where: { contactId } });
      await tx.crmLead.deleteMany({ where: { contactId } });
      await tx.crmConsent.deleteMany({ where: { contactId } });
      if (subscriber) {
        await tx.crmJob.deleteMany({ where: { subscriberId: subscriber.id } });
        await tx.crmSubscriber.delete({ where: { id: subscriber.id } });
      }
      await tx.crmContact.delete({ where: { id: contactId } });
    });
    // The record of the erasure names no one.
    await this.audit.record({ action: "crm.contact.erased", ...auditActor(auth, meta), detail: { leads } });
    return { erased: true };
  }

  // ---------- Newsletter ----------

  async newsletter(auth: AuthContext) {
    const schoolId = auth.schoolId!;
    const scoped = this.prisma.forRequest(auth);
    const [subscribers, jobs, settings] = await Promise.all([
      scoped.crmSubscriber.findMany({ orderBy: { createdAt: "desc" }, take: 500 }),
      scoped.crmJob.findMany({
        where: { status: { in: ["queued", "sending", "failed", "unknown"] } },
        orderBy: { dueAt: "asc" },
        take: 300,
        include: { subscriber: { select: { email: true } } },
      }),
      this.jobs.settings(schoolId),
    ]);
    const recent = await scoped.crmJob.findMany({
      where: { status: { in: ["sent", "cancelled"] } },
      orderBy: { updatedAt: "desc" },
      take: 50,
      include: { subscriber: { select: { email: true } } },
    });
    const wording = wordingOf(settings.emails);
    const row = (job: (typeof jobs)[number]) => ({
      id: job.id,
      email: emailLabels[job.template as EmailKey] ?? job.template,
      template: job.template,
      to: job.subscriber?.email ?? "",
      dueAt: iso(job.dueAt),
      status: job.status,
      waitingFor: job.waitingFor,
      attempts: job.attempts,
      lastError: job.lastError,
      sentAt: iso(job.sentAt),
      logged: job.logged,
    });
    return {
      releaseStage: settings.releaseStage,
      production: this.jobs.production,
      subscribers: subscribers.map((subscriber) => ({
        id: subscriber.id,
        contactId: subscriber.contactId,
        email: subscriber.email,
        firstName: subscriber.firstName,
        status: subscriber.status,
        source: subscriber.source,
        createdAt: iso(subscriber.createdAt),
        confirmedAt: iso(subscriber.confirmedAt),
        unsubscribedAt: iso(subscriber.unsubscribedAt),
        bouncedAt: iso(subscriber.bouncedAt),
        bounceNote: subscriber.bounceNote,
      })),
      queue: jobs.map(row),
      recent: recent.map(row),
      emails: emailKeys.map((key) => ({
        key,
        label: emailLabels[key],
        subject: wording[key].subject,
        approved: wording[key].approved,
        afterReveal: afterReveal.includes(key),
      })),
      bounceTracking: "not-configured",
      waiting,
    };
  }

  async markBounced(auth: AuthContext, id: string, note: string, meta: RequestMeta) {
    const schoolId = await this.writable(auth);
    rule(uuid.test(id), "Subscriber not found.");
    const subscriber = await this.prisma.forRequest(auth).crmSubscriber.findFirst({ where: { id } });
    if (!subscriber) throw new NotFoundException("Subscriber not found.");
    await this.jobs.markBounced(schoolId, id, note.trim() || "Marked by staff.", "staff");
    await this.audit.record({ action: "crm.subscriber.bounced", ...auditActor(auth, meta), detail: { subscriber: id } });
    return this.newsletter(auth);
  }

  async unsubscribe(auth: AuthContext, id: string, meta: RequestMeta) {
    const schoolId = await this.writable(auth);
    rule(uuid.test(id), "Subscriber not found.");
    const subscriber = await this.prisma.forRequest(auth).crmSubscriber.findFirst({ where: { id } });
    if (!subscriber) throw new NotFoundException("Subscriber not found.");
    await this.site.unsubscribeNow(schoolId, subscriber, "staff");
    await this.audit.record({ action: "crm.subscriber.unsubscribed", ...auditActor(auth, meta), detail: { subscriber: id } });
    return this.newsletter(auth);
  }

  /**
   * Staff decide about an email that failed or whose send was interrupted:
   * try again, record it as sent (they know it arrived) or drop it.
   */
  async jobAction(auth: AuthContext, id: string, action: "retry" | "sent" | "cancel", meta: RequestMeta) {
    await this.writable(auth);
    rule(uuid.test(id), "Email not found.");
    const scoped = this.prisma.forRequest(auth);
    const job = await scoped.crmJob.findFirst({ where: { id } });
    if (!job) throw new NotFoundException("Email not found.");
    const open = ["failed", "unknown"].includes(job.status);
    if (action === "cancel") rule(open || job.status === "queued", "This email can't be cancelled now.");
    else rule(open, "Only failed or unchecked emails can be changed.");
    const data =
      action === "retry"
        ? { status: "queued", attempts: 0, lastError: "", waitingFor: "", lockedUntil: null, dueAt: new Date() }
        : action === "sent"
          ? { status: "sent", sentAt: new Date(), lastError: "", lockedUntil: null }
          : { status: "cancelled", lastError: "Cancelled by staff.", lockedUntil: null };
    // Only if nothing changed it meanwhile.
    const changed = await scoped.crmJob.updateMany({ where: { id, status: job.status }, data });
    rule(changed.count, "This email changed meanwhile. Refresh and try again.");
    await this.audit.record({ action: "crm.email." + action, ...auditActor(auth, meta), detail: { job: id } });
    if (action === "retry") void this.jobs.kick();
    return this.newsletter(auth);
  }

  // ---------- Website settings ----------

  async settings(auth: AuthContext) {
    const schoolId = auth.schoolId!;
    const scoped = this.prisma.forRequest(auth);
    const [settings, keys, school] = await Promise.all([
      this.jobs.settings(schoolId),
      scoped.crmSiteKey.findMany({ orderBy: { createdAt: "desc" } }),
      this.prisma.db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true } }),
    ]);
    const wording = wordingOf(settings.emails);
    const brand = settings.brandName || school.name;
    const host = settings.websiteUrl ? new URL(settings.websiteUrl).host : "your-website";
    const soft = settings.releaseStage === "soft-launch";
    const problems: string[] = [];
    if (soft) {
      for (const [label, value] of [
        ["Brand name", brand],
        ["Sender name", settings.senderName],
        ["Sender email", settings.senderEmail],
        ["Reply-to", settings.replyTo],
        ["Website address", settings.websiteUrl],
      ] as const) {
        const word = revealingWord(value);
        if (word) problems.push(label + ' contains "' + word + '".');
      }
      if (!settings.senderEmail) problems.push("Set a sender email: the default sender names the LMS.");
    }
    return {
      websiteUrl: settings.websiteUrl,
      releaseStage: settings.releaseStage,
      releaseStages,
      intakeOpen: settings.intakeOpen,
      contactHours: settings.contactHours,
      brandName: settings.brandName,
      defaultBrand: school.name,
      senderName: settings.senderName,
      senderEmail: settings.senderEmail,
      replyTo: settings.replyTo,
      secrecyProblems: problems,
      emails: emailKeys.map((key) => {
        const preview = renderEmail(wording[key], {
          brand,
          firstName: "Asha",
          link: "https://" + host + "/newsletter/confirm?token=…",
          websiteHost: host,
          unsubscribeLink: key === "confirm" ? null : "https://" + host + "/newsletter/unsubscribe?token=…",
        });
        const word = soft && !afterReveal.includes(key) ? revealingWord(preview.subject + "\n" + preview.text) : null;
        return {
          key,
          label: emailLabels[key],
          subject: wording[key].subject,
          body: wording[key].body,
          approved: wording[key].approved,
          afterReveal: afterReveal.includes(key),
          preview: preview.text,
          problem: word ? 'Mentions "' + word + '" before the reveal.' : "",
        };
      }),
      keys: keys.map((key) => ({
        id: key.id,
        label: key.label,
        prefix: key.prefix,
        createdAt: iso(key.createdAt),
        lastUsedAt: iso(key.lastUsedAt),
        revokedAt: iso(key.revokedAt),
      })),
    };
  }

  async saveSettings(auth: AuthContext, input: SettingsInput, meta: RequestMeta) {
    const schoolId = await this.writable(auth);
    await this.jobs.settings(schoolId);
    const data: Record<string, unknown> = {};
    if (input.websiteUrl !== undefined) {
      const url = input.websiteUrl.trim().replace(/\/+$/, "");
      if (url) {
        let parsed: URL | null = null;
        try {
          parsed = new URL(url);
        } catch {
          parsed = null;
        }
        rule(
          parsed && (parsed.protocol === "https:" || (parsed.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(parsed.hostname))) &&
            !parsed.username && !parsed.search && !parsed.hash,
          "Enter the website's address, starting with https://",
        );
      }
      data.websiteUrl = url;
    }
    if (input.releaseStage !== undefined) {
      rule((releaseStages as readonly string[]).includes(input.releaseStage), "Choose a release stage.");
      data.releaseStage = input.releaseStage;
    }
    if (input.intakeOpen !== undefined) data.intakeOpen = input.intakeOpen;
    if (input.contactHours !== undefined) data.contactHours = text(input.contactHours, 120);
    if (input.brandName !== undefined) data.brandName = text(input.brandName, 60);
    if (input.senderName !== undefined) data.senderName = text(input.senderName, 60).replace(/["<>\\]/g, "");
    for (const field of ["senderEmail", "replyTo"] as const)
      if (input[field] !== undefined) {
        const value = input[field]!.trim();
        const clean = value ? cleanEmail(value) : "";
        rule(clean !== null, (field === "replyTo" ? "Reply-to" : "Sender email") + " must be an email address.");
        data[field] = clean;
      }
    await this.prisma.forRequest(auth).crmSettings.updateMany({ where: {}, data });
    await this.audit.record({
      action: "crm.settings.saved",
      ...auditActor(auth, meta),
      detail: { fields: Object.keys(data), releaseStage: data.releaseStage as string | undefined },
    });
    void this.jobs.kick();
    return this.settings(auth);
  }

  async saveEmail(
    auth: AuthContext,
    key: string,
    input: { subject: string; body: string; approved: boolean },
    meta: RequestMeta,
  ) {
    const schoolId = await this.writable(auth);
    rule((emailKeys as readonly string[]).includes(key), "Email not found.");
    const subject = text(input.subject, 150);
    const body = input.body.replace(/\r\n/g, "\n").trim().slice(0, 5000);
    rule(subject, "Enter a subject.");
    rule(body, "Enter the email's text.");
    if (key === "confirm") rule(body.includes("{link}"), "The confirmation email must contain {link}.");
    const settings = await this.jobs.settings(schoolId);
    const emails = { ...wordingOf(settings.emails), [key]: { subject, body, approved: input.approved } };
    await this.prisma.forRequest(auth).crmSettings.updateMany({ where: {}, data: { emails } });
    await this.audit.record({
      action: "crm.email.wording",
      ...auditActor(auth, meta),
      detail: { email: key, approved: input.approved },
    });
    void this.jobs.kick();
    return this.settings(auth);
  }

  /** A new website key. The key itself is shown this once only. */
  async createKey(auth: AuthContext, label: string, meta: RequestMeta) {
    const schoolId = await this.writable(auth);
    rule(auth.membershipId, "Sign in as school staff to create a key.");
    const name = text(label, 60) || "Website";
    const active = await this.prisma.forRequest(auth).crmSiteKey.count({ where: { revokedAt: null } });
    rule(active < 5, "Revoke an old key first (5 at most).");
    const made = newSiteKey();
    const row = await this.prisma.forRequest(auth).crmSiteKey.create({
      data: { schoolId, label: name, prefix: made.prefix, keyHash: made.hash, createdByMembershipId: auth.membershipId },
    });
    await this.audit.record({ action: "crm.key.created", ...auditActor(auth, meta), detail: { key: row.id, prefix: made.prefix } });
    return { id: row.id, label: name, prefix: made.prefix, key: made.key };
  }

  async revokeKey(auth: AuthContext, id: string, meta: RequestMeta) {
    await this.writable(auth);
    rule(uuid.test(id), "Key not found.");
    const changed = await this.prisma.forRequest(auth).crmSiteKey.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!changed.count) throw new NotFoundException("Key not found.");
    await this.audit.record({ action: "crm.key.revoked", ...auditActor(auth, meta), detail: { key: id } });
    return this.settings(auth);
  }
}
