import type { PrismaClient } from "../../generated/prisma/client";

/**
 * Automatic school scoping (adapted from StudioDeck's Prisma tenant
 * middleware, as a Prisma 7 client extension).
 *
 * `forSchool(db, schoolId)` returns a client where every query on a
 * school-owned model is limited to that school:
 * - reads, counts, updates and deletes get `schoolId` added to `where`
 *   (unique lookups too, so an ID from another school finds nothing);
 * - creates and upserts get `schoolId` set on the new row.
 * Passing a different `schoolId` explicitly throws instead of silently
 * crossing schools.
 *
 * Limits: nested writes and relation filters are not rewritten, and inputs
 * must use the scalar `schoolId` form (not `school: { connect }`). The
 * composite (schoolId, id) foreign keys in the schema still reject any
 * cross-school reference a nested write might attempt.
 */
export const schoolScopedModels = new Set([
  // Support staff
  "StaffProfile",
  "StaffAttendance",
  "Payslip",
  "Campus",
  "CheckInSettings",
  "TeacherHours",
  "StaffPunch",
  "StaffPunchPhoto",
  "StaffTask",
  // Vendors
  "VendorProfile",
  "VendorOrder",
  "VendorOrderItem",
  "VendorOrderEvent",
  "VendorMessage",
  // CRM (CrmSiteKey is looked up by its hash across schools: the key decides
  // the school, see modules/crm/crm-public.service.ts)
  "CrmSettings",
  "CrmSiteKey",
  "CrmContact",
  "CrmLead",
  "CrmActivity",
  "CrmConsent",
  "CrmSubscriber",
  "CrmJob",
  "SchoolMembership",
  "Role",
  "RolePermission",
  "MembershipRole",
  "AcademicYear",
  "Class",
  "Section",
  "Subject",
  "Enrollment",
  "TeacherAssignment",
  "ParentStudentRelationship",
  "TimetableSession",
  "Announcement",
  "ConsentRecord",
  "DataRequest",
  "AttendanceMark",
  "LeaveRequest",
  "LeaveNotification",
  "Assignment",
  "Submission",
  "Chapter",
  "Topic",
  "Material",
  "Question",
  "OnlineTest",
  "TestAttempt",
  "Exam",
  "ExamMark",
  "CalendarEvent",
  "PtmSlot",
  "PtmBooking",
  "Conversation",
  "Message",
  "InAppNotification",
  "Doubt",
  // Phase 4: fees and payments
  "FeeSettings",
  "FeeItem",
  "FeeInvoice",
  "FeePayment",
  "FeeReminder",
  "PaymentOrder",
  "PaymentWebhookEvent",
  // 4B.2 daily diary
  "DiaryEntry",
  "DiaryReceipt",
  // 4B.3 health
  "HealthProfile",
  "HealthAllergy",
  "HealthMedicine",
  "HealthVaccination",
  "HealthIncident",
  "HealthIncidentCorrection",
  // 4B.5 emergency
  "EmergencyContact",
  "EmergencyBroadcast",
  "EmergencyBroadcastRecipient",
  "EmergencySettings",
  // Phase 4B.4 pickup, 4B.6 transport
  "PickupSettings",
  "PickupPerson",
  "PickupPersonPhoto",
  "PickupPass",
  "PickupPassSecret",
  "GateEvent",
  "TransportRoute",
  "TransportStop",
  "TransportVehicle",
  "TransportRider",
  "TransportTripEvent",
  "TransportAlertPreference",
  "MemberExit",
  "AlumniProfile",
  "AlumniPhoto",
  "AlumniPost",
  "AlumniPostResponse",
  "AlumniOpportunity",
  "AlumniOpportunityResponse",
]);

const filtered = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
  "upsert",
]);
const creates = new Set(["create", "createMany", "createManyAndReturn"]);

export class CrossSchoolError extends Error {
  constructor(model: string) {
    super("Refusing a " + model + " query for another school.");
  }
}

type Args = Record<string, unknown> | undefined;

function stamp(model: string, row: unknown, schoolId: string) {
  const data = (row ?? {}) as Record<string, unknown>;
  if (data.schoolId !== undefined && data.schoolId !== schoolId)
    throw new CrossSchoolError(model);
  return { ...data, schoolId };
}

/** Rewrites one operation's arguments. Exported for unit tests. */
export function scopeArgs(
  model: string,
  operation: string,
  args: Args,
  schoolId: string,
): Args {
  if (!schoolScopedModels.has(model)) return args;
  const next: Record<string, unknown> = { ...(args ?? {}) };
  if (filtered.has(operation)) {
    const where = (next.where ?? {}) as Record<string, unknown>;
    if (where.schoolId !== undefined && where.schoolId !== schoolId)
      throw new CrossSchoolError(model);
    next.where = { ...where, schoolId };
  }
  if (operation === "upsert") next.create = stamp(model, next.create, schoolId);
  if (creates.has(operation))
    next.data = Array.isArray(next.data)
      ? next.data.map((row) => stamp(model, row, schoolId))
      : stamp(model, next.data, schoolId);
  return next;
}

/** A client limited to one school. See the notes above. */
export function forSchool(db: PrismaClient, schoolId: string) {
  if (!schoolId) throw new Error("forSchool needs a school ID.");
  return db.$extends({
    name: "school-scope",
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          return query(
            scopeArgs(model, operation, args as Args, schoolId) as never,
          );
        },
      },
    },
  });
}

export type SchoolDb = ReturnType<typeof forSchool>;
