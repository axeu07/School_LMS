import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { AccessPolicyService } from "../../common/access/access-policy.service";
import { AuditService } from "../../common/audit.service";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import { PrismaService } from "../../database/prisma.service";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import { AcademicsService } from "../academics/academics.service";
import type { AcademicSchool } from "../attendance/lms/academic";
import {
  careActor,
  careClock,
  careSchool,
  lockSchool,
  nameOf,
  refuseSupport,
  requireAny,
  rules,
  sendNotices,
  type CareNotice,
  type CareSchool,
} from "../health/care-common";
import { careCanSee, careChildren } from "../health/lms/health-model";
import {
  acknowledgeBroadcast,
  broadcastsFor,
  changeContact,
  closeBroadcast,
  defaultExpiryHours,
  emergencyExport,
  expiryChoices,
  saveContact,
  sendBroadcast,
  type Broadcast,
  type EmergencySchool,
} from "./lms/emergency-model";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ContactInput = {
  student: string;
  id?: string;
  name: string;
  relation: string;
  phone: string;
};
export type BroadcastInput = {
  title: string;
  message: string;
  category: string;
  audience: string;
};

const emergencyHref = (role: string) => "/demo/" + role + "/emergency";

/**
 * Emergency contacts and urgent broadcasts for a client school (4B.5),
 * following the care model copied unchanged into ./lms.
 *
 * - Broadcasts go out in the app only until Phase 5 adds SMS and WhatsApp;
 *   nothing claims another channel. The families they reach are fixed when
 *   sent; each family's acknowledgement is tracked against that list.
 * - An alert closes when the sender or the office closes it, or by itself
 *   at its expiry (the school's setting, 24 hours by default). Expiry is
 *   read from expiresAt, so no background job is needed.
 * - A teacher's alert also reaches the School Admin's inbox.
 * - Support sessions see alerts but no contact details, and change nothing.
 */
