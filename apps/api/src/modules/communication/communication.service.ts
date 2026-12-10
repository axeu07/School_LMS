import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
} from "@nestjs/common";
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
  adminId,
  bookSlot,
  cancelBooking,
  cancelEvent,
  declineEvent,
  deleteEvent,
  eventVisible,
  publishEvent,
  rescheduleBooking,
  saveEvent,
  syncReminders,
  toggleSlotBlocked,
  updateMeeting,
  type EventInput,
  type PtmBooking,
  type PtmSlot,
  type SchoolEvent,
} from "../attendance/lms/calendar-model";
import type {
  CommunicationSchool,
  CommunicationState,
} from "../attendance/lms/communication-model";
import { readNotifications } from "../attendance/lms/communication-model";
import { localDateTime } from "../attendance/lms/learning-model";
import {
  isParticipant,
  markConversationRead,
  sendMessage,
  setConversationStatus,
  startConversation,
  type Conversation,
  type ConversationStatus,
  type Message,
  type MessageTopic,
} from "../attendance/lms/messaging-model";
import type { AppNotification } from "../attendance/lms/notification-model";

export type CommunicationTable = keyof CommunicationSchool;
export type CommunicationChange = {
  table: CommunicationTable;
  record?: Record<string, unknown>;
  remove?: string;
};

const idPattern = /^[A-Za-z0-9][A-Za-z0-9~_.:-]{0,119}$/;
const day = (date: Date) => date.toISOString().slice(0, 10);
const asDate = (value: string) => new Date(value + "T00:00:00Z");
const iso = (date: Date | null | undefined) => date?.toISOString() ?? "";
const at = (value: string | null | undefined) =>
  value ? new Date(value) : null;
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * The LMS compares event and slot times with the machine's local clock. A
 * clock shifted so its local time is the school's (School.timeZone) runs
 * those rules; the timestamps they write are shifted back to the real time.
 */
function schoolNow(timeZone: string, now = new Date()) {
  const wall = (stamp: string) => {
    const [d, t] = stamp.split("T");
    const [y, m, dd] = d.split("-").map(Number);
    const [h, mi] = t.split(":").map(Number);
    return Date.UTC(y, m - 1, dd, h, mi);
  };
  const shift =
    wall(schoolClock(timeZone, now).stamp) - wall(localDateTime(now));
  const shifted = new Date(now.getTime() + shift);
  return { shifted, fake: shifted.toISOString(), real: now.toISOString() };
}

function unshift<T>(value: T, fake: string, real: string): T {
  if (fake === real) return value;
  return JSON.parse(
    JSON.stringify(value, (_key, item: unknown) =>
      item === fake ? real : item,
    ),
  ) as T;
}

/**
 * School calendar, PTM booking, teacher–parent messaging and in-app
 * notifications for a client school, following the LMS models (copied
 * unchanged into ../attendance/lms). Changes arrive as the records the web
 * app changed and are turned back into the LMS command each stands for,
 * run for the signed-in profile with the server's clock. Nothing is sent
 * outside the app: InAppNotification is where the Phase 5 delivery worker
 * picks notifications up.
 */
/**
 * The module a notification kind belongs to: it shows only while that
 * module is on. Kinds not listed (event, approval, ptm, reminder) follow the
 * calendar.
 */
const notificationModules: Partial<Record<string, string>> = {
  message: "messages",
  fee: "fees",
  diary: "daily-diary",
  health: "health",
  emergency: "emergency",
  pickup: "pickup",
  transport: "transport",
  alumni: "alumni",
};

@Injectable()
export class CommunicationService {
  private readonly logger = new Logger(CommunicationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly academics: AcademicsService,
  ) {}

  private async school(auth: AuthContext) {
    const school = await this.prisma.db.school.findUniqueOrThrow({
      where: { id: auth.schoolId! },
      select: { slug: true, isDemo: true, timeZone: true },
    });
    if (school.isDemo)
      throw new ConflictException(
        "Demo schools keep their records in the browser demo.",
      );
    return school;
  }

