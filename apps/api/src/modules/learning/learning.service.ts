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
import { Prisma } from "../../generated/prisma/client";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import { AcademicsService } from "../academics/academics.service";
import { schoolClock } from "../attendance/leave.service";
import {
  currentEnrollment,
  type AcademicSchool,
  type AssignmentActor,
} from "../attendance/lms/academic";
import { activeAllocations } from "../attendance/lms/assignment-model";
import { attendanceRoster } from "../attendance/lms/attendance-model";
import {
  answerQuestion,
  closeTest,
  localDateTime,
  removeContent,
  removeQuestion,
  saveChapter,
  saveMaterial,
  saveQuestion,
  saveTest,
  saveTopic,
  startAttempt,
  submitAttempt,
  testStatus,
  type Attempt,
  type Chapter,
  type Exam,
  type LearningSchool,
  type LearningState,
  type Mark,
  type Material,
  type OnlineTest,
  type Question,
  type Topic,
} from "../attendance/lms/learning-model";
import { saveExam, saveMarks } from "../attendance/lms/results-model";

export type LearningTable = keyof LearningSchool;
export type LearningChange = {
  table: LearningTable;
  record?: Record<string, unknown>;
  remove?: string;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day = (date: Date) => date.toISOString().slice(0, 10);
const asDate = (value: string) => new Date(value + "T00:00:00Z");
const attemptKey = (item: Attempt) => item.test + "|" + item.student;
const markKey = (item: Mark) =>
  item.exam + "|" + item.student + "|" + item.subject;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Longest values the database keeps. */
const limits = {
  title: 200,
  body: 20000,
  url: 2000,
  question: 2000,
  option: 500,
  exam: 120,
};

const empty = (): LearningSchool => ({
  chapters: [],
  topics: [],
  materials: [],
  questions: [],
  tests: [],
  attempts: [],
  exams: [],
  marks: [],
});

/* ---------- The school's clock ---------- */

const minutes = (stamp: string) => {
  const [date, time] = stamp.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  return Date.UTC(y, m - 1, d, h, mi);
};

/** The instant a school-local "YYYY-MM-DDTHH:mm" stands for. */
export function instantOf(stamp: string, timeZone: string) {
  let guess = minutes(stamp);
  for (let round = 0; round < 3; round += 1) {
    const shown = schoolClock(timeZone, new Date(guess)).stamp;
    const drift = minutes(shown) - minutes(stamp);
    if (!drift) break;
    guess -= drift;
  }
  return new Date(guess);
}

/**
 * The LMS compares test times with the machine's local clock. On the
 * server, test times are moved into the server's local time before a rule
 * runs and back into the school's time afterwards, so opening, closing and
 * time limits follow School.timeZone whatever the server's time zone.
 */
function shiftTests(
  learning: LearningSchool,
  move: (stamp: string) => string,
): LearningSchool {
  return {
    ...learning,
    tests: learning.tests.map((test) => ({
      ...test,
      opens: move(test.opens),
      closes: move(test.closes),
    })),
  };
}

/**
 * Course content, question bank, online tests and exam results for a
 * client school, following the LMS learning and results models (copied
 * unchanged into ../attendance/lms). Changes arrive as the records the web
 * app changed and are turned back into the LMS command each stands for,
 * run for the signed-in profile with the server's clock. Answer keys and
 * unpublished results are never sent to students or parents.
 */
@Injectable()
export class LearningService {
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

  /** Everything, unfiltered, in the LMS shape (test times school-local). */
  async load(scoped: SchoolDb): Promise<LearningSchool> {
    const order = { orderBy: { createdAt: "asc" as const } };
    const [chapters, topics, materials, questions, tests, attempts, exams, marks] =
      await Promise.all([
        scoped.chapter.findMany(order),
        scoped.topic.findMany(order),
        scoped.material.findMany(order),
        scoped.question.findMany(order),
        scoped.onlineTest.findMany(order),
        scoped.testAttempt.findMany(order),
        scoped.exam.findMany(order),
        scoped.examMark.findMany(order),
      ]);
    return {
      chapters: chapters.map((item) => ({
        id: item.id,
        subject: item.subjectId,
        title: item.title,
        order: item.order,
      })),
      topics: topics.map((item) => ({
        id: item.id,
        chapter: item.chapterId,
        title: item.title,
      })),
      materials: materials.map((item) => ({
        id: item.id,
        topic: item.topicId,
        kind: item.kind as Material["kind"],
        title: item.title,
        body: item.body,
        url: item.url,
      })),
      questions: questions.map((item) => ({
        id: item.id,
        subject: item.subjectId,
        topic: item.topicId,
        text: item.text,
        options: item.options as string[],
        answer: item.answer,
        difficulty: item.difficulty as Question["difficulty"],
      })),
      tests: tests.map((item) => ({
        id: item.id,
        allocation: item.teacherAssignmentId,
        title: item.title,
        questions: item.questionIds as string[],
        duration: item.duration,
        opens: item.opens,
        closes: item.closes,
        published: item.published,
      })),
      attempts: attempts.map((item) => ({
        test: item.testId,
        student: item.studentMembershipId,
        answers: item.answers as Record<string, number>,
        started: item.startedAt.toISOString(),
        submitted: item.submittedAt?.toISOString() ?? "",
      })),
      exams: exams.map((item) => ({
        id: item.id,
        year: item.academicYearId,
        name: item.name,
        date: day(item.date),
        maximum: item.maximum,
        published: item.published,
      })),
      marks: marks.map((item) => ({
        exam: item.examId,
        student: item.studentMembershipId,
        subject: item.subjectId,
        marks: item.marks,
      })),
    };
  }

  // ---------- Reading ----------

  /**
   * What this profile may see. The School Admin sees everything. A teacher
   * sees content and tests in their classes (with answer keys), their own
   * draft tests, their students' attempts, and marks that are published,
   * their own class and subject's, or (read only) any subject's in a class
   * they coordinate. A student or parent sees published
   * tests for the learner's class, their own attempts and published exam
   * marks; a question's answer key only once every test using it has
   * closed. Nothing is sent for a module that is switched off.
   */
  async view(auth: AuthContext): Promise<LearningSchool> {
    const school = await this.school(auth);
    const scoped = this.prisma.forRequest(auth);
    const [learning, visible] = await Promise.all([
      this.load(scoped),
      this.academics.view(auth),
    ]);
    const filtered =
      auth.roles.includes("school-admin") || auth.support
        ? learning
        : this.filter(auth, learning, visible as AcademicSchool, school.timeZone);
    const on = (key: string) => auth.modules.has(key);
    const content = on("courses") || on("online-tests");
    return {
      chapters: content ? filtered.chapters : [],
      topics: content ? filtered.topics : [],
      materials: on("courses") ? filtered.materials : [],
      questions: on("online-tests") ? filtered.questions : [],
      tests: on("online-tests") ? filtered.tests : [],
      attempts: on("online-tests") ? filtered.attempts : [],
      exams: on("results") ? filtered.exams : [],
      marks: on("results") ? filtered.marks : [],
    };
  }

  private filter(
    auth: AuthContext,
    learning: LearningSchool,
    visible: AcademicSchool,
    timeZone: string,
  ): LearningSchool {
    const me = auth.membershipId ?? "";
    const allocations = new Map(visible.allocations.map((a) => [a.id, a]));
    const subjects = new Set(visible.allocations.map((a) => a.subject));
    const students = new Set(visible.students.map((s) => s.id));
    const chapters = learning.chapters.filter((c) => subjects.has(c.subject));
    const chapterIds = new Set(chapters.map((c) => c.id));
    const topics = learning.topics.filter((t) => chapterIds.has(t.chapter));
    const topicIds = new Set(topics.map((t) => t.id));
    const materials = learning.materials.filter((m) => topicIds.has(m.topic));
    const examPublished = new Map(learning.exams.map((e) => [e.id, e.published]));
    const now = new Date();
    const status = (test: OnlineTest) =>
      testStatus(
        {
          ...test,
          opens: localDateTime(instantOf(test.opens, timeZone)),
          closes: localDateTime(instantOf(test.closes, timeZone)),
        },
        now,
      );

    if (auth.role === "teacher") {
      const mine = visible.allocations.filter((a) => a.teacher === me);
      const mySubjects = new Set(mine.map((a) => a.subject));
      const myClasses = new Set(mine.map((a) => a.subject + "|" + a.section));
      // A class teacher sees every subject's marks for their class, read
      // only: entering marks still needs the allocation, publishing the
      // School Admin.
      const coordinated = new Set(
        visible.sections.filter((x) => x.coordinator === me).map((x) => x.id),
      );
      const tests = learning.tests.filter(
        (t) =>
          allocations.has(t.allocation) &&
          (t.published || allocations.get(t.allocation)!.teacher === me),
      );
      const testIds = new Set(tests.map((t) => t.id));
      const inTests = new Set(tests.flatMap((t) => t.questions));
      const sectionsOf = (student: string) =>
        visible.enrollments
          .filter((e) => e.student === student)
          .map((e) => e.section);
      return {
        chapters,
        topics,
        materials,
        questions: learning.questions.filter(
          (q) => mySubjects.has(q.subject) || inTests.has(q.id),
        ),
        tests,
        attempts: learning.attempts.filter(
          (a) => testIds.has(a.test) && students.has(a.student),
        ),
        exams: learning.exams,
        marks: learning.marks.filter(
          (m) =>
            students.has(m.student) &&
            (examPublished.get(m.exam) ||
              sectionsOf(m.student).some(
                (section) =>
                  coordinated.has(section) ||
                  myClasses.has(m.subject + "|" + section),
              )),
        ),
      };
    }

    if (auth.role === "student" || auth.role === "parent") {
      const tests = learning.tests.filter(
        (t) => t.published && allocations.has(t.allocation),
      );
      const testIds = new Set(tests.map((t) => t.id));
      // A key stays hidden while any test using the question isn't closed.
      const hidden = new Set(
        learning.tests
          .filter((t) => status(t) !== "Closed")
          .flatMap((t) => t.questions),
      );
      const attempts = learning.attempts.filter(
        (a) => testIds.has(a.test) && students.has(a.student),
      );
      const started = new Set(attempts.map((a) => a.test));
      const showing = new Set(
        tests
          .filter((t) => status(t) !== "Upcoming" || started.has(t.id))
          .flatMap((t) => t.questions),
      );
      return {
        chapters,
        topics,
        materials,
        questions: learning.questions.flatMap((q) => {
          if (!hidden.has(q.id))
            return subjects.has(q.subject) || showing.has(q.id) ? [q] : [];
          return showing.has(q.id) ? [{ ...q, answer: -1 }] : [];
        }),
        tests,
        attempts,
        exams: learning.exams,
        marks: learning.marks.filter(
          (m) => students.has(m.student) && examPublished.get(m.exam),
        ),
      };
    }
    return empty();
  }

  // ---------- Changes ----------

  async apply(
    auth: AuthContext,
    changes: LearningChange[],
    meta: RequestMeta,
  ) {
    const school = await this.school(auth);
    if (!changes.length) throw new BadRequestException("Nothing to save.");
    const { timeZone, slug } = school;
    const schoolId = auth.schoolId!;
    const me = auth.membershipId ?? "";
    const actor = {
      role: auth.support ? "school-admin" : auth.role,
      school: slug,
      person: me || slug + "-admin",
    } as AssignmentActor;
    const can = (permission: string, ...modules: string[]) => {
      if (!auth.permissions.has(permission))
        throw new ForbiddenException("You don't have access to this.");
      if (!modules.some((key) => auth.modules.has(key)))
        throw new ForbiddenException(
          "This module isn't switched on for your school.",
        );
    };
    const short = (value: string, max: number) => {
      if (value.length > max)
        throw new BadRequestException("That value is too long.");
      return value;
    };
    const toServer = (stamp: string) =>
      localDateTime(instantOf(stamp, timeZone));
    const toSchool = (stamp: string) =>
      schoolClock(timeZone, new Date(stamp)).stamp;
    const actions: string[] = [];

    await this.prisma.forRequest(auth).$transaction(
      async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        // One writer per school at a time, so the rules see current data.
        await scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${schoolId}, 0))`;
        const doc = (await this.academics.load(scoped)) as AcademicSchool;
        const before = await this.load(scoped);
        let state: LearningState = {
          version: 1,
          schools: { [slug]: shiftTests(before, toServer) },
        };
        const current = () => state.schools[slug];
        // New records keep the browser's ID when it is a fresh UUID, so
        // records made together can refer to each other.
        const fresh = new Map<string, string>();
        const idFor = async (
          table: "chapter" | "topic" | "material" | "question" | "onlineTest" | "exam",
          id: string,
          exists: boolean,
        ) => {
          if (exists) return id;
          if (fresh.has(id)) return fresh.get(id)!;
          const taken =
            !uuid.test(id) ||
            !!(await (
              this.prisma.db[table] as unknown as {
                findUnique: (args: object) => Promise<unknown>;
              }
            ).findUnique({ where: { id }, select: { id: true } }));
          const next = taken ? randomUUID() : id;
          fresh.set(id, next);
          return next;
        };
        const ref = (id: string) => fresh.get(id) ?? id;
        const text = (record: Record<string, unknown>, field: string) =>
          String(record[field] ?? "");
        const now = new Date();
        const marks: Record<string, unknown>[] = [];

        for (const change of changes) {
          const record = (change.record ?? {}) as Record<string, unknown>;
          const id = text(record, "id");
          const has = (rows: { id: string }[]) => rows.some((row) => row.id === id);
          switch (change.table) {
            case "chapters":
            case "topics":
            case "materials": {
              can(
                "courses.manage",
                ...(change.table === "materials"
                  ? ["courses"]
                  : ["courses", "online-tests"]),
              );
              if (change.remove !== undefined) {
                state = this.rules(() =>
                  removeContent(
                    state,
                    doc,
                    actor,
                    change.table as "chapters",
                    String(change.remove),
                  ),
                );
                actions.push(change.table + ".removed");
                break;
              }
              if (change.table === "chapters") {
                const value: Chapter = {
                  id: await idFor("chapter", id, has(current().chapters)),
                  subject: text(record, "subject"),
                  title: short(text(record, "title"), limits.title),
                  order: Number(record.order),
                };
                state = this.rules(() => saveChapter(state, doc, actor, value));
              } else if (change.table === "topics") {
                const value: Topic = {
                  id: await idFor("topic", id, has(current().topics)),
                  chapter: ref(text(record, "chapter")),
                  title: short(text(record, "title"), limits.title),
                };
                state = this.rules(() => saveTopic(state, doc, actor, value));
              } else {
                const value: Material = {
                  id: await idFor("material", id, has(current().materials)),
                  topic: ref(text(record, "topic")),
                  kind: text(record, "kind") as Material["kind"],
                  title: short(text(record, "title"), limits.title),
                  body: short(text(record, "body"), limits.body),
                  url: short(text(record, "url"), limits.url),
                };
                state = this.rules(() => saveMaterial(state, doc, actor, value));
              }
              actions.push(change.table + ".saved");
              break;
            }
            case "questions": {
              can("assessments.manage", "online-tests");
              if (change.remove !== undefined) {
                state = this.rules(() =>
                  removeQuestion(state, doc, actor, String(change.remove)),
                );
                actions.push("question.removed");
                break;
              }
              const options = Array.isArray(record.options)
                ? record.options.map((item) => short(String(item), limits.option))
                : [];
              const value: Question = {
                id: await idFor("question", id, has(current().questions)),
                subject: text(record, "subject"),
                topic: ref(text(record, "topic")),
                text: short(text(record, "text"), limits.question),
                options,
                answer: Number(record.answer),
                difficulty: text(record, "difficulty") as Question["difficulty"],
              };
              state = this.rules(() => saveQuestion(state, doc, actor, value));
              actions.push("question.saved");
              break;
            }
            case "tests": {
              can("assessments.manage", "online-tests");
              const existing = current().tests.find((item) => item.id === id);
              const value: OnlineTest = {
                id: await idFor("onlineTest", id, !!existing),
                allocation: text(record, "allocation"),
                title: short(text(record, "title"), limits.title),
                questions: Array.isArray(record.questions)
                  ? record.questions.map((item) => ref(String(item)))
                  : [],
                duration: Number(record.duration),
                opens: toServer(text(record, "opens")),
                closes: toServer(text(record, "closes")),
                published: record.published === true,
              };
              // "Close now": only the closing time moved earlier on an open test.
              const closing =
                !!existing &&
                testStatus(existing, now) === "Open" &&
                value.closes < existing.closes &&
                same(
                  { ...existing, opens: "", closes: "" },
                  { ...value, opens: "", closes: "" },
                );
              state = this.rules(() =>
                closing
                  ? closeTest(state, doc, actor, id, now)
                  : saveTest(state, doc, actor, value),
              );
              actions.push(closing ? "test.closed" : "test.saved");
              break;
            }
            case "attempts": {
              can("assessments.attempt", "online-tests");
              const test = ref(text(record, "test"));
              const mine = () =>
                current().attempts.find(
                  (item) => item.test === test && item.student === actor.person,
                );
              if (!mine()) {
                state = this.rules(() =>
                  startAttempt(state, doc, actor, test, now),
                );
                actions.push("attempt.started");
              }
              const answers =
                record.answers && typeof record.answers === "object"
                  ? (record.answers as Record<string, unknown>)
                  : {};
              for (const [question, choice] of Object.entries(answers)) {
                if (mine()?.answers[question] === choice) continue;
                state = this.rules(() =>
                  answerQuestion(state, doc, actor, test, question, Number(choice), now),
                );
                actions.push("attempt.answered");
              }
              if (record.submitted && !mine()?.submitted) {
                state = this.rules(() => submitAttempt(state, doc, actor, test, now));
                actions.push("attempt.submitted");
              }
              break;
            }
            case "exams": {
              can("results.publish", "results");
              const existing = current().exams.find((item) => item.id === id);
              const value: Exam = {
                id: await idFor("exam", id, !!existing),
                year: text(record, "year"),
                name: short(text(record, "name"), limits.exam),
                date: text(record, "date"),
                maximum: Number(record.maximum),
                published: record.published === true,
              };
              state = this.rules(() => saveExam(state, doc, actor, value));
              actions.push(
                existing && existing.published !== value.published
                  ? value.published
                    ? "results.published"
                    : "results.unpublished"
                  : "exam.saved",
              );
              break;
            }
            case "marks":
              can("results.publish", "results");
              marks.push(record);
              break;
            default:
              throw new BadRequestException("Unknown record type.");
          }
        }

        // Mark sheets: each exam, subject and section is saved as a whole
        // (saveMarks), with unchanged rows taken from the saved sheet.
        const sheets = new Map<string, Record<string, unknown>[]>();
        for (const record of marks) {
          const student = String(record.student ?? "");
          const section = currentEnrollment(doc, student)?.section ?? "";
          const key = [ref(String(record.exam ?? "")), String(record.subject ?? ""), section].join("|");
          sheets.set(key, [...(sheets.get(key) ?? []), record]);
        }
        for (const [key, rows] of sheets) {
          const [exam, subject, section] = key.split("|");
          const allocation = activeAllocations(doc, actor).find(
            (item) => item.subject === subject && item.section === section,
          );
          if (!allocation)
            throw new BadRequestException("Choose one of your teaching allocations.");
          const entries: Record<string, string> = {};
          for (const student of attendanceRoster(doc, section)) {
            const sent = rows.find((row) => row.student === student.id);
            const saved = current().marks.find(
              (item) =>
                item.exam === exam &&
                item.student === student.id &&
                item.subject === subject,
            );
            const value = sent ? sent.marks : saved?.marks;
            entries[student.id] =
              value === null ? "AB" : value === undefined ? "" : String(value);
          }
          state = this.rules(() =>
            saveMarks(state, doc, actor, exam, allocation.id, entries),
          );
          actions.push("marks.saved");
        }

        await this.persist(
          scoped,
          schoolId,
          me,
          before,
          shiftTests(current(), toSchool),
        );
      },
      { timeout: 30_000 },
    );
    await this.audit.record({
      action: "learning.changed",
      ...auditActor(auth, meta),
      detail: { actions: [...new Set(actions)] },
    });
    return this.view(auth);
  }

  /** Writes what the LMS commands changed, parents before children. */
  private async persist(
    db: SchoolDb,
    schoolId: string,
    me: string,
    before: LearningSchool,
    after: LearningSchool,
  ) {
    const changed = <T extends { id: string }>(table: keyof LearningSchool) =>
      (after[table] as unknown as T[]).filter((row) => {
        const old = (before[table] as unknown as T[]).find((item) => item.id === row.id);
        return !old || !same(old, row);
      });
    const removed = (table: keyof LearningSchool) =>
      (before[table] as unknown as { id: string }[])
        .filter((row) => !(after[table] as unknown as { id: string }[]).some((item) => item.id === row.id))
        .map((row) => row.id);
    const exists = (table: keyof LearningSchool, id: string) =>
      (before[table] as unknown as { id: string }[]).some((row) => row.id === id);

    // Removals, children first.
    const goneMaterials = removed("materials");
    const goneQuestions = removed("questions");
    const goneTopics = removed("topics");
    const goneChapters = removed("chapters");
    if (goneMaterials.length) await db.material.deleteMany({ where: { id: { in: goneMaterials } } });
    if (goneQuestions.length) await db.question.deleteMany({ where: { id: { in: goneQuestions } } });
    if (goneTopics.length) await db.topic.deleteMany({ where: { id: { in: goneTopics } } });
    if (goneChapters.length) await db.chapter.deleteMany({ where: { id: { in: goneChapters } } });

    for (const row of changed<Chapter>("chapters")) {
      const data = { subjectId: row.subject, title: row.title, order: row.order };
      if (exists("chapters", row.id)) await db.chapter.update({ where: { id: row.id }, data });
      else await db.chapter.create({ data: { id: row.id, schoolId, ...data } });
    }
    for (const row of changed<Topic>("topics")) {
      const data = { chapterId: row.chapter, title: row.title };
      if (exists("topics", row.id)) await db.topic.update({ where: { id: row.id }, data });
      else await db.topic.create({ data: { id: row.id, schoolId, ...data } });
    }
    for (const row of changed<Material>("materials")) {
      const data = { topicId: row.topic, kind: row.kind, title: row.title, body: row.body, url: row.url };
      if (exists("materials", row.id)) await db.material.update({ where: { id: row.id }, data });
      else await db.material.create({ data: { id: row.id, schoolId, ...data } });
    }
    for (const row of changed<Question>("questions")) {
      const data = {
        subjectId: row.subject,
        topicId: row.topic,
        text: row.text,
        options: row.options,
        answer: row.answer,
        difficulty: row.difficulty,
      };
      if (exists("questions", row.id)) await db.question.update({ where: { id: row.id }, data });
      else await db.question.create({ data: { id: row.id, schoolId, ...data } });
    }
    for (const row of changed<OnlineTest>("tests")) {
      const data = {
        teacherAssignmentId: row.allocation,
        title: row.title,
        questionIds: row.questions,
        duration: row.duration,
        opens: row.opens,
        closes: row.closes,
        published: row.published,
      };
      if (exists("tests", row.id)) await db.onlineTest.update({ where: { id: row.id }, data });
      else await db.onlineTest.create({ data: { id: row.id, schoolId, ...data } });
    }
    for (const row of after.attempts) {
      const old = before.attempts.find((item) => attemptKey(item) === attemptKey(row));
      if (old && same(old, row)) continue;
      const data = {
        answers: row.answers as Prisma.InputJsonValue,
        startedAt: new Date(row.started),
        submittedAt: row.submitted ? new Date(row.submitted) : null,
      };
      await db.testAttempt.upsert({
        where: {
          schoolId_testId_studentMembershipId: {
            schoolId,
            testId: row.test,
            studentMembershipId: row.student,
          },
        },
        update: data,
        create: { schoolId, testId: row.test, studentMembershipId: row.student, ...data },
      });
    }
    for (const row of changed<Exam>("exams")) {
      const data = {
        academicYearId: row.year,
        name: row.name,
        date: asDate(row.date),
        maximum: row.maximum,
        published: row.published,
      };
      if (exists("exams", row.id)) await db.exam.update({ where: { id: row.id }, data });
      else await db.exam.create({ data: { id: row.id, schoolId, ...data } });
    }
    for (const row of after.marks) {
      const old = before.marks.find((item) => markKey(item) === markKey(row));
      if (old && same(old, row)) continue;
      await db.examMark.upsert({
        where: {
          schoolId_examId_studentMembershipId_subjectId: {
            schoolId,
            examId: row.exam,
            studentMembershipId: row.student,
            subjectId: row.subject,
          },
        },
        update: { marks: row.marks, enteredByMembershipId: me },
        create: {
          schoolId,
          examId: row.exam,
          studentMembershipId: row.student,
          subjectId: row.subject,
          marks: row.marks,
          enteredByMembershipId: me,
        },
      });
    }
  }
}
