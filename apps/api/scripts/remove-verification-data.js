/**
 * Removes schools and accounts created by browser verification runs:
 * schools whose slug starts with "verify-" and users whose email starts with
 * "verify-" (example.test only). Refuses to run in production.
 *
 *   node apps/api/scripts/remove-verification-data.js      (after npm run build)
 */
const { resolve } = require("node:path");
const { config } = require("dotenv");
const { PrismaPg } = require("@prisma/adapter-pg");
const { PrismaClient } = require("../dist/generated/prisma/client");

config({
  path: [resolve(__dirname, "../.env.local"), resolve(__dirname, "../.env")],
  quiet: true,
});

async function main() {
  if (process.env.NODE_ENV === "production")
    throw new Error("Refusing to delete data in production.");
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  try {
    const schools = await db.school.findMany({
      where: { slug: { startsWith: "verify-" } },
      select: { id: true, name: true },
    });
    for (const school of schools) {
      const where = { schoolId: school.id };
      await db.doubt.deleteMany({ where });
      await db.inAppNotification.deleteMany({ where });
      await db.message.deleteMany({ where });
      await db.conversation.deleteMany({ where });
      await db.ptmBooking.deleteMany({ where });
      await db.ptmSlot.deleteMany({ where });
      await db.calendarEvent.deleteMany({ where });
      await db.examMark.deleteMany({ where });
      await db.exam.deleteMany({ where });
      await db.testAttempt.deleteMany({ where });
      await db.onlineTest.deleteMany({ where });
      await db.question.deleteMany({ where });
      await db.material.deleteMany({ where });
      await db.topic.deleteMany({ where });
      await db.chapter.deleteMany({ where });
      await db.submission.deleteMany({ where });
      await db.assignment.deleteMany({ where });
      // Fee records are protected for retention; test schools are removed
      // with triggers off for this one transaction (local superuser only).
      await db.$transaction([
        db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
        db.paymentWebhookEvent.deleteMany({ where }),
        db.paymentOrder.deleteMany({ where }),
        db.feeReminder.deleteMany({ where }),
        db.feePayment.deleteMany({ where }),
        db.feeInvoice.deleteMany({ where }),
        db.feeItem.deleteMany({ where }),
        db.feeSettings.deleteMany({ where }),
      ]);
      await db.leaveNotification.deleteMany({ where });
      await db.leaveRequest.deleteMany({ where });
      await db.attendanceMark.deleteMany({ where });
      await db.consentRecord.deleteMany({ where });
      await db.dataRequest.deleteMany({ where });
      await db.announcement.deleteMany({ where });
      await db.timetableSession.deleteMany({ where });
      await db.teacherAssignment.deleteMany({ where });
      await db.parentStudentRelationship.deleteMany({ where });
      await db.enrollment.deleteMany({ where });
      await db.section.deleteMany({ where });
      await db.subject.deleteMany({ where });
      await db.class.deleteMany({ where });
      await db.academicYear.deleteMany({ where });
      await db.schoolMembership.deleteMany({ where: { schoolId: school.id } });
      await db.role.deleteMany({ where: { schoolId: school.id } });
      await db.school.delete({ where: { id: school.id } });
      console.log("Removed school " + school.name);
    }
    const users = await db.user.deleteMany({
      where: {
        email: { startsWith: "verify-", endsWith: "@example.test" },
        schoolMemberships: { none: {} },
      },
    });
    console.log("Removed " + users.count + " verification accounts.");
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
