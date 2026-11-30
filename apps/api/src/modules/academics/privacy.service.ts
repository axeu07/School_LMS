import { ConflictException, Injectable } from "@nestjs/common";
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
import { rule, type AcademicDoc } from "./academic-rules";
import { AcademicsService } from "./academics.service";

/**
 * Consent and data requests for a client school, following
 * apps/web/src/services/privacy-model.ts. The web app keeps using the LMS
 * model functions and sends the records it changed; each change is turned
 * back into the LMS command it stands for (request consent, respond,
 * withdraw, request data, resolve) and run here with the same rules, using
 * the server's date and the signed-in person, never values from the client.
 */
export const consentVersion = "2026.1";
const consentPurposes = [
  { key: "records", required: true },
  { key: "communication", required: false },
  { key: "media", required: false },
  { key: "ai", required: false },
  { key: "sharing", required: false },
] as const;
type PurposeKey = (typeof consentPurposes)[number]["key"];
type Purposes = Record<PurposeKey, boolean>;
type ConsentStatus = "Pending" | "Granted" | "Declined" | "Withdrawn";
type HistoryEntry = { at: string; status: ConsentStatus; by: string };

export type PrivacyChange = {
  table: "consents" | "requests";
  record: Record<string, unknown>;
};

const none = (): Purposes =>
  Object.fromEntries(
    consentPurposes.map((item) => [item.key, false]),
  ) as Purposes;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day = (date: Date | null) => date?.toISOString().slice(0, 10) ?? "";
const asDate = (value: string) => new Date(value + "T00:00:00Z");

/**
 * Today's calendar date in a school's time zone (School.timeZone, Asia/Kolkata
 * by default). Timestamps are stored in UTC; only calendar dates use this.
 */
