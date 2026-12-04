import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  type Logger,
} from "@nestjs/common";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import type { PrismaService } from "../../database/prisma.service";
import type { AuthContext } from "../auth/auth.types";
import type {
  AcademicSchool,
  AssignmentActor,
} from "../attendance/lms/academic";
import { schoolClock } from "../attendance/leave.service";

/**
 * Helpers shared by the health (4B.3) and emergency (4B.5) modules. Both run
 * the care models copied from the web app (./lms, ../emergency/lms) on the
 * school's server records, for client schools only.
 */

export const ERASED_TEXT = "Removed after a deletion request.";

export type CareSchool = {
  id: string;
  slug: string;
  timeZone: string;
};

/** The signed-in client school; demo schools keep their care records in the browser. */
export async function careSchool(
  prisma: PrismaService,
  auth: AuthContext,
): Promise<CareSchool> {
  const school = await prisma.db.school.findUniqueOrThrow({
    where: { id: auth.schoolId! },
    select: { id: true, slug: true, isDemo: true, timeZone: true },
  });
  if (school.isDemo)
    throw new ConflictException(
      "Demo schools keep their records in the browser demo.",
    );
  return school;
}

/** The school's date, its "HH:MM" and the instant, in its own time zone. */
export function careClock(school: CareSchool, now = new Date()) {
  const { date, stamp } = schoolClock(school.timeZone, now);
  return { today: date, time: stamp.slice(11), iso: now.toISOString() };
}

/** The signed-in profile as the care models' actor. */
export function careActor(auth: AuthContext, slug: string): AssignmentActor {
  return {
    role: auth.role,
    school: slug,
    person: auth.membershipId ?? "",
  } as AssignmentActor;
}

/** Super Admin support sessions see non-sensitive metadata only, and change nothing. */
export function refuseSupport(auth: AuthContext) {
  if (auth.support)
    throw new ForbiddenException(
      "Support sessions can't open or change care records.",
    );
}

export function requireAny(auth: AuthContext, ...codes: string[]) {
  if (!codes.some((code) => auth.permissions.has(code)))
    throw new ForbiddenException("You don't have access to this.");
}

/** A care-model rule failed: its message, as a 400. */
export function rules<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof HttpException) throw error;
    if (error instanceof Error) throw new BadRequestException(error.message);
    throw error;
  }
}

export function lockSchool(scoped: SchoolDb, schoolId: string) {
  return scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${schoolId}, 0))`;
}

/** A person's name from the school's records ("School office" for the office). */
export function nameOf(doc: AcademicSchool, id: string | null | undefined) {
  if (!id) return "School office";
  return (
    doc.guardians.find((item) => item.id === id)?.name ??
    doc.teachers.find((item) => item.id === id)?.name ??
    "School office"
  );
}

export const firstName = (doc: AcademicSchool, student: string) =>
  (
    doc.students.find((item) => item.id === student)?.name ?? "your child"
  ).split(" ")[0];

export type CareNotice = {
  /** Unique per recipient: the same transition never notifies twice. */
  id: string;
  /** Null: the School Admin's shared inbox. */
  recipientMembershipId: string | null;
  recipientRole: "school-admin" | "teacher" | "parent";
  kind: "health" | "emergency";
  title: string;
  body: string;
  href: string;
  contextId: string;
  dedupeKey: string;
};

/**
 * Writes in-app notifications after the record is saved. Text is generic
 * (never medical details). A notification already sent is skipped, and a
 * failure is logged without its text and never undoes the record.
 */
export async function sendNotices(
  scoped: SchoolDb,
  schoolId: string,
  notices: CareNotice[],
  logger: Logger,
) {
  if (!notices.length) return;
  try {
    await scoped.inAppNotification.createMany({
      data: notices.map((item) => ({
        schoolId,
        ...item,
        id: item.id.slice(0, 400),
        created: new Date(),
        count: 1,
      })),
      skipDuplicates: true,
    });
  } catch (error) {
    logger.error(
      "Could not store " +
        notices.length +
        " " +
        notices[0].kind +
        " notification(s): " +
        (error instanceof Error ? error.name : "error"),
    );
  }
}
