import { requireRule, validDate } from "@/services/academic-model";

/**
 * Daily diary (Phase 4B.2): the types and rules shared by the browser demo
 * (preschool-model.ts, which re-exports them) and the server
 * (apps/api/src/modules/diary, a copy made by sync-lms-models.js). Pure
 * functions only: the demo and the server each decide who the actor is.
 *
 * Business rules agreed with the school owner (docs/phase-4b/daily-diary.md):
 * - One diary per child per day; a teacher may write up to 7 days back, the
 *   School Admin back to the start of the current academic year, nobody for
 *   a future day.
 * - A sent diary can be updated and resent. Only a change to its content
 *   counts as a new version: it notifies the parents again and clears each
 *   guardian's read receipt; their replies stay.
 * - Each linked guardian has their own read receipt and one reply.
 * - Drafts can be deleted; sent diaries can't.
 */

export const mealLevels = ["All", "Most", "Some", "None"] as const;
export type MealLevel = (typeof mealLevels)[number];
export const meals = ["breakfast", "lunch", "snack"] as const;
export type Meal = (typeof meals)[number];

export const moods = [
  { key: "happy", label: "Happy", emoji: "😊" },
  { key: "calm", label: "Calm", emoji: "😌" },
  { key: "sleepy", label: "Sleepy", emoji: "😴" },
  { key: "fussy", label: "Fussy", emoji: "😣" },
  { key: "unwell", label: "Unwell", emoji: "🤒" },
] as const;
export type Mood = (typeof moods)[number]["key"];

export const activityOptions = [
  "Circle time",
  "Story time",
  "Painting",
  "Outdoor play",
  "Music & movement",
  "Blocks & puzzles",
  "Sand & water",
  "Phonics",
  "Numbers",
  "Garden walk",
] as const;

/** One guardian's receipt: when they read the current version, and their reply. */
export type DiaryReceipt = {
  guardian: string;
  /** Shown to staff; the server fills it in. */
  name?: string;
  readAt?: string;
  reply?: string;
  repliedAt?: string;
};

export type Diary = {
  id: string;
  student: string;
  date: string;
  meals: Record<Meal, MealLevel>;
  /** "HH:MM", or "" when the child did not nap. */
  napStart: string;
  napEnd: string;
  mood: Mood;
  potty: number;
  diaper: number;
  activities: string[];
  note: string;
  status: "Draft" | "Sent";
  author: string;
  sentAt?: string;
  /** Summary for staff: when a guardian first read the current version. */
  readAt?: string;
  /** Summary for staff: the first guardian reply. */
  reply?: string;
  /** The child's class when the diary was written. */
  section?: string;
  /** Per-guardian receipts (older demo diaries have only the summary). */
  receipts?: DiaryReceipt[];
  /** How many versions were sent (a resend with no change is not one). */
  sentVersion?: number;
};

export type DiaryInput = Omit<
  Diary,
  | "id"
  | "status"
  | "author"
  | "sentAt"
  | "readAt"
  | "reply"
  | "section"
  | "receipts"
  | "sentVersion"
>;

/** What parents read; a change to any of it is a new version. */
export type DiaryContent = Pick<
  Diary,
  | "meals"
  | "napStart"
  | "napEnd"
  | "mood"
  | "potty"
  | "diaper"
  | "activities"
  | "note"
>;

export const diaryDefaults = {
  /** When diaries are due, in the school's time zone (display only). */
  deadline: "14:30",
  /** How many days back a teacher may write. */
  teacherDays: 7,
};

export type DiaryWriter = "teacher" | "school-admin";

const time = /^([01]\d|2[0-3]):[0-5]\d$/;
export const validDiaryTime = (value: string) => time.test(value);

/** The calendar day `days` before `date` (YYYY-MM-DD). */
export function diaryDayBefore(date: string, days: number) {
  const value = new Date(date + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() - days);
  return value.toISOString().slice(0, 10);
}

/**
 * The earliest day this writer may write for: a teacher up to 7 days back,
 * the School Admin back to the start of the current academic year.
 */
export function earliestDiaryDay(
  writer: DiaryWriter,
  today: string,
  yearStart: string | undefined,
) {
  if (writer === "teacher")
    return diaryDayBefore(today, diaryDefaults.teacherDays);
  return yearStart && yearStart <= today ? yearStart : today;
}

export function checkDiaryDate(
  date: string,
  today: string,
  writer: DiaryWriter,
  yearStart: string | undefined,
) {
  requireRule(validDate(date), "Choose a valid date.");
  requireRule(date <= today, "A diary can't be written for a future day.");
  if (writer === "teacher")
    requireRule(
      date >= earliestDiaryDay(writer, today, yearStart),
      "Teachers can write diaries for the last " +
        diaryDefaults.teacherDays +
        " days only. Ask the school office for older days.",
    );
  else {
    requireRule(yearStart, "There is no active academic year.");
    requireRule(
      date >= yearStart,
      "Diaries can only be written within the current academic year.",
    );
  }
}

