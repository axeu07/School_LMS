import { Injectable, Logger, NotFoundException } from "@nestjs/common";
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
import { AcademicsService } from "../academics/academics.service";
import type { AcademicSchool } from "../attendance/lms/academic";
import {
  acknowledgeIncident,
  authoriseMedicine,
  careCanSee,
  careTeachersOf,
  correctIncident,
  healthExport,
  healthOf,
  healthView,
  reportIncident,
  saveHealth,
  seesVaccinations,
  type HealthProfile,
  type HealthSchool,
  type Incident,
} from "./lms/health-model";
import {
  careActor,
  careClock,
  careSchool,
  firstName,
  lockSchool,
  nameOf,
  refuseSupport,
  requireAny,
  rules,
  sendNotices,
  type CareNotice,
  type CareSchool,
} from "./care-common";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day = (date: Date | null | undefined) =>
  date ? date.toISOString().slice(0, 10) : "";
const asDate = (value: string) => new Date(value + "T00:00:00Z");
const text = (value: unknown, max: number) =>
  typeof value === "string" ? value.slice(0, max) : "";
const list = (value: unknown) =>
  (Array.isArray(value) ? value.slice(0, 100) : []) as Record<
    string,
    unknown
  >[];

const profileInclude = {
  allergies: { orderBy: { position: "asc" } },
  medicines: { orderBy: { position: "asc" } },
  vaccinations: { orderBy: { position: "asc" } },
} as const;
type ProfileRow = Prisma.HealthProfileGetPayload<{
  include: typeof profileInclude;
}>;
type IncidentRow = Prisma.HealthIncidentGetPayload<{
  include: { corrections: true };
}>;

export type ProfileInput = {
  bloodGroup?: unknown;
  conditions?: unknown;
  allergies?: unknown;
  medicines?: unknown;
  vaccinations?: unknown;
  doctor?: unknown;
};
export type IncidentInput = {
  student: string;
  date?: string;
  time: string;
  kind: string;
  description: string;
  action: string;
};

/** Where each role opens the Health page. */
const healthHref = (role: string) => "/demo/" + role + "/health";

/**
 * Health and medical records for a client school (4B.3), following the
 * care model copied unchanged into ./lms. Each command runs the model's
 * rule on the school's records with the signed-in profile and the school's
 * clock, then writes only what changed.
 *
 * Privacy (agreed with the school):
 * - teachers see their own sections' children, without vaccinations;
 * - staff lists carry what care needs (allergies, medicines, blood group);
 *   the rest of a card is read one child at a time, and each read is
 *   audited (health.card.viewed) without its content;
 * - support sessions see counts only and change nothing;
 * - audit events and notifications never carry medical text.
 */
