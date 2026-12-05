import { Injectable, NotFoundException } from "@nestjs/common";
import { AuditService } from "../../common/audit.service";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import { PrismaService } from "../../database/prisma.service";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import {
  clientSchool,
  clockOf,
  lockSchool,
  type CareSchool,
} from "../pickup/care-support";
import { endProfileSessions, notify, syncAlumniAccess } from "./alumni-access";
import {
  asDate,
  birthProblem,
  day,
  isAdult,
  isDate,
  rule,
  staffReasons,
  trimmed,
  type Capacity,
} from "./alumni-rules";

const staffBases = ["school-admin", "teacher"];
const baseOf = (role: { code: string; baseRole: string | null }) =>
  role.baseRole ?? role.code;
const capacityOf = (role: { code: string; baseRole: string | null }) =>
  baseOf(role) === "student"
    ? "student"
    : staffBases.includes(baseOf(role))
      ? "staff"
      : null;
const portal = "/demo/alumni";

export type ExitInput = {
  member: string;
  capacity: Capacity;
  reason: string;
  effectiveOn: string;
  note?: string;
  dateOfBirth?: string;
};

/**
 * Phase 4C lifecycle (approved 2026-12-05): confirmed exits and class
 * graduation. These are People actions (people.manage) and work whether or
 * not the alumni module is on; the Alumni profile they open signs in only
 * while it is. An exit closes only the profiles of the capacity left and
 * ends only their sessions; history and every other role stay.
 */