export function schoolToday(timeZone = "Asia/Kolkata", now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

type ConsentRow = Prisma.ConsentRecordGetPayload<object>;
type RequestRow = Prisma.DataRequestGetPayload<object>;

function consentView(row: ConsentRow) {
  return {
    id: row.id,
    student: row.studentMembershipId,
    guardian: row.guardianMembershipId,
    status: row.status as ConsentStatus,
    purposes: { ...none(), ...(row.purposes as Partial<Purposes>) },
    version: row.version,
    requestedOn: day(row.requestedOn),
    respondedOn: day(row.respondedOn),
    history: row.history as HistoryEntry[],
  };
}

function requestView(row: RequestRow) {
  return {
    id: row.id,
    student: row.studentMembershipId,
    guardian: row.guardianMembershipId,
    kind: row.kind,
    status: row.status,
    requestedOn: day(row.requestedOn),
    resolvedOn: day(row.resolvedOn),
    note: row.note,
  };
}

@Injectable()
export class PrivacyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly academics: AcademicsService,
  ) {}

  private async clientSchool(auth: AuthContext) {
    const school = await this.prisma.db.school.findUnique({
      where: { id: auth.schoolId! },
      select: { isDemo: true },
    });
    if (school?.isDemo)
      throw new ConflictException(
        "Demo schools keep their records in the browser demo.",
      );
  }

  /** A guardian responds for their own children; staff never do. */
  private isGuardian(auth: AuthContext) {
    return (
      auth.role === "parent" &&
      !!auth.membershipId &&
      auth.permissions.has("consent.respond")
    );
  }

  /**
   * Administrators see every request; a parent sees those for the children
   * linked to them; everyone else sees none.
   */
  async view(auth: AuthContext) {
    await this.clientSchool(auth);
    const scoped = this.prisma.forRequest(auth);
    let where: { studentMembershipId?: { in: string[] } } = {};
    if (!auth.permissions.has("consent.manage")) {
      if (!this.isGuardian(auth)) return { consents: [], requests: [] };
      const links = await scoped.parentStudentRelationship.findMany({
        where: { parentMembershipId: auth.membershipId! },
        select: { studentMembershipId: true },
      });
      where = {
        studentMembershipId: {
          in: links.map((item) => item.studentMembershipId),
        },
      };
    }
    const [consents, requests] = await Promise.all([
      scoped.consentRecord.findMany({ where, orderBy: { createdAt: "asc" } }),
      scoped.dataRequest.findMany({ where, orderBy: { createdAt: "asc" } }),
    ]);
    return {
      consents: consents.map(consentView),
      requests: requests.map(requestView),
    };
  }

  /** Applies the changed records as LMS commands, atomically. */
  async apply(auth: AuthContext, changes: PrivacyChange[], meta: RequestMeta) {
    await this.clientSchool(auth);
    rule(changes.length > 0, "Nothing to save.");
    const schoolId = auth.schoolId!;
    const { timeZone } = await this.prisma.db.school.findUniqueOrThrow({
      where: { id: schoolId },
      select: { timeZone: true },
    });
    const today = schoolToday(timeZone);
    const me = await this.prisma.db.user.findUniqueOrThrow({
      where: { id: auth.userId },
      select: { displayName: true },
    });
    const actions: string[] = [];
    const erased: { student: string; shared: boolean }[] = [];
    await this.prisma.forRequest(auth).$transaction(
      async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        await scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${schoolId}, 0))`;
        const doc = await this.academics.load(scoped);
        const consents = await scoped.consentRecord.findMany({
          orderBy: { createdAt: "asc" },
        });
        const requests = await scoped.dataRequest.findMany({
          orderBy: { createdAt: "asc" },
        });
        const wanted = new Map<string, string>();
        for (const change of changes) {
          const record = change.record ?? {};
          const id = String(record.id ?? "");
          if (change.table === "consents") {
            const existing = consents.find((item) => item.id === id);
            if (!existing) {
              const student = String(record.student ?? "");
              if (!wanted.has(student)) wanted.set(student, id);
              continue;
            }
            const status = String(record.status ?? "");
            if (status === "Withdrawn")
              await this.withdraw(scoped, auth, doc, existing, today, me.displayName);
            else if (status === "Granted" || status === "Declined")
              await this.respond(
                scoped,
                auth,
                doc,
                existing,
                record.purposes,
                status === "Granted",
                today,
                me.displayName,
              );
            else rule(false, "This change isn't allowed.");
            actions.push("consent." + status.toLowerCase());
          } else if (change.table === "requests") {
            const existing = requests.find((item) => item.id === id);
            if (!existing) {
              await this.requestData(
                scoped,
                auth,
                doc,
                requests,
                id,
                String(record.kind ?? ""),
                String(record.student ?? ""),
                today,
              );
              actions.push("request.created");
              continue;
            }
            const outcome = String(record.status ?? "");
            rule(
              outcome === "Completed" || outcome === "Rejected",
              "This change isn't allowed.",
            );
            const result = await this.resolve(
              scoped,
              auth,
              existing,
              outcome,
              String(record.note ?? ""),
              today,
            );
            if (result) erased.push(result);
            actions.push("request." + outcome.toLowerCase());
          } else rule(false, "Unknown record type.");
        }
        if (wanted.size) {
          await this.requestConsents(scoped, auth, doc, consents, wanted, today);
          actions.push("consent.requested");
        }
      },
      { timeout: 30_000 },
    );
    await this.audit.record({
      action: "privacy.changed",
      ...auditActor(auth, meta),
      detail: { actions: [...new Set(actions)], changes: changes.length },
    });
    // Each erasure is audited on its own; the anonymised records are kept.
    for (const item of erased)
      await this.audit.record({
        action: "privacy.student_erased",
        ...auditActor(auth, meta),
        detail: {
          studentMembershipId: item.student,
          sharedAccountKept: item.shared,
        },
      });
    return this.view(auth);
  }

  /** requestConsents(): each student's primary guardian is asked. */
  private async requestConsents(
    scoped: SchoolDb,
    auth: AuthContext,
    doc: AcademicDoc,
    consents: ConsentRow[],
    students: Map<string, string>,
    today: string,
  ) {
    rule(
      auth.permissions.has("consent.manage"),
      "Only the school administrator can request consent.",
    );
    const created: Prisma.ConsentRecordCreateManyInput[] = [];
    for (const [student, id] of students) {
      const status = consents
        .filter((item) => item.studentMembershipId === student)
        .at(-1)?.status;
      const links = doc.links.filter((item) => item.student === student);
      const guardian = (links.find((item) => item.primary === "Yes") ?? links[0])
        ?.guardian;
      if (status === "Pending" || status === "Granted" || !guardian) continue;
      created.push({
        id: uuid.test(id) ? id : randomUUID(),
        schoolId: auth.schoolId!,
        studentMembershipId: student,
        guardianMembershipId: guardian,
        status: "Pending",
        purposes: none(),
        version: consentVersion,
        requestedOn: asDate(today),
        history: [{ at: today, status: "Pending", by: "School office" }],
      });
    }
    rule(
      created.length,
      "Every selected student already has a pending or granted consent, or has no linked guardian.",
    );
    await scoped.consentRecord.createMany({ data: created });
  }

  /** guardianConsent(): only for a child linked to this guardian. */
  private consentFor(auth: AuthContext, doc: AcademicDoc, consent: ConsentRow) {
    rule(this.isGuardian(auth), "Only a parent or guardian can respond.");
    rule(
      doc.links.some(
        (item) =>
          item.guardian === auth.membershipId &&
          item.student === consent.studentMembershipId,
      ),
      "This consent request is unavailable.",
    );
  }

  private async respond(
    scoped: SchoolDb,
    auth: AuthContext,
    doc: AcademicDoc,
    consent: ConsentRow,
    input: unknown,
    grant: boolean,
    today: string,
    by: string,
  ) {
    this.consentFor(auth, doc, consent);
    rule(
      consent.status === "Pending" || consent.status === "Granted",
      "This consent can't be changed. Ask the school to send a new request.",
    );
    const purposes =
      input && typeof input === "object"
        ? (input as Record<string, unknown>)
        : {};
    const chosen = Object.fromEntries(
      consentPurposes.map((item) => [
        item.key,
        grant && purposes[item.key] === true,
      ]),
    ) as Purposes;
    if (grant)
      rule(
        consentPurposes.every((item) => !item.required || chosen[item.key]),
        "Academic records consent is required to grant consent. Choose Decline instead.",
      );
    const status: ConsentStatus = grant ? "Granted" : "Declined";
    await scoped.consentRecord.update({
      where: { id: consent.id },
      data: {
        status,
        purposes: chosen,
        respondedOn: asDate(today),
        history: [
          ...(consent.history as HistoryEntry[]),
          { at: today, status, by },
        ],
      },
    });
  }

  private async withdraw(
    scoped: SchoolDb,
    auth: AuthContext,
    doc: AcademicDoc,
    consent: ConsentRow,
    today: string,
    by: string,
  ) {
    this.consentFor(auth, doc, consent);
    rule(
      consent.status === "Granted",
      "Only granted consent can be withdrawn.",
    );
    await scoped.consentRecord.update({
      where: { id: consent.id },
      data: {
        status: "Withdrawn",
        purposes: none(),
        respondedOn: asDate(today),
        history: [
          ...(consent.history as HistoryEntry[]),
          { at: today, status: "Withdrawn", by },
        ],
      },
    });
  }

  /** requestData(): for one of this guardian's children, one pending per kind. */
  private async requestData(
    scoped: SchoolDb,
    auth: AuthContext,
    doc: AcademicDoc,
    requests: RequestRow[],
    id: string,
    kind: string,
    student: string,
    today: string,
  ) {
    rule(this.isGuardian(auth), "Only a parent or guardian can request data.");
    rule(kind === "Export" || kind === "Deletion", "Choose a request type.");
    rule(
      doc.links.some(
        (item) => item.guardian === auth.membershipId && item.student === student,
      ) && doc.students.some((item) => item.id === student),
      "Choose one of your children.",
    );
    rule(
      !requests.some(
        (item) =>
          item.studentMembershipId === student &&
          item.kind === kind &&
          item.status === "Pending",
      ),
      "You already have a pending " +
        kind.toLowerCase() +
        " request for this child.",
    );
    await scoped.dataRequest.create({
      data: {
        id: uuid.test(id) ? id : randomUUID(),
        schoolId: auth.schoolId!,
        studentMembershipId: student,
        guardianMembershipId: auth.membershipId!,
        kind,
        status: "Pending",
        requestedOn: asDate(today),
      },
    });
  }

  /**
   * resolveRequest(). Completing a deletion also erases the student's
   * identity in the same transaction (anonymizeStudent).
   */
  private async resolve(
    scoped: SchoolDb,
    auth: AuthContext,
    request: RequestRow,
    outcome: "Completed" | "Rejected",
    note: string,
    today: string,
  ) {
    rule(
      auth.permissions.has("consent.manage"),
      "Only the school administrator can resolve data requests.",
    );
    rule(request.status === "Pending", "This request is no longer pending.");
    rule(
      outcome === "Completed" || note.trim(),
      "Explain why the request is rejected.",
    );
    rule(note.trim().length <= 1000, "That value is too long.");
    await scoped.dataRequest.update({
      where: { id: request.id },
      data: { status: outcome, resolvedOn: asDate(today), note: note.trim() },
    });
    if (outcome === "Completed" && request.kind === "Deletion") {
      const { shared } = await this.academics.eraseStudent(
        scoped,
        auth.schoolId!,
        request.studentMembershipId,
      );
      return { student: request.studentMembershipId, shared };
    }
    return undefined;
  }
}