@Injectable()
export class HealthService {
  private readonly logger = new Logger("Health");

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly academics: AcademicsService,
    private readonly access: AccessPolicyService,
  ) {}

  // ---------- Records in the model's shape ----------

  private toProfile(row: ProfileRow, doc: AcademicSchool): HealthProfile {
    return {
      student: row.studentMembershipId,
      bloodGroup: row.bloodGroup,
      conditions: row.conditions,
      allergies: row.allergies.map((item) => ({
        id: item.id,
        name: item.name,
        severity: item.severity as "Mild",
        reaction: item.reaction,
        action: item.action,
      })),
      medicines: row.medicines.map((item) => ({
        id: item.id,
        name: item.name,
        dose: item.dose,
        time: item.time,
        until: day(item.until),
        notes: item.notes,
        ...(item.authorisedAt
          ? {
              authorisedAt: item.authorisedAt.toISOString(),
              authorisedBy: nameOf(doc, item.authorisedByMembershipId),
            }
          : {}),
      })),
      vaccinations: row.vaccinations.map((item) => ({
        id: item.id,
        name: item.name,
        due: day(item.dueOn),
        given: day(item.givenOn),
      })),
      doctor: {
        name: row.doctorName,
        clinic: row.doctorClinic,
        phone: row.doctorPhone,
      },
      updatedAt: row.updated.toISOString(),
    };
  }

  private toIncident(row: IncidentRow, doc: AcademicSchool): Incident {
    return {
      id: row.id,
      student: row.studentMembershipId!,
      date: day(row.occurredOn),
      time: row.time,
      kind: row.kind as Incident["kind"],
      description: row.description,
      action: row.action,
      reportedBy: nameOf(doc, row.reportedByMembershipId),
      status: row.status as Incident["status"],
      ...(row.acknowledgedAt
        ? {
            ackAt: row.acknowledgedAt.toISOString(),
            ackBy: nameOf(doc, row.acknowledgedByMembershipId),
          }
        : {}),
      ...(row.parentNote ? { parentNote: row.parentNote } : {}),
      corrections: [...row.corrections]
        .sort((a, b) => +a.added - +b.added)
        .map((item) => ({
          at: item.added.toISOString(),
          by: nameOf(doc, item.addedByMembershipId),
          note: item.note,
        })),
    };
  }

  /** The school's health records (anonymised incidents left out). */
  private async read(
    scoped: SchoolDb,
    doc: AcademicSchool,
    student?: string,
  ): Promise<HealthSchool> {
    const where = student ? { studentMembershipId: student } : {};
    const [profiles, incidents] = await Promise.all([
      scoped.healthProfile.findMany({ where, include: profileInclude }),
      scoped.healthIncident.findMany({
        where: { ...where, anonymisedAt: null },
        include: { corrections: true },
        orderBy: [{ occurredOn: "desc" }, { reported: "desc" }],
      }),
    ]);
    return {
      health: profiles.map((row) => this.toProfile(row, doc)),
      incidents: incidents.map((row) => this.toIncident(row, doc)),
    };
  }

  private async context(auth: AuthContext) {
    const school = await careSchool(this.prisma, auth);
    const scoped = this.prisma.forRequest(auth);
    const doc = (await this.academics.load(scoped)) as AcademicSchool;
    return { school, scoped, doc, actor: careActor(auth, school.slug) };
  }

  /** Children the profile may see: the care rules and the access policy agree. */
  private async allowed(auth: AuthContext, doc: AcademicSchool) {
    const scope = await this.access.students(auth);
    return (student: string) =>
      (scope.all || scope.ids.has(student)) &&
      careCanSee(doc, careActor(auth, ""), student);
  }

  // ---------- Reading ----------

  /**
   * What this profile may see. Staff lists leave out the card details
   * (conditions and doctor), which are read per child (card).
   */
  async view(auth: AuthContext) {
    requireAny(auth, "health.read", "health.manage", "incidents.report");
    const { scoped, doc, actor } = await this.context(auth);
    if (auth.support) return this.summary(scoped);
    const may = await this.allowed(auth, doc);
    const view = healthView(await this.read(scoped, doc), doc, actor);
    const staff = actor.role !== "parent";
    return {
      health: view.health
        .filter((item) => may(item.student))
        .map((item) =>
          staff
            ? {
                ...item,
                conditions: "",
                doctor: { name: "", clinic: "", phone: "" },
              }
            : item,
        ),
      incidents: view.incidents.filter((item) => may(item.student)),
      restricted: false,
    };
  }

  /** Support sessions: how many records exist, nothing medical. */
  private async summary(scoped: SchoolDb) {
    const [profiles, incidents, awaiting] = await Promise.all([
      scoped.healthProfile.count(),
      scoped.healthIncident.count({ where: { anonymisedAt: null } }),
      scoped.healthIncident.count({
        where: { anonymisedAt: null, status: "Awaiting acknowledgement" },
      }),
    ]);
    return {
      health: [],
      incidents: [],
      restricted: true,
      summary: { profiles, incidents, awaiting },
    };
  }

  /** One child's full health card, as the profile may see it; staff reads are audited. */
  async card(auth: AuthContext, student: string, meta: RequestMeta) {
    refuseSupport(auth);
    requireAny(auth, "health.read");
    if (!uuid.test(student)) throw new NotFoundException();
    await this.access.assertStudent(auth, student);
    const { scoped, doc, actor } = await this.context(auth);
    if (!careCanSee(doc, actor, student)) throw new NotFoundException();
    const profile = healthOf(await this.read(scoped, doc, student), student);
    if (actor.role !== "parent")
      await this.audit.record({
        ...auditActor(auth, meta),
        action: "health.card.viewed",
        detail: { student },
      });
    return seesVaccinations(actor) ? profile : { ...profile, vaccinations: [] };
  }

  /** The child's health section of a privacy export (office or the child's parent). */
  async exportFor(auth: AuthContext, student: string, meta: RequestMeta) {
    refuseSupport(auth);
    if (!uuid.test(student)) throw new NotFoundException();
    const { scoped, doc, actor } = await this.context(auth);
    const office =
      actor.role === "school-admin" && auth.permissions.has("consent.manage");
    const family =
      actor.role === "parent" &&
      auth.permissions.has("health.read") &&
      careCanSee(doc, actor, student);
    if (!office && !family) throw new NotFoundException();
    const data = healthExport(await this.read(scoped, doc, student), student);
    await this.audit.record({
      ...auditActor(auth, meta),
      action: "health.exported",
      detail: { student },
    });
    return data;
  }

  // ---------- Commands ----------

  private async transaction<T>(
    auth: AuthContext,
    school: CareSchool,
    run: (scoped: SchoolDb, doc: AcademicSchool) => Promise<T>,
  ) {
    return this.prisma.forRequest(auth).$transaction(
      async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        await lockSchool(scoped, school.id);
        const doc = (await this.academics.load(scoped)) as AcademicSchool;
        return run(scoped, doc);
      },
      { timeout: 20_000 },
    );
  }

  /** The submitted profile in the model's shape; unknown item IDs become new UUIDs. */
  private submitted(input: ProfileInput, before: HealthProfile): HealthProfile {
    const known = new Set([
      ...before.allergies.map((item) => item.id),
      ...before.medicines.map((item) => item.id),
      ...before.vaccinations.map((item) => item.id),
    ]);
    const id = (value: unknown) =>
      typeof value === "string" && known.has(value) ? value : randomUUID();
    const doctor = (
      input.doctor && typeof input.doctor === "object" ? input.doctor : {}
    ) as Record<string, unknown>;
    return {
      ...before,
      bloodGroup: text(input.bloodGroup, 20),
      conditions: text(input.conditions, 2000),
      allergies: list(input.allergies).map((item) => ({
        id: id(item.id),
        name: text(item.name, 120).trim(),
        severity: text(item.severity, 10) as "Mild",
        reaction: text(item.reaction, 300).trim(),
        action: text(item.action, 500).trim(),
      })),
      medicines: list(input.medicines).map((item) => ({
        id: id(item.id),
        name: text(item.name, 120).trim(),
        dose: text(item.dose, 80).trim(),
        time: text(item.time, 5),
        until: text(item.until, 10),
        notes: text(item.notes, 300).trim(),
      })),
      vaccinations: list(input.vaccinations).map((item) => ({
        id: id(item.id),
        name: text(item.name, 120).trim(),
        due: text(item.due, 10),
        given: text(item.given, 10),
      })),
      doctor: {
        name: text(doctor.name, 120).trim(),
        clinic: text(doctor.clinic, 160).trim(),
        phone: text(doctor.phone, 24).trim(),
      },
    };
  }

  async saveProfile(
    auth: AuthContext,
    student: string,
    input: ProfileInput,
    meta: RequestMeta,
  ) {
    refuseSupport(auth);
    requireAny(auth, "health.manage");
    if (!uuid.test(student)) throw new NotFoundException();
    await this.access.assertStudent(auth, student);
    const school = await careSchool(this.prisma, auth);
    const clock = careClock(school);
    const actor = careActor(auth, school.slug);
    const result = await this.transaction(auth, school, async (scoped, doc) => {
      const before = await this.read(scoped, doc, student);
      const old = healthOf(before, student);
      const after = rules(() =>
        saveHealth(
          before,
          doc,
          actor,
          student,
          () => this.submitted(input, old),
          clock.iso,
        ),
      );
      const next = healthOf(after, student);
      await this.persist(scoped, school.id, student, next, auth.membershipId);
      const care = (profile: HealthProfile) =>
        JSON.stringify([
          profile.allergies,
          profile.medicines.map((item) => ({
            ...item,
            authorisedAt: undefined,
            authorisedBy: undefined,
          })),
        ]);
      return { doc, careChanged: care(old) !== care(next) };
    });
    // A family's allergy or medicine change reaches the child's teachers.
    if (result.careChanged && actor.role === "parent")
      await sendNotices(
        this.prisma.forSchool(school.id),
        school.id,
        careTeachersOf(result.doc, student).map((teacher): CareNotice => ({
          id: "health-profile:" + student + ":" + clock.today + ":" + teacher,
          recipientMembershipId: teacher,
          recipientRole: "teacher",
          kind: "health",
          title: "Health details updated",
          body:
            firstName(result.doc, student) +
            "'s family updated allergy or medicine details. Please check Health before the next meal or medicine round.",
          href: healthHref("teacher"),
          contextId: student,
          dedupeKey: "health-profile:" + student + ":" + clock.today,
        })),
        this.logger,
      );
    await this.audit.record({
      ...auditActor(auth, meta),
      action: "health.profile.saved",
      detail: { student },
    });
    return this.view(auth);
  }

  /** Writes a child's profile and its lists: only what changed. */
  private async persist(
    scoped: SchoolDb,
    schoolId: string,
    student: string,
    next: HealthProfile,
    by: string | null,
  ) {
    const fields = {
      bloodGroup: next.bloodGroup,
      conditions: next.conditions,
      doctorName: next.doctor.name,
      doctorClinic: next.doctor.clinic,
      doctorPhone: next.doctor.phone,
      updatedByMembershipId: by,
      updated: new Date(next.updatedAt),
    };
    const profile = await scoped.healthProfile.upsert({
      where: {
        schoolId_studentMembershipId: {
          schoolId,
          studentMembershipId: student,
        },
      },
      create: { schoolId, studentMembershipId: student, ...fields },
      update: fields,
      select: { id: true },
    });
    const profileId = profile.id;
    const sync = async <T extends { id: string }>(
      model: {
        findMany: (args: object) => Promise<{ id: string }[]>;
        deleteMany: (args: object) => Promise<unknown>;
        update: (args: object) => Promise<unknown>;
        create: (args: object) => Promise<unknown>;
      },
      rows: T[],
      data: (row: T, position: number) => Record<string, unknown>,
    ) => {
      const existing = new Set(
        (
          await model.findMany({ where: { profileId }, select: { id: true } })
        ).map((row) => row.id),
      );
      const keep = new Set(rows.map((row) => row.id));
      await model.deleteMany({
        where: { profileId, id: { notIn: [...keep] } },
      });
      for (const [position, row] of rows.entries()) {
        if (existing.has(row.id))
          await model.update({
            where: { id: row.id },
            data: data(row, position),
          });
        else
          await model.create({
            data: { schoolId, profileId, id: row.id, ...data(row, position) },
          });
      }
    };
    await sync(
      scoped.healthAllergy as never,
      next.allergies,
      (row, position) => ({
        position,
        name: row.name,
        severity: row.severity,
        reaction: row.reaction,
        action: row.action,
      }),
    );
    await sync(
      scoped.healthMedicine as never,
      next.medicines,
      (row, position) => ({
        position,
        name: row.name,
        dose: row.dose,
        time: row.time,
        until: asDate(row.until),
        notes: row.notes,
        // Kept only while the medicine is unchanged (saveHealth).
        ...(row.authorisedAt
          ? {}
          : { authorisedAt: null, authorisedByMembershipId: null }),
      }),
    );
    await sync(
      scoped.healthVaccination as never,
      next.vaccinations,
      (row, position) => ({
        position,
        name: row.name,
        dueOn: asDate(row.due),
        givenOn: row.given ? asDate(row.given) : null,
      }),
    );
  }

  /** A linked parent authorises staff to give a medicine as it stands. */
  async authorise(
    auth: AuthContext,
    student: string,
    medicine: string,
    meta: RequestMeta,
  ) {
    refuseSupport(auth);
    requireAny(auth, "health.manage");
    if (!uuid.test(student) || !uuid.test(medicine))
      throw new NotFoundException();
    await this.access.assertStudent(auth, student);
    const school = await careSchool(this.prisma, auth);
    const clock = careClock(school);
    const actor = careActor(auth, school.slug);
    await this.transaction(auth, school, async (scoped, doc) => {
      const before = await this.read(scoped, doc, student);
      const after = rules(() =>
        authoriseMedicine(before, doc, actor, student, medicine, clock.iso),
      );
      if (after === before) return;
      await scoped.healthMedicine.update({
        where: { id: medicine },
        data: {
          authorisedAt: new Date(clock.iso),
          authorisedByMembershipId: auth.membershipId,
        },
      });
    });
    await this.audit.record({
      ...auditActor(auth, meta),
      action: "health.medicine.authorised",
      detail: { student, medicine },
    });
    return this.view(auth);
  }

  private guardiansOf(doc: AcademicSchool, student: string) {
    return [
      ...new Set(
        doc.links
          .filter((link) => link.student === student)
          .map((link) => link.guardian),
      ),
    ];
  }

  async report(auth: AuthContext, input: IncidentInput, meta: RequestMeta) {
    refuseSupport(auth);
    requireAny(auth, "incidents.report");
    if (!uuid.test(input.student)) throw new NotFoundException();
    await this.access.assertStudent(auth, input.student);
    const school = await careSchool(this.prisma, auth);
    const clock = careClock(school);
    const actor = careActor(auth, school.slug);
    const id = randomUUID();
    const doc = await this.transaction(auth, school, async (scoped, doc) => {
      const after = rules(() =>
        reportIncident(
          { health: [], incidents: [] } as HealthSchool,
          doc,
          actor,
          {
            student: input.student,
            date: input.date || clock.today,
            time: input.time,
            kind: input.kind as Incident["kind"],
            description: input.description,
            action: input.action,
          },
          clock.today,
          id,
        ),
      );
      const row = after.incidents[0];
      await scoped.healthIncident.create({
        data: {
          schoolId: school.id,
          id,
          studentMembershipId: row.student,
          occurredOn: asDate(row.date),
          time: row.time,
          kind: row.kind,
          description: row.description,
          action: row.action,
          reportedByMembershipId: auth.membershipId,
          status: row.status,
          reported: new Date(clock.iso),
        },
      });
      return doc;
    });
    await sendNotices(
      this.prisma.forSchool(school.id),
      school.id,
      this.guardiansOf(doc, input.student).map((guardian): CareNotice => ({
        id: "health-incident:" + id + ":" + guardian,
        recipientMembershipId: guardian,
        recipientRole: "parent",
        kind: "health",
        title: "Incident report",
        body:
          "The school has sent an incident report about " +
          firstName(doc, input.student) +
          ". Please open Health to read and acknowledge it.",
        href: healthHref("parent"),
        contextId: id,
        dedupeKey: "health-incident:" + id,
      })),
      this.logger,
    );
    await this.audit.record({
      ...auditActor(auth, meta),
      action: "health.incident.reported",
      detail: { incident: id, student: input.student },
    });
    return this.view(auth);
  }

  /** One incident, if it may be acted on, in the model's shape. */
  private async incident(scoped: SchoolDb, doc: AcademicSchool, id: string) {
    const row = uuid.test(id)
      ? await scoped.healthIncident.findFirst({
          where: { id, anonymisedAt: null },
          include: { corrections: true },
        })
      : null;
    return {
      row,
      school: {
        health: [],
        incidents: row ? [this.toIncident(row, doc)] : [],
      } as HealthSchool,
    };
  }

  async acknowledge(
    auth: AuthContext,
    id: string,
    note: string,
    meta: RequestMeta,
  ) {
    refuseSupport(auth);
    requireAny(auth, "health.read");
    const school = await careSchool(this.prisma, auth);
    const clock = careClock(school);
    const actor = careActor(auth, school.slug);
    const done = await this.transaction(auth, school, async (scoped, doc) => {
      const { row, school: before } = await this.incident(scoped, doc, id);
      const after = rules(() =>
        acknowledgeIncident(before, doc, actor, id, note, clock.iso),
      );
      await this.access.assertStudent(auth, row!.studentMembershipId!);
      const next = after.incidents[0];
      await scoped.healthIncident.update({
        where: { id },
        data: {
          status: next.status,
          acknowledgedAt: new Date(clock.iso),
          acknowledgedByMembershipId: auth.membershipId,
          parentNote: next.parentNote ?? null,
        },
      });
      return { doc, row: row! };
    });
    // The reporter learns the family has read it.
    const reporter = done.row.reportedByMembershipId;
    const teacher =
      reporter && done.doc.teachers.some((item) => item.id === reporter);
    await sendNotices(
      this.prisma.forSchool(school.id),
      school.id,
      [
        {
          id: "health-ack:" + id,
          recipientMembershipId: teacher ? reporter : null,
          recipientRole: teacher ? "teacher" : "school-admin",
          kind: "health",
          title: "Incident report acknowledged",
          body:
            firstName(done.doc, done.row.studentMembershipId!) +
            "'s family has read your incident report.",
          href: healthHref(teacher ? "teacher" : "school-admin"),
          contextId: id,
          dedupeKey: "health-ack:" + id,
        },
      ],
      this.logger,
    );
    await this.audit.record({
      ...auditActor(auth, meta),
      action: "health.incident.acknowledged",
      detail: { incident: id },
    });
    return this.view(auth);
  }

  async correct(
    auth: AuthContext,
    id: string,
    note: string,
    meta: RequestMeta,
  ) {
    refuseSupport(auth);
    requireAny(auth, "incidents.report");
    const school = await careSchool(this.prisma, auth);
    const clock = careClock(school);
    const actor = careActor(auth, school.slug);
    const correction = randomUUID();
    const done = await this.transaction(auth, school, async (scoped, doc) => {
      const { row, school: before } = await this.incident(scoped, doc, id);
      const after = rules(() =>
        correctIncident(before, doc, actor, id, note, clock.iso),
      );
      await this.access.assertStudent(auth, row!.studentMembershipId!);
      const added = after.incidents[0].corrections!.at(-1)!;
      await scoped.healthIncidentCorrection.create({
        data: {
          schoolId: school.id,
          id: correction,
          incidentId: id,
          note: added.note,
          addedByMembershipId: auth.membershipId,
          added: new Date(clock.iso),
        },
      });
      return { doc, student: row!.studentMembershipId! };
    });
    await sendNotices(
      this.prisma.forSchool(school.id),
      school.id,
      this.guardiansOf(done.doc, done.student).map((guardian): CareNotice => ({
        id: "health-correction:" + correction + ":" + guardian,
        recipientMembershipId: guardian,
        recipientRole: "parent",
        kind: "health",
        title: "Incident report updated",
        body:
          "The school added a note to an incident report about " +
          firstName(done.doc, done.student) +
          ". Please open Health to read it.",
        href: healthHref("parent"),
        contextId: id,
        dedupeKey: "health-correction:" + correction,
      })),
      this.logger,
    );
    await this.audit.record({
      ...auditActor(auth, meta),
      action: "health.incident.corrected",
      detail: { incident: id },
    });
    return this.view(auth);
  }
}
