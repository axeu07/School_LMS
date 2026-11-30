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
import {
  academicTables,
  cleanRecord,
  removableTables,
  removeRecord,
  rule,
  saveRecord,
  type AcademicDoc,
  type AcademicTable,
  type Entry,
} from "./academic-rules";

/** Who may change each kind of record (School Admins hold all of these). */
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
          user: { select: { displayName: true, email: true } },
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
    ]);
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
      students: holding("student")
        .filter((member) => activeAs(member, "student"))
        .map((member) => ({
          id: member.id,
          name: member.user.displayName,
          code: member.studentNumber ?? "",
        })),
      guardians: holding("parent")
        .filter((member) => activeAs(member, "parent"))
        .map((member) => ({
          id: member.id,
          name: member.user.displayName,
          email: member.user.email ?? "",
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
      assignments: [],
      submissions: [],
      attendance: [],
    };
  }

  /** The records this person may see (LMS role rules, AccessPolicyService). */
  async view(auth: AuthContext): Promise<AcademicDoc> {
    await this.clientSchool(auth);
    const doc = await this.load(this.prisma.forRequest(auth));
    const filtered = await this.filter(auth, doc);
    return auth.modules.has("announcements")
      ? filtered
      : { ...filtered, announcements: [] };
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
    };
  }

  /** Applies a batch of saves and removals atomically, then returns the view. */
  async apply(auth: AuthContext, changes: AcademicChange[], meta: RequestMeta) {
    await this.clientSchool(auth);
    rule(changes.length > 0, "Nothing to save.");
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
          await this.persist(store, schoolId, before, doc);
        },
        { timeout: 15_000 },
      );
    } catch (error) {
      throw this.friendly(error);
    }
    await this.audit.record({
      action: "academics.changed",
      ...auditActor(auth, meta),
      detail: { tables: [...tables], changes: changes.length },
    });
    return this.view(auth);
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
    for (const teacher of changed("teachers"))
      remember(
        teacher.id,
        await this.person(scoped, schoolId, "teacher", teacher.id, {
          name: teacher.name,
          email: teacher.email,
          availability: teacher.availability,
          isActive: teacher.status === "Active",
        }),
      );
    for (const student of changed("students"))
      remember(
        student.id,
        await this.person(scoped, schoolId, "student", student.id, {
          name: student.name,
          studentNumber: student.code,
          isActive: true,
        }),
      );
    for (const guardian of changed("guardians"))
      remember(
        guardian.id,
        await this.person(scoped, schoolId, "parent", guardian.id, {
          name: guardian.name,
          email: guardian.email,
          isActive: true,
        }),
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
   * linked to that account, never duplicated. Name and email are shared, so
   * they can only be changed here while the account belongs to this school
   * alone. Each role keeps its own status: a teacher's status covers the
   * roles that open the teacher workspace and nothing else.
   */
  private async person(
    scoped: SchoolDb,
    schoolId: string,
    role: "teacher" | "student" | "parent",
    id: string,
    data: {
      name: string;
      email?: string;
      studentNumber?: string;
      availability?: string;
      isActive: boolean;
    },
  ): Promise<string> {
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
    const existing = await scoped.schoolMembership.findUnique({
      where: { id },
      select: {
        userId: true,
        user: {
          select: {
            displayName: true,
            email: true,
            platformRole: true,
            _count: { select: { schoolMemberships: true } },
          },
        },
      },
    });
    if (existing) {
      const user = existing.user;
      const identityChanged =
        user.displayName !== data.name ||
        (email !== undefined && (user.email ?? "") !== email);
      if (identityChanged) {
        rule(
          user._count.schoolMemberships === 1 && !user.platformRole,
          "This person also uses ACADMAXIS elsewhere, so their name and email can't be changed here. Contact ACADMAXIS support.",
        );
        await scoped.user.update({
          where: { id: existing.userId },
          data: {
            displayName: data.name,
            ...(email !== undefined ? { email: email || null } : {}),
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
            select: { id: true, isActive: true },
          })
        : null;
      if (account) {
        rule(account.isActive, "This email belongs to a deactivated account.");
        const member = await scoped.schoolMembership.findUnique({
          where: { schoolId_userId: { schoolId, userId: account.id } },
          select: { id: true },
        });
        if (member) {
          // Already in this school in another role: same person, new role.
          membershipId = member.id;
          if (Object.keys(membershipFields).length)
            await scoped.schoolMembership.update({
              where: { id: member.id },
              data: membershipFields,
            });
        }
      }
      if (membershipId === id) {
        const userId =
          account?.id ??
          (
            await scoped.user.create({
              data: { displayName: data.name, email: email || null },
              select: { id: true },
            })
          ).id;
        await scoped.schoolMembership.create({
          data: { id, schoolId, userId, isActive: true, ...membershipFields },
        });
      }
    }
    const roleRow = await scoped.role.findUnique({
      where: { schoolId_code: { schoolId, code: role } },
      select: { id: true },
    });
    rule(roleRow, "This school is missing its " + role + " role.");
    await scoped.membershipRole.upsert({
      where: {
        schoolId_membershipId_roleId: {
          schoolId,
          membershipId,
          roleId: roleRow.id,
        },
      },
      create: {
        schoolId,
        membershipId,
        roleId: roleRow.id,
        isActive: data.isActive,
      },
      update: { isActive: data.isActive },
    });
    // An inactive teacher can't open the teacher workspace through a custom
    // role either; their other roles (e.g. Parent) are untouched.
    if (role === "teacher") {
      await scoped.membershipRole.updateMany({
        where: { membershipId, role: { baseRole: "teacher" } },
        data: { isActive: data.isActive },
      });
      // Sessions open in those profiles end; the person's others don't.
      if (!data.isActive) {
        const closed = await scoped.membershipRole.findMany({
          where: { membershipId, role: { baseRole: "teacher" } },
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
    return membershipId;
  }
}
