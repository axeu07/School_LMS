import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { AccessPolicyService } from "../../common/access/access-policy.service";
import { AuditService } from "../../common/audit.service";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import { PrismaService } from "../../database/prisma.service";
import { Prisma } from "../../generated/prisma/client";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import type { PermissionCode } from "../auth/permissions";
import type { Assignment, Submission } from "../attendance/lms/academic";
import { AccountsService, type OpenedProfile } from "./accounts.service";
// 4B.2 daily diary
import { eraseStudentDiaries } from "../diary/diary.erasure";
import {
  academicTables,
  anonymizeStudent,
  cleanRecord,
  removableTables,
  removeRecord,
  rule,
  saveRecord,
  type AcademicDoc,
  type AcademicTable,
  type Entry,
} from "./academic-rules";
// 4B.3 health and 4B.5 emergency
import { eraseCareRecords } from "../health/health-erasure";
// 4B.4 pickup, 4B.6 transport
import { erasePickupRecords } from "../pickup/pickup.service";
import { eraseTransportRecords } from "../transport/transport.service";
// 4B.7 guardian erasure (care modules)
import { eraseGuardianCareRecords } from "./guardian-care-erasure";
import { eraseAlumniProfile } from "../alumni/alumni-access";

/** Who may change each kind of record (School Admins hold all of these). */
/** What remains of free text a deletion removed. */
const ERASED_TEXT = "Removed after a deletion request.";

const tablePermission: Record<AcademicTable, PermissionCode> = {
  years: "classes.manage",
  sections: "classes.manage",
  subjects: "classes.manage",
  allocations: "classes.manage",
  sessions: "classes.manage",
  teachers: "people.manage",
  students: "people.manage",
  guardians: "people.manage",
  links: "people.manage",
  enrollments: "people.manage",
  announcements: "announcements.manage",
};

/** Fields that point at another record, so new IDs can be remapped. */
const references = [
  "year",
  "coordinator",
  "teacher",
  "subject",
  "section",
  "student",
  "guardian",
  "allocation",
];

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AcademicChange = {
  table: AcademicTable;
  record?: Record<string, unknown>;
  remove?: string;
};

/** A form save in People management, or a bulk import (Bulk import page). */
export type ChangeSource = "form" | "import";

const roleOf = (role: { code: string; baseRole: string | null }) =>
  role.baseRole ?? role.code;
const day = (date: Date) => date.toISOString().slice(0, 10);

/**
 * The academic structure and people of a client school, stored in the
 * relational tables and served in the web app's records shape. Demo
 * schools keep their records in the browser demo and are refused here.
 */
