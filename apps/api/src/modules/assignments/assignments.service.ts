import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { AuditService } from "../../common/audit.service";
import { offlineMadeAt } from "../../common/offline/made-at";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import { PrismaService } from "../../database/prisma.service";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import { AcademicsService } from "../academics/academics.service";
import { schoolClock } from "../attendance/leave.service";
import type {
  AcademicSchool,
  AcademicState,
  AssignmentActor,
  Submission,
} from "../attendance/lms/academic";
import {
  reviewAssignment,
  saveAssignment,
  submitAssignment,
} from "../attendance/lms/assignment-model";

export type WorkChange = {
  table: "assignments" | "submissions";
  record: Record<string, unknown>;
};

const asDate = (value: string) => new Date(value + "T00:00:00Z");
const key = (item: Submission) => item.assignment + "|" + item.student;

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Longest values the database keeps. */
const limits = { title: 200, instructions: 5000, text: 20000, feedback: 2000 };

/**
 * Assignments, submissions and grading for a client school, following the
 * LMS assignment model (copied unchanged into ../attendance/lms). Changes
 * arrive as the records the web app changed and are turned back into the
 * LMS command each stands for (save an assignment, save or submit work,
 * grade or ask for a revision), run here for the signed-in profile with
 * the school's date. Demo schools keep their records in the browser.
 */
@Injectable()
export class AssignmentsService {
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

  async apply(auth: AuthContext, changes: WorkChange[], meta: RequestMeta) {
    const school = await this.school(auth);
    if (!changes.length) throw new BadRequestException("Nothing to save.");
    const today = schoolClock(school.timeZone).date;
    const schoolId = auth.schoolId!;
    const actor = {
      role: auth.support ? "school-admin" : auth.role,
      school: school.slug,
      person: auth.membershipId ?? school.slug + "-admin",
    } as AssignmentActor;
    const can = (permission: string) => {
      if (!auth.permissions.has(permission))
        throw new ForbiddenException("You don't have access to this.");
    };
    const short = (value: string, max: number) => {
      if (value.length > max)
        throw new BadRequestException("That value is too long.");
      return value;
    };
    const actions: string[] = [];
    await this.prisma.forRequest(auth).$transaction(
      async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        // One writer per school at a time, so the rules see current data.
        await scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${schoolId}, 0))`;
        const before = (await this.academics.load(scoped)) as AcademicSchool;
        let state: AcademicState = {
          version: 1,
          schools: { [school.slug]: before },
        };
        for (const change of changes) {
          const record = (change.record ?? {}) as Record<string, unknown>;
          const text = (field: string) => String(record[field] ?? "");
          if (change.table === "assignments") {
            can("assignments.manage");
            const id = text("id");
            const existing = before.assignments.some((item) => item.id === id);
            // The device's own ID is kept, so homework set offline and sent
            // twice is still one record.
            const keep =
              existing ||
              (uuid.test(id) &&
                !(await this.prisma.db.assignment.findUnique({
                  where: { id },
                  select: { id: true },
                })));
            state = this.rules(() =>
              saveAssignment(state, actor, {
                id: keep ? id : randomUUID(),
                allocation: text("allocation"),
                title: short(text("title"), limits.title),
                instructions: short(text("instructions"), limits.instructions),
                due: text("due"),
                maximum: Number(record.maximum),
                published: record.published === true,
              }),
            );
            actions.push(existing ? "assignment.edited" : "assignment.set");
          } else if (change.table === "submissions") {
            const status = text("status");
            if (auth.role === "student" && !auth.support) {
              can("assignments.submit");
              const final = status === "Submitted";
              state = this.rules(() =>
                submitAssignment(
                  state,
                  actor,
                  text("assignment"),
                  short(text("text"), limits.text),
                  final,
                  today,
                ),
              );
              actions.push(final ? "work.submitted" : "work.saved");
            } else if (auth.role === "teacher" && !auth.support) {
              can("assignments.manage");
              const grade = status === "Graded";
              if (!grade && status !== "Revision required")
                throw new BadRequestException("This change isn't allowed.");
              state = this.rules(() =>
                reviewAssignment(
                  state,
                  actor,
                  text("assignment"),
                  text("student"),
                  short(text("feedback"), limits.feedback),
                  grade ? Number(record.marks) : undefined,
                ),
              );
              actions.push(grade ? "work.graded" : "work.revision");
            } else
              throw new ForbiddenException("You don't have access to this.");
          } else throw new BadRequestException("Unknown record type.");
        }
        await this.persist(
          scoped,
          schoolId,
          auth.membershipId!,
          before,
          state.schools[school.slug],
        );
      },
      { timeout: 30_000 },
    );
    await this.audit.record({
      action: "assignments.changed",
      ...auditActor(auth, meta),
      detail: { actions: [...new Set(actions)] },
    });
    return this.academics.view(auth);
  }

  /** Writes what the LMS commands changed: never duplicates a submission. */
  private async persist(
    scoped: SchoolDb,
    schoolId: string,
    me: string,
    before: AcademicSchool,
    after: AcademicSchool,
  ) {
    for (const item of after.assignments) {
      const old = before.assignments.find((row) => row.id === item.id);
      if (old && JSON.stringify(old) === JSON.stringify(item)) continue;
      const data = {
        teacherAssignmentId: item.allocation,
        title: item.title,
        instructions: item.instructions,
        dueOn: asDate(item.due),
        maximum: item.maximum,
        published: item.published,
        savedByMembershipId: me,
      };
      if (old) await scoped.assignment.update({ where: { id: item.id }, data });
      else
        await scoped.assignment.create({
          data: { id: item.id, schoolId, ...data },
        });
    }
    const now = new Date();
    for (const item of after.submissions) {
      const old = before.submissions.find((row) => key(row) === key(item));
      if (old && JSON.stringify(old) === JSON.stringify(item)) continue;
      const reviewed =
        item.status === "Graded" || item.status === "Revision required";
      const data = {
        text: item.text,
        status: item.status,
        marks: item.marks ?? null,
        feedback: item.feedback ?? null,
        ...(item.status === "Submitted" && old?.status !== "Submitted"
          ? { submittedAt: now, writtenAt: offlineMadeAt() }
          : {}),
        ...(reviewed ? { reviewedByMembershipId: me, reviewedAt: now } : {}),
      };
      await scoped.submission.upsert({
        where: {
          schoolId_assignmentId_studentMembershipId: {
            schoolId,
            assignmentId: item.assignment,
            studentMembershipId: item.student,
          },
        },
        update: data,
        create: {
          schoolId,
          assignmentId: item.assignment,
          studentMembershipId: item.student,
          ...data,
        },
      });
    }
  }
}

