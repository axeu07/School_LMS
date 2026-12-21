import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { AuditService } from "../../common/audit.service";
import { changeTime } from "../../common/offline/made-at";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import { PrismaService } from "../../database/prisma.service";
import { Prisma } from "../../generated/prisma/client";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import { AcademicsService } from "../academics/academics.service";
import { saveAttendance } from "./lms/attendance-model";
import {
  linkedStudents,
  type AcademicSchool,
  type AssignmentActor,
  type AttendanceStatus,
} from "./lms/academic";
import {
  cancelLeave,
  createLeaveRequest,
  decideLeave,
  editLeaveDraft,
  markNotificationsRead,
  planSubstitute,
  submitLeaveDraft,
  syncAbsenceAlerts,
  teacherSections,
  type LeaveInput,
  type LeaveNotification,
  type LeaveRequest,
  type LeaveSchool,
  type LeaveState,
} from "./lms/leave-model";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day = (date: Date | null) => date?.toISOString().slice(0, 10);
const asDate = (value: string) => new Date(value + "T00:00:00Z");

/** The school's calendar date and "YYYY-MM-DDTHH:mm" time (School.timeZone). */
export function schoolClock(timeZone: string, now = changeTime()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  const date = parts.year + "-" + parts.month + "-" + parts.day;
  return { date, stamp: date + "T" + parts.hour + ":" + parts.minute };
}

export type LeaveChange = {
  table: "requests" | "notifications";
  record: Record<string, unknown>;
};

type RequestRow = Prisma.LeaveRequestGetPayload<object>;
type NoticeRow = Prisma.LeaveNotificationGetPayload<object>;

/**
 * Attendance and leave for a client school, following the LMS models
 * (copied unchanged into ./lms). Attendance is saved as marks per student;
 * leave changes arrive as the records the web app changed and are turned
 * back into the LMS command each stands for (create, edit, submit, decide,
 * cancel, plan cover, mark read), run here with the signed-in profile and
 * the school's clock. Demo schools keep their records in the browser.
 */
@Injectable()
export class LeaveService {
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

  private actor(auth: AuthContext, slug: string): AssignmentActor {
    return {
      role: auth.support ? "school-admin" : auth.role,
      school: slug,
      person: auth.membershipId ?? slug + "-admin",
    } as AssignmentActor;
  }

