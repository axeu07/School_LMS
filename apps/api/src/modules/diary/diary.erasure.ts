import type { SchoolDb } from "../../common/tenant/tenant-scope";

// Kept apart from DiaryService (no service imports), so the academics
// module can call it without an import cycle.

/**
 * A completed deletion request (privacy.service → eraseStudent): the
 * child's diaries, guardians' receipts and replies, and the bell
 * notifications about them are deleted. The row audit keeps only masked
 * metadata (no care content or reply text).
 */
export async function eraseStudentDiaries(scoped: SchoolDb, studentId: string) {
  const rows = await scoped.diaryEntry.findMany({
    where: { studentMembershipId: studentId },
    select: { id: true },
  });
  const ids = rows.map((row) => row.id);
  if (!ids.length) return;
  await scoped.inAppNotification.deleteMany({
    where: { kind: "diary", contextId: { in: ids } },
  });
  await scoped.diaryReceipt.deleteMany({ where: { diaryId: { in: ids } } });
  await scoped.diaryEntry.deleteMany({ where: { id: { in: ids } } });
}
