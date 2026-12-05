import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import type { AuthContext } from "../../modules/auth/auth.types";

/**
 * Record-level access, applied by every school module from Phase 3 on.
 * It mirrors the LMS rules the web demo applies in the browser:
 * - School Admin (and a Super Admin in a support session): the whole school.
 * - Teacher: students and sections they teach (subject allocations) or
 *   coordinate (class teacher), as the LMS rules do.
 * - Parent: their linked children (and those children's sections).
 * - Student: themselves (and their own sections).
 * A session acts as one profile, so someone with several roles (e.g.
 * Teacher and Parent) gets only that role's scope, never the union. A record
 * outside the scope is reported as "not found" so its existence isn't
 * revealed.
 *
 * Every query goes through the school-scoped client, so another school's
 * IDs never match.
 */
export type Scope = { all: true } | { all: false; ids: Set<string> };

const notFound = () => new NotFoundException("Not found.");

@Injectable()
export class AccessPolicyService {
  constructor(private readonly prisma: PrismaService) {}

  private db(auth: AuthContext) {
    if (!auth.schoolId) throw notFound();
    return this.prisma.forSchool(auth.schoolId);
  }

  private wholeSchool(auth: AuthContext) {
    return auth.roles.includes("school-admin") || !!auth.support;
  }

  /** Student memberships the actor may see. */
  async students(auth: AuthContext): Promise<Scope> {
    if (this.wholeSchool(auth)) return { all: true };
    const scoped = this.db(auth);
    const me = auth.membershipId;
    const ids = new Set<string>();
    if (!me) return { all: false, ids };
    if (auth.roles.includes("student")) ids.add(me);
    if (auth.roles.includes("parent")) {
      const links = await scoped.parentStudentRelationship.findMany({
        where: { parentMembershipId: me, student: { isActive: true } },
        select: { studentMembershipId: true },
      });
      links.forEach((link) => ids.add(link.studentMembershipId));
    }
    if (auth.roles.includes("teacher")) {
      const sections = await this.taughtSections(auth);
      if (sections.length) {
        const enrolled = await scoped.enrollment.findMany({
          where: { sectionId: { in: sections } },
          select: { studentMembershipId: true },
        });
        enrolled.forEach((row) => ids.add(row.studentMembershipId));
      }
    }
    return { all: false, ids };
  }

  /** Sections the actor may see. */
  async sections(auth: AuthContext): Promise<Scope> {
    if (this.wholeSchool(auth)) return { all: true };
    // Sections they teach, plus the sections their own learners (themselves
    // or their children) attend. A teacher doesn't gain other sections their
    // students attend.
    const ids = new Set<string>(await this.taughtSections(auth));
    const learners = await this.ownLearners(auth);
    if (learners.length) {
      const enrolled = await this.db(auth).enrollment.findMany({
        where: { studentMembershipId: { in: learners } },
        select: { sectionId: true },
      });
      enrolled.forEach((row) => ids.add(row.sectionId));
    }
    return { all: false, ids };
  }

  async assertStudent(auth: AuthContext, studentMembershipId: string) {
    const scope = await this.students(auth);
    if (!scope.all && !scope.ids.has(studentMembershipId)) throw notFound();
    // Also proves the student belongs to this school.
    const found = await this.db(auth).schoolMembership.findUnique({
      where: { id: studentMembershipId },
      select: { id: true },
    });
    if (!found) throw notFound();
  }

  async assertSection(auth: AuthContext, sectionId: string) {
    const scope = await this.sections(auth);
    if (!scope.all && !scope.ids.has(sectionId)) throw notFound();
    const found = await this.db(auth).section.findUnique({
      where: { id: sectionId },
      select: { id: true },
    });
    if (!found) throw notFound();
  }

  /** A parent's linked children, for choosing which child to view. */
  async children(auth: AuthContext) {
    if (!auth.membershipId || !auth.roles.includes("parent")) return [];
    const links = await this.db(auth).parentStudentRelationship.findMany({
      where: {
        parentMembershipId: auth.membershipId,
        student: { isActive: true },
      },
      orderBy: { student: { user: { displayName: "asc" } } },
      select: {
        student: {
          select: {
            id: true,
            studentNumber: true,
            user: { select: { displayName: true } },
          },
        },
      },
    });
    return links.map(({ student }) => ({
      id: student.id,
      name: student.user.displayName,
      studentNumber: student.studentNumber,
    }));
  }

  /** Sections the teacher is allocated to or coordinates (4B.7). */
  private async taughtSections(auth: AuthContext): Promise<string[]> {
    if (!auth.membershipId || !auth.roles.includes("teacher")) return [];
    const [allocated, coordinated] = await Promise.all([
      this.db(auth).teacherAssignment.findMany({
        where: { teacherMembershipId: auth.membershipId },
        select: { sectionId: true },
        distinct: ["sectionId"],
      }),
      this.db(auth).section.findMany({
        where: { coordinatorMembershipId: auth.membershipId },
        select: { id: true },
      }),
    ]);
    return [
      ...new Set([
        ...allocated.map((row) => row.sectionId),
        ...coordinated.map((row) => row.id),
      ]),
    ];
  }

  /** The actor's own student record and children (not taught students). */
  private async ownLearners(auth: AuthContext): Promise<string[]> {
    const ids: string[] = [];
    if (!auth.membershipId) return ids;
    if (auth.roles.includes("student")) ids.push(auth.membershipId);
    if (auth.roles.includes("parent"))
      ids.push(...(await this.children(auth)).map((child) => child.id));
    return ids;
  }
}
