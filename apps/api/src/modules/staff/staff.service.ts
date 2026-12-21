import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { StaffAttendance } from "../../generated/prisma/client";
import { AuditService } from "../../common/audit.service";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import { PrismaService } from "../../database/prisma.service";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import { AcademicsService } from "../academics/academics.service";
import {
  AccountsService,
  type OpenedProfile,
} from "../academics/accounts.service";
import { schoolClock } from "../attendance/leave.service";
import { monthPay, readRules } from "./lms/day-rules";

export const staffStatuses = [
  "Present",
  "Late",
  "Half day",
  "Absent",
  "On leave",
] as const;
export type StaffStatus = (typeof staffStatuses)[number];

/** Suggested jobs; the school may type any other. */
export const staffDesignations = [
  "Security guard",
  "Warden",
  "Caretaker",
  "Housekeeping",
  "Driver",
  "Conductor",
  "Cook",
  "Gardener",
  "Office assistant",
  "Accountant",
  "Receptionist",
  "Nurse",
  "Ayah / helper",
  "Electrician",
  "Maintenance",
];

export type StaffMemberInput = {
  id?: string;
  name: string;
  email?: string;
  phone?: string;
  designation: string;
  employeeCode?: string;
  shiftStart?: string;
  shiftEnd?: string;
  joinedOn?: string;
  monthlySalary?: number;
  active: boolean;
};
export type MarkInput = {
  member: string;
  status: StaffStatus;
  checkIn?: string;
  checkOut?: string;
  note?: string;
};
export type PayslipInput = {
  allowances: number;
  deductions: number;
  note?: string;
};
export type ViewQuery = { date?: string; month?: string };

type Account = "active" | "invited" | "confirming" | "not-invited" | "no-email";

export const datePattern = /^\d{4}-\d{2}-\d{2}$/;
export const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
export const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function rule(valid: unknown, message: string): asserts valid {
  if (!valid) throw new BadRequestException(message);
}
export const asDate = (value: string) => new Date(value + "T00:00:00Z");
export const isoDate = (value: Date | null | undefined) =>
  value ? value.toISOString().slice(0, 10) : "";
export const daysIn = (month: string) =>
  new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
  ).getUTCDate();
export const monthRange = (month: string) => {
  const start = asDate(month + "-01");
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  return { gte: start, lt: end };
};

export type MarksInput = { date: string; marks: MarkInput[] };

/** Refuses a day's marks the office can't save (staff and teachers alike). */
export function checkMarks(input: MarksInput, today: string) {
  rule(datePattern.test(input.date), "Choose a date.");
  rule(input.date <= today, "Attendance can't be marked for a future day.");
  rule(input.marks.length > 0, "Nothing to save.");
  for (const item of input.marks) {
    rule(
      (staffStatuses as readonly string[]).includes(item.status),
      "Choose Present, Late, Half day, Absent or On leave.",
    );
    for (const time of [item.checkIn, item.checkOut])
      rule(!time || timePattern.test(time), "Enter times as HH:mm.");
  }
}

/** An attendance row as the web shows it. `self`: made by their own check-in. */
export const markOf = (row: StaffAttendance) => ({
  member: row.membershipId,
  date: isoDate(row.date),
  status: row.status as StaffStatus,
  checkIn: row.checkIn,
  checkOut: row.checkOut,
  note: row.note,
  lateCut: row.lateCut,
  earlyCut: row.earlyCut,
  overtime: row.overtime,
  meals: row.meals,
  reason: row.reason,
  self: row.markedByMembershipId === row.membershipId,
});

/** The office decided the day: nothing the rules worked out stays. */
export const unjudged = {
  lateCut: 0,
  earlyCut: 0,
  overtime: 0,
  meals: 0,
  reason: "",
};

/**
 * Saves one day's marks for people already checked to be in the school. A
 * mark with the same status and times keeps what the rules made of the day.
 */
