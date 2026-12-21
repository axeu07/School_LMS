import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  NotFoundException,
} from "@nestjs/common";
import { changeTime } from "../../common/offline/made-at";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import type { PrismaService } from "../../database/prisma.service";
import { Prisma } from "../../generated/prisma/client";
import type { AuthContext } from "../auth/auth.types";

/**
 * Helpers shared by the Phase 4B.4 pickup and 4B.6 transport services:
 * the client school (demo schools refused), the school's clock, staff
 * names, guardians and deduplicated in-app notifications.
 */

export type CareSchool = { id: string; name: string; timeZone: string };

export async function clientSchool(
  prisma: PrismaService,
  auth: AuthContext,
): Promise<CareSchool> {
  if (!auth.schoolId) throw new NotFoundException("Not found.");
  const school = await prisma.db.school.findUniqueOrThrow({
    where: { id: auth.schoolId },
    select: { id: true, name: true, timeZone: true, isDemo: true },
  });
  if (school.isDemo)
    throw new ConflictException(
      "Demo schools keep their records in the browser demo.",
    );
  return school;
}

/**
 * The school's date and "HH:MM" now (as leave.service schoolClock; not
 * imported from there, because academics.service imports this module for
 * erasure and leave.service imports academics.service).
 */
export function clockOf(school: CareSchool, now = changeTime()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: school.timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  const today = parts.year + "-" + parts.month + "-" + parts.day;
  const time = parts.hour + ":" + parts.minute;
  return { today, time, stamp: today + "T" + time };
}

export const asDate = (value: string) => new Date(value + "T00:00:00Z");
export const day = (value: Date) => value.toISOString().slice(0, 10);

export function rule(condition: unknown, message: string): asserts condition {
  if (!condition) throw new BadRequestException(message);
}

export function deny(): never {
  throw new ForbiddenException("You don't have access to this.");
}

export const can = (auth: AuthContext, ...codes: string[]) =>
  !!auth.support || codes.some((code) => auth.permissions.has(code));

/** A Prisma unique violation, as a friendly 409. */
export async function unique<T>(run: () => Promise<T>, message: string) {
  try {
    return await run();
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      throw new ConflictException(message);
    if (error instanceof HttpException) throw error;
    throw error;
  }
}

/** Serialises one school's writes for a module inside a transaction. */
export const lockSchool = (scoped: SchoolDb, schoolId: string, area: string) =>
  scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${schoolId + ":" + area}, 0))`;

/** Lets the retention and erasure services change retained records, for this transaction only. */
export const allowRetention = (scoped: SchoolDb) =>
  scoped.$executeRaw`SELECT set_config('acadmaxis.care_retention', 'on', true)`;

/** The signed-in person's name for logs ("School office" in a support session). */
export async function actorName(scoped: SchoolDb, auth: AuthContext) {
  if (!auth.membershipId) return "School office (LessonBox support)";
  const row = await scoped.schoolMembership.findFirst({
    where: { id: auth.membershipId },
    select: { user: { select: { displayName: true } } },
  });
  return row?.user.displayName ?? "Staff";
}

/** The child's linked guardians: membership, name and relationship. */
export async function guardiansOf(scoped: SchoolDb, students: string[]) {
  if (!students.length) return [];
  const links = await scoped.parentStudentRelationship.findMany({
    where: { studentMembershipId: { in: students } },
    select: {
      studentMembershipId: true,
      parentMembershipId: true,
      relationship: true,
      parent: { select: { user: { select: { displayName: true } } } },
    },
  });
  return links.map((link) => ({
    id: link.parentMembershipId,
    student: link.studentMembershipId,
    name: link.parent.user.displayName,
    relation: link.relationship ?? "Parent",
  }));
}

export async function studentName(scoped: SchoolDb, student: string) {
  const row = await scoped.schoolMembership.findFirst({
    where: { id: student },
    select: { user: { select: { displayName: true } } },
  });
  return row?.user.displayName ?? "Your child";
}

/**
 * One bell notification per linked parent. `event` names the transition
 * (e.g. "gate:<id>"), so the same transition never notifies anyone twice.
 * The child is the context, so erasing the child blanks the text.
 */
export async function notifyGuardians(
  scoped: SchoolDb,
  schoolId: string,
  input: {
    kind: "pickup" | "transport";
    student: string;
    event: string;
    title: string;
    body: string;
    href: string;
    only?: (parent: string) => boolean;
  },
) {
  const parents = await scoped.parentStudentRelationship.findMany({
    where: { studentMembershipId: input.student },
    select: { parentMembershipId: true },
  });
  const created = new Date();
  for (const { parentMembershipId } of parents) {
    if (input.only && !input.only(parentMembershipId)) continue;
    const dedupeKey = input.kind + ":" + input.event;
    await scoped.inAppNotification.upsert({
      where: {
        schoolId_id: { schoolId, id: dedupeKey + ":" + parentMembershipId },
      },
      create: {
        schoolId,
        id: dedupeKey + ":" + parentMembershipId,
        recipientMembershipId: parentMembershipId,
        recipientRole: "parent",
        kind: input.kind,
        title: input.title.slice(0, 200),
        body: input.body.slice(0, 1000),
        href: input.href,
        contextId: input.student,
        dedupeKey,
        created,
        count: 1,
      },
      update: {},
    });
  }
}

/** Erasure: the notifications about a child keep no identifying text. */
export const eraseNotifications = (
  scoped: SchoolDb,
  kind: "pickup" | "transport",
  student: string,
) =>
  scoped.inAppNotification.updateMany({
    where: { kind, contextId: student },
    data: { title: "Notification", body: "[Erased]" },
  });
