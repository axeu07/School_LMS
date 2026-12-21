import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { AccessPolicyService } from "../../common/access/access-policy.service";
import { AuditService } from "../../common/audit.service";
import { lateNote } from "../../common/offline/made-at";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import { PrismaService } from "../../database/prisma.service";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import {
  actorName,
  allowRetention,
  asDate,
  can,
  clientSchool,
  clockOf,
  day,
  deny,
  eraseNotifications,
  guardiansOf,
  lockSchool,
  notifyGuardians,
  rule,
  studentName,
  unique,
  type CareSchool,
} from "./care-support";
import {
  defaultPassWindowMinutes,
  effectiveGate,
  gateDay,
  isDate,
  isTime,
  maxPassAttempts,
  mobileNumber,
  passBookingDays,
  passClosesAt,
  passMetadataDays,
  passTiming,
  passTimingMessage,
  passWindowChoices,
  photoProblem,
  retentionCutoff,
  shiftDate,
  type GateRow,
} from "./lms/pickup-rules";
import {
  compactStamp,
  newCode,
  newOtp,
  qrToken,
  readSecret,
  sameHash,
  secretHash,
} from "./pass-secrets";

const href = "/demo/parent/pickup";
const live = ["Active", "Locked"];

export type PersonInput = {
  student: string;
  name: string;
  relation: string;
  phone: string;
  photo?: string;
};
export type PassInput = {
  student: string;
  date: string;
  time: string;
  name: string;
  relation: string;
  phone: string;
  note?: string;
};
export type CheckInInput = {
  student: string;
  method: "Parent" | "Authorised person" | "School bus";
  collector?: string;
};
export type CorrectionInput = {
  reason: string;
  voided?: boolean;
  time?: string;
  person?: string;
};

type GateRecord = GateRow & {
  person: string;
  method: string;
  by: string;
  at: string;
  reason?: string | null;
  collector?: string | null;
};

/** What the gate staff get back when a pass is issued: shown once, never stored. */
export type IssuedSecrets = {
  pass: string;
  otp: string;
  code: string;
  qr: string;
  closesAt: string;
};

/**
 * Phase 4B.4: check-in, pickup and the gate log for client schools.
 *
 * - People: parents add, the office approves after an ID check.
 * - Passes: a parent (or the office, audited and notified) issues a one-day
 *   pass. Its 6-digit OTP, fallback code and signed QR are shown once; only
 *   keyed hashes are stored. Any of the three redeems the same single-use
 *   pass, within the school's window around the pickup time, after staff
 *   confirm the collector's ID. Five wrong codes lock it.
 * - Gate: staff check children in and out with the school's own clock. The
 *   log is append-only; the office corrects it with a reason.
 */