@Injectable()
export class EmergencyService {
  private readonly logger = new Logger("Emergency");

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly academics: AcademicsService,
    private readonly access: AccessPolicyService,
  ) {}

  private async expiryHours(scoped: SchoolDb) {
    const row = await scoped.emergencySettings.findFirst({
      select: { broadcastExpiryHours: true },
    });
    return row?.broadcastExpiryHours ?? defaultExpiryHours;
  }

  /** The school's contacts and alerts in the model's shape. */
  private async read(
    scoped: SchoolDb,
    doc: AcademicSchool,
  ): Promise<EmergencySchool> {
    const [contacts, broadcasts] = await Promise.all([
      scoped.emergencyContact.findMany({
        orderBy: [{ studentMembershipId: "asc" }, { priority: "asc" }],
      }),
      scoped.emergencyBroadcast.findMany({
        include: { recipients: true },
        orderBy: { sentAt: "desc" },
      }),
    ]);
    return {
      contacts: contacts.map((row) => ({
        id: row.id,
        student: row.studentMembershipId,
        name: row.name,
        relation: row.relation,
        phone: row.phone,
        priority: row.priority,
      })),
      broadcasts: broadcasts.map((row): Broadcast => ({
        id: row.id,
        title: row.title,
        message: row.message,
        category: row.category as Broadcast["category"],
        audience: row.audience,
        channels: row.channels as string[],
        sentAt: row.sentAt.toISOString(),
        by:
          row.senderRole === "teacher"
            ? nameOf(doc, row.senderMembershipId)
            : "School office",
        byId: row.senderMembershipId ?? "",
        acks: row.recipients
          .filter((item) => item.acknowledgedAt)
          .map((item) => item.guardianMembershipId),
        active: !row.closedAt,
        recipients: row.recipients.map((item) => item.guardianMembershipId),
        expiresAt: row.expiresAt.toISOString(),
      })),
    };
  }

  private async context(auth: AuthContext) {
    const school = await careSchool(this.prisma, auth);
    const scoped = this.prisma.forRequest(auth);
    const doc = (await this.academics.load(scoped)) as AcademicSchool;
    return { school, scoped, doc, actor: careActor(auth, school.slug) };
  }

  // ---------- Reading ----------

  /**
   * What this profile may see: its children's contacts (the office every
   * child's) and its alerts. A parent sees only their own place in an
   * alert's recipient list, never other families'.
   */
  async view(auth: AuthContext) {
    requireAny(
      auth,
      "emergency.read",
      "emergency.broadcast",
      "emergency.contacts",
    );
    const { scoped, doc, actor } = await this.context(auth);
    const all = await this.read(scoped, doc);
    const expiryHours = await this.expiryHours(scoped);
    if (auth.support)
      return {
        contacts: [],
        broadcasts: all.broadcasts,
        expiryHours,
        restricted: true,
      };
    const scope = await this.access.students(auth);
    const children = careChildren(doc, actor).filter(
      (id) => scope.all || scope.ids.has(id),
    );
    const ids = new Set(children);
    const alerts = broadcastsFor(all, doc, actor);
    return {
      contacts: all.contacts.filter((item) => ids.has(item.student)),
      broadcasts:
        actor.role === "parent"
          ? alerts.map((item) => ({
              ...item,
              recipients: [actor.person],
              acks: item.acks.filter((id) => id === actor.person),
            }))
          : alerts,
      expiryHours,
      restricted: false,
    };
  }

  /** The child's emergency section of a privacy export (office or the child's parent). */
  async exportFor(auth: AuthContext, student: string, meta: RequestMeta) {
    refuseSupport(auth);
    if (!uuid.test(student)) throw new NotFoundException();
    const { scoped, doc, actor } = await this.context(auth);
    const office =
      actor.role === "school-admin" && auth.permissions.has("consent.manage");
    const family =
      actor.role === "parent" &&
      auth.permissions.has("emergency.read") &&
      careCanSee(doc, actor, student);
    if (!office && !family) throw new NotFoundException();
    const data = emergencyExport(await this.read(scoped, doc), doc, student);
    await this.audit.record({
      ...auditActor(auth, meta),
      action: "emergency.exported",
      detail: { student },
    });
    return data;
  }

  // ---------- Commands ----------

  private transaction<T>(
    auth: AuthContext,
    school: CareSchool,
    run: (scoped: SchoolDb, doc: AcademicSchool) => Promise<T>,
  ) {
    return this.prisma.forRequest(auth).$transaction(
      async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        await lockSchool(scoped, school.id);
        const doc = (await this.academics.load(scoped)) as AcademicSchool;
        return run(scoped, doc);
      },
      { timeout: 20_000 },
    );
  }

  /** Writes one child's contacts in their new order: only what changed. */
  private async persistContacts(
    scoped: SchoolDb,
    schoolId: string,
    student: string,
    before: EmergencySchool,
    after: EmergencySchool,
  ) {
    const old = new Map(
      before.contacts
        .filter((item) => item.student === student)
        .map((item) => [item.id, item]),
    );
    const next = after.contacts.filter((item) => item.student === student);
    const keep = new Set(next.map((item) => item.id));
    const removed = [...old.keys()].filter((id) => !keep.has(id));
    if (removed.length)
      await scoped.emergencyContact.deleteMany({
        where: { id: { in: removed } },
      });
    for (const row of next) {
      const prior = old.get(row.id);
      const data = {
        name: row.name,
        relation: row.relation,
        phone: row.phone,
        priority: row.priority,
      };
      if (!prior)
        await scoped.emergencyContact.create({
          data: { schoolId, id: row.id, studentMembershipId: student, ...data },
        });
      else if (JSON.stringify(prior) !== JSON.stringify(row))
        await scoped.emergencyContact.update({ where: { id: row.id }, data });
    }
  }

  async saveContact(auth: AuthContext, input: ContactInput, meta: RequestMeta) {
    refuseSupport(auth);
    requireAny(auth, "emergency.contacts");
    if (!uuid.test(input.student) || (input.id && !uuid.test(input.id)))
      throw new NotFoundException();
    await this.access.assertStudent(auth, input.student);
    const school = await careSchool(this.prisma, auth);
    const actor = careActor(auth, school.slug);
    const id = input.id ?? randomUUID();
    await this.transaction(auth, school, async (scoped, doc) => {
      const before = await this.read(scoped, doc);
      const after = rules(() =>
        saveContact(before, doc, actor, { ...input }, id),
      );
      await this.persistContacts(
        scoped,
        school.id,
        input.student,
        before,
        after,
      );
    });
    await this.audit.record({
      ...auditActor(auth, meta),
      action: input.id ? "emergency.contact.edited" : "emergency.contact.added",
      detail: { student: input.student, contact: id },
    });
    return this.view(auth);
  }

  async changeContact(
    auth: AuthContext,
    id: string,
    change: "remove" | "up",
    meta: RequestMeta,
  ) {
    refuseSupport(auth);
    requireAny(auth, "emergency.contacts");
    if (!uuid.test(id)) throw new NotFoundException();
    const school = await careSchool(this.prisma, auth);
    const actor = careActor(auth, school.slug);
    const student = await this.transaction(
      auth,
      school,
      async (scoped, doc) => {
        const before = await this.read(scoped, doc);
        const row = before.contacts.find((item) => item.id === id);
        const after = rules(() =>
          changeContact(before, doc, actor, id, change),
        );
        await this.access.assertStudent(auth, row!.student);
        await this.persistContacts(
          scoped,
          school.id,
          row!.student,
          before,
          after,
        );
        return row!.student;
      },
    );
    await this.audit.record({
      ...auditActor(auth, meta),
      action:
        change === "remove"
          ? "emergency.contact.removed"
          : "emergency.contact.reordered",
      detail: { student, contact: id },
    });
    return this.view(auth);
  }

  async send(auth: AuthContext, input: BroadcastInput, meta: RequestMeta) {
    refuseSupport(auth);
    requireAny(auth, "emergency.broadcast");
    const school = await careSchool(this.prisma, auth);
    const clock = careClock(school);
    const actor = careActor(auth, school.slug);
    if (input.audience !== "all") {
      if (!uuid.test(input.audience)) throw new NotFoundException();
      await this.access.assertSection(auth, input.audience);
    }
    const id = randomUUID();
    const sent = await this.transaction(auth, school, async (scoped, doc) => {
      const hours = await this.expiryHours(scoped);
      const after = rules(() =>
        sendBroadcast(
          { contacts: [], broadcasts: [] } as EmergencySchool,
          doc,
          actor,
          {
            title: input.title,
            message: input.message,
            category: input.category as Broadcast["category"],
            audience: input.audience,
            // In-app only until Phase 5: no other channel is claimed.
            channels: [],
          },
          clock.iso,
          id,
          hours,
        ),
      );
      const row = after.broadcasts[0];
      await scoped.emergencyBroadcast.create({
        data: {
          schoolId: school.id,
          id,
          title: row.title,
          message: row.message,
          category: row.category,
          audience: row.audience,
          channels: row.channels,
          senderMembershipId: auth.membershipId,
          senderRole: actor.role,
          sentAt: new Date(row.sentAt),
          expiresAt: new Date(row.expiresAt!),
        },
      });
      if (row.recipients!.length)
        await scoped.emergencyBroadcastRecipient.createMany({
          data: row.recipients!.map((guardian) => ({
            schoolId: school.id,
            broadcastId: id,
            guardianMembershipId: guardian,
          })),
        });
      return { row, doc };
    });
    const { row, doc } = sent;
    const notices: CareNotice[] = row.recipients!.map((guardian) => ({
      id: "emergency:" + id + ":" + guardian,
      recipientMembershipId: guardian,
      recipientRole: "parent",
      kind: "emergency",
      title: "Urgent: " + row.title,
      body: row.message,
      href: emergencyHref("parent"),
      contextId: id,
      dedupeKey: "emergency:" + id,
    }));
    // A teacher's alert also reaches the School Admin.
    if (actor.role === "teacher")
      notices.push({
        id: "emergency-teacher:" + id,
        recipientMembershipId: null,
        recipientRole: "school-admin",
        kind: "emergency",
        title: "Teacher alert sent",
        body:
          nameOf(doc, auth.membershipId) +
          " sent an urgent alert to " +
          row.recipients!.length +
          " families: " +
          row.title,
        href: emergencyHref("school-admin"),
        contextId: id,
        dedupeKey: "emergency-teacher:" + id,
      });
    await sendNotices(
      this.prisma.forSchool(school.id),
      school.id,
      notices,
      this.logger,
    );
    await this.audit.record({
      ...auditActor(auth, meta),
      action: "emergency.broadcast.sent",
      detail: {
        broadcast: id,
        audience: row.audience,
        recipients: row.recipients!.length,
      },
    });
    return this.view(auth);
  }

  async acknowledge(auth: AuthContext, id: string, meta: RequestMeta) {
    refuseSupport(auth);
    requireAny(auth, "emergency.read");
    if (!uuid.test(id)) throw new NotFoundException();
    const school = await careSchool(this.prisma, auth);
    const actor = careActor(auth, school.slug);
    const changed = await this.transaction(
      auth,
      school,
      async (scoped, doc) => {
        const before = await this.read(scoped, doc);
        const after = rules(() => acknowledgeBroadcast(before, doc, actor, id));
        if (after === before) return false;
        await scoped.emergencyBroadcastRecipient.update({
          where: {
            schoolId_broadcastId_guardianMembershipId: {
              schoolId: school.id,
              broadcastId: id,
              guardianMembershipId: actor.person,
            },
          },
          data: { acknowledgedAt: new Date() },
        });
        return true;
      },
    );
    if (changed)
      await this.audit.record({
        ...auditActor(auth, meta),
        action: "emergency.broadcast.acknowledged",
        detail: { broadcast: id },
      });
    return this.view(auth);
  }

  async close(auth: AuthContext, id: string, meta: RequestMeta) {
    refuseSupport(auth);
    requireAny(auth, "emergency.broadcast");
    if (!uuid.test(id)) throw new NotFoundException();
    const school = await careSchool(this.prisma, auth);
    const actor = careActor(auth, school.slug);
    await this.transaction(auth, school, async (scoped, doc) => {
      const before = await this.read(scoped, doc);
      const visible = broadcastsFor(before, doc, actor).some(
        (item) => item.id === id,
      );
      if (!visible) throw new NotFoundException();
      rules(() => closeBroadcast(before, doc, actor, id));
      await scoped.emergencyBroadcast.updateMany({
        where: { id, closedAt: null },
        data: { closedAt: new Date(), closedByMembershipId: auth.membershipId },
      });
    });
    await this.audit.record({
      ...auditActor(auth, meta),
      action: "emergency.broadcast.closed",
      detail: { broadcast: id },
    });
    return this.view(auth);
  }

  /** The School Admin chooses how long alerts stay active. */
  async settings(auth: AuthContext, hours: number, meta: RequestMeta) {
    refuseSupport(auth);
    requireAny(auth, "emergency.broadcast");
    if (auth.role !== "school-admin")
      throw new ForbiddenException(
        "Only the School Admin can change how long alerts stay active.",
      );
    if (!(expiryChoices as readonly number[]).includes(hours))
      throw new BadRequestException("Choose how long the alert stays active.");
    const school = await careSchool(this.prisma, auth);
    await this.prisma.forRequest(auth).emergencySettings.upsert({
      where: { schoolId: school.id },
      create: { schoolId: school.id, broadcastExpiryHours: hours },
      update: { broadcastExpiryHours: hours },
    });
    await this.audit.record({
      ...auditActor(auth, meta),
      action: "emergency.settings.changed",
      detail: { broadcastExpiryHours: hours },
    });
    return this.view(auth);
  }
}