/** Checks a diary's content and returns it cleaned up, ready to store. */
export function cleanDiaryContent(
  input: DiaryContent,
  send: boolean,
): DiaryContent {
  requireRule(
    !!input.meals && typeof input.meals === "object",
    "Choose how much was eaten at each meal.",
  );
  for (const meal of meals)
    requireRule(
      mealLevels.includes(input.meals[meal]),
      "Choose how much was eaten at each meal.",
    );
  requireRule(
    moods.some((item) => item.key === input.mood),
    "Choose the child's mood.",
  );
  const napped = input.napStart || input.napEnd;
  if (napped)
    requireRule(
      validDiaryTime(input.napStart) &&
        validDiaryTime(input.napEnd) &&
        input.napEnd > input.napStart,
      "Nap must end after it starts.",
    );
  requireRule(
    Number.isInteger(input.potty) &&
      Number.isInteger(input.diaper) &&
      input.potty >= 0 &&
      input.diaper >= 0 &&
      input.potty <= 15 &&
      input.diaper <= 15,
    "Enter toilet and diaper counts between 0 and 15.",
  );
  requireRule(
    Array.isArray(input.activities) &&
      input.activities.length <= 20 &&
      input.activities.every(
        (item) => typeof item === "string" && item.length <= 40,
      ),
    "Choose up to 20 activities.",
  );
  requireRule(typeof input.note === "string", "Add a note for the parents.");
  const note = input.note.trim();
  requireRule(note.length <= 600, "Keep the note under 600 characters.");
  if (send)
    requireRule(
      note.length >= 5,
      "Add a short note for the parents before sending.",
    );
  return {
    meals: {
      breakfast: input.meals.breakfast,
      lunch: input.meals.lunch,
      snack: input.meals.snack,
    },
    napStart: napped ? input.napStart : "",
    napEnd: napped ? input.napEnd : "",
    mood: input.mood,
    potty: input.potty,
    diaper: input.diaper,
    activities: [
      ...new Set(input.activities.map((item) => item.trim()).filter(Boolean)),
    ],
    note,
  };
}

/** A stable key for the content: equal keys mean nothing parents read changed. */
export function diaryContentKey(content: DiaryContent) {
  return JSON.stringify([
    content.meals.breakfast,
    content.meals.lunch,
    content.meals.snack,
    content.napStart,
    content.napEnd,
    content.mood,
    content.potty,
    content.diaper,
    content.activities,
    content.note,
  ]);
}

/**
 * What saving does to a diary: a send of a draft publishes it; any change to
 * a sent diary is a new version (it stays sent, so it is always checked as a
 * send); the same content again (a retry) changes nothing.
 */
export function diarySendOutcome(
  existing: Pick<Diary, "status"> | undefined,
  changed: boolean,
  send: boolean,
): "draft" | "published" | "resent" | "unchanged" {
  if (existing?.status === "Sent") return changed ? "resent" : "unchanged";
  return send ? "published" : "draft";
}

/** Whether saving must pass the send checks (a sent diary always does). */
export const savesAsSend = (
  existing: Pick<Diary, "status"> | undefined,
  send: boolean,
) => send || existing?.status === "Sent";

/** A guardian's own receipt (older demo diaries: the shared summary). */
export function receiptOf(
  diary: Pick<Diary, "receipts" | "readAt" | "reply">,
  guardian: string,
): DiaryReceipt {
  if (!diary.receipts) {
    return {
      guardian,
      ...(diary.readAt ? { readAt: diary.readAt } : {}),
      ...(diary.reply ? { reply: diary.reply } : {}),
    };
  }
  return (
    diary.receipts.find((item) => item.guardian === guardian) ?? { guardian }
  );
}

export function checkDiaryReply(
  diary: Pick<Diary, "status" | "receipts" | "readAt" | "reply"> | undefined,
  guardian: string,
  reply: string,
) {
  requireRule(diary?.status === "Sent", "This diary isn't available.");
  requireRule(
    !receiptOf(diary, guardian).reply,
    "You've already replied to this diary.",
  );
  const text = reply.trim();
  requireRule(
    text.length >= 2 && text.length <= 300,
    "Write a reply of 2 to 300 characters.",
  );
  return text;
}

export function checkDiaryDeadline(value: string) {
  requireRule(
    validDiaryTime(value),
    "Enter the diary deadline as a time, such as 14:30.",
  );
  return value;
}

/** "14:30" → "2:30 pm". */
export function deadlineLabel(value: string) {
  const [h, m] = value.split(":").map(Number);
  return (
    ((h + 11) % 12) +
    1 +
    ":" +
    String(m).padStart(2, "0") +
    (h < 12 ? " am" : " pm")
  );
}

/**
 * The diary section of a child's data export. A parent's copy holds sent
 * diaries and their own reply; the school's copy (a legal data request)
 * also holds drafts and every guardian's reply.
 */
export function diaryExport(
  diaries: Diary[],
  student: string,
  audience: { school: true } | { guardian: string },
) {
  const school = "school" in audience;
  return diaries
    .filter(
      (item) => item.student === student && (school || item.status === "Sent"),
    )
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((item) => {
      const replies = school
        ? (
            item.receipts ??
            (item.reply ? [{ guardian: "", reply: item.reply }] : [])
          )
            .filter((row) => row.reply)
            .map((row) => ({ from: row.name ?? "Guardian", reply: row.reply }))
        : [receiptOf(item, (audience as { guardian: string }).guardian)]
            .filter((row) => row.reply)
            .map((row) => ({ from: "You", reply: row.reply }));
      return {
        date: item.date,
        status: item.status,
        author: item.author,
        sentAt: item.sentAt,
        mood: item.mood,
        meals: item.meals,
        nap: item.napStart ? item.napStart + "–" + item.napEnd : "No nap",
        potty: item.potty,
        diaper: item.diaper,
        activities: item.activities,
        note: item.note,
        replies,
      };
    });
}