export async function saveMarks(
  scoped: SchoolDb,
  auth: AuthContext,
  schoolId: string,
  input: MarksInput,
) {
  const date = asDate(input.date);
  await scoped.$transaction(async (tx) => {
    const saved = await tx.staffAttendance.findMany({
      where: { date, membershipId: { in: input.marks.map((m) => m.member) } },
    });
    for (const item of input.marks) {
      const before = saved.find((row) => row.membershipId === item.member);
      if (
        before?.status === item.status &&
        before.checkIn === (item.checkIn ?? "") &&
        before.checkOut === (item.checkOut ?? "")
      ) {
        await tx.staffAttendance.update({
          where: { id: before.id },
          data: { note: (item.note ?? "").slice(0, 200) },
        });
        continue;
      }
      const absent = item.status === "Absent" || item.status === "On leave";
      const fields = {
        status: item.status,
        checkIn: absent ? "" : (item.checkIn ?? ""),
        checkOut: absent ? "" : (item.checkOut ?? ""),
        note: (item.note ?? "").slice(0, 200),
        ...unjudged,
        markedByMembershipId: auth.membershipId,
      };
      await tx.staffAttendance.upsert({
        where: {
          schoolId_membershipId_date: {
            schoolId,
            membershipId: item.member,
            date,
          },
        },
        create: {
          schoolId,
          membershipId: item.member,
          date,
          ...fields,
        },
        update: fields,
      });
    }
  });
}

/**
 * Support staff (guards, wardens, caretakers, drivers…): a built-in "staff"
 * role, separate from teachers, for client schools (records on the server).
 *
 * - The office (staff.manage) adds and edits staff; each gets an email
 *   invite like a teacher (AcademicsService.person + AccountsService).
 * - Attendance: the office marks any day; a staff member checks themselves
 *   in and out on campus with a selfie (check-in.service.ts).
 * - Payroll (payroll.manage): a month's Draft payslips come from each
 *   salary and that month's attendance (absences and half days unpaid); the
 *   office adjusts allowances and deductions, then marks them Paid.
 * - Teachers (staff.read) see the list of names and jobs only; a staff
 *   member sees their own record, attendance and payslips.
 * - Salaries and payslips are never written to the audit trail.
 */
