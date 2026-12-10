import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AccessPolicyService } from "../../common/access/access-policy.service";
import { AuditService } from "../../common/audit.service";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import { PrismaService } from "../../database/prisma.service";
import type { Prisma } from "../../generated/prisma/client";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import { schoolClock } from "../attendance/leave.service";
import {
  checkDiaryDate,
  checkDiaryDeadline,
  checkDiaryReply,
  cleanDiaryContent,
  diaryContentKey,
  diaryDefaults,
  diaryExport,
  diarySendOutcome,
  earliestDiaryDay,
  savesAsSend,
  type Diary,
  type DiaryContent,
  type DiaryInput,
  type DiaryWriter,
} from "./lms/diary-model";

const notFound = () => new NotFoundException("Not found.");
const day = (date: Date) => date.toISOString().slice(0, 10);
const asDate = (value: string) => new Date(value + "T00:00:00Z");
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

type DiarySchool = {
  id: string;
  timeZone: string;
  deadline: string;
};

/** Who the actor may see diaries for. */
type Scope =
  | { kind: "school" }
  /** Children currently in the teacher's classes, and those classes. */
  | { kind: "teacher"; sections: Set<string>; children: Set<string> }
  | { kind: "parent"; guardian: string; children: Set<string> };

const entryInclude = {
  author: { select: { user: { select: { displayName: true } } } },
  student: { select: { user: { select: { displayName: true } } } },
  receipts: {
    orderBy: { createdAt: "asc" },
    select: {
      guardianMembershipId: true,
      readAt: true,
      reply: true,
      repliedAt: true,
      guardian: { select: { user: { select: { displayName: true } } } },
    },
  },
} satisfies Prisma.DiaryEntryInclude;

type Entry = Prisma.DiaryEntryGetPayload<{ include: typeof entryInclude }>;

const contentOf = (row: {
  meals: unknown;
  napStart: string;
  napEnd: string;
  mood: string;
  potty: number;
  diaper: number;
  activities: unknown;
  note: string;
}): DiaryContent => ({
  meals: row.meals as DiaryContent["meals"],
  napStart: row.napStart,
  napEnd: row.napEnd,
  mood: row.mood as DiaryContent["mood"],
  potty: row.potty,
  diaper: row.diaper,
  activities: row.activities as string[],
  note: row.note,
});

/**
 * The daily diary for a client school (Phase 4B.2), following the shared
 * rules in ./lms/diary-model.ts (a copy of the web app's
 * services/care/diary-model.ts). Demo schools keep their diaries in the
 * browser and are refused here, like every server module.
 *
 * Access:
 * - School Admin (and a support session): every child; writes back to the
 *   start of the academic year.
 * - Teacher: children currently in their classes, and only diaries written
 *   while the child was in one of those classes; writes up to 7 days back.
 * - Parent: their linked children's sent diaries; their own read receipt
 *   and reply.
 */