@Injectable()
export class PickupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly audit: AuditService,
  ) {}

  // ---------- Who may do what ----------

  private isOffice(auth: AuthContext) {
    return !!auth.support || auth.role === "school-admin";
  }

  /** The child is in this profile's scope (404 otherwise). */
  private async inScope(auth: AuthContext, student: string) {
    await this.access.assertStudent(auth, student);
  }

  /** A linked parent, or the office with pickup.manage. */
  private async familyOrOffice(auth: AuthContext, student: string) {
    await this.inScope(auth, student);
    const parent = auth.role === "parent" && can(auth, "pickup.read");
    if (!parent && !(this.isOffice(auth) && can(auth, "pickup.manage")))
      deny();
    return parent ? ("parent" as const) : ("school" as const);
  }

  /** Gate staff: pickup.verify, for children in their scope. */
  private async gateStaff(auth: AuthContext, student: string) {
    if (auth.role === "parent" || !can(auth, "pickup.verify")) deny();
    await this.inScope(auth, student);
  }

  private async settings(scoped: SchoolDb) {
    const row = await scoped.pickupSettings.findFirst();
    return { passWindowMinutes: row?.passWindowMinutes ?? defaultPassWindowMinutes };
  }

  // ---------- Reading ----------

  private gateRow(row: {
    id: string;
    studentMembershipId: string;
    date: Date;
    kind: string;
    time: string;
    person: string;
    method: string;
    recordedByName: string;
    correctsId: string | null;
    voided: boolean;
    reason: string | null;
    at: Date;
    collectorId: string | null;
  }): GateRecord {
    return {
      id: row.id,
      student: row.studentMembershipId,
      date: day(row.date),
      kind: row.kind as "in" | "out",
      time: row.time,
      person: row.person,
      method: row.method,
      by: row.recordedByName,
      corrects: row.correctsId,
      voided: row.voided,
      reason: row.reason,
      at: row.at.toISOString(),
      collector: row.collectorId,
    };
  }

  private async gateFor(scoped: SchoolDb, student: string, date: string) {
    const rows = await scoped.gateEvent.findMany({
      where: { studentMembershipId: student, date: asDate(date) },
    });
    return rows.map((row) => this.gateRow(row));
  }

  /**
   * Passes whose window has closed stop working: they become Expired and
   * their secret hashes are deleted at once.
   */
  private async expireDue(
    scoped: SchoolDb,
    clock: ReturnType<typeof clockOf>,
    window: number,
  ) {
    const open = await scoped.pickupPass.findMany({
      where: { status: { in: live }, date: { lte: asDate(clock.today) } },
      select: { id: true, date: true, time: true },
    });
    const due = open
      .filter(
        (pass) =>
          passTiming(
            { date: day(pass.date), time: pass.time },
            window,
            clock.today,
            clock.time,
          ) === "late",
      )
      .map((pass) => pass.id);
    if (!due.length) return;
    await scoped.pickupPassSecret.deleteMany({ where: { passId: { in: due } } });
    await scoped.pickupPass.updateMany({
      where: { id: { in: due }, status: { in: live } },
      data: { status: "Expired" },
    });
  }

  /**
   * The pickup records this profile may see: the office every child, a
   * teacher their sections' children, a parent their linked children.
   * Gate history starts at `from` (default: two weeks ago); a parent may ask
   * for their child's whole retained history.
   */
  async view(auth: AuthContext, from?: string) {
    if (!can(auth, "pickup.read", "pickup.verify", "pickup.manage")) deny();
    const school = await clientSchool(this.prisma, auth);
    const scoped = this.prisma.forRequest(auth);
    const clock = clockOf(school);
    const settings = await this.settings(scoped);
    await this.expireDue(scoped, clock, settings.passWindowMinutes);
    const scope = await this.access.students(auth);
    const students = scope.all ? undefined : [...scope.ids];
    const whose = students ? { studentMembershipId: { in: students } } : {};
    const since =
      from && isDate(from) ? from : shiftDate(clock.today, -14);
    const [people, passes, gate, guardians] = await Promise.all([
      scoped.pickupPerson.findMany({
        where: whose,
        orderBy: { createdAt: "asc" },
        include: { photo: { select: { data: true } } },
      }),
      scoped.pickupPass.findMany({
        where: {
          ...whose,
          date: { gte: asDate(shiftDate(clock.today, -passMetadataDays)) },
        },
        orderBy: { createdAt: "desc" },
      }),
      scoped.gateEvent.findMany({
        where: { ...whose, date: { gte: asDate(since) } },
        orderBy: [{ date: "desc" }, { at: "asc" }],
      }),
      students
        ? guardiansOf(scoped, students)
        : scoped.parentStudentRelationship
            .findMany({ select: { studentMembershipId: true } })
            .then((rows) =>
              guardiansOf(scoped, [
                ...new Set(rows.map((row) => row.studentMembershipId)),
              ]),
            ),
    ]);
    const rows = gate.map((row) => this.gateRow(row));
    const office = this.isOffice(auth) && can(auth, "pickup.manage");
    return {
      today: clock.today,
      time: clock.time,
      settings,
      guardians,
      pickupPeople: people.map((row) => ({
        id: row.id,
        student: row.studentMembershipId,
        name: row.name,
        relation: row.relation,
        phone: row.phone,
        photo: row.photo?.data ?? "",
        status: row.status as "Approved" | "Pending approval",
        addedBy: row.addedBy as "parent" | "school",
      })),
      passes: passes.map((row) => ({
        id: row.id,
        student: row.studentMembershipId,
        date: day(row.date),
        name: row.name,
        relation: row.relation,
        phone: row.phone,
        time: row.time,
        note: row.note,
        // Secrets are shown once, when issued; never again.
        otp: "",
        code: "",
        status: row.status as
          "Active" | "Used" | "Cancelled" | "Locked" | "Expired",
        createdAt: row.createdAt.toISOString(),
        usedAt: row.usedAt?.toISOString(),
        verifiedBy: row.verifiedByName ?? undefined,
        issuedBy: row.issuedBy as "parent" | "school",
        failedAttempts: row.failedAttempts,
      })),
      gate: effectiveGate(rows).map((row) => ({
        id: row.id,
        student: row.student,
        date: row.date,
        kind: row.kind,
        time: row.time,
        person: row.person,
        method: row.method,
        by: row.by,
        corrected: row.corrects ? (row.reason ?? "") : undefined,
      })),
      /** The office sees every correction and what it replaced. */
      corrections: office
        ? rows
            .filter((row) => row.corrects)
            .map((row) => ({
              id: row.id,
              corrects: row.corrects!,
              reason: row.reason ?? "",
              voided: !!row.voided,
              by: row.by,
              at: row.at,
              original: rows.find((item) => item.id === row.corrects),
            }))
        : [],
    };
  }

  // ---------- Pickup people ----------

  async addPerson(auth: AuthContext, input: PersonInput, meta: RequestMeta) {
    const school = await clientSchool(this.prisma, auth);
    const by = await this.familyOrOffice(auth, input.student);
    const name = input.name.trim();
    const relation = input.relation.trim();
    const phone = mobileNumber(input.phone);
    rule(name.length >= 2 && name.length <= 160, "Enter the person's full name.");
    rule(
      relation.length >= 2 && relation.length <= 80,
      "Enter how they are related to the child.",
    );
    rule(phone, "Enter a 10-digit mobile number.");
    const photo = input.photo ?? "";
    if (photo) rule(!photoProblem(photo), photoProblem(photo));
    const scoped = this.prisma.forRequest(auth);
    const id = await scoped.$transaction(async (tx) => {
      const work = tx as unknown as SchoolDb;
      await lockSchool(work, school.id, "pickup");
      const duplicate = await work.pickupPerson.findFirst({
        where: { studentMembershipId: input.student, phone },
        select: { id: true },
      });
      rule(!duplicate, "This person is already on the pickup list.");
      const row = await work.pickupPerson.create({
        data: {
          schoolId: school.id,
          studentMembershipId: input.student,
          name,
          relation,
          phone,
          // The office checks ID before a person a parent added is approved.
          status: by === "school" ? "Approved" : "Pending approval",
          addedBy: by,
          addedByMembershipId: auth.membershipId,
          approvedByMembershipId: by === "school" ? auth.membershipId : null,
          approvedAt: by === "school" ? new Date() : null,
        },
        select: { id: true },
      });
      if (photo)
        await work.pickupPersonPhoto.create({
          data: {
            schoolId: school.id,
            personId: row.id,
            data: photo,
            bytes: Math.floor((photo.split(",")[1].length * 3) / 4),
          },
        });
      return row.id;
    });
    await this.audit.record({
      action: "pickup.person_added",
      ...auditActor(auth, meta),
      detail: { person: id, student: input.student, by, photo: !!photo },
    });
    return this.view(auth);
  }

  async approvePerson(auth: AuthContext, id: string, meta: RequestMeta) {
    await clientSchool(this.prisma, auth);
    if (!this.isOffice(auth) || !can(auth, "pickup.manage")) deny();
    const scoped = this.prisma.forRequest(auth);
    const row = await scoped.pickupPerson.findFirst({ where: { id } });
    if (!row) throw new NotFoundException("Not found.");
    rule(row.status === "Pending approval", "This person is already approved.");
    await scoped.pickupPerson.updateMany({
      where: { id, status: "Pending approval" },
      data: {
        status: "Approved",
        approvedByMembershipId: auth.membershipId,
        approvedAt: new Date(),
      },
    });
    await this.audit.record({
      action: "pickup.person_approved",
      ...auditActor(auth, meta),
      detail: { person: id, student: row.studentMembershipId },
    });
    return this.view(auth);
  }

  /** Removes the person and deletes their photo. Gate records keep the name. */
  async removePerson(auth: AuthContext, id: string, meta: RequestMeta) {
    await clientSchool(this.prisma, auth);
    const scoped = this.prisma.forRequest(auth);
    const row = await scoped.pickupPerson.findFirst({ where: { id } });
    if (!row) throw new NotFoundException("Not found.");
    await this.familyOrOffice(auth, row.studentMembershipId);
    await scoped.pickupPerson.deleteMany({ where: { id } });
    await this.audit.record({
      action: "pickup.person_removed",
      ...auditActor(auth, meta),
      detail: { person: id, student: row.studentMembershipId },
    });
    return this.view(auth);
  }

  // ---------- Passes ----------

  private async issueSecrets(
    work: SchoolDb,
    school: CareSchool,
    pass: { id: string; date: string; time: string },
    version: number,
    window: number,
  ): Promise<IssuedSecrets> {
    const otp = newOtp();
    const code = newCode();
    await work.pickupPassSecret.upsert({
      where: { schoolId_passId: { schoolId: school.id, passId: pass.id } },
      create: {
        schoolId: school.id,
        passId: pass.id,
        otpHash: secretHash("otp", school.id, pass.id, version, otp),
        codeHash: secretHash("code", school.id, pass.id, version, code),
        version,
      },
      update: {
        otpHash: secretHash("otp", school.id, pass.id, version, otp),
        codeHash: secretHash("code", school.id, pass.id, version, code),
        version,
      },
    });
    const closesAt = passClosesAt(pass, window);
    return {
      pass: pass.id,
      otp,
      code,
      qr: qrToken(school.id, pass.id, version, closesAt),
      closesAt,
    };
  }

  async createPass(auth: AuthContext, input: PassInput, meta: RequestMeta) {
    const school = await clientSchool(this.prisma, auth);
    const by = await this.familyOrOffice(auth, input.student);
    const { today } = clockOf(school);
    rule(
      isDate(input.date) &&
        input.date >= today &&
        input.date <= shiftDate(today, passBookingDays),
      "Choose a date from today up to a week ahead.",
    );
    const name = input.name.trim();
    const relation = input.relation.trim();
    const phone = mobileNumber(input.phone);
    rule(name.length >= 2 && name.length <= 160, "Enter the person's full name.");
    rule(relation.length >= 2 && relation.length <= 80, "Enter their relation.");
    rule(phone, "Enter a 10-digit mobile number.");
    rule(isTime(input.time), "Choose a pickup time.");
    const note = (input.note ?? "").trim().slice(0, 200);
    const scoped = this.prisma.forRequest(auth);
    const { passWindowMinutes } = await this.settings(scoped);
    const issued = await unique(
      () =>
        scoped.$transaction(async (tx) => {
          const work = tx as unknown as SchoolDb;
          await lockSchool(work, school.id, "pickup");
          const pass = await work.pickupPass.create({
            data: {
              schoolId: school.id,
              studentMembershipId: input.student,
              date: asDate(input.date),
              time: input.time,
              name,
              relation,
              phone,
              note,
              status: "Active",
              issuedBy: by,
              issuedByMembershipId: auth.membershipId,
            },
            select: { id: true },
          });
          return this.issueSecrets(
            work,
            school,
            { id: pass.id, date: input.date, time: input.time },
            1,
            passWindowMinutes,
          );
        }),
      "There is already a pickup pass for this day. Cancel it first.",
    );
    await this.audit.record({
      action: "pickup.pass_issued",
      ...auditActor(auth, meta),
      detail: { pass: issued.pass, student: input.student, date: input.date, by },
    });
    if (by === "school") {
      const child = (await studentName(scoped, input.student)).split(" ")[0];
      await notifyGuardians(scoped, school.id, {
        kind: "pickup",
        student: input.student,
        event: "pass-issued:" + issued.pass,
        title: "Pickup pass issued by the school",
        body:
          "The school office issued a pickup pass for " +
          child +
          ": " +
          name +
          " (" +
          relation +
          ") on " +
          input.date +
          " around " +
          input.time +
          ".",
        href,
      });
    }
    return { view: await this.view(auth), issued };
  }

  private async passFor(scoped: SchoolDb, id: string) {
    const pass = await scoped.pickupPass.findFirst({ where: { id } });
    if (!pass) throw new NotFoundException("Not found.");
    return pass;
  }

  async cancelPass(auth: AuthContext, id: string, meta: RequestMeta) {
    const school = await clientSchool(this.prisma, auth);
    const scoped = this.prisma.forRequest(auth);
    const pass = await this.passFor(scoped, id);
    await this.familyOrOffice(auth, pass.studentMembershipId);
    rule(live.includes(pass.status), "Only an active pass can be cancelled.");
    await scoped.$transaction(async (tx) => {
      const work = tx as unknown as SchoolDb;
      await lockSchool(work, school.id, "pickup");
      const done = await work.pickupPass.updateMany({
        where: { id, status: { in: live } },
        data: { status: "Cancelled", cancelledAt: new Date() },
      });
      rule(done.count === 1, "Only an active pass can be cancelled.");
      await work.pickupPassSecret.deleteMany({ where: { passId: id } });
    });
    await this.audit.record({
      action: "pickup.pass_cancelled",
      ...auditActor(auth, meta),
      detail: { pass: id, student: pass.studentMembershipId },
    });
    return this.view(auth);
  }

  /** New OTP, code and QR for a lost pass; the old ones stop working. */
  async reissuePass(auth: AuthContext, id: string, meta: RequestMeta) {
    const school = await clientSchool(this.prisma, auth);
    const scoped = this.prisma.forRequest(auth);
    const pass = await this.passFor(scoped, id);
    await this.familyOrOffice(auth, pass.studentMembershipId);
    rule(
      pass.status === "Active",
      pass.status === "Locked"
        ? "This pass is locked. The school office must unlock it first."
        : "Only an active pass can be reissued.",
    );
    const { passWindowMinutes } = await this.settings(scoped);
    const issued = await scoped.$transaction(async (tx) => {
      const work = tx as unknown as SchoolDb;
      await lockSchool(work, school.id, "pickup");
      const secret = await work.pickupPassSecret.findFirst({
        where: { passId: id },
        select: { version: true },
      });
      const fresh = await work.pickupPass.findFirst({
        where: { id, status: "Active" },
        select: { id: true },
      });
      rule(fresh, "Only an active pass can be reissued.");
      return this.issueSecrets(
        work,
        school,
        { id, date: day(pass.date), time: pass.time },
        (secret?.version ?? 0) + 1,
        passWindowMinutes,
      );
    });
    await this.audit.record({
      action: "pickup.pass_reissued",
      ...auditActor(auth, meta),
      detail: { pass: id, student: pass.studentMembershipId },
    });
    return { view: await this.view(auth), issued };
  }

  async unlockPass(
    auth: AuthContext,
    id: string,
    reason: string,
    meta: RequestMeta,
  ) {
    const school = await clientSchool(this.prisma, auth);
    if (!this.isOffice(auth) || !can(auth, "pickup.manage")) deny();
    const text = reason.trim();
    rule(text.length >= 5 && text.length <= 300, "Give a reason for unlocking.");
    const scoped = this.prisma.forRequest(auth);
    const pass = await this.passFor(scoped, id);
    const done = await scoped.$transaction(async (tx) => {
      const work = tx as unknown as SchoolDb;
      await lockSchool(work, school.id, "pickup");
      return work.pickupPass.updateMany({
        where: { id, status: "Locked" },
        data: { status: "Active", failedAttempts: 0, lockedAt: null },
      });
    });
    rule(done.count === 1, "This pass isn't locked.");
    await this.audit.record({
      action: "pickup.pass_unlocked",
      ...auditActor(auth, meta),
      detail: { pass: id, student: pass.studentMembershipId, reason: text },
    });
    return this.view(auth);
  }

  // ---------- The gate ----------

  async checkIn(auth: AuthContext, input: CheckInInput, meta: RequestMeta) {
    const school = await clientSchool(this.prisma, auth);
    await this.gateStaff(auth, input.student);
    const scoped = this.prisma.forRequest(auth);
    const clock = clockOf(school);
    let person = "School bus";
    if (input.method !== "School bus") {
      rule(input.collector, "Say who dropped the child off.");
      person = await this.collectorName(
        scoped,
        input.student,
        input.collector!,
        input.method === "Parent" ? "guardian" : "person",
      );
    }
    const by = await actorName(scoped, auth);
    const id = await scoped.$transaction(async (tx) => {
      const work = tx as unknown as SchoolDb;
      await lockSchool(work, school.id, "pickup");
      const status = gateDay(
        await this.gateFor(work, input.student, clock.today),
        input.student,
        clock.today,
      );
      rule(
        status.state === "Not arrived",
        "This child is already checked in today.",
      );
      const row = await work.gateEvent.create({
        data: {
          schoolId: school.id,
          studentMembershipId: input.student,
          date: asDate(clock.today),
          kind: "in",
          time: clock.time,
          person,
          method: input.method,
          collectorId: input.collector ?? null,
          recordedByMembershipId: auth.membershipId,
          recordedByName: by,
        },
        select: { id: true },
      });
      return row.id;
    });
    const child = (await studentName(scoped, input.student)).split(" ")[0];
    await notifyGuardians(scoped, school.id, {
      kind: "pickup",
      student: input.student,
      event: "gate:" + id,
      title: "Arrived safely",
      body:
        child +
        " was checked in at " +
        clock.time +
        (input.method === "School bus" ? " (school bus)." : " by " + person + ".") +
        lateNote(school.timeZone),
      href,
    });
    await this.audit.record({
      action: "pickup.checked_in",
      ...auditActor(auth, meta),
      detail: { event: id, student: input.student, method: input.method },
    });
    return this.view(auth);
  }

  /** A guardian linked to the child, or an approved pickup person for them. */
  private async collectorName(
    scoped: SchoolDb,
    student: string,
    collector: string,
    kind: "guardian" | "person",
  ) {
    if (kind === "guardian") {
      const guardian = (await guardiansOf(scoped, [student])).find(
        (row) => row.id === collector,
      );
      rule(guardian, "Choose someone on the child's pickup list.");
      return guardian.name + " (" + guardian.relation + ")";
    }
    const person = await scoped.pickupPerson.findFirst({
      where: { id: collector, studentMembershipId: student },
    });
    rule(person, "Choose someone on the child's pickup list.");
    rule(
      person.status === "Approved",
      "This person is still waiting for approval. Use a pickup pass instead.",
    );
    return person.name + " (" + person.relation + ")";
  }

  /** Hands the child to a guardian or approved person, after an ID check. */
  async checkOut(
    auth: AuthContext,
    input: { student: string; collector: string; idChecked: boolean },
    meta: RequestMeta,
  ) {
    const school = await clientSchool(this.prisma, auth);
    await this.gateStaff(auth, input.student);
    rule(
      input.idChecked === true,
      "Confirm you have matched the person with their photo or ID.",
    );
    const scoped = this.prisma.forRequest(auth);
    const guardian = (await guardiansOf(scoped, [input.student])).some(
      (row) => row.id === input.collector,
    );
    const person = await this.collectorName(
      scoped,
      input.student,
      input.collector,
      guardian ? "guardian" : "person",
    );
    return this.handOver(auth, school, scoped, meta, {
      student: input.student,
      person,
      method: guardian ? "Parent" : "Authorised person",
      collector: input.collector,
    });
  }

  private async handOver(
    auth: AuthContext,
    school: CareSchool,
    scoped: SchoolDb,
    meta: RequestMeta,
    input: {
      student: string;
      person: string;
      method: string;
      collector: string;
      /** Redeems this pass in the same transaction (single use). */
      pass?: { id: string; version: number };
    },
  ) {
    const clock = clockOf(school);
    const by = await actorName(scoped, auth);
    const id = await scoped.$transaction(async (tx) => {
      const work = tx as unknown as SchoolDb;
      await lockSchool(work, school.id, "pickup");
      const status = gateDay(
        await this.gateFor(work, input.student, clock.today),
        input.student,
        clock.today,
      );
      rule(
        status.state === "In school",
        "Only a child who is in school can be checked out.",
      );
      if (input.pass) {
        // Single use: only the issue the code belongs to, only while active.
        const secret = await work.pickupPassSecret.deleteMany({
          where: { passId: input.pass.id, version: input.pass.version },
        });
        const used = await work.pickupPass.updateMany({
          where: { id: input.pass.id, status: "Active" },
          data: {
            status: "Used",
            usedAt: new Date(),
            verifiedByMembershipId: auth.membershipId,
            verifiedByName: by,
          },
        });
        if (secret.count !== 1 || used.count !== 1)
          throw new ConflictException("This pass has already been used.");
      }
      const row = await work.gateEvent.create({
        data: {
          schoolId: school.id,
          studentMembershipId: input.student,
          date: asDate(clock.today),
          kind: "out",
          time: clock.time,
          person: input.person,
          method: input.method,
          collectorId: input.collector,
          idChecked: true,
          recordedByMembershipId: auth.membershipId,
          recordedByName: by,
        },
        select: { id: true },
      });
      return row.id;
    });
    const child = (await studentName(scoped, input.student)).split(" ")[0];
    await notifyGuardians(scoped, school.id, {
      kind: "pickup",
      student: input.student,
      event: "gate:" + id,
      title: "Picked up",
      body:
        child +
        " was collected at " +
        clock.time +
        " by " +
        input.person +
        " (" +
        input.method +
        ").",
      href,
    });
    await this.audit.record({
      action: input.pass ? "pickup.pass_used" : "pickup.checked_out",
      ...auditActor(auth, meta),
      detail: {
        event: id,
        student: input.student,
        method: input.method,
        ...(input.pass ? { pass: input.pass.id } : {}),
      },
    });
    return this.view(auth);
  }

  /**
   * Checks a child out against today's pass: the OTP, the fallback code or
   * the signed QR, after staff confirm the collector's ID. Wrong codes count
   * against the pass; the fifth locks it.
   */
  async verifyPass(
    auth: AuthContext,
    input: { student: string; secret: string; idChecked: boolean },
    meta: RequestMeta,
  ) {
    const school = await clientSchool(this.prisma, auth);
    await this.gateStaff(auth, input.student);
    rule(input.secret.trim(), "Enter the OTP or scan the QR pass.");
    rule(
      input.idChecked === true,
      "Confirm you have checked the collector's photo ID. A code alone isn't enough.",
    );
    const scoped = this.prisma.forRequest(auth);
    const clock = clockOf(school);
    const { passWindowMinutes } = await this.settings(scoped);
    const read = readSecret(school.id, input.secret);
    type Outcome =
      | { ok: true; pass: { id: string; version: number; name: string; relation: string }; method: string }
      | { ok: false; message: string; locked?: string; tries?: number };
    const outcome: Outcome = await scoped.$transaction(async (tx) => {
      const work = tx as unknown as SchoolDb;
      await lockSchool(work, school.id, "pickup");
      const pass = await work.pickupPass.findFirst({
        where: {
          studentMembershipId: input.student,
          date: asDate(clock.today),
          status: { in: live },
        },
        include: { secret: true },
      });
      if (!pass)
        return {
          ok: false,
          message: "There is no active pickup pass for this child today.",
        };
      if (pass.status === "Locked")
        return {
          ok: false,
          message:
            "This pass is locked after too many wrong codes. The school office can unlock it.",
        };
      const secret = pass.secret;
      if (!secret)
        return { ok: false, message: "This pass has already been used." };
      let matched = false;
      let method = "OTP";
      if (read.kind === "qr") {
        method = "QR pass";
        matched =
          read.valid &&
          read.passId === pass.id &&
          read.version === secret.version;
        if (matched && read.closes < compactStamp(clock.stamp))
          return { ok: false, message: "This pass has expired." };
      } else if (read.kind === "otp" || read.kind === "code") {
        method = read.kind === "otp" ? "OTP" : "QR pass";
        matched = sameHash(
          read.kind === "otp" ? secret.otpHash : secret.codeHash,
          secretHash(read.kind, school.id, pass.id, secret.version, read.value),
        );
      }
      if (!matched) {
        const tries = pass.failedAttempts + 1;
        const lock = tries >= maxPassAttempts;
        await work.pickupPass.updateMany({
          where: { id: pass.id, status: "Active" },
          data: lock
            ? { failedAttempts: maxPassAttempts, status: "Locked", lockedAt: new Date() }
            : { failedAttempts: tries },
        });
        return lock
          ? {
              ok: false,
              locked: pass.id,
              tries,
              message:
                "Too many wrong codes: this pass is now locked. The school office can unlock it.",
            }
          : {
              ok: false,
              tries,
              message:
                "This code doesn't match the child's pickup pass. " +
                (maxPassAttempts - tries) +
                " tries left.",
            };
      }
      const timing = passTiming(
        { date: day(pass.date), time: pass.time },
        passWindowMinutes,
        clock.today,
        clock.time,
      );
      if (timing !== "open")
        return { ok: false, message: passTimingMessage(timing, passWindowMinutes) };
      return {
        ok: true,
        pass: {
          id: pass.id,
          version: secret.version,
          name: pass.name,
          relation: pass.relation,
        },
        method,
      };
    });
    if (!outcome.ok) {
      await this.audit.record({
        action: outcome.locked ? "pickup.pass_locked" : "pickup.pass_refused",
        ...auditActor(auth, meta),
        detail: {
          student: input.student,
          reason: outcome.message,
          ...(outcome.tries ? { tries: outcome.tries } : {}),
        },
      });
      if (outcome.locked) {
        const child = (await studentName(scoped, input.student)).split(" ")[0];
        await notifyGuardians(scoped, school.id, {
          kind: "pickup",
          student: input.student,
          event: "pass-locked:" + outcome.locked,
          title: "Pickup pass locked",
          body:
            "Too many wrong codes were tried for " +
            child +
            "'s pickup pass today. The school office can unlock it.",
          href,
        });
      }
      throw new ConflictException(outcome.message);
    }
    return this.handOver(auth, school, scoped, meta, {
      student: input.student,
      person: outcome.pass.name + " (" + outcome.pass.relation + ")",
      method: outcome.method,
      collector: outcome.pass.id,
      pass: { id: outcome.pass.id, version: outcome.pass.version },
    });
  }

  /**
   * The office corrects a gate record with a reason: a new record replaces
   * (or voids) the original, which is kept unchanged.
   */
  async correct(
    auth: AuthContext,
    id: string,
    input: CorrectionInput,
    meta: RequestMeta,
  ) {
    const school = await clientSchool(this.prisma, auth);
    if (!this.isOffice(auth) || !can(auth, "pickup.manage")) deny();
    const reason = input.reason.trim();
    rule(reason.length >= 5 && reason.length <= 300, "Give a reason for the correction.");
    if (input.time !== undefined) rule(isTime(input.time), "Enter a time as HH:MM.");
    const scoped = this.prisma.forRequest(auth);
    const original = await scoped.gateEvent.findFirst({ where: { id } });
    if (!original) throw new NotFoundException("Not found.");
    const student = original.studentMembershipId;
    const date = day(original.date);
    const by = await actorName(scoped, auth);
    const correction = await unique(
      () =>
        scoped.$transaction(async (tx) => {
          const work = tx as unknown as SchoolDb;
          await lockSchool(work, school.id, "pickup");
          const rows = await this.gateFor(work, student, date);
          rule(
            effectiveGate(rows).some((row) => row.id === id),
            "This record has already been corrected.",
          );
          if (input.voided && original.kind === "in")
            rule(
              gateDay(rows, student, date).state !== "Picked up",
              "Correct the check-out first.",
            );
          const person = (input.person ?? original.person).trim();
          rule(person.length >= 2 && person.length <= 200, "Say who it was.");
          return work.gateEvent.create({
            data: {
              schoolId: school.id,
              studentMembershipId: student,
              date: original.date,
              kind: original.kind,
              time: input.time ?? original.time,
              person,
              method: original.method,
              collectorId: original.collectorId,
              idChecked: original.idChecked,
              recordedByMembershipId: auth.membershipId,
              recordedByName: by,
              correctsId: id,
              voided: !!input.voided,
              reason,
            },
            select: { id: true },
          });
        }),
      "This record has already been corrected.",
    );
    const child = (await studentName(scoped, student)).split(" ")[0];
    await notifyGuardians(scoped, school.id, {
      kind: "pickup",
      student,
      event: "gate-corrected:" + correction.id,
      title: "Gate record corrected",
      body:
        "The school office corrected " +
        child +
        "'s " +
        (original.kind === "in" ? "check-in" : "check-out") +
        " on " +
        date +
        ": " +
        reason,
      href,
    });
    await this.audit.record({
      action: "pickup.gate_corrected",
      ...auditActor(auth, meta),
      detail: {
        event: correction.id,
        corrects: id,
        student,
        reason,
        voided: !!input.voided,
      },
    });
    return this.view(auth);
  }

  // ---------- Settings, retention, erasure ----------

  async saveSettings(
    auth: AuthContext,
    passWindowMinutes: number,
    meta: RequestMeta,
  ) {
    const school = await clientSchool(this.prisma, auth);
    if (!this.isOffice(auth) || !can(auth, "pickup.manage")) deny();
    rule(
      (passWindowChoices as readonly number[]).includes(passWindowMinutes),
      "Choose one of the offered pass windows.",
    );
    await this.prisma.forRequest(auth).pickupSettings.upsert({
      where: { schoolId: school.id },
      create: { schoolId: school.id, passWindowMinutes },
      update: { passWindowMinutes },
    });
    await this.audit.record({
      action: "pickup.settings_changed",
      ...auditActor(auth, meta),
      detail: { passWindowMinutes },
    });
    return this.view(auth);
  }

  /**
   * The retention rules for this school: gate records after their academic
   * year plus one year, pass details 30 days after their day. Reports what
   * would go; deletes only with `apply`. Not run automatically (a scheduled
   * run arrives with the Phase 5 job queue).
   */
  /** Privacy export: a linked parent, or the office (pickup.manage or consent.manage). */
  async exportFor(auth: AuthContext, student: string) {
    await clientSchool(this.prisma, auth);
    await this.access.assertStudent(auth, student);
    const office = !!auth.support || auth.role === "school-admin";
    const allowed =
      auth.role === "parent"
        ? can(auth, "pickup.read")
        : office && can(auth, "pickup.manage", "consent.manage");
    if (!allowed) deny();
    return pickupExport(this.prisma.forRequest(auth), student);
  }

  async retention(auth: AuthContext, apply: boolean, meta: RequestMeta) {
    const school = await clientSchool(this.prisma, auth);
    if (!this.isOffice(auth) || !can(auth, "pickup.manage")) deny();
    const scoped = this.prisma.forRequest(auth);
    const { today } = clockOf(school);
    const years = await scoped.academicYear.findMany({
      select: { startsOn: true, endsOn: true },
    });
    const cutoff = retentionCutoff(
      years.map((y) => ({ startsOn: day(y.startsOn), endsOn: day(y.endsOn) })),
      today,
    );
    const passBefore = shiftDate(today, -passMetadataDays);
    const gateWhere = { date: { lte: asDate(cutoff) } };
    const passWhere = { date: { lt: asDate(passBefore) } };
    const counts = {
      gateEvents: await scoped.gateEvent.count({ where: gateWhere }),
      passes: await scoped.pickupPass.count({ where: passWhere }),
    };
    if (apply)
      await scoped.$transaction(async (tx) => {
        const work = tx as unknown as SchoolDb;
        await lockSchool(work, school.id, "pickup");
        await allowRetention(work);
        await work.gateEvent.deleteMany({ where: gateWhere });
        await work.pickupPass.deleteMany({ where: passWhere });
      });
    if (apply)
      await this.audit.record({
        action: "pickup.retention_applied",
        ...auditActor(auth, meta),
        detail: { gateBefore: cutoff, passesBefore: passBefore, ...counts },
      });
    return { gateKeptAfter: cutoff, passesKeptFrom: passBefore, ...counts, applied: apply };
  }
}