  /** An LMS rule failed: its message, as a 400. */
  private rules<T>(run: () => T): T {
    try {
      return run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof Error) throw new BadRequestException(error.message);
      throw error;
    }
  }

  private actor(auth: AuthContext, slug: string, child?: string) {
    return {
      role: auth.support ? "school-admin" : auth.role,
      school: slug,
      person: auth.membershipId ?? adminId(slug),
      ...(child ? { child } : {}),
    } as AssignmentActor;
  }

  /** Everything, unfiltered, in the LMS shape. */
  async load(scoped: SchoolDb, slug: string): Promise<CommunicationSchool> {
    const order = { orderBy: { createdAt: "asc" as const } };
    const admin = adminId(slug);
    const [events, slots, bookings, conversations, messages, notifications] =
      await Promise.all([
        scoped.calendarEvent.findMany(order),
        scoped.ptmSlot.findMany(order),
        scoped.ptmBooking.findMany(order),
        scoped.conversation.findMany(order),
        scoped.message.findMany({ orderBy: { created: "asc" } }),
        scoped.inAppNotification.findMany(order),
      ]);
    return {
      events: events.map((item) => ({
        id: item.id,
        schoolId: slug,
        year: item.academicYearId ?? "",
        title: item.title,
        description: item.description,
        category: item.category as SchoolEvent["category"],
        startDate: day(item.startDate),
        endDate: day(item.endDate),
        startTime: item.startTime,
        endTime: item.endTime,
        allDay: item.allDay,
        location: item.location,
        meetingUrl: item.meetingUrl,
        audience: item.audience as SchoolEvent["audience"],
        sections: item.sectionIds as string[],
        organizerId: item.organizerMembershipId ?? admin,
        organizerRole: item.organizerRole as SchoolEvent["organizerRole"],
        status: item.status as SchoolEvent["status"],
        createdAt: iso(item.created),
        updatedAt: iso(item.updated),
        publishedAt: iso(item.publishedAt),
        cancelledAt: iso(item.cancelledAt),
        cancelReason: item.cancelReason,
        ...(item.ptm ? { ptm: item.ptm as SchoolEvent["ptm"] } : {}),
      })),
      ptmSlots: slots.map((item) => ({
        id: item.id,
        eventId: item.eventId,
        teacherId: item.teacherMembershipId,
        date: day(item.date),
        start: item.start,
        end: item.end,
        blocked: item.blocked,
      })),
      ptmBookings: bookings.map((item) => ({
        id: item.id,
        eventId: item.eventId,
        slotId: item.slotId,
        teacherId: item.teacherMembershipId,
        parentId: item.parentMembershipId,
        studentId: item.studentMembershipId,
        status: item.status as PtmBooking["status"],
        createdAt: iso(item.created),
        updatedAt: iso(item.updated),
        notes: item.notes,
      })),
      conversations: conversations.map((item) => ({
        id: item.id,
        schoolId: slug,
        studentId: item.studentMembershipId,
        parentId: item.parentMembershipId,
        teacherId: item.teacherMembershipId,
        sectionId: item.sectionId,
        subjects: item.subjects as string[],
        topic: item.topic as MessageTopic,
        title: item.title,
        status: item.status as ConversationStatus,
        startedBy: item.startedBy as Conversation["startedBy"],
        createdAt: iso(item.created),
        updatedAt: iso(item.updated),
        lastMessageAt: iso(item.lastMessageAt),
        resolvedAt: iso(item.resolvedAt),
      })),
      messages: messages.map((item) => ({
        id: item.id,
        conversationId: item.conversationId,
        schoolId: slug,
        senderId: item.senderMembershipId,
        senderRole: item.senderRole as Message["senderRole"],
        messageBody: item.body,
        createdAt: iso(item.created),
        readAt: item.readAt?.toISOString() ?? null,
        editedAt: item.editedAt?.toISOString() ?? null,
        deletedAt: item.deletedAt?.toISOString() ?? null,
      })),
      notifications: notifications.map((item) => ({
        id: item.id,
        schoolId: slug,
        recipientId: item.recipientMembershipId ?? admin,
        recipientRole: item.recipientRole as AppNotification["recipientRole"],
        kind: item.kind as AppNotification["kind"],
        title: item.title,
        body: item.body,
        href: item.href,
        contextId: item.contextId,
        dedupeKey: item.dedupeKey,
        createdAt: iso(item.created),
        readAt: item.readAt?.toISOString() ?? null,
        count: item.count,
      })),
    };
  }

  /**
   * The School Admin's notifications go to a shared inbox ("<school>-admin");
   * for the signed-in admin they carry their own ID, as the LMS expects.
   */
  private adminInbox(
    comm: CommunicationSchool,
    slug: string,
    person: string,
    toPerson: boolean,
  ): CommunicationSchool {
    const inbox = adminId(slug);
    return {
      ...comm,
      notifications: comm.notifications.map((item) =>
        item.recipientRole !== "school-admin"
          ? item
          : { ...item, recipientId: toPerson ? person : inbox },
      ),
    };
  }

  // ---------- Reading ----------

  /**
   * What this profile may see (LMS rules): events visible to it (a parent:
   * to any linked child), their PTM slots, its own bookings (others' only
   * as taken slots), conversations it takes part in, and its own
   * notifications. The School Admin sees conversation metadata for the
   * statistics, never subject lines or message text. Private meeting notes
   * stay with the meeting's teacher.
   */
  async view(auth: AuthContext): Promise<CommunicationSchool> {
    const school = await this.school(auth);
    await this.syncReminders(auth, school.slug, school.timeZone).catch(
      (error: unknown) =>
        this.logger.warn("Reminders not synced: " + String(error)),
    );
    const scoped = this.prisma.forRequest(auth);
    const [records, all] = await Promise.all([
      this.academics.load(
        scoped,
      ) as Promise<unknown> as Promise<AcademicSchool>,
      this.load(scoped, school.slug),
    ]);
    const actor = this.actor(auth, school.slug);
    const comm = this.adminInbox(all, school.slug, actor.person, true);
    const calendar = auth.modules.has("calendar");
    const messages = auth.modules.has("messages");
    const filtered = this.filter(records, actor, comm);
    return {
      events: calendar ? filtered.events : [],
      ptmSlots: calendar ? filtered.ptmSlots : [],
      ptmBookings: calendar ? filtered.ptmBookings : [],
      conversations: messages ? filtered.conversations : [],
      messages: messages ? filtered.messages : [],
      // Each notification shows while the module it comes from is on.
      notifications: filtered.notifications.filter((item) => {
        const owner = notificationModules[item.kind];
        return owner ? auth.modules.has(owner) : calendar;
      }),
    };
  }

  private filter(
    records: AcademicSchool,
    actor: AssignmentActor,
    comm: CommunicationSchool,
  ): CommunicationSchool {
    const me = actor.person;
    const admin = actor.role === "school-admin";
    const children =
      actor.role === "parent"
        ? linkedStudents(records, me).map((item) => item.id)
        : [];
    const sees = (event: SchoolEvent) =>
      actor.role === "parent"
        ? children.some((child) =>
            eventVisible(records, { ...actor, child }, event),
          )
        : eventVisible(records, actor, event);
    const events = comm.events.filter(sees);
    const eventIds = new Set(events.map((item) => item.id));
    const bookings = comm.ptmBookings.flatMap((item) => {
      const notes =
        actor.role === "teacher" && item.teacherId === me ? item.notes : "";
      if (admin) return [{ ...item, notes: "" }];
      if (actor.role === "teacher")
        return item.teacherId === me ? [{ ...item, notes }] : [];
      if (actor.role === "parent" && eventIds.has(item.eventId))
        // Others' bookings only show that a slot is taken.
        return [
          item.parentId === me
            ? { ...item, notes: "" }
            : { ...item, parentId: "", studentId: "", notes: "" },
        ];
      return [];
    });
    const conversations = comm.conversations.filter((item) => {
      if (admin) return true;
      if (actor.role === "parent")
        return (
          item.parentId === me &&
          children.includes(item.studentId) &&
          isParticipant(records, { ...actor, child: item.studentId }, item)
        );
      if (actor.role === "teacher") return isParticipant(records, actor, item);
      return false;
    });
    const conversationIds = new Set(conversations.map((item) => item.id));
    return {
      events,
      ptmSlots: comm.ptmSlots.filter((item) => eventIds.has(item.eventId)),
      ptmBookings: bookings,
      conversations: admin
        ? conversations.map((item) => ({ ...item, title: "" }))
        : conversations,
      messages: comm.messages
        .filter((item) => conversationIds.has(item.conversationId))
        .map((item) => (admin ? { ...item, messageBody: "" } : item)),
      notifications: comm.notifications.filter(
        (item) => item.recipientId === me && item.recipientRole === actor.role,
      ),
    };
  }

  // ---------- Reminders ----------

  /**
   * Upcoming exam and PTM reminders (syncReminders), idempotent by their
   * dedupe keys. The LMS runs it when a workspace opens; here it runs when
   * the records load. A Phase 5 scheduler can call it on its own.
   */
  async syncReminders(auth: AuthContext, slug: string, timeZone: string) {
    const schoolId = auth.schoolId!;
    await this.prisma.forRequest(auth).$transaction(async (tx) => {
      const scoped = tx as unknown as SchoolDb;
      await scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${schoolId}, 0))`;
      const records = (await this.academics.load(
        scoped,
      )) as unknown as AcademicSchool;
      const before = await this.load(scoped, slug);
      const clock = schoolNow(timeZone);
      const next = syncReminders(
        { version: 1, schools: { [slug]: before } },
        records,
        slug,
        clock.shifted,
      ).schools[slug];
      if (next === before) return;
      await this.persist(
        scoped,
        schoolId,
        slug,
        before,
        unshift(next, clock.fake, clock.real),
      );
    });
  }

  // ---------- Changes ----------

  async apply(
    auth: AuthContext,
    changes: CommunicationChange[],
    meta: RequestMeta,
  ) {
    const school = await this.school(auth);
    if (!changes.length) throw new BadRequestException("Nothing to save.");
    const { slug } = school;
    const schoolId = auth.schoolId!;
    const module = (key: string) => {
      if (!auth.modules.has(key))
        throw new ForbiddenException(
          "This module isn't switched on for your school.",
        );
    };
    const can = (permission: string) => {
      if (!auth.permissions.has(permission))
        throw new ForbiddenException("You don't have access to this.");
    };
    const actions: string[] = [];
    await this.prisma.forRequest(auth).$transaction(
      async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        await scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${schoolId}, 0))`;
        const records = (await this.academics.load(
          scoped,
        )) as unknown as AcademicSchool;
        const base = this.actor(auth, slug);
        const loaded = await this.load(scoped, slug);
        const before = this.adminInbox(loaded, slug, base.person, true);
        const clock = schoolNow(school.timeZone);
        const now = clock.shifted;
        let state: CommunicationState = {
          version: 1,
          schools: { [slug]: before },
        };
        const current = () => state.schools[slug];
        const run = (command: () => CommunicationState) => {
          state = this.rules(command);
        };
        const text = (record: Record<string, unknown>, field: string) =>
          String(record[field] ?? "");
        const readConversations = new Set<string>();

        for (const change of changes) {
          const record = (change.record ?? {}) as Record<string, unknown>;
          const id = text(record, "id");
          if (
            change.remove === undefined &&
            !idPattern.test(id) &&
            change.table !== "messages"
          )
            throw new BadRequestException("Unknown record.");
          switch (change.table) {
            case "events": {
              module("calendar");
              if (base.role === "school-admin") can("calendar.manage");
              else if (base.role !== "teacher")
                throw new ForbiddenException("You don't have access to this.");
              if (change.remove !== undefined) {
                run(() => deleteEvent(state, base, String(change.remove)));
                actions.push("event.deleted");
                break;
              }
              const existing = current().events.find((item) => item.id === id);
              const wanted = text(record, "status");
              const input: EventInput = {
                id,
                title: text(record, "title"),
                description: text(record, "description"),
                category: text(record, "category") as EventInput["category"],
                year: text(record, "year"),
                startDate: text(record, "startDate"),
                endDate: text(record, "endDate"),
                startTime: text(record, "startTime"),
                endTime: text(record, "endTime"),
                allDay: record.allDay === true,
                location: text(record, "location"),
                meetingUrl: text(record, "meetingUrl"),
                audience: Array.isArray(record.audience)
                  ? (record.audience as EventInput["audience"])
                  : [],
                sections: Array.isArray(record.sections)
                  ? (record.sections as string[]).map(String)
                  : [],
                publish: wanted === "Published",
                ...(record.ptm && typeof record.ptm === "object"
                  ? { ptm: record.ptm as EventInput["ptm"] }
                  : {}),
              };
              const edited =
                !existing ||
                (Object.keys(input) as (keyof EventInput)[]).some(
                  (key) =>
                    key !== "publish" &&
                    key !== "id" &&
                    !same(
                      input[key],
                      (existing as Record<string, unknown>)[key],
                    ),
                );
              if (
                existing &&
                wanted === "Cancelled" &&
                existing.status !== "Cancelled"
              ) {
                run(() =>
                  cancelEvent(
                    state,
                    records,
                    base,
                    id,
                    text(record, "cancelReason"),
                    now,
                  ),
                );
                actions.push("event.cancelled");
              } else if (
                existing &&
                wanted === "Declined" &&
                existing.status !== "Declined"
              ) {
                run(() =>
                  declineEvent(
                    state,
                    base,
                    id,
                    text(record, "cancelReason"),
                    now,
                  ),
                );
                actions.push("event.declined");
              } else if (
                existing &&
                wanted === "Published" &&
                existing.status !== "Published" &&
                !edited
              ) {
                run(() => publishEvent(state, records, base, id, now));
                actions.push("event.published");
              } else if (
                edited ||
                (wanted === "Published" && existing?.status !== "Published")
              ) {
                run(() => saveEvent(state, records, base, input, now));
                actions.push("event.saved");
              }
              break;
            }
            case "ptmSlots": {
              module("calendar");
              const existing = current().ptmSlots.find(
                (item) => item.id === id,
              );
              if (existing && existing.blocked !== (record.blocked === true)) {
                run(() => toggleSlotBlocked(state, base, id));
                actions.push("slot.blocked");
              }
              break;
            }
            case "ptmBookings": {
              module("calendar");
              const existing = current().ptmBookings.find(
                (item) => item.id === id,
              );
              const child = existing?.studentId || text(record, "studentId");
              const actor = this.actor(
                auth,
                slug,
                base.role === "parent" ? child : undefined,
              );
              if (!existing) {
                run(() =>
                  bookSlot(
                    state,
                    records,
                    actor,
                    text(record, "slotId"),
                    now,
                    id,
                  ),
                );
                actions.push("ptm.booked");
                break;
              }
              if (
                text(record, "status") === "Cancelled" &&
                existing.status !== "Cancelled"
              ) {
                run(() => cancelBooking(state, records, actor, id, now));
                actions.push("ptm.cancelled");
              } else if (text(record, "slotId") !== existing.slotId) {
                run(() =>
                  rescheduleBooking(
                    state,
                    records,
                    actor,
                    id,
                    text(record, "slotId"),
                    now,
                  ),
                );
                actions.push("ptm.rescheduled");
              } else if (
                text(record, "notes") !== existing.notes ||
                (text(record, "status") === "Completed" &&
                  existing.status !== "Completed")
              ) {
                run(() =>
                  updateMeeting(
                    state,
                    actor,
                    id,
                    {
                      notes: text(record, "notes").slice(0, 2000),
                      complete: text(record, "status") === "Completed",
                    },
                    now,
                  ),
                );
                actions.push("ptm.updated");
              }
              break;
            }
            case "conversations": {
              module("messages");
              can("messages.send");
              const existing = current().conversations.find(
                (item) => item.id === id,
              );
              const actor = this.actor(
                auth,
                slug,
                base.role === "parent"
                  ? existing?.studentId || text(record, "studentId")
                  : undefined,
              );
              if (!existing) {
                const first = changes.find(
                  (item) =>
                    item.table === "messages" &&
                    (item.record as Record<string, unknown> | undefined)
                      ?.conversationId === id,
                )?.record as Record<string, unknown> | undefined;
                run(() =>
                  startConversation(
                    state,
                    records,
                    actor,
                    {
                      counterpartId:
                        base.role === "parent"
                          ? text(record, "teacherId")
                          : text(record, "parentId"),
                      studentId: text(record, "studentId"),
                      topic: text(record, "topic") as MessageTopic,
                      title: text(record, "title"),
                      body: String(first?.messageBody ?? ""),
                    },
                    now,
                    {
                      conversation: id,
                      message: String(first?.id ?? id + "-m"),
                    },
                  ),
                );
                actions.push("conversation.started");
              } else if (text(record, "status") !== existing.status) {
                run(() =>
                  setConversationStatus(
                    state,
                    records,
                    actor,
                    id,
                    text(record, "status") as ConversationStatus,
                    now,
                  ),
                );
                actions.push(
                  "conversation." + text(record, "status").toLowerCase(),
                );
              }
              break;
            }
            case "messages": {
              module("messages");
              can("messages.send");
              const conversation = text(record, "conversationId");
              const existing = current().messages.find(
                (item) => item.id === id,
              );
              const thread = current().conversations.find(
                (item) => item.id === conversation,
              );
              const actor = this.actor(
                auth,
                slug,
                base.role === "parent" ? thread?.studentId : undefined,
              );
              if (!existing) {
                if (!idPattern.test(id))
                  throw new BadRequestException("Unknown record.");
                run(() =>
                  sendMessage(
                    state,
                    records,
                    actor,
                    conversation,
                    text(record, "messageBody"),
                    now,
                    id,
                  ),
                );
                actions.push("message.sent");
              } else if (
                record.readAt &&
                !existing.readAt &&
                !readConversations.has(conversation)
              ) {
                readConversations.add(conversation);
                run(() =>
                  markConversationRead(
                    state,
                    records,
                    actor,
                    conversation,
                    now,
                  ),
                );
              }
              break;
            }
            case "notifications": {
              const existing = current().notifications.find(
                (item) => item.id === id,
              );
              if (existing && record.readAt && !existing.readAt)
                run(() => readNotifications(state, base, id, now));
              // Notifications are only ever created by the server's rules.
              break;
            }
            default:
              throw new BadRequestException("Unknown record type.");
          }
        }
        const after = this.adminInbox(
          unshift(current(), clock.fake, clock.real),
          slug,
          base.person,
          false,
        );
        await this.persist(
          scoped,
          schoolId,
          slug,
          this.adminInbox(before, slug, base.person, false),
          after,
        );
      },
      { timeout: 30_000 },
    );
    if (actions.length)
      await this.audit.record({
        action: "communication.changed",
        ...auditActor(auth, meta),
        detail: { actions: [...new Set(actions)] },
      });
    return this.view(auth);
  }

  /** Writes what the LMS commands changed. */
  private async persist(
    db: SchoolDb,
    schoolId: string,
    slug: string,
    before: CommunicationSchool,
    after: CommunicationSchool,
  ) {
    const admin = adminId(slug);
    const member = (id: string) => (id && id !== admin ? id : null);
    const key = (id: string) => ({ schoolId_id: { schoolId, id } });
    const changed = <T extends { id: string }>(table: CommunicationTable) =>
      (after[table] as unknown as T[]).filter((row) => {
        const old = (before[table] as unknown as T[]).find(
          (item) => item.id === row.id,
        );
        return !old || !same(old, row);
      });
    const gone = (table: CommunicationTable) =>
      (before[table] as unknown as { id: string }[])
        .filter(
          (row) =>
            !(after[table] as unknown as { id: string }[]).some(
              (item) => item.id === row.id,
            ),
        )
        .map((row) => row.id);

    const goneSlots = gone("ptmSlots");
    const goneEvents = gone("events");
    if (goneSlots.length)
      await db.ptmSlot.deleteMany({ where: { id: { in: goneSlots } } });
    if (goneEvents.length)
      await db.calendarEvent.deleteMany({ where: { id: { in: goneEvents } } });

    for (const row of changed<SchoolEvent>("events")) {
      const data = {
        academicYearId: row.year || null,
        title: row.title,
        description: row.description,
        category: row.category,
        startDate: asDate(row.startDate),
        endDate: asDate(row.endDate),
        startTime: row.startTime,
        endTime: row.endTime,
        allDay: row.allDay,
        location: row.location,
        meetingUrl: row.meetingUrl,
        audience: row.audience,
        sectionIds: row.sections,
        organizerMembershipId: member(row.organizerId),
        organizerRole: row.organizerRole,
        status: row.status,
        created: new Date(row.createdAt),
        updated: new Date(row.updatedAt),
        publishedAt: at(row.publishedAt),
        cancelledAt: at(row.cancelledAt),
        cancelReason: row.cancelReason,
        ptm: row.ptm ?? Prisma.DbNull,
      };
      await db.calendarEvent.upsert({
        where: key(row.id),
        update: data,
        create: { schoolId, id: row.id, ...data },
      });
    }
    for (const row of changed<PtmSlot>("ptmSlots")) {
      const data = {
        eventId: row.eventId,
        teacherMembershipId: row.teacherId,
        date: asDate(row.date),
        start: row.start,
        end: row.end,
        blocked: row.blocked,
      };
      await db.ptmSlot.upsert({
        where: key(row.id),
        update: data,
        create: { schoolId, id: row.id, ...data },
      });
    }
    for (const row of changed<PtmBooking>("ptmBookings")) {
      const data = {
        eventId: row.eventId,
        slotId: row.slotId,
        teacherMembershipId: row.teacherId,
        parentMembershipId: row.parentId,
        studentMembershipId: row.studentId,
        status: row.status,
        created: new Date(row.createdAt),
        updated: new Date(row.updatedAt),
        notes: row.notes,
      };
      await db.ptmBooking.upsert({
        where: key(row.id),
        update: data,
        create: { schoolId, id: row.id, ...data },
      });
    }
    for (const row of changed<Conversation>("conversations")) {
      const data = {
        studentMembershipId: row.studentId,
        parentMembershipId: row.parentId,
        teacherMembershipId: row.teacherId,
        sectionId: row.sectionId,
        subjects: row.subjects,
        topic: row.topic,
        title: row.title,
        status: row.status,
        startedBy: row.startedBy,
        created: new Date(row.createdAt),
        updated: new Date(row.updatedAt),
        lastMessageAt: new Date(row.lastMessageAt),
        resolvedAt: at(row.resolvedAt),
      };
      await db.conversation.upsert({
        where: key(row.id),
        update: data,
        create: { schoolId, id: row.id, ...data },
      });
    }
    for (const row of changed<Message>("messages")) {
      const data = {
        conversationId: row.conversationId,
        senderMembershipId: row.senderId,
        senderRole: row.senderRole,
        body: row.messageBody,
        created: new Date(row.createdAt),
        readAt: at(row.readAt),
        editedAt: at(row.editedAt),
        deletedAt: at(row.deletedAt),
      };
      await db.message.upsert({
        where: key(row.id),
        update: data,
        create: { schoolId, id: row.id, ...data },
      });
    }
    for (const row of changed<AppNotification>("notifications")) {
      const data = {
        recipientMembershipId:
          row.recipientRole === "school-admin" ? null : member(row.recipientId),
        recipientRole: row.recipientRole,
        kind: row.kind,
        title: row.title.slice(0, 200),
        body: row.body.slice(0, 1000),
        href: row.href.slice(0, 300),
        contextId: row.contextId.slice(0, 300),
        dedupeKey: row.dedupeKey.slice(0, 300),
        created: new Date(row.createdAt),
        readAt: at(row.readAt),
        count: row.count,
      };
      await db.inAppNotification.upsert({
        where: key(row.id),
        update: data,
        create: { schoolId, id: row.id, ...data },
      });
    }
  }
}