@Injectable()
export class LifecycleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---------- View ----------

  async view(auth: AuthContext) {
    const school = await clientSchool(this.prisma, auth);
    const scoped = this.prisma.forRequest(auth);
    const [members, exits, classes] = await Promise.all([
      scoped.schoolMembership.findMany({
        where: { isActive: true, erasedAt: null },
        select: {
          id: true,
          user: { select: { displayName: true } },
          roles: {
            where: { isActive: true, role: { isActive: true } },
            select: { role: { select: { code: true, baseRole: true, name: true } } },
          },
        },
      }),
      scoped.memberExit.findMany({
        orderBy: [{ effectiveOn: "desc" }, { createdAt: "desc" }],
        select: {
          id: true,
          membershipId: true,
          capacity: true,
          reason: true,
          effectiveOn: true,
          lastPosition: true,
          source: true,
          reversedAt: true,
          createdAt: true,
          member: { select: { user: { select: { displayName: true } } } },
        },
      }),
      scoped.class.findMany({
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          graduating: true,
          sections: {
            orderBy: { name: "asc" },
            select: {
              id: true,
              name: true,
              academicYear: { select: { name: true, status: true } },
              _count: { select: { enrollments: { where: { status: "Enrolled" } } } },
            },
          },
        },
      }),
    ]);
    return {
      today: clockOf(school).today,
      // People who can leave, in each capacity they currently hold.
      people: members
        .map((member) => ({
          id: member.id,
          name: member.user.displayName,
          capacities: [
            ...new Set(
              member.roles
                .map(({ role }) => capacityOf(role))
                .filter((value): value is Capacity => !!value),
            ),
          ],
          roles: member.roles
            .filter(({ role }) => capacityOf(role))
            .map(({ role }) => role.name),
        }))
        .filter((person) => person.capacities.length)
        .sort((a, b) => a.name.localeCompare(b.name)),
      exits: exits.map((exit) => ({
        id: exit.id,
        member: exit.membershipId,
        name: exit.member.user.displayName,
        capacity: exit.capacity,
        reason: exit.reason,
        effectiveOn: day(exit.effectiveOn),
        lastPosition: exit.lastPosition,
        source: exit.source,
        rejoined: exit.reversedAt?.toISOString() ?? null,
      })),
      classes: classes.map((item) => ({
        id: item.id,
        name: item.name,
        graduating: item.graduating,
        sections: item.sections.map((section) => ({
          id: section.id,
          name: section.name,
          year: section.academicYear.name,
          yearStatus: section.academicYear.status,
          enrolled: section._count.enrollments,
        })),
      })),
    };
  }

  /** The students a graduation would cover (the confirmation list). */
  async graduationPreview(auth: AuthContext, sectionId: string) {
    await clientSchool(this.prisma, auth);
    const scoped = this.prisma.forRequest(auth);
    const section = await scoped.section.findFirst({
      where: { id: sectionId },
      select: {
        id: true,
        name: true,
        class: { select: { name: true, graduating: true } },
        academicYear: { select: { name: true, status: true } },
        enrollments: {
          where: { status: { in: ["Enrolled", "Graduated"] } },
          select: {
            status: true,
            student: { select: { id: true, user: { select: { displayName: true } } } },
          },
        },
      },
    });
    if (!section) throw new NotFoundException("Not found.");
    return {
      section: section.id,
      name: section.class.name + " " + section.name,
      year: section.academicYear.name,
      graduating: section.class.graduating,
      yearOpen: section.academicYear.status !== "Draft",
      students: section.enrollments
        .map((row) => ({
          id: row.student.id,
          name: row.student.user.displayName,
          graduated: row.status === "Graduated",
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  // ---------- Final-year classes ----------

  async setGraduating(
    auth: AuthContext,
    classId: string,
    graduating: boolean,
    meta: RequestMeta,
  ) {
    await clientSchool(this.prisma, auth);
    const scoped = this.prisma.forRequest(auth);
    const { count } = await scoped.class.updateMany({
      where: { id: classId },
      data: { graduating },
    });
    if (!count) throw new NotFoundException("Not found.");
    await this.audit.record({
      action: "lifecycle.final_year_set",
      ...auditActor(auth, meta),
      detail: { class: classId, graduating },
    });
    return this.view(auth);
  }

  // ---------- Graduate a class ----------

  /**
   * Graduates the confirmed students of a final-year section in one
   * transaction. Idempotent: students already graduated are skipped, and
   * the open-exit index stops a second record.
   */
  async graduate(
    auth: AuthContext,
    input: { section: string; effectiveOn: string; students: string[] },
    meta: RequestMeta,
  ) {
    const school = await clientSchool(this.prisma, auth);
    const today = clockOf(school).today;
    rule(
      isDate(input.effectiveOn) && input.effectiveOn <= today,
      "Choose the graduation date (today or earlier).",
    );
    const wanted = [...new Set(input.students)];
    rule(wanted.length, "Confirm at least one student.");
    const scoped = this.prisma.forRequest(auth);
    const result = await scoped.$transaction(async (tx) => {
      const work = tx as unknown as SchoolDb;
      await lockSchool(work, school.id, "lifecycle");
      const section = await work.section.findFirst({
        where: { id: input.section },
        select: {
          id: true,
          name: true,
          class: { select: { name: true, graduating: true } },
          academicYear: { select: { status: true } },
        },
      });
      if (!section) throw new NotFoundException("Not found.");
      rule(
        section.class.graduating,
        section.class.name +
          " isn't marked as a final-year class. Mark it first, then graduate its sections.",
      );
      rule(
        section.academicYear.status !== "Draft",
        "This section's academic year hasn't started.",
      );
      const rows = await work.enrollment.findMany({
        where: {
          sectionId: section.id,
          studentMembershipId: { in: wanted },
        },
        select: { id: true, status: true, studentMembershipId: true },
      });
      const byStudent = new Map(rows.map((row) => [row.studentMembershipId, row]));
      for (const id of wanted)
        rule(
          byStudent.get(id) &&
            ["Enrolled", "Graduated"].includes(byStudent.get(id)!.status),
          "A confirmed student isn't enrolled in this section.",
        );
      const position = section.class.name + " " + section.name;
      let graduated = 0;
      let already = 0;
      const opened: string[] = [];
      for (const id of wanted) {
        const row = byStudent.get(id)!;
        if (row.status === "Graduated") {
          already += 1;
          continue;
        }
        await work.enrollment.update({
          where: { id: row.id },
          data: { status: "Graduated" },
        });
        const exit = await this.close(work, school, auth, {
          member: id,
          capacity: "student",
          reason: "Graduated",
          effectiveOn: input.effectiveOn,
          sectionId: section.id,
          position,
        });
        if (exit.opened) opened.push(id);
        graduated += 1;
      }
      return { graduated, already, opened };
    });
    await this.audit.record({
      action: "lifecycle.class_graduated",
      ...auditActor(auth, meta),
      detail: {
        section: input.section,
        graduated: result.graduated,
        alreadyGraduated: result.already,
      },
    });
    return {
      graduated: result.graduated,
      alreadyGraduated: result.already,
      preview: await this.graduationPreview(auth, input.section),
    };
  }

  // ---------- Record an exit ----------

  async recordExit(auth: AuthContext, input: ExitInput, meta: RequestMeta) {
    const school = await clientSchool(this.prisma, auth);
    const today = clockOf(school).today;
    rule(
      input.capacity === "student" || input.capacity === "staff",
      "Choose student or staff.",
    );
    const reasons: readonly string[] =
      input.capacity === "student" ? ["Withdrawn"] : staffReasons;
    rule(
      reasons.includes(input.reason),
      input.capacity === "student"
        ? "Record a student's approved withdrawal here; graduate whole classes with Graduate class."
        : "Choose Resigned, Retired or Exited.",
    );
    rule(
      isDate(input.effectiveOn) && input.effectiveOn <= today,
      "Choose the date they left (today or earlier).",
    );
    rule(
      input.member !== auth.membershipId,
      "You can't record your own exit. Ask another School Admin.",
    );
    if (input.dateOfBirth) {
      const problem = birthProblem(input.dateOfBirth, today);
      rule(!problem, problem);
    }
    const scoped = this.prisma.forRequest(auth);
    const exit = await scoped.$transaction(async (tx) => {
      const work = tx as unknown as SchoolDb;
      await lockSchool(work, school.id, "lifecycle");
      let sectionId: string | undefined;
      let position = "";
      if (input.capacity === "student") {
        // An approved withdrawal ends their current enrollments.
        const current = await work.enrollment.findMany({
          where: { studentMembershipId: input.member, status: "Enrolled" },
          select: {
            id: true,
            sectionId: true,
            section: { select: { name: true, class: { select: { name: true } } } },
          },
          orderBy: { createdAt: "desc" },
        });
        if (current[0]) {
          sectionId = current[0].sectionId;
          position = current[0].section.class.name + " " + current[0].section.name;
        }
        await work.enrollment.updateMany({
          where: { id: { in: current.map((row) => row.id) } },
          data: { status: "Withdrawn" },
        });
      }
      return this.close(work, school, auth, {
        member: input.member,
        capacity: input.capacity,
        reason: input.reason,
        effectiveOn: input.effectiveOn,
        note: trimmed(input.note, 500),
        dateOfBirth: input.dateOfBirth,
        sectionId,
        position,
      });
    });
    await this.audit.record({
      action: "lifecycle.exit_recorded",
      ...auditActor(auth, meta),
      // The note stays out of the audit trail.
      detail: {
        exit: exit.id,
        member: input.member,
        capacity: input.capacity,
        reason: input.reason,
        profilesClosed: exit.closed,
      },
    });
    return this.view(auth);
  }

  /**
   * Closes one capacity for a member inside a transaction: their profiles
   * in it, those profiles' sessions, the exit record and the alumni profile.
   */
  private async close(
    work: SchoolDb,
    school: CareSchool,
    auth: AuthContext,
    input: {
      member: string;
      capacity: Capacity;
      reason: string;
      effectiveOn: string;
      note?: string;
      dateOfBirth?: string;
      sectionId?: string;
      position?: string;
    },
  ) {
    const member = await work.schoolMembership.findFirst({
      where: { id: input.member },
      select: {
        id: true,
        isActive: true,
        erasedAt: true,
        roles: {
          select: {
            id: true,
            isActive: true,
            role: { select: { code: true, baseRole: true, name: true } },
          },
        },
      },
    });
    if (!member) throw new NotFoundException("Not found.");
    rule(member.isActive && !member.erasedAt, "This person is no longer at the school.");
    const closing = member.roles.filter(
      (item) => item.isActive && capacityOf(item.role) === input.capacity,
    );
    rule(
      closing.length,
      input.capacity === "student"
        ? "This person isn't a current student."
        : "This person isn't current staff.",
    );
    // The school always keeps an active School Admin.
    if (closing.some((item) => item.role.code === "school-admin")) {
      const others = await work.membershipRole.count({
        where: {
          isActive: true,
          membershipId: { not: member.id },
          role: { code: "school-admin", isActive: true },
          membership: { isActive: true },
        },
      });
      rule(others > 0, "The school needs at least one other active School Admin first.");
    }
    const already = await work.memberExit.count({
      where: { membershipId: member.id, capacity: input.capacity, reversedAt: null },
    });
    rule(!already, "This exit is already recorded.");
    const closed = closing.map((item) => item.id);
    await work.membershipRole.updateMany({
      where: { id: { in: closed } },
      data: { isActive: false },
    });
    await endProfileSessions(work, closed);
    const exit = await work.memberExit.create({
      data: {
        schoolId: school.id,
        membershipId: member.id,
        capacity: input.capacity,
        reason: input.reason,
        effectiveOn: asDate(input.effectiveOn),
        sectionId: input.sectionId ?? null,
        lastPosition: (
          input.position ||
          (input.capacity === "staff"
            ? closing.map((item) => item.role.name).join(", ")
            : "")
        ).slice(0, 200),
        closedProfiles: closed,
        note: input.note ?? "",
        recordedByMembershipId: auth.membershipId,
      },
      select: { id: true },
    });
    const opened = await this.ensureProfile(work, school, auth, {
      member: member.id,
      capacity: input.capacity,
      batch: input.effectiveOn.slice(0, 4),
      dateOfBirth: input.dateOfBirth,
    });
    return { id: exit.id, closed: closed.length, opened };
  }

  /**
   * Creates the one alumni profile (or adds this capacity to it) and opens
   * the Alumni profile when allowed. Staff are adults; a student alumnus is
   * guardian-managed until an adult date of birth is verified.
   */
  async ensureProfile(
    work: SchoolDb,
    school: CareSchool,
    auth: AuthContext,
    input: {
      member: string;
      capacity: Capacity;
      batch: string;
      dateOfBirth?: string;
      confirmFirst?: boolean;
    },
  ) {
    const today = clockOf(school).today;
    const adult =
      input.capacity === "staff" ||
      (!!input.dateOfBirth && isAdult(input.dateOfBirth, today));
    const existing = await work.alumniProfile.findUnique({
      where: {
        schoolId_membershipId: { schoolId: school.id, membershipId: input.member },
      },
      select: { id: true, batch: true, adultVerifiedAt: true, dateOfBirth: true },
    });
    const verified = adult
      ? { adultVerifiedAt: new Date(), adultVerifiedBy: auth.membershipId }
      : {};
    let profileId: string;
    if (!existing) {
      profileId = (
        await work.alumniProfile.create({
          data: {
            schoolId: school.id,
            membershipId: input.member,
            batch: input.batch,
            dateOfBirth: input.dateOfBirth ? asDate(input.dateOfBirth) : null,
            ...verified,
          },
          select: { id: true },
        })
      ).id;
    } else {
      profileId = existing.id;
      await work.alumniProfile.update({
        where: { id: existing.id },
        data: {
          ...(existing.batch ? {} : { batch: input.batch }),
          ...(input.dateOfBirth && !existing.dateOfBirth
            ? { dateOfBirth: asDate(input.dateOfBirth) }
            : {}),
          ...(existing.adultVerifiedAt ? {} : verified),
        },
      });
    }
    const access = await syncAlumniAccess(work, school.id, input.member, {
      confirmFirst: input.confirmFirst,
    });
    if (access.opened)
      await notify(work, school.id, {
        recipient: input.member,
        role: "alumni",
        event: "welcome:" + profileId,
        title: "Welcome to the " + school.name + " alumni community",
        body: "Complete your alumni profile and choose what you share and how the school may contact you.",
        href: portal,
        context: profileId,
      });
    return access.opened;
  }

  // ---------- Rejoin ----------

  /**
   * Undoes an exit: the profiles it closed open again, and the alumni
   * profile pauses if no other exit is open. The record stays, reversed.
   */
  async rejoin(auth: AuthContext, exitId: string, meta: RequestMeta) {
    const school = await clientSchool(this.prisma, auth);
    const scoped = this.prisma.forRequest(auth);
    const exit = await scoped.$transaction(async (tx) => {
      const work = tx as unknown as SchoolDb;
      await lockSchool(work, school.id, "lifecycle");
      const row = await work.memberExit.findFirst({
        where: { id: exitId },
        select: {
          id: true,
          membershipId: true,
          capacity: true,
          reversedAt: true,
          closedProfiles: true,
          member: { select: { isActive: true, erasedAt: true } },
        },
      });
      if (!row) throw new NotFoundException("Not found.");
      rule(!row.reversedAt, "They have already rejoined.");
      rule(
        row.member.isActive && !row.member.erasedAt,
        "This person's records were erased, so they can't rejoin. Add them again.",
      );
      await work.memberExit.update({
        where: { id: row.id },
        data: { reversedAt: new Date(), reversedByMembershipId: auth.membershipId },
      });
      const profiles = Array.isArray(row.closedProfiles)
        ? (row.closedProfiles as string[])
        : [];
      await work.membershipRole.updateMany({
        where: { id: { in: profiles }, membershipId: row.membershipId },
        data: { isActive: true },
      });
      await syncAlumniAccess(work, school.id, row.membershipId);
      return row;
    });
    await this.audit.record({
      action: "lifecycle.rejoined",
      ...auditActor(auth, meta),
      detail: { exit: exit.id, member: exit.membershipId, capacity: exit.capacity },
    });
    return this.view(auth);
  }
}

