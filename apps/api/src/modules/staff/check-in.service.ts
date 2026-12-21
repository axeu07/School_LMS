import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AuditService } from "../../common/audit.service";
import { offlineMadeAt } from "../../common/offline/made-at";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import type { StaffPunch } from "../../generated/prisma/client";
import { PrismaService } from "../../database/prisma.service";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import { schoolClock } from "../attendance/leave.service";
import { photoProblem } from "../pickup/lms/pickup-rules";
import {
  campusProblem,
  campusVerdict,
  isWeakFix,
  maxCampuses,
  selfieDays,
  validPoint,
  verdictMessage,
  type Fix,
} from "./lms/check-in-rules";
import {
  hoursOf,
  hoursProblem,
  judgeDay,
  readRules,
  rulesProblem,
  type DayRules,
  type Hours,
} from "./lms/day-rules";
import {
  asDate,
  checkMarks,
  datePattern,
  daysIn,
  isoDate,
  markOf,
  monthPattern,
  monthRange,
  rule,
  saveMarks,
  uuid,
  type MarksInput,
  type ViewQuery,
} from "./staff.service";

export type PunchInput = {
  action: "in" | "out";
  photo: string;
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  mocked?: boolean;
};
export type CampusInput = {
  id?: string;
  name: string;
  latitude: number;
  longitude: number;
  radius: number;
};

/** "First half" or "Second half" of an approved half-day leave. */
const halfLeave = (duration: string) =>
  duration.endsWith("half") ? duration : undefined;

export type HoursInput = Hours & { members: string[] };

/** Teachers, including custom roles that open the teacher workspace. */
const teacherRole = { OR: [{ code: "teacher" }, { baseRole: "teacher" }] };

/**
 * Geofenced check-in for support staff and teachers of a client school.
 *
 * - The office (staff.manage) sets the campuses, the attendance rules
 *   (day-rules.ts) and people's hours, one or many at once; it sees every check-in with its selfie, and marks teachers by hand
 *   when someone can't check in (off-campus duty, a broken phone).
 * - A staff member or teacher checks in and out with a selfie and their
 *   location. The server decides: outside every campus is refused. Weak GPS
 *   and fake-location apps are accepted and flagged to the office.
 * - The day's result goes to StaffAttendance (the same table payroll reads
 *   for staff); the proof to StaffPunch. Selfies are deleted after 90 days.
 */