@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly academics: AcademicsService,
    private readonly accounts: AccountsService,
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

  private can(auth: AuthContext, code: string) {
    return auth.permissions.has(code);
  }

  private office(auth: AuthContext) {
    return this.can(auth, "staff.manage") || this.can(auth, "payroll.manage");
  }

  private require(auth: AuthContext, code: string) {
    if (!this.can(auth, code))
      throw new ForbiddenException("You don't have access to this.");
    if (auth.support)
      throw new ForbiddenException(
        "Support sessions can't change staff records.",
      );
  }

  /** The view this profile may see, for one day and one month. */
  async view(auth: AuthContext, query: ViewQuery = {}) {
    const school = await this.school(auth);
    const { date: today, stamp } = schoolClock(school.timeZone);
    const date =
      query.date && datePattern.test(query.date) ? query.date : today;
    const month =
      query.month && monthPattern.test(query.month)
        ? query.month
        : today.slice(0, 7);
    const office = this.office(auth);
    const self = auth.role === "staff" && this.can(auth, "staff.self");
    const directory = this.can(auth, "staff.read");
    if (!office && !self && !directory)
      throw new ForbiddenException("You don't have access to this.");
    const salaries = this.can(auth, "payroll.manage") && !auth.support;
    const scoped = this.prisma.forRequest(auth);
    const me = auth.membershipId ?? "";

    const assignments = await scoped.membershipRole.findMany({
      where: {
        role: { code: "staff" },
        ...(office || directory ? {} : { membershipId: me }),
        ...(office ? {} : { isActive: true }),
      },
      select: {
        isActive: true,
        invitedAt: true,
        confirmationRequestedAt: true,
        membership: {
          select: {
            id: true,
            user: {
              select: {
                displayName: true,
                email: true,
                phone: true,
                passwordHash: true,
              },
            },
            staffProfile: true,
          },
        },
      },
    });
    const members = assignments
      .map(({ membership, ...role }) => {
        const profile = membership.staffProfile;
        const user = membership.user;
        const account: Account = role.confirmationRequestedAt
          ? "confirming"
          : user.passwordHash
            ? "active"
            : !user.email
              ? "no-email"
              : role.invitedAt
                ? "invited"
                : "not-invited";
        const own = membership.id === me;
        const detailed = office || own;
        return {
          id: membership.id,
          name: user.displayName,
          designation: profile?.designation ?? "Staff",
          status: role.isActive ? ("Active" as const) : ("Inactive" as const),
          // Contact details and job terms for the office and the person only.
          email: detailed ? (user.email ?? "") : "",
          phone: detailed ? (user.phone ?? "") : "",
          employeeCode: detailed ? (profile?.employeeCode ?? "") : "",
          shiftStart: detailed ? (profile?.shiftStart ?? "") : "",
          shiftEnd: detailed ? (profile?.shiftEnd ?? "") : "",
          joinedOn: detailed ? isoDate(profile?.joinedOn) : "",
          monthlySalary:
            salaries || (own && self) ? (profile?.monthlySalary ?? 0) : 0,
          account: office ? account : undefined,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    const ids = members.map((item) => item.id);

    // Attendance: the office sees the chosen day and the month's totals for
    // everyone; a staff member their own month.
    const marks =
      office || self
        ? await scoped.staffAttendance.findMany({
            where: {
              membershipId: { in: office ? ids : [me] },
              date: monthRange(month),
            },
            orderBy: { date: "asc" },
          })
        : [];
    const dayMarks = office
      ? await scoped.staffAttendance.findMany({
          where: { membershipId: { in: ids }, date: asDate(date) },
        })
      : [];
    const summary: Record<string, Record<StaffStatus, number>> = {};
    for (const row of marks) {
      const counts = (summary[row.membershipId] ??= {
        Present: 0,
        Late: 0,
        "Half day": 0,
        Absent: 0,
        "On leave": 0,
      });
      counts[row.status as StaffStatus] += 1;
    }
    const todayMark = self
      ? await scoped.staffAttendance.findFirst({
          where: { membershipId: me, date: asDate(today) },
        })
      : null;

    // Payslips: the office sees the chosen month; a staff member their own.
    const payslips =
      salaries || self
        ? await scoped.payslip.findMany({
            where: salaries
              ? { month, membershipId: { in: ids } }
              : { membershipId: me },
            orderBy: [{ month: "desc" }],
            take: salaries ? undefined : 24,
          })
        : [];
    const nameOf = new Map(members.map((item) => [item.id, item]));

    return {
      scope: office ? "office" : self ? "self" : "directory",
      canManage: this.can(auth, "staff.manage") && !auth.support,
      canPayroll: salaries,
      today,
      now: stamp.slice(11),
      date,
      month,
      designations: staffDesignations,
      statuses: staffStatuses,
      staff: self && !office ? members.filter((m) => m.id === me) : members,
      me: self ? (members.find((item) => item.id === me) ?? null) : null,
      todayMark: todayMark ? markOf(todayMark) : null,
      day: dayMarks.map(markOf),
      monthMarks: self && !office ? marks.map(markOf) : [],
      summary,
      payslips: payslips.map((row) => ({
        id: row.id,
        member: row.membershipId,
        name: nameOf.get(row.membershipId)?.name ?? "",
        designation: nameOf.get(row.membershipId)?.designation ?? "",
        month: row.month,
        basic: row.basic,
        allowances: row.allowances,
        deductions: row.deductions,
        cuts: row.cuts,
        extras: row.extras,
        net: row.net,
        workingDays: row.workingDays,
        presentDays: row.presentDays,
        halfDays: row.halfDays,
        absentDays: row.absentDays,
        status: row.status as "Draft" | "Paid",
        paidOn: isoDate(row.paidOn),
        note: row.note,
      })),
    };
  }

  /** The staff member ids of this school (active or not). */
  private async staffIds(scoped: SchoolDb, ids: string[]) {
    const rows = await scoped.membershipRole.findMany({
      where: { role: { code: "staff" }, membershipId: { in: ids } },
      select: { membershipId: true },
    });
    return new Set(rows.map((row) => row.membershipId));
  }

  /** Adds a member of staff, or edits one when `id` is given. */
  async save(
    auth: AuthContext,
    input: StaffMemberInput,
    query: ViewQuery,
    meta: RequestMeta,
  ) {
    this.require(auth, "staff.manage");
    const school = await this.school(auth);
    const name = input.name.trim();
    const email = (input.email ?? "").trim().toLowerCase();
    const phone = (input.phone ?? "").replace(/[^\d+]/g, "");
    const designation = input.designation.trim();
    rule(
      name.length >= 2 && name.length <= 80,
      "Enter the person's full name.",
    );
    rule(!email || emailPattern.test(email), "Enter a valid email address.");
    rule(
      !phone || /^\+?\d{10,15}$/.test(phone),
      "Enter a valid mobile number.",
    );
    rule(
      designation.length >= 2 && designation.length <= 60,
      "Choose or type their job, e.g. Security guard.",
    );
    for (const time of [input.shiftStart, input.shiftEnd])
      rule(!time || timePattern.test(time), "Enter shift times as HH:mm.");
    rule(
      !input.joinedOn || datePattern.test(input.joinedOn),
      "Enter a valid joining date.",
    );
    const salary = input.monthlySalary;
    if (salary !== undefined && salary !== null) {
      rule(
        Number.isInteger(salary) && salary >= 0 && salary <= 10_000_000,
        "Enter the monthly salary in whole rupees.",
      );
      if (!this.can(auth, "payroll.manage"))
        throw new ForbiddenException("Only payroll can set salaries.");
    }
    if (input.id) rule(uuid.test(input.id), "Unknown member of staff.");

    let saved = "";
    let opened = false;
    await this.prisma.forRequest(auth).$transaction(async (tx) => {
      const scoped = tx as unknown as SchoolDb;
      await scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${school.id}, 0))`;
      if (input.id) {
        const known = await this.staffIds(scoped, [input.id]);
        if (!known.has(input.id))
          throw new NotFoundException("Unknown member of staff.");
      }
      const result = await this.academics.person(
        scoped,
        school.id,
        "staff",
        input.id ?? randomUUID(),
        {
          name,
          email: email || undefined,
          phone: phone || undefined,
          isActive: input.active,
        },
        new Map(),
      );
      saved = result.id;
      opened = result.opened;
      const fields = {
        designation,
        employeeCode: (input.employeeCode ?? "").trim().slice(0, 30),
        // Usually set in Attendance Settings: left as they are when not given.
        shiftStart: input.shiftStart,
        shiftEnd: input.shiftEnd,
        joinedOn: input.joinedOn ? asDate(input.joinedOn) : null,
        ...(salary !== undefined && salary !== null
          ? { monthlySalary: salary }
          : {}),
      };
      await scoped.staffProfile.upsert({
        where: {
          schoolId_membershipId: { schoolId: school.id, membershipId: saved },
        },
        create: { schoolId: school.id, membershipId: saved, ...fields },
        update: fields,
      });
    });
    const invites: OpenedProfile[] = opened
      ? [{ membershipId: saved, kind: "staff" }]
      : [];
    await this.accounts.welcome(auth, invites, meta);
    await this.audit.record({
      action: input.id ? "staff.updated" : "staff.added",
      ...auditActor(auth, meta),
      detail: { member: saved, designation, active: input.active },
    });
    return this.view(auth, query);
  }

  /** The office marks one day's attendance for several people. */
  async mark(
    auth: AuthContext,
    input: MarksInput,
    query: ViewQuery,
    meta: RequestMeta,
  ) {
    this.require(auth, "staff.manage");
    const school = await this.school(auth);
    checkMarks(input, schoolClock(school.timeZone).date);
    const scoped = this.prisma.forRequest(auth);
    const known = await this.staffIds(
      scoped,
      input.marks.map((item) => item.member),
    );
    rule(
      input.marks.every((item) => known.has(item.member)),
      "Unknown member of staff.",
    );
    await saveMarks(scoped, auth, school.id, input);
    await this.audit.record({
      action: "staff.attendance.marked",
      ...auditActor(auth, meta),
      detail: { date: input.date, count: input.marks.length },
    });
    return this.view(auth, { ...query, date: input.date });
  }

  /**
   * Draft payslips for a month from each active salaried member's salary
   * and attendance. Paid payslips are never changed; a Draft keeps its
   * allowances and is recalculated.
   */
  async generate(
    auth: AuthContext,
    month: string,
    query: ViewQuery,
    meta: RequestMeta,
  ) {
    this.require(auth, "payroll.manage");
    const school = await this.school(auth);
    rule(monthPattern.test(month), "Choose a month.");
    const { date: today } = schoolClock(school.timeZone);
    rule(month <= today.slice(0, 7), "Payroll can't run for a future month.");
    const scoped = this.prisma.forRequest(auth);
    const days = daysIn(month);
    let made = 0;
    await scoped.$transaction(async (schoolTx) => {
      await schoolTx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${school.id}, 0))`;
      const people = await schoolTx.membershipRole.findMany({
        where: { role: { code: "staff" }, isActive: true },
        select: {
          membershipId: true,
          membership: { select: { staffProfile: true } },
        },
      });
      const salaried = people.filter(
        (item) => (item.membership.staffProfile?.monthlySalary ?? 0) > 0,
      );
      rule(
        salaried.length > 0,
        "Set a monthly salary for your staff first (Support staff → Edit).",
      );
      const ids = salaried.map((item) => item.membershipId);
      const [marks, existing] = await Promise.all([
        schoolTx.staffAttendance.findMany({
          where: { membershipId: { in: ids }, date: monthRange(month) },
          select: {
            membershipId: true,
            status: true,
            lateCut: true,
            earlyCut: true,
            overtime: true,
            meals: true,
          },
        }),
        schoolTx.payslip.findMany({
          where: { month, membershipId: { in: ids } },
        }),
      ]);
      const rules = readRules(
        (await schoolTx.checkInSettings.findFirst())?.rules,
      );
      const slipOf = new Map(existing.map((row) => [row.membershipId, row]));
      for (const item of salaried) {
        const slip = slipOf.get(item.membershipId);
        if (slip?.status === "Paid") continue;
        const basic = item.membership.staffProfile!.monthlySalary;
        // Absences and half days are unpaid; the attendance rules add late
        // and early cuts, overtime and meals.
        const pay = monthPay(
          rules,
          basic,
          days,
          marks.filter((row) => row.membershipId === item.membershipId),
        );
        const allowances = slip?.allowances ?? 0;
        const fields = {
          basic,
          ...pay,
          net: Math.max(0, basic + allowances + pay.extras - pay.deductions),
          workingDays: days,
        };
        if (slip)
          await schoolTx.payslip.update({
            where: { id: slip.id },
            data: fields,
          });
        else
          await schoolTx.payslip.create({
            data: {
              schoolId: school.id,
              membershipId: item.membershipId,
              month,
              allowances,
              ...fields,
            },
          });
        made += 1;
      }
    });
    await this.audit.record({
      action: "payroll.generated",
      ...auditActor(auth, meta),
      detail: { month, payslips: made },
    });
    return this.view(auth, { ...query, month });
  }

  /** Adjusts a Draft payslip's allowances, deductions and note. */
  async adjust(
    auth: AuthContext,
    id: string,
    input: PayslipInput,
    query: ViewQuery,
    meta: RequestMeta,
  ) {
    this.require(auth, "payroll.manage");
    await this.school(auth);
    rule(uuid.test(id), "Unknown payslip.");
    for (const value of [input.allowances, input.deductions])
      rule(
        Number.isInteger(value) && value >= 0 && value <= 10_000_000,
        "Enter amounts in whole rupees.",
      );
    const scoped = this.prisma.forRequest(auth);
    const slip = await scoped.payslip.findUnique({ where: { id } });
    if (!slip) throw new NotFoundException("Unknown payslip.");
    rule(slip.status === "Draft", "A paid payslip can't be changed.");
    rule(
      input.deductions <= slip.basic + input.allowances + slip.extras,
      "Deductions can't be more than the pay.",
    );
    await scoped.payslip.update({
      where: { id },
      data: {
        allowances: input.allowances,
        deductions: input.deductions,
        net: slip.basic + input.allowances + slip.extras - input.deductions,
        note: (input.note ?? "").slice(0, 200),
      },
    });
    await this.audit.record({
      action: "payroll.adjusted",
      ...auditActor(auth, meta),
      detail: { payslip: id, month: slip.month },
    });
    return this.view(auth, { ...query, month: slip.month });
  }

  /** Marks Draft payslips Paid (one, or the whole month). */
  async pay(
    auth: AuthContext,
    input: { ids: string[]; paidOn?: string },
    query: ViewQuery,
    meta: RequestMeta,
  ) {
    this.require(auth, "payroll.manage");
    const school = await this.school(auth);
    const { date: today } = schoolClock(school.timeZone);
    rule(input.ids.length > 0, "Choose the payslips to mark paid.");
    rule(
      input.ids.every((id) => uuid.test(id)),
      "Unknown payslip.",
    );
    const paidOn = input.paidOn ?? today;
    rule(datePattern.test(paidOn) && paidOn <= today, "Choose the pay date.");
    const scoped = this.prisma.forRequest(auth);
    const slips = await scoped.payslip.findMany({
      where: { id: { in: input.ids } },
      select: { id: true, month: true, status: true },
    });
    rule(slips.length === input.ids.length, "Unknown payslip.");
    const drafts = slips.filter((slip) => slip.status === "Draft");
    rule(drafts.length > 0, "These payslips are already paid.");
    await scoped.payslip.updateMany({
      where: { id: { in: drafts.map((slip) => slip.id) } },
      data: { status: "Paid", paidOn: asDate(paidOn) },
    });
    await this.audit.record({
      action: "payroll.paid",
      ...auditActor(auth, meta),
      detail: { month: slips[0].month, payslips: drafts.length },
    });
    return this.view(auth, { ...query, month: slips[0].month });
  }
}