@Injectable()
export class AcademicsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly audit: AuditService,
    private readonly accounts: AccountsService,
  ) {}

  private async clientSchool(auth: AuthContext) {
    const school = await this.prisma.db.school.findUnique({
      where: { id: auth.schoolId! },
      select: { isDemo: true },
    });
    if (school?.isDemo)
      throw new ConflictException(
        "Demo schools keep their records in the browser demo.",
      );
  }

  /** Everything, unfiltered, in the web app's shape. */
  async load(scoped: SchoolDb): Promise<AcademicDoc> {
    const [
      years,
      sections,
      subjects,
      members,
      enrollments,
      links,
      allocations,
      sessions,
      announcements,
      marks,
      work,
      handedIn,
    ] = await Promise.all([
      scoped.academicYear.findMany({ orderBy: { startsOn: "asc" } }),
      scoped.section.findMany({
        orderBy: [{ createdAt: "asc" }],
        include: { class: { select: { name: true } } },
      }),
      scoped.subject.findMany({ orderBy: { createdAt: "asc" } }),
      scoped.schoolMembership.findMany({
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          isActive: true,
          studentNumber: true,
          availability: true,
          erasedAt: true,
          user: { select: { displayName: true, email: true, phone: true } },
          // Phase 4C: a former student (open exit) stays listed, so their
          // enrollments, records and family links keep working.
          exits: { where: { reversedAt: null }, select: { capacity: true } },
          roles: {
            where: { role: { isActive: true } },
            select: {
              isActive: true,
              role: { select: { code: true, baseRole: true } },
            },
          },
        },
      }),
      scoped.enrollment.findMany({ orderBy: { createdAt: "asc" } }),
      scoped.parentStudentRelationship.findMany({
        orderBy: { createdAt: "asc" },
      }),
      scoped.teacherAssignment.findMany({ orderBy: { createdAt: "asc" } }),
      scoped.timetableSession.findMany({ orderBy: { createdAt: "asc" } }),
      scoped.announcement.findMany({ orderBy: { createdAt: "asc" } }),
      scoped.attendanceMark.findMany({
        orderBy: [{ date: "asc" }, { createdAt: "asc" }],
        select: {
          sectionId: true,
          date: true,
          studentMembershipId: true,
          status: true,
        },
      }),
      scoped.assignment.findMany({ orderBy: { createdAt: "asc" } }),
      scoped.submission.findMany({ orderBy: { createdAt: "asc" } }),
    ]);
    // Attendance in the LMS shape: one record per section and date.
    const attendance = new Map<
      string,
      { section: string; date: string; marks: Record<string, string> }
    >();
    for (const mark of marks) {
      const key = mark.sectionId + "|" + day(mark.date);
      const record = attendance.get(key) ?? {
        section: mark.sectionId,
        date: day(mark.date),
        marks: {},
      };
      record.marks[mark.studentMembershipId] = mark.status;
      attendance.set(key, record);
    }
    // One person can hold several roles (e.g. Teacher and Parent): they
    // appear in each list under the same ID, and each role has its own
    // status.
    const holding = (code: string) =>
      members.filter((member) =>
        member.roles.some(({ role }) => roleOf(role) === code),
      );
    const activeAs = (member: (typeof members)[number], code: string) =>
      member.isActive &&
      member.roles.some((item) => item.isActive && roleOf(item.role) === code);
    return {
      years: years.map((year) => ({
        id: year.id,
        name: year.name,
        start: day(year.startsOn),
        end: day(year.endsOn),
        status: year.status,
      })),
      sections: sections.map((section) => ({
        id: section.id,
        grade: section.class.name,
        name: section.name,
        year: section.academicYearId,
        capacity: String(section.capacity),
        coordinator: section.coordinatorMembershipId ?? "",
        status: section.status,
      })),
      subjects: subjects.map((subject) => ({
        id: subject.id,
        name: subject.name,
        code: subject.code,
      })),
      teachers: holding("teacher").map((member) => ({
        id: member.id,
        name: member.user.displayName,
        email: member.user.email ?? "",
        availability: member.availability ?? "",
        status: activeAs(member, "teacher") ? "Active" : "Inactive",
      })),
      // An erased student stays listed, anonymised (privacy deletion).
      students: holding("student")
        .filter(
          (member) =>
            activeAs(member, "student") ||
            member.erasedAt ||
            member.exits.some((exit) => exit.capacity === "student"),
        )
        .map((member) => ({
          id: member.id,
          name: member.erasedAt ? "Erased student" : member.user.displayName,
          code: member.studentNumber ?? "",
        })),
      // A guardian stays listed while their Parent profile is closed (no
      // linked children), so a child can be linked to them again.
      guardians: holding("parent")
        .filter((member) => member.isActive)
        .map((member) => ({
          id: member.id,
          name: member.user.displayName,
          email: member.user.email ?? "",
          phone: member.user.phone ?? "",
        })),
      allocations: allocations.map((item) => ({
        id: item.id,
        teacher: item.teacherMembershipId,
        subject: item.subjectId,
        section: item.sectionId,
      })),
      enrollments: enrollments.map((item) => ({
        id: item.id,
        student: item.studentMembershipId,
        section: item.sectionId,
        status: item.status,
      })),
      links: links.map((item) => ({
        id: item.id,
        guardian: item.parentMembershipId,
        student: item.studentMembershipId,
        relationship: item.relationship,
        primary: item.isPrimary ? "Yes" : "No",
      })),
      sessions: sessions.map((item) => ({
        id: item.id,
        allocation: item.teacherAssignmentId,
        day: item.day,
        start: item.startsAt,
        end: item.endsAt,
        room: item.room,
      })),
      announcements: announcements.map((item) => ({
        id: item.id,
        name: item.title,
        message: item.message,
        audience: item.audience,
        section: item.sectionId ?? "",
        status: item.status,
      })),
      assignments: work.map((item) => ({
        id: item.id,
        allocation: item.teacherAssignmentId,
        title: item.title,
        instructions: item.instructions,
        due: day(item.dueOn),
        maximum: item.maximum,
        published: item.published,
      })),
      submissions: handedIn.map((item) => ({
        assignment: item.assignmentId,
        student: item.studentMembershipId,
        text: item.text,
        status: item.status,
        ...(item.marks === null ? {} : { marks: item.marks }),
        ...(item.feedback === null ? {} : { feedback: item.feedback }),
        ...(item.writtenAt && item.submittedAt
          ? {
              offline: {
                written: item.writtenAt.toISOString(),
                received: item.submittedAt.toISOString(),
              },
            }
          : {}),
      })),
      attendance: [...attendance.values()],
    };
  }

  /** The records this person may see (LMS role rules, AccessPolicyService). */
  async view(auth: AuthContext): Promise<AcademicDoc> {
    await this.clientSchool(auth);
    const doc = await this.load(this.prisma.forRequest(auth));
    const filtered = await this.filter(auth, doc);
    return {
      ...filtered,
      announcements: auth.modules.has("announcements")
        ? filtered.announcements
        : [],
      attendance: auth.modules.has("attendance") ? filtered.attendance : [],
      assignments: auth.modules.has("assignments") ? filtered.assignments : [],
      submissions: auth.modules.has("assignments") ? filtered.submissions : [],
    };
  }

  private async filter(auth: AuthContext, doc: AcademicDoc) {
    if (auth.roles.includes("school-admin") || auth.support) return doc;
    const students = await this.access.students(auth);
    const sections = await this.access.sections(auth);
    const studentIds = students.all
      ? new Set(doc.students.map((item) => item.id))
      : students.ids;
    const sectionIds = sections.all
      ? new Set(doc.sections.map((item) => item.id))
      : sections.ids;
    // Someone with several roles sees only what this profile allows: in
    // Teacher mode their own children only if they teach them; in Parent
    // mode their own teacher record only as their child's teacher.
    const me = auth.membershipId ?? "";
    const teaching = auth.role === "teacher";
    const parenting = auth.role === "parent";
    const links = doc.links.filter(
      (item) =>
        studentIds.has(item.student) || (parenting && item.guardian === me),
    );
    const guardianIds = new Set(links.map((item) => item.guardian));
    const allocations = doc.allocations.filter((item) =>
      sectionIds.has(item.section),
    );
    const allocationIds = new Set(allocations.map((item) => item.id));
    const teacherIds = new Set([
      ...allocations.map((item) => item.teacher),
      ...doc.sections
        .filter((item) => sectionIds.has(item.id))
        .map((item) => item.coordinator),
      ...(teaching ? [me] : []),
    ]);
    const audiences = new Set<string>(["All", ...auth.roles]);
    // Published work in the profile's classes; a teacher also sees their own
    // unpublished work. A student's draft stays theirs until submitted.
    const ownAllocations = new Set(
      allocations
        .filter((item) => teaching && item.teacher === me)
        .map((item) => item.id),
    );
    const assignments = (doc.assignments as Assignment[]).filter(
      (item) =>
        allocationIds.has(item.allocation) &&
        (item.published || ownAllocations.has(item.allocation)),
    );
    const assignmentIds = new Set(assignments.map((item) => item.id));
    const submissions = (doc.submissions as Submission[]).filter(
      (item) =>
        assignmentIds.has(item.assignment) &&
        studentIds.has(item.student) &&
        (item.status !== "Draft" ||
          (auth.role === "student" && item.student === me)),
    );
    return {
      ...doc,
      sections: doc.sections.filter((item) => sectionIds.has(item.id)),
      teachers: doc.teachers
        .filter((item) => teacherIds.has(item.id))
        // Families and students see staff names, not their addresses.
        .map((item) =>
          teaching ? item : { ...item, email: "", availability: "" },
        ),
      students: doc.students.filter((item) => studentIds.has(item.id)),
      enrollments: doc.enrollments.filter((item) =>
        studentIds.has(item.student),
      ),
      guardians: doc.guardians.filter(
        (item) => guardianIds.has(item.id) || (parenting && item.id === me),
      ),
      links,
      allocations,
      sessions: doc.sessions.filter((item) =>
        allocationIds.has(item.allocation),
      ),
      announcements: doc.announcements.filter(
        (item) =>
          item.status === "Published" &&
          audiences.has(item.audience) &&
          (!item.section || sectionIds.has(item.section)),
      ),
      assignments,
      submissions,
      // Marks of the students this profile may see: a teacher's classes, a
      // student's own, a parent's linked children.
      attendance: (
        doc.attendance as {
          section: string;
          date: string;
          marks: Record<string, string>;
        }[]
      ).flatMap((record) => {
        const marks = Object.fromEntries(
          Object.entries(record.marks).filter(([student]) =>
            studentIds.has(student),
          ),
        );
        return Object.keys(marks).length ? [{ ...record, marks }] : [];
      }),
    };
  }

  /**
   * Applies a batch of saves and removals atomically, then returns the view.
   * People added with a form are invited straight away (teachers by email,
   * parents by text once a child is linked); people added by a bulk import
   * wait as pending activation until the school invites them.
   */
  async apply(
    auth: AuthContext,
    changes: AcademicChange[],
    meta: RequestMeta,
    source: ChangeSource = "form",
  ) {
    await this.clientSchool(auth);
    rule(changes.length > 0, "Nothing to save.");
    if (source === "import") {
      if (!auth.permissions.has("import.run"))
        throw new ForbiddenException("You don't have access to this.");
      if (!auth.modules.has("import"))
        throw new ForbiddenException(
          "This module isn't switched on for your school.",
        );
    }
    for (const change of changes) {
      rule(
        (academicTables as readonly string[]).includes(change.table),
        "Unknown record type.",
      );
      if (!auth.permissions.has(tablePermission[change.table]))
        throw new ForbiddenException("You don't have access to this.");
      if (
        change.table === "announcements" &&
        !auth.modules.has("announcements")
      )
        throw new ForbiddenException(
          "This module isn't switched on for your school.",
        );
    }
    const schoolId = auth.schoolId!;
    const tables = new Set<string>();
    const opened: OpenedProfile[] = [];
    try {
      await this.prisma.forRequest(auth).$transaction(
        async (scoped) => {
          // One writer per school at a time, so the rules see current data.
          await scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${schoolId}, 0))`;
          const store = scoped as unknown as SchoolDb;
          const before = await this.load(store);
          let doc = before;
          const ids = new Map<string, string>();
          for (const change of changes) {
            tables.add(change.table);
            if (change.remove !== undefined) {
              rule(
                (removableTables as readonly string[]).includes(change.table),
                "These records can't be removed.",
              );
              doc = removeRecord(
                doc,
                change.table as (typeof removableTables)[number],
                ids.get(change.remove) ?? change.remove,
              );
              continue;
            }
            const record = cleanRecord(change.table, change.record ?? {});
            for (const field of references) {
              const value = (record as Record<string, string>)[field];
              if (value && ids.has(value))
                (record as Record<string, string>)[field] = ids.get(value)!;
            }
            const exists = doc[change.table].some(
              (row) => row.id === record.id,
            );
            if (!exists && !uuid.test(record.id)) {
              const fresh = randomUUID();
              ids.set(record.id, fresh);
              record.id = fresh;
            }
            doc = saveRecord(doc, change.table, record);
          }
          await this.persist(store, schoolId, before, doc, opened);
        },
        { timeout: source === "import" ? 120_000 : 15_000 },
      );
    } catch (error) {
      throw this.friendly(error);
    }
    await this.audit.record({
      action: source === "import" ? "academics.imported" : "academics.changed",
      ...auditActor(auth, meta),
      detail: { tables: [...tables], changes: changes.length },
    });
    // The records are saved; an invitation that can't go out leaves the
    // person pending, and the school can send it again from People.
    if (source === "form" && opened.length)
      await this.accounts.welcome(auth, opened, meta).catch(() => undefined);
    return this.view(auth);
  }

  /**
   * A completed deletion request (privacy): the LMS anonymisation, run in
   * the caller's transaction, and the account can no longer sign in.
   * Closing the last link also closes those guardians' Parent profiles.
   */
  /**
   * Leave kept after a deletion stays as an anonymised operational record:
   * dates, type, status and who decided. The reason, contact note,
   * attachment, reviewer notes and the alert messages naming the student
   * are removed.
   */
  private async eraseLeaveText(scoped: SchoolDb, studentId: string) {
    const requests = await scoped.leaveRequest.findMany({
      where: { subjectMembershipId: studentId },
      select: { id: true, history: true },
    });
    for (const request of requests)
      await scoped.leaveRequest.update({
        where: { id: request.id },
        data: {
          reason: ERASED_TEXT,
          contact: "",
          attachment: Prisma.DbNull,
          remarks: "",
          history: (request.history as Record<string, unknown>[]).map(
            (event) => ({ ...event, note: undefined }),
          ) as Prisma.InputJsonValue,
        },
      });
    await scoped.leaveNotification.updateMany({
      where: {
        OR: [
          { studentMembershipId: studentId },
          { requestId: { in: requests.map((item) => item.id) } },
        ],
      },
      data: { message: ERASED_TEXT },
    });
  }

  /**
   * Conversations and meetings about an erased student stay as anonymised
   * records (dates, participants' roles, status); their subject lines,
   * message text, the teacher's private meeting notes and the notification
   * text about them are removed. Anonymous doubts are kept as they are.
   */
  private async eraseCommunicationText(scoped: SchoolDb, studentId: string) {
    const conversations = await scoped.conversation.findMany({
      where: { studentMembershipId: studentId },
      select: { id: true },
    });
    const bookings = await scoped.ptmBooking.findMany({
      where: { studentMembershipId: studentId },
      select: { id: true },
    });
    const conversationIds = conversations.map((item) => item.id);
    // Fee reminders name the child; their invoices are the context.
    const invoices = await scoped.feeInvoice.findMany({
      where: { studentMembershipId: studentId },
      select: { id: true },
    });
    await scoped.conversation.updateMany({
      where: { id: { in: conversationIds } },
      data: { title: ERASED_TEXT },
    });
    await scoped.message.updateMany({
      where: { conversationId: { in: conversationIds } },
      data: { body: "[Erased]" },
    });
    await scoped.ptmBooking.updateMany({
      where: { studentMembershipId: studentId },
      data: { notes: "" },
    });
    await scoped.inAppNotification.updateMany({
      where: {
        OR: [
          { recipientMembershipId: studentId },
          {
            contextId: {
              in: [
                ...conversationIds,
                ...bookings.map((item) => item.id),
                ...invoices.map((item) => item.id),
              ],
            },
          },
        ],
      },
      data: { body: ERASED_TEXT },
    });
  }

  async eraseStudent(scoped: SchoolDb, schoolId: string, studentId: string) {
    const before = await this.load(scoped);
    const member = await scoped.schoolMembership.findUnique({
      where: { id: studentId },
      select: {
        userId: true,
        erasedAt: true,
        roles: { select: { id: true, role: { select: { baseRole: true } } } },
        user: {
          select: {
            platformRole: true,
            _count: { select: { schoolMemberships: true } },
          },
        },
      },
    });
    rule(member && !member.erasedAt, "This student is unavailable.");
    // The account is erased only when it is this student's alone. An
    // account the person also uses elsewhere, or in another role here, is
    // shared: its identity and sign-in stay; only this school's student
    // record is anonymised and closed.
    const shared =
      !!member.user.platformRole ||
      member.user._count.schoolMemberships > 1 ||
      member.roles.some((item) => item.role.baseRole !== "student");
    const anonymised = anonymizeStudent(before, studentId);
    const after = shared
      ? {
          ...anonymised,
          students: anonymised.students.map((item) =>
            item.id === studentId
              ? {
                  ...item,
                  name: before.students.find((row) => row.id === studentId)!
                    .name,
                }
              : item,
          ),
        }
      : anonymised;
    await this.persist(scoped, schoolId, before, after, []);
    await this.eraseLeaveText(scoped, studentId);
    await this.eraseCommunicationText(scoped, studentId);
    // 4B.2 daily diary: the child's diaries, receipts and replies are deleted.
    await eraseStudentDiaries(scoped, studentId);
    // 4B.3 health and 4B.5 emergency: their own rules (modules/health).
    await eraseCareRecords(scoped, studentId);
    // 4B.4 pickup, 4B.6 transport (rules in their own modules)
    await erasePickupRecords(scoped, studentId);
    await eraseTransportRecords(scoped, studentId);
    // Phase 4C: their self-reported alumni profile, photo and replies (the
    // exit history stays, anonymised with the student).
    await eraseAlumniProfile(scoped, schoolId, studentId);
    // 4B.7: guardians this left with no linked child lose their care records.
    const orphaned = before.links
      .filter((link) => link.student === studentId)
      .map((link) => link.guardian)
      .filter(
        (guardian) => !after.links.some((link) => link.guardian === guardian),
      );
    for (const guardian of new Set(orphaned))
      await eraseGuardianCareRecords(scoped, guardian);
    // The work's text (as in the LMS) and the teacher's written feedback
    // are erased; status and marks stay as anonymised academic records.
    await scoped.submission.updateMany({
      where: { studentMembershipId: studentId },
      data: { text: "[Erased]", feedback: null },
    });
    const now = new Date();
    await scoped.schoolMembership.update({
      where: { id: studentId },
      data: { erasedAt: now },
    });
    const studentProfiles = member.roles
      .filter((item) => item.role.baseRole === "student")
      .map((item) => item.id);
    await scoped.membershipRole.updateMany({
      where: { id: { in: studentProfiles } },
      data: { isActive: false },
    });
    await scoped.authSession.updateMany({
      where: shared
        ? { membershipRoleId: { in: studentProfiles }, revokedAt: null }
        : { userId: member.userId, revokedAt: null },
      data: { revokedAt: now },
    });
    if (!shared) {
      await scoped.user.update({
        where: { id: member.userId },
        data: {
          displayName: "Erased student",
          email: null,
          phone: null,
          phoneVerifiedAt: null,
          passwordHash: null,
        },
      });
      await scoped.oneTimeCode.updateMany({
        where: { userId: member.userId, consumedAt: null },
        data: { consumedAt: now },
      });
    }
    return { shared };
  }

  private friendly(error: unknown) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return error;
    if (error.code === "P2002")
      return new ConflictException(
        "This conflicts with an existing record (it may belong to another school).",
      );
    if (error.code === "P2003")
      return new BadRequestException("Select a record from this school.");
    return error;
  }

  /** Writes the rows that changed, in dependency order. */
  private async persist(
    scoped: SchoolDb,
    schoolId: string,
    before: AcademicDoc,
    after: AcademicDoc,
    opened: OpenedProfile[],
  ) {
    const changed = <K extends AcademicTable>(table: K) =>
      (after[table] as unknown as Entry<K>[]).filter((row) => {
        const old = (before[table] as unknown as Entry<K>[]).find(
          (item) => item.id === row.id,
        );
        return !old || JSON.stringify(old) !== JSON.stringify(row);
      });
    // New rows are created and existing rows updated (never upserted): an
    // ID that belongs to another school then fails as a conflict, instead
    // of being matched or silently skipped.
    type Writer = {
      create(args: { data: Record<string, unknown> }): Promise<unknown>;
      update(args: {
        where: { id: string };
        data: Record<string, unknown>;
      }): Promise<unknown>;
    };
    const save = async (
      table: AcademicTable,
      model: unknown,
      id: string,
      data: Record<string, unknown>,
    ) => {
      const writer = model as Writer;
      if ((before[table] as { id: string }[]).some((row) => row.id === id))
        await writer.update({ where: { id }, data });
      else await writer.create({ data: { id, schoolId, ...data } });
    };

    for (const table of removableTables) {
      const gone = before[table]
        .filter((row) => !after[table].some((item) => item.id === row.id))
        .map((row) => row.id);
      if (!gone.length) continue;
      if (table === "links")
        await scoped.parentStudentRelationship.deleteMany({
          where: { id: { in: gone } },
        });
      if (table === "sessions")
        await scoped.timetableSession.deleteMany({
          where: { id: { in: gone } },
        });
      if (table === "announcements")
        await scoped.announcement.deleteMany({ where: { id: { in: gone } } });
    }

    // Demotions first, so "one active year" holds at every step.
    for (const year of changed("years").sort(
      (a, b) => Number(a.status === "Active") - Number(b.status === "Active"),
    )) {
      const data = {
        name: year.name,
        startsOn: new Date(year.start + "T00:00:00Z"),
        endsOn: new Date(year.end + "T00:00:00Z"),
        status: year.status,
      };
      await save("years", scoped.academicYear, year.id, data);
    }
    for (const subject of changed("subjects"))
      await save("subjects", scoped.subject, subject.id, {
        code: subject.code,
        name: subject.name,
      });
    // A new record linked to someone already here (same email) uses their
    // existing record; later rows in this batch follow it.
    const alias = new Map<string, string>();
    const real = (id: string) => alias.get(id) ?? id;
    const remember = (id: string, membershipId: string) => {
      if (membershipId !== id) alias.set(id, membershipId);
    };
    const roleIds = new Map<string, string>();
    for (const teacher of changed("teachers")) {
      const saved = await this.person(
        scoped,
        schoolId,
        "teacher",
        teacher.id,
        {
          name: teacher.name,
          email: teacher.email,
          availability: teacher.availability,
          isActive: teacher.status === "Active",
        },
        roleIds,
      );
      remember(teacher.id, saved.id);
      if (saved.opened)
        opened.push({ membershipId: saved.id, kind: "teacher" });
    }
    for (const student of changed("students"))
      remember(
        student.id,
        (
          await this.person(
            scoped,
            schoolId,
            "student",
            student.id,
            { name: student.name, studentNumber: student.code, isActive: true },
            roleIds,
          )
        ).id,
      );
    for (const guardian of changed("guardians"))
      remember(
        guardian.id,
        (
          await this.person(
            scoped,
            schoolId,
            "parent",
            guardian.id,
            {
              name: guardian.name,
              email: guardian.email,
              phone: guardian.phone,
              isActive: true,
            },
            roleIds,
          )
        ).id,
      );
    for (const section of changed("sections")) {
      const classId = await this.gradeClass(scoped, schoolId, section.grade);
      const data = {
        academicYearId: section.year,
        classId,
        name: section.name,
        capacity: Number(section.capacity),
        coordinatorMembershipId: section.coordinator
          ? real(section.coordinator)
          : null,
        status: section.status,
      };
      await save("sections", scoped.section, section.id, data);
    }
    for (const enrollment of changed("enrollments")) {
      // Phase 4C: graduation is its own confirmed action, and a former
      // student rejoins before being enrolled again.
      const old = before.enrollments.find((row) => row.id === enrollment.id);
      rule(
        old?.status !== "Graduated",
        "A graduated enrollment is part of the school record and can't be changed.",
      );
      rule(
        enrollment.status !== "Graduated",
        "Graduate a whole class from Exits & graduation instead.",
      );
      if (enrollment.status === "Enrolled")
        rule(
          !(await scoped.memberExit.count({
            where: {
              membershipId: real(enrollment.student),
              capacity: "student",
              reversedAt: null,
            },
          })),
          "This student has left the school. Use Rejoin in Exits & graduation first.",
        );
      const section = after.sections.find(
        (item) => item.id === enrollment.section,
      )!;
      const data = {
        academicYearId: section.year,
        sectionId: enrollment.section,
        studentMembershipId: real(enrollment.student),
        status: enrollment.status,
      };
      await save("enrollments", scoped.enrollment, enrollment.id, data);
    }
    // Clear old primary contacts before setting a new one.
    for (const link of changed("links").sort(
      (a, b) => Number(a.primary === "Yes") - Number(b.primary === "Yes"),
    )) {
      const data = {
        parentMembershipId: real(link.guardian),
        studentMembershipId: real(link.student),
        relationship: link.relationship,
        isPrimary: link.primary === "Yes",
      };
      await save("links", scoped.parentStudentRelationship, link.id, data);
    }
    for (const allocation of changed("allocations")) {
      const data = {
        teacherMembershipId: real(allocation.teacher),
        subjectId: allocation.subject,
        sectionId: allocation.section,
      };
      await save("allocations", scoped.teacherAssignment, allocation.id, data);
    }
    for (const session of changed("sessions")) {
      const data = {
        teacherAssignmentId: session.allocation,
        day: session.day,
        startsAt: session.start,
        endsAt: session.end,
        room: session.room,
      };
      await save("sessions", scoped.timetableSession, session.id, data);
    }
    for (const notice of changed("announcements")) {
      const data = {
        title: notice.name,
        message: notice.message,
        audience: notice.audience,
        sectionId: notice.section || null,
        status: notice.status,
      };
      await save("announcements", scoped.announcement, notice.id, data);
    }

    // A Parent profile is open while at least one child is linked: the last
    // unlink closes it (and ends its sessions) and a new link reopens it.
    // Records and the person's other roles are kept.
    const guardians = new Set<string>();
    for (const link of before.links)
      if (
        !after.links.some(
          (item) =>
            item.id === link.id && real(item.guardian) === link.guardian,
        )
      )
        guardians.add(link.guardian);
    for (const link of changed("links")) guardians.add(real(link.guardian));
    for (const guardian of changed("guardians"))
      guardians.add(real(guardian.id));
    for (const membershipId of guardians) {
      const open =
        (await scoped.parentStudentRelationship.count({
          where: { parentMembershipId: membershipId },
        })) > 0;
      const profiles = await scoped.membershipRole.findMany({
        where: { membershipId, isActive: !open, role: { baseRole: "parent" } },
        select: { id: true },
      });
      if (!profiles.length) continue;
      const ids = profiles.map((item) => item.id);
      await scoped.membershipRole.updateMany({
        where: { id: { in: ids } },
        data: { isActive: open },
      });
      if (open) opened.push({ membershipId, kind: "parent" });
      else
        await scoped.authSession.updateMany({
          where: { membershipRoleId: { in: ids }, revokedAt: null },
          data: { revokedAt: new Date() },
        });
    }
  }

  /** The class level for a section's grade, created on first use. */
  private async gradeClass(scoped: SchoolDb, schoolId: string, grade: string) {
    const code =
      grade
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 64) || "GRADE";
    const found = await scoped.class.findFirst({
      where: { code },
      select: { id: true },
    });
    if (found) return found.id;
    return (
      await scoped.class.create({
        data: { schoolId, code, name: grade.trim().slice(0, 120) },
        select: { id: true },
      })
    ).id;
  }

  /**
   * A teacher, student or guardian is a school membership with that role.
   * One person has one account and one membership per school, whatever
   * roles they hold: a new teacher or guardian whose email already belongs
   * to someone (here, e.g. a teacher who is also a parent, or elsewhere) is
   * linked to that account, never duplicated. Name, email and mobile number
   * are shared, so they can only be changed here while the account belongs
   * to this school alone (a number set elsewhere could open this person's
   * Parent profiles there). Each role keeps its own status: a teacher's
   * covers the roles that open the teacher workspace and nothing else; a
   * Parent profile opens when a child is linked (persist). "opened" is true
   * when this save opened the profile.
   */
  /**
   * Adds or updates one person and their profile in `role`. Also used by
   * support staff (staff.service.ts) and vendors, inside the caller's transaction.
   */
  async person(
    scoped: SchoolDb,
    schoolId: string,
    role: "teacher" | "staff" | "vendor" | "student" | "parent",
    id: string,
    data: {
      name: string;
      email?: string;
      phone?: string;
      studentNumber?: string;
      availability?: string;
      isActive: boolean;
    },
    roleIds: Map<string, string>,
  ): Promise<{ id: string; opened: boolean }> {
    const email = data.email?.toLowerCase();
    const membershipFields = {
      ...(data.studentNumber !== undefined
        ? { studentNumber: data.studentNumber }
        : {}),
      ...(data.availability !== undefined
        ? { availability: data.availability || null }
        : {}),
    };
    let membershipId = id;
    // Set when the profile joins an account the school doesn't already
    // hold: it opens only once the account's owner accepts it.
    let needsConsent = false;
    const existing = await scoped.schoolMembership.findUnique({
      where: { id },
      select: {
        userId: true,
        user: {
          select: {
            displayName: true,
            email: true,
            phone: true,
            platformRole: true,
            _count: { select: { schoolMemberships: true } },
          },
        },
      },
    });
    if (existing) {
      const user = existing.user;
      const phoneChanged =
        data.phone !== undefined && (user.phone ?? "") !== data.phone;
      const identityChanged =
        user.displayName !== data.name ||
        (email !== undefined && (user.email ?? "") !== email) ||
        phoneChanged;
      if (identityChanged) {
        rule(
          user._count.schoolMemberships === 1 && !user.platformRole,
          "This person also uses LessonBox elsewhere, so their name, email and mobile number can't be changed here. Contact LessonBox support.",
        );
        await scoped.user.update({
          where: { id: existing.userId },
          data: {
            displayName: data.name,
            ...(email !== undefined ? { email: email || null } : {}),
            // A new number has to be verified again.
            ...(phoneChanged
              ? { phone: data.phone || null, phoneVerifiedAt: null }
              : {}),
          },
        });
      }
      if (Object.keys(membershipFields).length)
        await scoped.schoolMembership.update({
          where: { id },
          data: membershipFields,
        });
    } else {
      const account = email
        ? await scoped.user.findUnique({
            where: { email },
            select: {
              id: true,
              isActive: true,
              phone: true,
              platformRole: true,
              passwordHash: true,
              phoneVerifiedAt: true,
              _count: { select: { schoolMemberships: true } },
            },
          })
        : null;
      if (account) {
        rule(account.isActive, "This email belongs to a deactivated account.");
        const member = await scoped.schoolMembership.findUnique({
          where: { schoolId_userId: { schoolId, userId: account.id } },
          select: {
            id: true,
            _count: {
              select: { roles: { where: { confirmationRequestedAt: null } } },
            },
          },
        });
        // A matching email isn't enough to join someone's account: it must
        // be a verified account, and its owner accepts the new profile.
        // Within this school the person is already known (same membership),
        // unless they haven't accepted this school yet either.
        const elsewhere =
          !member &&
          (account._count.schoolMemberships > 0 || !!account.platformRole);
        if (elsewhere)
          rule(
            account.passwordHash || account.phoneVerifiedAt,
            "This email belongs to an LessonBox account that hasn't been activated yet. Ask the person to activate it first, then add them here.",
          );
        needsConsent = elsewhere || (!!member && member._count.roles === 0);
        if (member) {
          // Already in this school in another role: same person, new role.
          membershipId = member.id;
          if (Object.keys(membershipFields).length)
            await scoped.schoolMembership.update({
              where: { id: member.id },
              data: membershipFields,
            });
        }
        // An existing account keeps its own number; one with none gets this
        // school's only if it belongs to nobody else yet.
        const solelyHere =
          !account.platformRole &&
          account._count.schoolMemberships === (member ? 1 : 0);
        if (data.phone && !account.phone && solelyHere)
          await scoped.user.update({
            where: { id: account.id },
            data: { phone: data.phone },
          });
      }
      if (membershipId === id) {
        const userId =
          account?.id ??
          (
            await scoped.user.create({
              data: {
                displayName: data.name,
                email: email || null,
                phone: data.phone || null,
              },
              select: { id: true },
            })
          ).id;
        await scoped.schoolMembership.create({
          data: { id, schoolId, userId, isActive: true, ...membershipFields },
        });
      }
    }
    let roleId = roleIds.get(role);
    if (!roleId) {
      const roleRow = await scoped.role.findUnique({
        where: { schoolId_code: { schoolId, code: role } },
        select: { id: true },
      });
      rule(roleRow, "This school is missing its " + role + " role.");
      roleId = roleRow.id;
      roleIds.set(role, roleId);
    }
    const key = { schoolId, membershipId, roleId };
    const current = await scoped.membershipRole.findUnique({
      where: { schoolId_membershipId_roleId: key },
      select: { isActive: true },
    });
    // Phase 4C: someone who has left in this capacity comes back only
    // through Rejoin; a form save never reopens their profile.
    const left = await scoped.memberExit.count({
      where: {
        membershipId,
        capacity: role === "student" ? "student" : "staff",
        reversedAt: null,
      },
    });
    if (
      (role === "teacher" || role === "staff") &&
      left &&
      data.isActive &&
      !current?.isActive
    )
      rule(
        false,
        "This " +
          (role === "staff" ? "staff member" : "teacher") +
          " has left the school. Use Rejoin in Exits & graduation to bring them back.",
      );
    // A Parent profile opens and closes with the links (persist).
    const isActive =
      role === "parent" || (role === "student" && left)
        ? (current?.isActive ?? false)
        : data.isActive;
    if (!current)
      await scoped.membershipRole.create({
        data: {
          ...key,
          isActive,
          ...(needsConsent ? { confirmationRequestedAt: new Date() } : {}),
        },
      });
    else if (current.isActive !== isActive)
      await scoped.membershipRole.update({
        where: { schoolId_membershipId_roleId: key },
        data: { isActive },
      });
    const opened = isActive && !current?.isActive;
    // An inactive teacher (member of support staff, vendor) can't open that
    // workspace through a custom role either; their other roles (e.g.
    // Parent) are untouched.
    if (role === "teacher" || role === "staff" || role === "vendor") {
      await scoped.membershipRole.updateMany({
        where: { membershipId, role: { baseRole: role } },
        data: { isActive: data.isActive },
      });
      // Sessions open in those profiles end; the person's others don't.
      if (!data.isActive) {
        const closed = await scoped.membershipRole.findMany({
          where: { membershipId, role: { baseRole: role } },
          select: { id: true },
        });
        await scoped.authSession.updateMany({
          where: {
            membershipRoleId: { in: closed.map((item) => item.id) },
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        });
      }
    }
    return { id: membershipId, opened };
  }
}