/**
 * A child's erasure (academics.service eraseStudent, same transaction):
 * pickup people, their photos and passes are deleted; the gate log is kept
 * as a safeguarding record with every collector's identity removed; the
 * child's pickup notifications are blanked.
 */
/**
 * A child's pickup records for a data export: pickup people (no photos),
 * passes (no secrets or hashes) and the retained gate log.
 */
export async function pickupExport(scoped: SchoolDb, student: string) {
  const where = { studentMembershipId: student };
  const [people, passes, gate] = await Promise.all([
    scoped.pickupPerson.findMany({
      where,
      select: { name: true, relation: true, phone: true, status: true, addedBy: true },
      orderBy: { name: "asc" },
    }),
    scoped.pickupPass.findMany({
      where,
      select: {
        date: true,
        time: true,
        name: true,
        relation: true,
        phone: true,
        note: true,
        status: true,
        issuedBy: true,
      },
      orderBy: { date: "desc" },
    }),
    scoped.gateEvent.findMany({
      where,
      select: {
        date: true,
        kind: true,
        time: true,
        person: true,
        method: true,
        reason: true,
        voided: true,
      },
      orderBy: [{ date: "desc" }, { time: "desc" }],
    }),
  ]);
  return {
    pickupPeople: people,
    pickupPasses: passes.map((pass) => ({ ...pass, date: day(pass.date) })),
    gateLog: gate.map((row) => ({ ...row, date: day(row.date) })),
  };
}

export async function erasePickupRecords(scoped: SchoolDb, student: string) {
  await allowRetention(scoped);
  await scoped.pickupPerson.deleteMany({ where: { studentMembershipId: student } });
  await scoped.pickupPass.deleteMany({ where: { studentMembershipId: student } });
  await scoped.gateEvent.updateMany({
    where: { studentMembershipId: student },
    data: { person: "[Erased]", collectorId: null },
  });
  await scoped.gateEvent.updateMany({
    where: { studentMembershipId: student, reason: { not: null } },
    data: { reason: "[Erased]" },
  });
  await eraseNotifications(scoped, "pickup", student);
}