  private lock(scoped: SchoolDb, schoolId: string) {
    return scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${schoolId}, 0))`;
  }

  // ---------- Records in the LMS shape ----------

  private toRequest(row: RequestRow, slug: string): LeaveRequest {
    return {
      id: row.id,
      school: slug,
      kind: row.kind as LeaveRequest["kind"],
      subject: row.subjectMembershipId,
      ...(row.sectionId ? { section: row.sectionId } : {}),
      submittedBy: row.submittedByMembershipId,
      submittedRole: row.submittedRole as LeaveRequest["submittedRole"],
      reviewer: row.reviewerMembershipId ?? slug + "-admin",
      type: row.leaveType as LeaveRequest["type"],
      start: day(row.startsOn)!,
      end: day(row.endsOn)!,
      duration: row.duration as LeaveRequest["duration"],
      reason: row.reason,
      contact: row.contact,
      ...(row.attachment
        ? { attachment: row.attachment as LeaveRequest["attachment"] }
        : {}),
      substitute: row.substituteMembershipId ?? "",
      plan: row.plan as Record<string, string>,
      status: row.status as LeaveRequest["status"],
      remarks: row.remarks,
      created: row.createdStamp,
      updated: row.updatedStamp,
      history: row.history as LeaveRequest["history"],
    };
  }

  private toNotice(row: NoticeRow, slug: string): LeaveNotification {
    return {
      id: row.id,
      school: slug,
      recipient: row.recipientMembershipId ?? slug + "-admin",
      recipientRole: row.recipientRole as LeaveNotification["recipientRole"],
      kind: row.kind as LeaveNotification["kind"],
      title: row.title,
      message: row.message,
      created: row.createdStamp,
      read: row.read,
      ...(row.studentMembershipId ? { student: row.studentMembershipId } : {}),
      ...(row.requestId ? { request: row.requestId } : {}),
      ...(row.key ? { key: row.key } : {}),
      ...(row.sectionId ? { section: row.sectionId } : {}),
      ...(row.date ? { date: day(row.date) } : {}),
      ...(row.state
        ? { state: row.state as LeaveNotification["state"] }
        : {}),
    };
  }

  async read(scoped: SchoolDb, slug: string): Promise<LeaveSchool> {
    const [requests, notices] = await Promise.all([
      scoped.leaveRequest.findMany({ orderBy: { createdAt: "desc" } }),
      scoped.leaveNotification.findMany({ orderBy: { createdAt: "desc" } }),
    ]);
    return {
      requests: requests.map((row) => this.toRequest(row, slug)),
      notifications: notices.map((row) => this.toNotice(row, slug)),
    };
  }

  /** Writes the requests and notices that changed (explicit create/update). */
  private async persist(
    scoped: SchoolDb,
    schoolId: string,
    before: LeaveSchool,
    after: LeaveSchool,
  ) {
    const member = (id: string) => (id && !id.endsWith("-admin") ? id : null);
    for (const request of after.requests) {
      const old = before.requests.find((item) => item.id === request.id);
      if (old && JSON.stringify(old) === JSON.stringify(request)) continue;
      const data = {
        kind: request.kind,
        subjectMembershipId: request.subject,
        sectionId: request.section ?? null,
        submittedByMembershipId: request.submittedBy,
        submittedRole: request.submittedRole,
        reviewerMembershipId: member(request.reviewer),
        leaveType: request.type,
        startsOn: asDate(request.start),
        endsOn: asDate(request.end),
        duration: request.duration,
        reason: request.reason,
        contact: request.contact,
        attachment: request.attachment ?? Prisma.DbNull,
        substituteMembershipId: member(request.substitute),
        plan: request.plan,
        status: request.status,
        remarks: request.remarks,
        createdStamp: request.created,
        updatedStamp: request.updated,
        history: request.history as Prisma.InputJsonArray,
      };
      if (old)
        await scoped.leaveRequest.update({ where: { id: request.id }, data });
      else
        await scoped.leaveRequest.create({
          data: { id: request.id, schoolId, ...data },
        });
    }
    for (const notice of after.notifications) {
      const old = before.notifications.find((item) => item.id === notice.id);
      if (old && JSON.stringify(old) === JSON.stringify(notice)) continue;
      const data = {
        recipientMembershipId: member(notice.recipient),
        recipientRole: notice.recipientRole,
        kind: notice.kind,
        title: notice.title,
        message: notice.message,
        createdStamp: notice.created,
        read: notice.read,
        studentMembershipId: notice.student ?? null,
        requestId: notice.request ?? null,
        key: notice.key ?? null,
        sectionId: notice.section ?? null,
        date: notice.date ? asDate(notice.date) : null,
        state: notice.state ?? null,
      };
      if (old)
        await scoped.leaveNotification.update({
          where: { schoolId_id: { schoolId, id: notice.id } },
          data,
        });
      else
        await scoped.leaveNotification.create({
          data: { schoolId, id: notice.id, ...data },
        });
    }
  }

  // ---------- Reading ----------

  /**
   * What this profile may see: the School Admin every submitted request
   * and the admin notices; a teacher their own leave, student leave in the
   * classes they coordinate or teach, and cover they were given; a student
   * their own; a parent their linked children's. Drafts stay with whoever
   * wrote them.
   */
  private visible(
    auth: AuthContext,
    doc: AcademicSchool,
    leave: LeaveSchool,
  ): LeaveSchool {
    const me = auth.membershipId ?? "";
    const ownDraft = (item: LeaveRequest) =>
      item.status !== "Draft" || item.submittedBy === me;
    if (auth.role === "school-admin" || auth.support)
      return {
        requests: leave.requests.filter((item) => item.status !== "Draft"),
        notifications: leave.notifications.filter(
          (item) => item.recipientRole === "school-admin",
        ),
      };
    if (auth.role === "teacher") {
      const sections = teacherSections(doc, me);
      return {
        requests: leave.requests
          .filter((item) =>
            item.kind === "teacher"
              ? item.subject === me ||
                (item.status !== "Draft" &&
                  Object.values(item.plan).includes(me))
              : item.status !== "Draft" &&
                !!item.section &&
                sections.has(item.section),
          )
          .map((item) => (reviews(item, me) ? item : withoutPrivateText(item))),
        notifications: leave.notifications.filter(
          (item) => item.recipientRole === "teacher" && item.recipient === me,
        ),
      };
    }
    if (auth.role === "student")
      return {
        requests: leave.requests.filter(
          (item) =>
            item.kind === "student" && item.subject === me && ownDraft(item),
        ),
        notifications: leave.notifications.filter(
          (item) => item.recipientRole === "student" && item.recipient === me,
        ),
      };
    if (auth.role === "parent") {
      const children = new Set(linkedStudents(doc, me).map((item) => item.id));
      return {
        requests: leave.requests.filter(
          (item) =>
            item.kind === "student" &&
            children.has(item.subject) &&
            ownDraft(item),
        ),
        notifications: leave.notifications.filter(
          (item) =>
            item.recipientRole === "parent" &&
            item.recipient === me &&
            (!item.student || children.has(item.student)),
        ),
      };
    }
    return { requests: [], notifications: [] };
  }

  async view(auth: AuthContext) {
    const school = await this.school(auth);
    const scoped = this.prisma.forRequest(auth);
    const [doc, leave] = await Promise.all([
      this.academics.load(scoped),
      this.read(scoped, school.slug),
    ]);
    return this.visible(auth, doc as AcademicSchool, leave);
  }

  // ---------- Leave commands ----------

  async apply(auth: AuthContext, changes: LeaveChange[], meta: RequestMeta) {
    const school = await this.school(auth);
    if (!changes.length) throw new BadRequestException("Nothing to save.");
    const { stamp: now } = schoolClock(school.timeZone);
    const schoolId = auth.schoolId!;
    const actor = this.actor(auth, school.slug);
    const can = (permission: string) => {
      if (!auth.permissions.has(permission))
        throw new ForbiddenException("You don't have access to this.");
    };
    const actions: string[] = [];
    await this.prisma.forRequest(auth).$transaction(
      async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        await this.lock(scoped, schoolId);
        const doc = (await this.academics.load(scoped)) as AcademicSchool;
        const before = await this.read(scoped, school.slug);
        let state: LeaveState = {
          version: 1,
          schools: { [school.slug]: before },
        };
        const current = (id: string) =>
          state.schools[school.slug].requests.find((item) => item.id === id);
        const reads: string[] = [];
        for (const change of changes) {
          const record = (change.record ?? {}) as Record<string, unknown>;
          const id = String(record.id ?? "");
          if (change.table === "notifications") {
            if (record.read === true) reads.push(id);
            continue;
          }
          if (change.table !== "requests")
            throw new BadRequestException("Unknown record type.");
          const wanted = String(record.status ?? "");
          const history = Array.isArray(record.history)
            ? (record.history as { note?: unknown }[])
            : [];
          const note = String(history.at(-1)?.note ?? "").slice(0, 500);
          const existing = current(id);
          if (!existing) {
            can("leave.request");
            state = this.rules(() =>
              createLeaveRequest(state, doc, actor, input(record), {
                id: uuid.test(id) ? id : randomUUID(),
                now,
                draft: wanted === "Draft",
              }),
            );
            actions.push(wanted === "Draft" ? "draft" : "submitted");
          } else if (wanted === "Cancelled") {
            can("leave.request");
            state = this.rules(() =>
              cancelLeave(state, doc, actor, id, note, now),
            );
            actions.push("cancelled");
          } else if (existing.status === "Draft") {
            can("leave.request");
            if (changedInput(existing, record))
              state = this.rules(() =>
                editLeaveDraft(state, doc, actor, id, input(record), now),
              );
            if (wanted !== "Draft")
              state = this.rules(() =>
                submitLeaveDraft(state, doc, actor, id, now),
              );
            actions.push(wanted === "Draft" ? "draft" : "submitted");
          } else if (wanted !== existing.status) {
            can("leave.approve");
            const decision =
              wanted === "Approved"
                ? "approve"
                : wanted === "Rejected"
                  ? "reject"
                  : wanted === "Pending Admin"
                    ? "forward"
                    : undefined;
            if (!decision)
              throw new BadRequestException("This change isn't allowed.");
            state = this.rules(() =>
              decideLeave(state, doc, actor, id, decision, note, now),
            );
            actions.push(decision);
          } else {
            const plan =
              record.plan && typeof record.plan === "object"
                ? (record.plan as Record<string, unknown>)
                : {};
            const keys = new Set([
              ...Object.keys(existing.plan),
              ...Object.keys(plan),
            ]);
            for (const key of keys) {
              const next = String(plan[key] ?? "");
              if (next === (existing.plan[key] ?? "")) continue;
              can("leave.approve");
              state = this.rules(() =>
                planSubstitute(state, doc, actor, id, key, next, now),
              );
              actions.push("cover");
            }
          }
        }
        if (reads.length)
          state = markNotificationsRead(state, doc, actor, reads);
        await this.persist(
          scoped,
          schoolId,
          before,
          state.schools[school.slug],
        );
      },
      { timeout: 30_000 },
    );
    if (actions.length)
      await this.audit.record({
        action: "leave.changed",
        ...auditActor(auth, meta),
        detail: { actions: [...new Set(actions)] },
      });
    return this.view(auth);
  }

  // ---------- Attendance ----------

  /**
   * A teacher saves a section's attendance for a date (saveAttendance):
   * one mark per student and date, never duplicated. Parents' absence
   * alerts follow the saved marks when Leave management is on.
   */
  async saveAttendance(
    auth: AuthContext,
    section: string,
    date: string,
    marks: Record<string, AttendanceStatus>,
    meta: RequestMeta,
  ) {
    const school = await this.school(auth);
    const clock = schoolClock(school.timeZone);
    const schoolId = auth.schoolId!;
    const actor = this.actor(auth, school.slug);
    await this.prisma.forRequest(auth).$transaction(
      async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        await this.lock(scoped, schoolId);
        const doc = (await this.academics.load(scoped)) as AcademicSchool;
        const next = this.rules(() =>
          saveAttendance(
            { version: 1, schools: { [school.slug]: doc } },
            actor,
            section,
            date,
            marks,
            clock.date,
          ),
        ).schools[school.slug];
        const record = next.attendance.find(
          (item) => item.section === section && item.date === date,
        )!;
        const saved = await scoped.attendanceMark.findMany({
          where: { sectionId: section, date: asDate(date) },
          select: { id: true, studentMembershipId: true, status: true },
        });
        for (const [student, status] of Object.entries(record.marks)) {
          const old = saved.find((item) => item.studentMembershipId === student);
          if (old?.status === status) continue;
          if (old)
            await scoped.attendanceMark.update({
              where: { id: old.id },
              data: { status, markedByMembershipId: auth.membershipId! },
            });
          else
            await scoped.attendanceMark.create({
              data: {
                schoolId,
                sectionId: section,
                date: asDate(date),
                studentMembershipId: student,
                status,
                markedByMembershipId: auth.membershipId!,
              },
            });
        }
        if (auth.modules.has("leave")) {
          const before = await this.read(scoped, school.slug);
          const after = syncAbsenceAlerts(
            { version: 1, schools: { [school.slug]: before } },
            next,
            school.slug,
            clock.stamp,
            { section, date },
          ).schools[school.slug];
          await this.persist(scoped, schoolId, before, after);
        }
      },
      { timeout: 30_000 },
    );
    await this.audit.record({
      action: "attendance.saved",
      ...auditActor(auth, meta),
      detail: { section, date, students: Object.keys(marks).length },
    });
    return this.academics.view(auth);
  }
}

/**
 * Whether a teacher reviews this request (the LMS teacherInbox): their own
 * leave, or student leave they are or were the reviewer of or acted on.
 */
function reviews(item: LeaveRequest, me: string) {
  return (
    item.subject === me ||
    (item.kind === "student" &&
      (item.reviewer === me ||
        item.history.some((event) => event.actor === me)))
  );
}

/** Shown in place of a reason to teachers who don't review the request. */
export const PRIVATE_REASON = "Visible to the reviewer only.";

/**
 * A request as other teachers of the class see it: the dates, type and
 * status they need for attendance and cover, without the reason, contact
 * note, attachment or reviewer notes.
 */
function withoutPrivateText(item: LeaveRequest): LeaveRequest {
  return {
    ...item,
    attachment: undefined,
    reason: PRIVATE_REASON,
    contact: "",
    remarks: "",
    history: item.history.map((event) => ({ ...event, note: undefined })),
  };
}

const inputFields = [
  "subject",
  "type",
  "start",
  "end",
  "duration",
  "reason",
  "contact",
  "substitute",
] as const;

function input(record: Record<string, unknown>): LeaveInput {
  const value: Record<string, unknown> = {};
  for (const field of inputFields) value[field] = String(record[field] ?? "");
  const attachment = record.attachment as LeaveInput["attachment"] | undefined;
  return {
    ...(value as unknown as LeaveInput),
    ...(attachment && typeof attachment === "object" ? { attachment } : {}),
  };
}

function changedInput(existing: LeaveRequest, record: Record<string, unknown>) {
  return (
    inputFields.some(
      (field) =>
        String((existing as Record<string, unknown>)[field] ?? "") !==
        String(record[field] ?? ""),
    ) ||
    JSON.stringify(existing.attachment ?? null) !==
      JSON.stringify(record.attachment ?? null)
  );
}