@Injectable()
export class CheckInService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async school(auth: AuthContext) {
    const school = await this.prisma.db.school.findUniqueOrThrow({
      where: { id: auth.schoolId! },
      select: { id: true, isDemo: true, timeZone: true },
    });
    if (school.isDemo)
      throw new ConflictException(
        "Demo schools keep their records in the browser demo.",
      );
    return school;
  }

  /** Whether this profile checks itself in: support staff and teachers. */
  private self(auth: AuthContext) {
    return (
      !auth.support &&
      !!auth.membershipId &&
      (auth.role === "teacher" ||
        (auth.role === "staff" && auth.permissions.has("staff.self")))
    );
  }

  private requireOffice(auth: AuthContext) {
    if (!auth.permissions.has("staff.manage"))
      throw new ForbiddenException("You don't have access to this.");
    if (auth.support)
      throw new ForbiddenException(
        "Support sessions can't change staff records.",
      );
  }

  private campuses(scoped: SchoolDb) {
    return scoped.campus.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        latitude: true,
        longitude: true,
        radius: true,
      },
    });
  }

  private async rules(scoped: SchoolDb): Promise<DayRules> {
    return readRules((await scoped.checkInSettings.findFirst())?.rules);
  }

  /** Everyone who checks in, with their own hours and monthly salary. */
  private async people(scoped: SchoolDb, ids?: string[]) {
    const rows = await scoped.schoolMembership.findMany({
      where: {
        isActive: true,
        ...(ids && { id: { in: ids } }),
        roles: {
          some: {
            isActive: true,
            role: { OR: [...teacherRole.OR, { code: "staff" }] },
          },
        },
      },
      select: {
        id: true,
        user: { select: { displayName: true } },
        staffProfile: true,
        teacherHours: true,
        roles: { where: { isActive: true, role: { code: "staff" } } },
      },
    });
    return rows
      .map((row) => {
        const staff = row.roles.length > 0;
        return {
          id: row.id,
          name: row.user.displayName,
          kind: staff ? ("staff" as const) : ("teacher" as const),
          job: staff ? (row.staffProfile?.designation ?? "Staff") : "Teacher",
          start:
            (staff ? row.staffProfile?.shiftStart : row.teacherHours?.start) ??
            "",
          end:
            (staff ? row.staffProfile?.shiftEnd : row.teacherHours?.end) ?? "",
          salary: staff ? (row.staffProfile?.monthlySalary ?? 0) : 0,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Approved teacher leave on these days. */
  private leave(scoped: SchoolDb, ids: string[], from: Date, to: Date) {
    return scoped.leaveRequest.findMany({
      where: {
        kind: "teacher",
        status: "Approved",
        subjectMembershipId: { in: ids },
        startsOn: { lte: to },
        endsOn: { gte: from },
      },
      select: {
        subjectMembershipId: true,
        duration: true,
        startsOn: true,
        endsOn: true,
      },
    });
  }

  /** The office's view of a day, or a person's own month. */
  async view(auth: AuthContext, query: ViewQuery = {}) {
    const school = await this.school(auth);
    const { date: today } = schoolClock(school.timeZone);
    const date =
      query.date && datePattern.test(query.date) ? query.date : today;
    const month =
      query.month && monthPattern.test(query.month)
        ? query.month
        : today.slice(0, 7);
    const office = auth.permissions.has("staff.manage");
    const self = this.self(auth);
    if (!office && !self)
      throw new ForbiddenException("You don't have access to this.");
    const scoped = this.prisma.forRequest(auth);
    const me = auth.membershipId ?? "";

    const [campuses, rules, people, punches] = await Promise.all([
      this.campuses(scoped),
      this.rules(scoped),
      this.people(scoped, office ? undefined : [me]),
      scoped.staffPunch.findMany({
        where: office
          ? { date: asDate(date) }
          : { membershipId: me, date: monthRange(month) },
        include: { photo: { select: { punchId: true } } },
        orderBy: [{ date: "asc" }, { kind: "asc" }],
      }),
    ]);

    const teachers = office
      ? people.filter((item) => item.kind === "teacher")
      : [];
    const teacherIds = teachers.map((item) => item.id);
    const [marks, leave] = await Promise.all([
      scoped.staffAttendance.findMany({
        where: office
          ? { membershipId: { in: teacherIds }, date: asDate(date) }
          : { membershipId: me, date: monthRange(month) },
        orderBy: { date: "asc" },
      }),
      office ? this.leave(scoped, teacherIds, asDate(date), asDate(date)) : [],
    ]);
    const own = office ? null : hoursOf(rules, people[0]);
    const todayRow =
      self && !office
        ? await scoped.staffAttendance.findFirst({
            where: { membershipId: me, date: asDate(today) },
          })
        : null;

    return {
      scope: office ? ("office" as const) : ("self" as const),
      canManage: office && !auth.support,
      today,
      date,
      month,
      campuses,
      rules,
      /** The person's own hours, or the school's. */
      startsAt: own?.start ?? "",
      endsAt: own?.end ?? "",
      /** Everyone the hours can be set for; salaries stay on the server. */
      people: office
        ? people.map(({ id, name, kind, job, start, end }) => ({
            id,
            name,
            kind,
            job,
            start,
            end,
          }))
        : [],
      teachers: teachers.map((item) => ({
        id: item.id,
        name: item.name,
        leave:
          leave.find((row) => row.subjectMembershipId === item.id)?.duration ??
          "",
      })),
      marks: marks.map(markOf),
      todayMark: todayRow ? markOf(todayRow) : null,
      punches: punches.map((row) => this.punchOf(row)),
    };
  }

  /** A check-in as the web shows it, without its selfie. */
  private punchOf(row: StaffPunch & { photo: object | null }) {
    return {
      id: row.id,
      member: row.membershipId,
      date: isoDate(row.date),
      kind: row.kind as "in" | "out",
      time: row.time,
      campus: row.campusName,
      distance: row.distance,
      accuracy: row.accuracy,
      located: row.latitude !== null,
      weak: row.latitude !== null && isWeakFix(this.fixOf(row)),
      mocked: row.mocked,
      offline: row.offline,
      photo: !!row.photo,
    };
  }

  /** Everyone's days and check-ins of one month, for the office. */
  async log(auth: AuthContext, month: string) {
    if (!auth.permissions.has("staff.manage"))
      throw new ForbiddenException("You don't have access to this.");
    await this.school(auth);
    rule(monthPattern.test(month), "Choose a month.");
    const scoped = this.prisma.forRequest(auth);
    const date = monthRange(month);
    const ids = (await this.people(scoped)).map((item) => item.id);
    const where = { membershipId: { in: ids }, date };
    const [marks, punches] = await Promise.all([
      scoped.staffAttendance.findMany({ where, orderBy: { date: "asc" } }),
      scoped.staffPunch.findMany({
        where,
        include: { photo: { select: { punchId: true } } },
        orderBy: [{ date: "asc" }, { kind: "asc" }],
      }),
    ]);
    return {
      marks: marks.map(markOf),
      punches: punches.map((row) => this.punchOf(row)),
    };
  }

  private fixOf(row: {
    latitude: number | null;
    longitude: number | null;
    accuracy: number | null;
    mocked: boolean;
  }): Fix | null {
    return row.latitude === null || row.longitude === null
      ? null
      : {
          latitude: row.latitude,
          longitude: row.longitude,
          accuracy: row.accuracy,
          mocked: row.mocked,
        };
  }

  /** The rules and hours a person's day is judged by. */
  private async judging(
    scoped: SchoolDb,
    id: string,
  ): Promise<[DayRules, Hours]> {
    const rules = await this.rules(scoped);
    return [rules, hoursOf(rules, (await this.people(scoped, [id]))[0])];
  }

  /** The rest judging a day needs: a day's pay, and half-day leave. */
  private async about(scoped: SchoolDb, id: string, day: string) {
    const date = asDate(day);
    // One after the other: both run inside the check-in's transaction.
    const [person] = await this.people(scoped, [id]);
    const [leave] = await this.leave(scoped, [id], date, date);
    return {
      dayPay: (person?.salary ?? 0) / daysIn(day.slice(0, 7)),
      halfLeave: leave && halfLeave(leave.duration),
    };
  }

  /** A staff member or teacher checks in or out today, on campus, with a selfie. */
  async punch(
    auth: AuthContext,
    input: PunchInput,
    query: ViewQuery,
    meta: RequestMeta,
  ) {
    if (!this.self(auth))
      throw new ForbiddenException("You don't have access to this.");
    const school = await this.school(auth);
    const me = auth.membershipId!;
    rule(input.photo, "Take a photo to check " + input.action + ".");
    const problem = photoProblem(input.photo);
    rule(!problem, problem);
    const accuracy =
      typeof input.accuracy === "number" && input.accuracy >= 0
        ? Math.min(Math.round(input.accuracy), 1_000_000)
        : null;
    const fix: Fix | null = validPoint(input.latitude, input.longitude)
      ? {
          latitude: input.latitude!,
          longitude: input.longitude!,
          accuracy,
          mocked: input.mocked === true,
        }
      : null;

    const result = await this.prisma
      .forRequest(auth)
      .$transaction(async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        // One at a time per person: a double tap can't record two.
        await scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"check-in:" + me}, 0))`;
        // Read after the lock, so the time is when this one went through.
        const { date: today, stamp } = schoolClock(school.timeZone);
        const time = stamp.slice(11);
        const date = asDate(today);
        const current = await scoped.staffAttendance.findFirst({
          where: { membershipId: me, date },
        });
        if (input.action === "in") {
          if (current?.checkIn)
            throw new ConflictException(
              "You checked in at " + current.checkIn + " today.",
            );
          rule(
            !current || !["Absent", "On leave"].includes(current.status),
            "The office has marked you " +
              current?.status.toLowerCase() +
              " today. Ask them to change it.",
          );
        } else {
          rule(current?.checkIn, "Check in first.");
          rule(
            !current.checkOut,
            "You checked out at " + current.checkOut + ".",
          );
        }
        const verdict = campusVerdict(await this.campuses(scoped), fix);
        rule(verdict.ok, verdictMessage(verdict, input.action));

        const times = {
          checkIn: input.action === "in" ? time : current!.checkIn,
          checkOut: input.action === "in" ? "" : time,
        };
        if (current && current.markedByMembershipId !== me)
          // The office decided this day: only the time is added.
          await scoped.staffAttendance.update({
            where: { id: current.id },
            data: times,
          });
        else {
          const judged = judgeDay(
            ...(await this.judging(scoped, me)),
            times,
            await this.about(scoped, me, today),
          );
          const data = { ...times, ...judged, markedByMembershipId: me };
          await scoped.staffAttendance.upsert({
            where: {
              schoolId_membershipId_date: {
                schoolId: school.id,
                membershipId: me,
                date,
              },
            },
            create: { schoolId: school.id, membershipId: me, date, ...data },
            update: data,
          });
        }

        // The office may have cleared an earlier time: the new proof replaces
        // the old one.
        const key = { membershipId: me, date, kind: input.action };
        await scoped.staffPunch.deleteMany({ where: key });
        await scoped.staffPunch.create({
          data: {
            schoolId: school.id,
            ...key,
            time,
            latitude: fix?.latitude,
            longitude: fix?.longitude,
            accuracy: fix?.accuracy,
            distance: verdict.distance,
            campusName: verdict.campus?.name ?? "",
            mocked: fix?.mocked ?? false,
            offline: !!offlineMadeAt(),
            photo: {
              create: {
                data: input.photo,
                bytes: Math.floor((input.photo.split(",")[1].length * 3) / 4),
              },
            },
          },
        });
        const old = new Date(Date.now() - selfieDays * 86_400_000);
        await scoped.staffPunchPhoto.deleteMany({
          where: { createdAt: { lt: old } },
        });
        return { today, verdict };
      });

    await this.audit.record({
      action: input.action === "in" ? "staff.checked-in" : "staff.checked-out",
      ...auditActor(auth, meta),
      detail: {
        date: result.today,
        campus: result.verdict.campus?.name ?? "",
        distance: result.verdict.distance,
        ...(fix?.mocked ? { fakeLocation: true } : {}),
      },
    });
    return this.view(auth, query);
  }

  /** One selfie: for the office, or the person in it. */
  async photo(auth: AuthContext, id: string) {
    await this.school(auth);
    const office = auth.permissions.has("staff.manage");
    if (!office && !this.self(auth))
      throw new ForbiddenException("You don't have access to this.");
    rule(uuid.test(id), "Unknown photo.");
    const row = await this.prisma.forRequest(auth).staffPunch.findFirst({
      where: { id, ...(office ? {} : { membershipId: auth.membershipId! }) },
      select: { photo: { select: { data: true } } },
    });
    if (!row?.photo) throw new NotFoundException("The photo isn't available.");
    return { photo: row.photo.data };
  }

  /** Adds a campus, or edits one when `id` is given. */
  async saveCampus(
    auth: AuthContext,
    input: CampusInput,
    query: ViewQuery,
    meta: RequestMeta,
  ) {
    this.requireOffice(auth);
    const school = await this.school(auth);
    const problem = campusProblem(input);
    rule(!problem, problem);
    const fields = {
      name: input.name.trim(),
      latitude: input.latitude,
      longitude: input.longitude,
      radius: input.radius,
    };
    const scoped = this.prisma.forRequest(auth);
    if (input.id) {
      rule(uuid.test(input.id), "Unknown campus.");
      const { count } = await scoped.campus.updateMany({
        where: { id: input.id },
        data: fields,
      });
      if (!count) throw new NotFoundException("Unknown campus.");
    } else {
      rule(
        (await scoped.campus.count()) < maxCampuses,
        "A school can have at most " + maxCampuses + " campuses.",
      );
      await scoped.campus.create({ data: { schoolId: school.id, ...fields } });
    }
    await this.audit.record({
      action: input.id ? "staff.campus.updated" : "staff.campus.added",
      ...auditActor(auth, meta),
      detail: fields,
    });
    return this.view(auth, query);
  }

  /** Removes a campus. Past check-ins keep its name and distance. */
  async removeCampus(
    auth: AuthContext,
    id: string,
    query: ViewQuery,
    meta: RequestMeta,
  ) {
    this.requireOffice(auth);
    await this.school(auth);
    rule(uuid.test(id), "Unknown campus.");
    const scoped = this.prisma.forRequest(auth);
    const campus = await scoped.campus.findFirst({ where: { id } });
    if (!campus) throw new NotFoundException("Unknown campus.");
    await scoped.campus.deleteMany({ where: { id } });
    await this.audit.record({
      action: "staff.campus.removed",
      ...auditActor(auth, meta),
      detail: { name: campus.name },
    });
    return this.view(auth, query);
  }

  /** Saves the attendance rules. They apply from the next check-in. */
  async saveRules(
    auth: AuthContext,
    input: unknown,
    query: ViewQuery,
    meta: RequestMeta,
  ) {
    this.requireOffice(auth);
    const school = await this.school(auth);
    const rules = readRules(input);
    const problem = rulesProblem(rules);
    rule(!problem, problem);
    await this.prisma.forRequest(auth).checkInSettings.upsert({
      where: { schoolId: school.id },
      create: { schoolId: school.id, rules },
      update: { rules },
    });
    await this.audit.record({
      action: "staff.attendance.rules",
      ...auditActor(auth, meta),
      detail: { rules },
    });
    return this.view(auth, query);
  }

  /** Gives people their own hours, or the school's again (both empty). */
  async saveHours(
    auth: AuthContext,
    { members, start, end }: HoursInput,
    query: ViewQuery,
    meta: RequestMeta,
  ) {
    this.requireOffice(auth);
    const school = await this.school(auth);
    const problem = start || end ? hoursProblem({ start, end }) : "";
    rule(!problem, problem);
    const ids = [...new Set(members)];
    rule(ids.length > 0, "Choose who these times are for.");
    rule(
      ids.every((id) => uuid.test(id)),
      "Unknown person.",
    );
    await this.prisma.forRequest(auth).$transaction(async (tx) => {
      const scoped = tx as unknown as SchoolDb;
      const people = await this.people(scoped, ids);
      rule(people.length === ids.length, "Unknown person.");
      for (const { id, kind, job } of people) {
        const key = { schoolId: school.id, membershipId: id };
        const where = { schoolId_membershipId: key };
        if (kind === "staff")
          await scoped.staffProfile.upsert({
            where,
            create: {
              ...key,
              designation: job,
              shiftStart: start,
              shiftEnd: end,
            },
            update: { shiftStart: start, shiftEnd: end },
          });
        else if (start)
          await scoped.teacherHours.upsert({
            where,
            create: { ...key, start, end },
            update: { start, end },
          });
        else await scoped.teacherHours.deleteMany({ where: key });
      }
    });
    await this.audit.record({
      action: "staff.hours.set",
      ...auditActor(auth, meta),
      detail: { people: ids.length, start, end },
    });
    return this.view(auth, query);
  }

  /**
   * Judges a month's check-ins again by today's rules and hours. Days the
   * office decided and months already paid stay as they are. Without
   * `apply` nothing is saved: the office sees what would change.
   */
  async recalculate(
    auth: AuthContext,
    { month, apply }: { month: string; apply: boolean },
    meta: RequestMeta,
  ) {
    this.requireOffice(auth);
    await this.school(auth);
    rule(monthPattern.test(month), "Choose a month.");
    const result = await this.prisma.forRequest(auth).$transaction(
      async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        const range = monthRange(month);
        const rules = await this.rules(scoped);
        const people = await this.people(scoped);
        const paid = await scoped.payslip.findMany({
          where: { month, status: "Paid" },
          select: { membershipId: true },
        });
        const byId = new Map(people.map((item) => [item.id, item]));
        const ids = [...byId.keys()];
        const rows = await scoped.staffAttendance.findMany({
          where: { membershipId: { in: ids }, date: range },
          orderBy: { date: "asc" },
        });
        const leave = await this.leave(scoped, ids, range.gte, range.lt);
        const locked = new Set(paid.map((item) => item.membershipId));
        const changes = [];
        let kept = 0;
        for (const row of rows) {
          const person = byId.get(row.membershipId)!;
          if (
            !row.checkIn ||
            row.markedByMembershipId !== row.membershipId ||
            locked.has(person.id)
          ) {
            kept += 1;
            continue;
          }
          const away = leave.find(
            (item) =>
              item.subjectMembershipId === person.id &&
              item.startsOn <= row.date &&
              item.endsOn >= row.date,
          );
          const judged = judgeDay(rules, hoursOf(rules, person), row, {
            dayPay: person.salary / daysIn(month),
            halfLeave: away && halfLeave(away.duration),
          });
          const same = (Object.keys(judged) as (keyof typeof judged)[]).every(
            (key) => judged[key] === row[key],
          );
          if (same) continue;
          changes.push({
            member: person.id,
            name: person.name,
            date: isoDate(row.date),
            from: row.status,
            to: judged.status,
            cutBefore: row.lateCut + row.earlyCut,
            cutAfter: judged.lateCut + judged.earlyCut,
            reason: judged.reason,
          });
          if (apply)
            await scoped.staffAttendance.update({
              where: { id: row.id },
              data: judged,
            });
        }
        return { changes, kept, applied: apply };
      },
      { timeout: 60_000 },
    );
    if (apply)
      await this.audit.record({
        action: "staff.attendance.recalculated",
        ...auditActor(auth, meta),
        detail: { month, days: result.changes.length },
      });
    return result;
  }

  /** Forgives one day's late and early cut. The office has then decided it. */
  async waive(
    auth: AuthContext,
    { member, date }: { member: string; date: string },
    query: ViewQuery,
    meta: RequestMeta,
  ) {
    this.requireOffice(auth);
    await this.school(auth);
    rule(uuid.test(member) && datePattern.test(date), "Unknown day.");
    const scoped = this.prisma.forRequest(auth);
    const row = await scoped.staffAttendance.findFirst({
      where: { membershipId: member, date: asDate(date) },
    });
    if (!row) throw new NotFoundException("Unknown day.");
    const cut = row.lateCut + row.earlyCut;
    rule(cut > 0, "Nothing was cut that day.");
    await scoped.staffAttendance.update({
      where: { id: row.id },
      data: {
        lateCut: 0,
        earlyCut: 0,
        reason: "₹" + cut + " cut waived by the office",
        markedByMembershipId: auth.membershipId,
      },
    });
    await this.audit.record({
      action: "staff.attendance.cut-waived",
      ...auditActor(auth, meta),
      detail: { member, date, cut },
    });
    return this.view(auth, { ...query, date });
  }

  /** The office marks one day's attendance for several teachers. */
  async markTeachers(
    auth: AuthContext,
    input: MarksInput,
    query: ViewQuery,
    meta: RequestMeta,
  ) {
    this.requireOffice(auth);
    const school = await this.school(auth);
    checkMarks(input, schoolClock(school.timeZone).date);
    const scoped = this.prisma.forRequest(auth);
    const ids = [...new Set(input.marks.map((item) => item.member))];
    rule(
      ids.every((id) => uuid.test(id)),
      "Unknown teacher.",
    );
    const known = await scoped.schoolMembership.count({
      where: { id: { in: ids }, roles: { some: { role: teacherRole } } },
    });
    rule(known === ids.length, "Unknown teacher.");
    await saveMarks(scoped, auth, school.id, input);
    await this.audit.record({
      action: "staff.attendance.marked",
      ...auditActor(auth, meta),
      detail: { date: input.date, count: input.marks.length, teachers: true },
    });
    return this.view(auth, { ...query, date: input.date });
  }
}