@Injectable()
export class DiaryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessPolicyService,
  ) {}

  // ---------- School, actor and scope ----------

  private async school(schoolId: string): Promise<DiarySchool> {
    const school = await this.prisma.db.school.findUniqueOrThrow({
      where: { id: schoolId },
      select: { id: true, isDemo: true, timeZone: true, settings: true },
    });
    if (school.isDemo)
      throw new ConflictException(
        "Demo schools keep their records in the browser demo.",
      );
    const settings = (school.settings ?? {}) as {
      dailyDiary?: { deadline?: unknown };
    };
    const deadline = settings.dailyDiary?.deadline;
    return {
      id: school.id,
      timeZone: school.timeZone,
      deadline:
        typeof deadline === "string" && /^\d{2}:\d{2}$/.test(deadline)
          ? deadline
          : diaryDefaults.deadline,
    };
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

  private writer(auth: AuthContext): DiaryWriter {
    if (auth.support || auth.role === "school-admin") return "school-admin";
    if (auth.role === "teacher") return "teacher";
    throw new ForbiddenException(
      "Only the child's teachers or the school office can do this.",
    );
  }

  private async scope(auth: AuthContext, scoped: SchoolDb): Promise<Scope> {
    if (auth.support || auth.role === "school-admin") return { kind: "school" };
    if (auth.role === "parent" && auth.membershipId) {
      const children = await this.access.children(auth);
      return {
        kind: "parent",
        guardian: auth.membershipId,
        children: new Set(children.map((child) => child.id)),
      };
    }
    if (auth.role === "teacher") {
      const taught = await this.access.sections(auth);
      const sections = taught.all ? new Set<string>() : taught.ids;
      const enrolled = sections.size
        ? await scoped.enrollment.findMany({
            where: {
              sectionId: { in: [...sections] },
              status: "Enrolled",
              section: { status: "Active", academicYear: { status: "Active" } },
            },
            select: { studentMembershipId: true },
          })
        : [];
      return {
        kind: "teacher",
        sections,
        children: new Set(enrolled.map((row) => row.studentMembershipId)),
      };
    }
    throw new ForbiddenException("You don't have access to this.");
  }

  /** Whether the actor may see this diary (out of scope reads as not found). */
  private sees(
    scope: Scope,
    row: { studentMembershipId: string; sectionId: string; status: string },
  ) {
    if (scope.kind === "school") return true;
    if (scope.kind === "parent")
      return (
        scope.children.has(row.studentMembershipId) && row.status === "Sent"
      );
    return (
      scope.children.has(row.studentMembershipId) &&
      scope.sections.has(row.sectionId)
    );
  }

  /** The child's class this year (enrolled, in an active class and year). */
  private async currentClass(scoped: SchoolDb, student: string) {
    const row = await scoped.enrollment.findFirst({
      where: {
        studentMembershipId: student,
        status: "Enrolled",
        section: { status: "Active", academicYear: { status: "Active" } },
      },
      select: { sectionId: true, academicYearId: true },
    });
    return row ?? undefined;
  }

  private async yearStart(scoped: SchoolDb) {
    const year = await scoped.academicYear.findFirst({
      where: { status: "Active" },
      orderBy: { startsOn: "desc" },
      select: { startsOn: true },
    });
    return year ? day(year.startsOn) : undefined;
  }

  private lock(scoped: SchoolDb, schoolId: string) {
    return scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${schoolId + ":diary"}, 0))`;
  }

  // ---------- Records in the web app's shape ----------

  private toDiary(row: Entry, scope: Scope): Diary {
    const receipts = row.receipts.map((item) => ({
      guardian: item.guardianMembershipId,
      name: item.guardian.user.displayName,
      ...(item.readAt ? { readAt: item.readAt.toISOString() } : {}),
      ...(item.reply
        ? { reply: item.reply, repliedAt: item.repliedAt?.toISOString() }
        : {}),
    }));
    const base = {
      id: row.id,
      student: row.studentMembershipId,
      date: day(row.date),
      ...contentOf(row),
      status: row.status as Diary["status"],
      // A teacher by name; the School Admin and support as the office.
      author:
        row.authorRole === "teacher" && row.author
          ? row.author.user.displayName
          : "School office",
      section: row.sectionId,
      sentVersion: row.sentVersion,
      ...(row.sentAt ? { sentAt: row.sentAt.toISOString() } : {}),
    };
    if (scope.kind === "parent") {
      // Only their own receipt: another guardian's reply stays private.
      const mine = receipts.find((item) => item.guardian === scope.guardian);
      return {
        ...base,
        ...(mine?.readAt ? { readAt: mine.readAt } : {}),
        ...(mine?.reply ? { reply: mine.reply } : {}),
        receipts: mine ? [mine] : [],
      };
    }
    const reads = receipts
      .map((item) => item.readAt)
      .filter((value): value is string => !!value)
      .sort();
    const firstReply = receipts.find((item) => item.reply)?.reply;
    return {
      ...base,
      ...(reads[0] ? { readAt: reads[0] } : {}),
      ...(firstReply ? { reply: firstReply } : {}),
      receipts,
    };
  }

  // ---------- Reading ----------

  /**
   * Staff: the diaries of one day (today by default) for the children they
   * may see, and who is marked absent that day. Parents: their children's
   * sent diaries, newest first.
   */
  async view(auth: AuthContext, date?: string) {
    const school = await this.school(auth.schoolId!);
    const scoped = this.prisma.forRequest(auth);
    const today = schoolClock(school.timeZone).date;
    const scope = await this.scope(auth, scoped);
    const settings = {
      today,
      timeZone: school.timeZone,
      deadline: school.deadline,
    };
    if (scope.kind === "parent") {
      const rows = await scoped.diaryEntry.findMany({
        where: {
          studentMembershipId: { in: [...scope.children] },
          status: "Sent",
        },
        orderBy: { date: "desc" },
        take: 60,
        include: entryInclude,
      });
      return {
        ...settings,
        diaries: rows.map((row) => this.toDiary(row, scope)),
        absent: [] as string[],
      };
    }
    const wanted = date ?? today;
    if (!datePattern.test(wanted) || Number.isNaN(asDate(wanted).getTime()))
      throw new BadRequestException("Choose a valid date.");
    const writer = this.writer(auth);
    const children =
      scope.kind === "teacher" ? { in: [...scope.children] } : undefined;
    const [rows, absent, yearStart] = await Promise.all([
      scoped.diaryEntry.findMany({
        where: {
          date: asDate(wanted),
          ...(children ? { studentMembershipId: children } : {}),
          ...(scope.kind === "teacher"
            ? { sectionId: { in: [...scope.sections] } }
            : {}),
        },
        include: entryInclude,
      }),
      scoped.attendanceMark.findMany({
        where: {
          date: asDate(wanted),
          status: "Absent",
          ...(children ? { studentMembershipId: children } : {}),
        },
        select: { studentMembershipId: true },
        distinct: ["studentMembershipId"],
      }),
      this.yearStart(scoped),
    ]);
    return {
      ...settings,
      date: wanted,
      earliest: earliestDiaryDay(writer, today, yearStart),
      diaries: rows.map((row) => this.toDiary(row, scope)),
      // Shown on the roster; a diary can still be written (agreed rule).
      absent: absent.map((row) => row.studentMembershipId),
    };
  }

  // ---------- Writing ----------

  /** Saves a diary as a draft, or sends it (publishing or a new version). */
  async save(
    auth: AuthContext,
    input: DiaryInput,
    send: boolean,
    meta: RequestMeta,
  ) {
    const school = await this.school(auth.schoolId!);
    const writer = this.writer(auth);
    const today = schoolClock(school.timeZone).date;
    const scoped = this.prisma.forRequest(auth);
    const scope = await this.scope(auth, scoped);
    if (scope.kind === "teacher" && !scope.children.has(input.student))
      throw notFound();
    await this.access.assertStudent(auth, input.student);
    const current = await this.currentClass(scoped, input.student);
    if (!current)
      throw new BadRequestException("This child isn't in a class this year.");
    if (scope.kind === "teacher" && !scope.sections.has(current.sectionId))
      throw notFound();
    const yearStart = await this.yearStart(scoped);
    this.rules(() => checkDiaryDate(input.date, today, writer, yearStart));
    const result = await scoped.$transaction(
      async (tx) => {
        const inTx = tx as unknown as SchoolDb;
        await this.lock(inTx, school.id);
        const existing = await inTx.diaryEntry.findUnique({
          where: {
            schoolId_studentMembershipId_date: {
              schoolId: school.id,
              studentMembershipId: input.student,
              date: asDate(input.date),
            },
          },
        });
        if (existing && !this.sees(scope, existing)) throw notFound();
        const content = this.rules(() =>
          cleanDiaryContent(
            input,
            savesAsSend(
              existing
                ? { status: existing.status as Diary["status"] }
                : undefined,
              send,
            ),
          ),
        );
        const changed =
          !existing ||
          diaryContentKey(contentOf(existing)) !== diaryContentKey(content);
        const outcome = diarySendOutcome(
          existing ? { status: existing.status as Diary["status"] } : undefined,
          changed,
          send,
        );
        if (outcome === "unchanged")
          return { outcome, id: existing!.id, version: existing!.sentVersion };
        const sending = outcome === "published" || outcome === "resent";
        const version = (existing?.sentVersion ?? 0) + (sending ? 1 : 0);
        const data = {
          meals: content.meals,
          napStart: content.napStart,
          napEnd: content.napEnd,
          mood: content.mood,
          potty: content.potty,
          diaper: content.diaper,
          activities: content.activities,
          note: content.note,
          authorMembershipId: auth.support ? null : auth.membershipId,
          authorRole: writer,
          status: outcome === "draft" ? "Draft" : "Sent",
          sentVersion: version,
          ...(sending ? { sentAt: new Date() } : {}),
        };
        const row = existing
          ? await inTx.diaryEntry.update({
              where: { schoolId_id: { schoolId: school.id, id: existing.id } },
              data,
            })
          : await inTx.diaryEntry.create({
              data: {
                schoolId: school.id,
                studentMembershipId: input.student,
                date: asDate(input.date),
                sectionId: current.sectionId,
                academicYearId: current.academicYearId,
                ...data,
              },
            });
        // A new version is unread again for every guardian; replies stay.
        if (outcome === "resent")
          await inTx.diaryReceipt.updateMany({
            where: { diaryId: row.id },
            data: { readAt: null },
          });
        if (sending)
          await this.notifyParents(inTx, school.id, row, outcome === "resent");
        return { outcome, id: row.id, version };
      },
      { timeout: 20_000 },
    );
    if (result.outcome !== "unchanged")
      await this.audit.record({
        action:
          result.outcome === "draft"
            ? "diary.draft_saved"
            : result.outcome === "published"
              ? "diary.sent"
              : "diary.resent",
        ...auditActor(auth, meta),
        // Who and when only: the diary's content never reaches the log.
        detail: {
          diaryId: result.id,
          student: input.student,
          date: input.date,
          version: result.version,
        },
      });
    return { outcome: result.outcome, id: result.id };
  }

  /** Sends drafts as they are (the toolbar's "send ready drafts"). */
  async sendDrafts(auth: AuthContext, ids: string[], meta: RequestMeta) {
    await this.school(auth.schoolId!);
    this.writer(auth);
    const scoped = this.prisma.forRequest(auth);
    const scope = await this.scope(auth, scoped);
    const rows = await scoped.diaryEntry.findMany({
      where: { id: { in: ids } },
    });
    const visible = rows.filter((row) => this.sees(scope, row));
    if (visible.length !== new Set(ids).size) throw notFound();
    let sent = 0;
    for (const row of visible) {
      if (row.status !== "Draft") continue;
      const done = await this.save(
        auth,
        {
          student: row.studentMembershipId,
          date: day(row.date),
          ...contentOf(row),
        },
        true,
        meta,
      );
      if (done.outcome === "published") sent += 1;
    }
    return { sent };
  }

  /** Staff delete a draft; a sent diary stays. */
  async deleteDraft(auth: AuthContext, id: string, meta: RequestMeta) {
    const school = await this.school(auth.schoolId!);
    this.writer(auth);
    const scoped = this.prisma.forRequest(auth);
    const scope = await this.scope(auth, scoped);
    const row = await scoped.diaryEntry.findUnique({
      where: { schoolId_id: { schoolId: school.id, id } },
    });
    if (!row || !this.sees(scope, row)) throw notFound();
    if (row.status !== "Draft")
      throw new BadRequestException("A sent diary can't be deleted.");
    await scoped.$transaction([
      scoped.diaryReceipt.deleteMany({ where: { diaryId: id } }),
      scoped.diaryEntry.delete({
        where: { schoolId_id: { schoolId: school.id, id } },
      }),
    ]);
    await this.audit.record({
      action: "diary.draft_deleted",
      ...auditActor(auth, meta),
      detail: {
        diaryId: id,
        student: row.studentMembershipId,
        date: day(row.date),
      },
    });
    return { deleted: true };
  }

  // ---------- Parents ----------

  private async parentDiary(auth: AuthContext, scoped: SchoolDb, id: string) {
    if (auth.support || auth.role !== "parent" || !auth.membershipId)
      throw new ForbiddenException(
        "Only a parent linked to this child can do this.",
      );
    const scope = await this.scope(auth, scoped);
    const row = await scoped.diaryEntry.findUnique({
      where: { schoolId_id: { schoolId: auth.schoolId!, id } },
      include: entryInclude,
    });
    if (!row || !this.sees(scope, row)) throw notFound();
    return { row, guardian: auth.membershipId };
  }

  /** A guardian opens a diary: their own read receipt for this version. */
  async markRead(auth: AuthContext, id: string) {
    const school = await this.school(auth.schoolId!);
    const scoped = this.prisma.forRequest(auth);
    const { row, guardian } = await this.parentDiary(auth, scoped, id);
    const mine = row.receipts.find(
      (item) => item.guardianMembershipId === guardian,
    );
    if (mine?.readAt) return { readAt: mine.readAt.toISOString() };
    const readAt = new Date();
    await scoped.diaryReceipt.upsert({
      where: {
        schoolId_diaryId_guardianMembershipId: {
          schoolId: school.id,
          diaryId: id,
          guardianMembershipId: guardian,
        },
      },
      create: {
        schoolId: school.id,
        diaryId: id,
        guardianMembershipId: guardian,
        readAt,
      },
      update: { readAt },
    });
    return { readAt: readAt.toISOString() };
  }

  /** One reply per guardian; the author is notified. */
  async reply(auth: AuthContext, id: string, text: string, meta: RequestMeta) {
    const school = await this.school(auth.schoolId!);
    const scoped = this.prisma.forRequest(auth);
    const { guardian } = await this.parentDiary(auth, scoped, id);
    await scoped.$transaction(async (tx) => {
      const inTx = tx as unknown as SchoolDb;
      await this.lock(inTx, school.id);
      const row = await inTx.diaryEntry.findUniqueOrThrow({
        where: { schoolId_id: { schoolId: school.id, id } },
        include: entryInclude,
      });
      const mine = row.receipts.find(
        (item) => item.guardianMembershipId === guardian,
      );
      const reply = this.rules(() =>
        checkDiaryReply(
          {
            status: row.status as Diary["status"],
            receipts: [
              { guardian, ...(mine?.reply ? { reply: mine.reply } : {}) },
            ],
          },
          guardian,
          text,
        ),
      );
      const now = new Date();
      await inTx.diaryReceipt.upsert({
        where: {
          schoolId_diaryId_guardianMembershipId: {
            schoolId: school.id,
            diaryId: id,
            guardianMembershipId: guardian,
          },
        },
        create: {
          schoolId: school.id,
          diaryId: id,
          guardianMembershipId: guardian,
          readAt: now,
          reply,
          repliedAt: now,
        },
        update: { reply, repliedAt: now, readAt: mine?.readAt ?? now },
      });
      await this.notifyAuthor(inTx, school.id, row, guardian);
    });
    await this.audit.record({
      action: "diary.replied",
      ...auditActor(auth, meta),
      detail: { diaryId: id },
    });
    return { replied: true };
  }

  // ---------- Settings, export ----------

  /** The School Admin sets when diaries are due (School.settings.dailyDiary). */
  async saveSettings(auth: AuthContext, deadline: string, meta: RequestMeta) {
    await this.school(auth.schoolId!);
    if (!auth.support && auth.role !== "school-admin")
      throw new ForbiddenException("You don't have access to this.");
    const value = this.rules(() => checkDiaryDeadline(deadline));
    const school = await this.prisma.db.school.findUniqueOrThrow({
      where: { id: auth.schoolId! },
      select: { settings: true },
    });
    const settings = (school.settings ?? {}) as Record<string, unknown>;
    const diary = (settings.dailyDiary ?? {}) as Record<string, unknown>;
    await this.prisma.db.school.update({
      where: { id: auth.schoolId! },
      data: {
        settings: {
          ...settings,
          dailyDiary: { ...diary, deadline: value },
        } as Prisma.InputJsonObject,
      },
    });
    await this.audit.record({
      action: "diary.settings_changed",
      ...auditActor(auth, meta),
      detail: { deadline: value },
    });
    return { deadline: value };
  }

  /**
   * The diary section of a child's data export: the School Admin's copy (a
   * legal request) holds drafts and every guardian's reply; a parent's copy
   * holds sent diaries and their own reply.
   */
  async exportFor(auth: AuthContext, student: string) {
    await this.school(auth.schoolId!);
    const scoped = this.prisma.forRequest(auth);
    const scope = await this.scope(auth, scoped);
    if (scope.kind === "teacher") throw notFound();
    if (scope.kind === "parent" && !scope.children.has(student))
      throw notFound();
    await this.access.assertStudent(auth, student);
    const rows = await scoped.diaryEntry.findMany({
      where: { studentMembershipId: student },
      orderBy: { date: "asc" },
      include: entryInclude,
    });
    const diaries = rows
      .filter((row) => this.sees(scope, row))
      .map((row) => this.toDiary(row, scope));
    return {
      dailyDiary: diaryExport(
        diaries,
        student,
        scope.kind === "parent"
          ? { guardian: scope.guardian }
          : { school: true },
      ),
    };
  }

  // ---------- Notifications (kind "diary", in-app) ----------

  /**
   * One bell notification per linked guardian for each sent version. The
   * ID names the version, so a retried send never notifies twice.
   */
  private async notifyParents(
    inTx: SchoolDb,
    schoolId: string,
    row: {
      id: string;
      studentMembershipId: string;
      date: Date;
      sentVersion: number;
    },
    resent: boolean,
  ) {
    const [student, links] = await Promise.all([
      inTx.schoolMembership.findUnique({
        where: { schoolId_id: { schoolId, id: row.studentMembershipId } },
        select: { user: { select: { displayName: true } } },
      }),
      inTx.parentStudentRelationship.findMany({
        where: { studentMembershipId: row.studentMembershipId },
        select: { parentMembershipId: true },
      }),
    ]);
    const child = student?.user.displayName.split(" ")[0] ?? "Your child";
    const when = new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }).format(row.date);
    const created = new Date();
    const key = "diary:" + row.id + ":v" + row.sentVersion;
    await inTx.inAppNotification.createMany({
      data: links.map(({ parentMembershipId }) => ({
        schoolId,
        id: key + ":" + parentMembershipId,
        recipientMembershipId: parentMembershipId,
        recipientRole: "parent",
        kind: "diary",
        title: resent ? "Diary updated" : "Today's diary",
        body: resent
          ? child + "'s diary for " + when + " was updated."
          : child + "'s diary for " + when + " is here.",
        href: "/demo/parent/daily-diary",
        contextId: row.id,
        dedupeKey: key,
        created,
        count: 1,
      })),
      skipDuplicates: true,
    });
  }

  /** The author hears about a reply (the office inbox for the School Admin). */
  private async notifyAuthor(
    inTx: SchoolDb,
    schoolId: string,
    row: Entry,
    guardian: string,
  ) {
    const parent = await inTx.schoolMembership.findUnique({
      where: { schoolId_id: { schoolId, id: guardian } },
      select: { user: { select: { displayName: true } } },
    });
    const teacher = row.authorRole === "teacher" && row.authorMembershipId;
    const child = row.student.user.displayName.split(" ")[0];
    const key = "diary-reply:" + row.id + ":" + guardian;
    await inTx.inAppNotification.createMany({
      data: [
        {
          schoolId,
          id: key,
          recipientMembershipId: teacher ? row.authorMembershipId : null,
          recipientRole: teacher ? "teacher" : "school-admin",
          kind: "diary",
          title: "Reply to a diary",
          body:
            (parent?.user.displayName ?? "A parent") +
            " replied to " +
            child +
            "'s diary.",
          href: teacher
            ? "/demo/teacher/daily-diary"
            : "/demo/school-admin/daily-diary",
          contextId: row.id,
          dedupeKey: key,
          created: new Date(),
          count: 1,
        },
      ],
      skipDuplicates: true,
    });
  }
}
