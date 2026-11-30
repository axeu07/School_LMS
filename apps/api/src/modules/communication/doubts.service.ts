import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { AuditService } from "../../common/audit.service";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import { PrismaService } from "../../database/prisma.service";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import { AcademicsService } from "../academics/academics.service";
import type { AcademicSchool, AssignmentActor } from "../attendance/lms/academic";
import { activeAllocations } from "../attendance/lms/assignment-model";
import {
  answerDoubt,
  postDoubt,
  toggleDoubtVote,
  type Doubt,
  type DoubtState,
} from "../attendance/lms/doubt-model";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The anonymous doubt board (doubt-model.ts) for a client school. Students
 * post and upvote doubts for their classes; teachers answer them. Nobody
 * else ever receives a doubt's author or its voters: a student sees only
 * that a doubt is their own and whether they voted.
 */
@Injectable()
export class DoubtsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly academics: AcademicsService,
  ) {}

  private async school(auth: AuthContext) {
    const school = await this.prisma.db.school.findUniqueOrThrow({
      where: { id: auth.schoolId! },
      select: { slug: true, isDemo: true },
    });
    if (school.isDemo)
      throw new ConflictException("Demo schools keep their records in the browser demo.");
    return school;
  }

  private actor(auth: AuthContext, slug: string) {
    return {
      role: auth.support ? "school-admin" : auth.role,
      school: slug,
      person: auth.membershipId ?? slug + "-admin",
    } as AssignmentActor;
  }

  async load(scoped: SchoolDb): Promise<Doubt[]> {
    const rows = await scoped.doubt.findMany({ orderBy: { created: "asc" } });
    return rows.map((row) => ({
      id: row.id,
      section: row.sectionId,
      subject: row.subjectId,
      text: row.text,
      author: row.authorMembershipId,
      votes: row.votes as string[],
      created: row.created.toISOString(),
      status: row.status as Doubt["status"],
      reply: row.reply,
    }));
  }

  /** Doubts in the profile's classes, with authors and voters hidden. */
  async view(auth: AuthContext): Promise<Doubt[]> {
    const school = await this.school(auth);
    const me = this.actor(auth, school.slug).person;
    const scoped = this.prisma.forRequest(auth);
    const [doubts, visible] = await Promise.all([
      this.load(scoped),
      this.academics.view(auth),
    ]);
    const sections = new Set(
      auth.role === "school-admin" || auth.support
        ? visible.sections.map((item) => item.id)
        : (visible.allocations as { section: string }[]).map((item) => item.section),
    );
    return doubts
      .filter((item) => sections.has(item.section))
      .map((item) => ({
        ...item,
        author: item.author === me ? me : "",
        votes: item.votes.map((vote, index) =>
          vote === me ? me : "anonymous-" + index,
        ),
      }));
  }

  async apply(
    auth: AuthContext,
    changes: { record?: Record<string, unknown> }[],
    meta: RequestMeta,
  ) {
    const school = await this.school(auth);
    if (!changes.length) throw new BadRequestException("Nothing to save.");
    const schoolId = auth.schoolId!;
    const actor = this.actor(auth, school.slug);
    const me = actor.person;
    const can = (permission: string) => {
      if (!auth.permissions.has(permission))
        throw new ForbiddenException("You don't have access to this.");
    };
    const rules = <T>(run: () => T): T => {
      try {
        return run();
      } catch (error) {
        if (error instanceof HttpException) throw error;
        if (error instanceof Error) throw new BadRequestException(error.message);
        throw error;
      }
    };
    const actions: string[] = [];
    await this.prisma.forRequest(auth).$transaction(async (tx) => {
      const scoped = tx as unknown as SchoolDb;
      await scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${schoolId}, 0))`;
      const records = (await this.academics.load(scoped)) as unknown as AcademicSchool;
      const before = await this.load(scoped);
      let state: DoubtState = { version: 1, schools: { [school.slug]: before } };
      const current = () => state.schools[school.slug];
      for (const change of changes) {
        const record = (change.record ?? {}) as Record<string, unknown>;
        const id = String(record.id ?? "");
        const existing = current().find((item) => item.id === id);
        if (!existing) {
          can("doubts.post");
          const allocation = activeAllocations(records, actor).find(
            (item) =>
              item.section === String(record.section ?? "") &&
              item.subject === String(record.subject ?? ""),
          );
          state = rules(() =>
            postDoubt(
              state,
              records,
              actor,
              allocation?.id ?? "",
              String(record.text ?? ""),
              uuid.test(id) ? id : randomUUID(),
              new Date().toISOString(),
            ),
          );
          actions.push("doubt.posted");
          continue;
        }
        const votes = Array.isArray(record.votes) ? record.votes.map(String) : [];
        if (votes.includes(me) !== existing.votes.includes(me)) {
          can("doubts.post");
          state = rules(() => toggleDoubtVote(state, records, actor, id));
          actions.push("doubt.voted");
        }
        const status = String(record.status ?? existing.status);
        const reply = String(record.reply ?? "");
        if (status !== existing.status || reply.trim() !== existing.reply) {
          can("doubts.answer");
          state = rules(() =>
            answerDoubt(state, records, actor, id, reply.slice(0, 2000), status === "Answered in class"),
          );
          actions.push("doubt.answered");
        }
      }
      for (const row of current()) {
        const old = before.find((item) => item.id === row.id);
        if (old && JSON.stringify(old) === JSON.stringify(row)) continue;
        const data = {
          sectionId: row.section,
          subjectId: row.subject,
          text: row.text,
          authorMembershipId: row.author,
          votes: row.votes,
          created: new Date(row.created),
          status: row.status,
          reply: row.reply,
        };
        await scoped.doubt.upsert({
          where: { schoolId_id: { schoolId, id: row.id } },
          update: data,
          create: { schoolId, id: row.id, ...data },
        });
      }
    });
    // Posts and votes are anonymous, so they are audited without the student.
    const anonymous = actions.every((item) => item !== "doubt.answered");
    await this.audit.record({
      action: "doubts.changed",
      ...(anonymous ? { schoolId } : auditActor(auth, meta)),
      detail: { actions: [...new Set(actions)] },
    });
    return this.view(auth);
  }
}
