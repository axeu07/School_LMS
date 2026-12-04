import type { SchoolId } from "@/types/demo";
import {
  currentEnrollment,
  linkedStudents,
  requireRule,
  type AcademicSchool,
} from "./academic-model";
import type { AssignmentActor } from "./assignment-model";
// 4B.2 daily diary: its types and rules live in care/diary-model.ts.
import {
  checkDiaryDate,
  checkDiaryReply,
  cleanDiaryContent,
  diaryContentKey,
  diarySendOutcome,
  receiptOf,
  savesAsSend,
  type Diary,
  type DiaryInput,
} from "./care/diary-model";
export * from "./care/diary-model";
import * as health from "./care/health-model";
import * as emergency from "./care/emergency-model";
import type { Broadcast, EmergencyContact } from "./care/emergency-model";
import type { HealthProfile, Incident } from "./care/health-model";
import type { GateEvent, PickupPass, PickupPerson } from "./care/pickup-model";
import type {
  BusRoute,
  Rider,
  TripEvent,
  Vehicle,
} from "./care/transport-model";

// 4B.4 pickup and 4B.6 transport live in ./care (re-exported here).
export * from "./care/pickup-model";
export * from "./care/transport-model";

/**
 * Day-care records for the preschool: the daily diary, pickup and the gate
 * log, health, emergency contacts and broadcasts, and school transport.
 * Every command checks the actor's relationship to the child, and returns a
 * new state (the store persists it).
 */

/* ========================================================================
   Types
   ======================================================================== */

// 4B.3 health and 4B.5 emergency: their types and rules live in
// services/care/health-model.ts and emergency-model.ts (shared with the
// API); they are re-exported here so existing imports keep working.
export type {
  Allergy,
  HealthProfile,
  Incident,
  IncidentCorrection,
  Medicine,
  Vaccination,
} from "./care/health-model";
export { incidentKinds } from "./care/health-model";
export type { Broadcast, EmergencyContact } from "./care/emergency-model";
export { broadcastCategories } from "./care/emergency-model";

export type PreschoolSchool = {
  diaries: Diary[];
  pickupPeople: PickupPerson[];
  passes: PickupPass[];
  gate: GateEvent[];
  health: HealthProfile[];
  incidents: Incident[];
  contacts: EmergencyContact[];
  broadcasts: Broadcast[];
  vehicles: Vehicle[];
  routes: BusRoute[];
  riders: Rider[];
  trips: TripEvent[];
};
export type PreschoolState = {
  version: 1;
  /** The day the demo data was generated for (see `decodePreschoolState`). */
  day: string;
  schools: Partial<Record<SchoolId, PreschoolSchool>>;
};

export const emptySchool: PreschoolSchool = {
  diaries: [],
  pickupPeople: [],
  passes: [],
  gate: [],
  health: [],
  incidents: [],
  contacts: [],
  broadcasts: [],
  vehicles: [],
  routes: [],
  riders: [],
  trips: [],
};

/* ========================================================================
   Small helpers
   ======================================================================== */

let counter = 0;
export function newId(prefix: string) {
  counter += 1;
  return (
    prefix +
    "-" +
    Date.now().toString(36) +
    counter.toString(36) +
    Math.random().toString(36).slice(2, 6)
  );
}

export function schoolOf(state: PreschoolState, school: SchoolId) {
  return state.schools[school] ?? emptySchool;
}

export function put(
  state: PreschoolState,
  school: SchoolId,
  change: Partial<PreschoolSchool>,
): PreschoolState {
  return {
    ...state,
    schools: {
      ...state.schools,
      [school]: { ...schoolOf(state, school), ...change },
    },
  };
}

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
export const validTime = (value: string) => timePattern.test(value);

/** "HH:MM" for a Date in local time. */
export function clock(date: Date) {
  return (
    String(date.getHours()).padStart(2, "0") +
    ":" +
    String(date.getMinutes()).padStart(2, "0")
  );
}

/** Indian mobile numbers: ten digits, optionally with +91. */
export function normalisePhone(value: string) {
  const digits = value.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
  return digits.length === 10 && /^[6-9]/.test(digits)
    ? "+91 " + digits.slice(0, 5) + " " + digits.slice(5)
    : "";
}

export function addDays(date: string, days: number) {
  const value = new Date(date + "T00:00:00");
  value.setDate(value.getDate() + days);
  return [
    value.getFullYear(),
    String(value.getMonth() + 1).padStart(2, "0"),
    String(value.getDate()).padStart(2, "0"),
  ].join("-");
}

/* ========================================================================
   Who can see which child
   ======================================================================== */

/** Active sections a teacher teaches or coordinates. */
export function teacherSections(records: AcademicSchool, teacher: string) {
  const ids = new Set([
    ...records.allocations
      .filter((item) => item.teacher === teacher)
      .map((item) => item.section),
    ...records.sections
      .filter((item) => item.coordinator === teacher)
      .map((item) => item.id),
  ]);
  const active = new Set(
    records.years.filter((y) => y.status === "Active").map((y) => y.id),
  );
  return records.sections.filter(
    (item) =>
      ids.has(item.id) && item.status === "Active" && active.has(item.year),
  );
}

export function sectionLabel(records: AcademicSchool, section?: string) {
  const row = records.sections.find((item) => item.id === section);
  return row ? row.grade + " · " + row.name : "No class";
}

export function sectionOf(records: AcademicSchool, student: string) {
  return currentEnrollment(records, student)?.section;
}

/** Children the actor may see, with their current class. */
export function childrenFor(records: AcademicSchool, actor: AssignmentActor) {
  let students: AcademicSchool["students"] = [];
  if (actor.role === "parent") students = linkedStudents(records, actor.person);
  else if (actor.role === "teacher") {
    const sections = new Set(
      teacherSections(records, actor.person).map((item) => item.id),
    );
    students = records.students.filter((item) =>
      sections.has(sectionOf(records, item.id) ?? ""),
    );
  } else if (actor.role === "school-admin")
    students = records.students.filter((item) => sectionOf(records, item.id));
  return students.map((item) => {
    const section = sectionOf(records, item.id);
    return { ...item, section, sectionLabel: sectionLabel(records, section) };
  });
}

export function canSeeChild(
  records: AcademicSchool,
  actor: AssignmentActor,
  student: string,
) {
  return childrenFor(records, actor).some((item) => item.id === student);
}

export const isStaff = (actor: AssignmentActor) =>
  actor.role === "teacher" || actor.role === "school-admin";

export function requireStaffFor(
  records: AcademicSchool,
  actor: AssignmentActor,
  student: string,
) {
  requireRule(
    isStaff(actor) && canSeeChild(records, actor, student),
    "Only the child's teachers or the school office can do this.",
  );
}

export function requireFamilyOf(
  records: AcademicSchool,
  actor: AssignmentActor,
  student: string,
) {
  requireRule(
    actor.role === "parent" && canSeeChild(records, actor, student),
    "Only a parent linked to this child can do this.",
  );
}

export function requireFamilyOrOffice(
  records: AcademicSchool,
  actor: AssignmentActor,
  student: string,
) {
  requireRule(
    (actor.role === "parent" || actor.role === "school-admin") &&
      canSeeChild(records, actor, student),
    "Only the child's parents or the school office can change this.",
  );
}

export function personName(records: AcademicSchool, actor: AssignmentActor) {
  const rows =
    actor.role === "parent"
      ? records.guardians
      : actor.role === "teacher"
        ? records.teachers
        : [];
  return (
    rows.find((item) => item.id === actor.person)?.name ??
    (actor.role === "school-admin" ? "School office" : "Staff")
  );
}

/* ========================================================================
   Daily diary
   ======================================================================== */

export function diaryFor(
  school: PreschoolSchool,
  student: string,
  date: string,
) {
  return school.diaries.find(
    (item) => item.student === student && item.date === date,
  );
}

/** The start of the active academic year, if there is one. */
export function activeYearStart(records: AcademicSchool) {
  return records.years.find((item) => item.status === "Active")?.start;
}

export function saveDiary(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  input: DiaryInput,
  send: boolean,
  now: string,
  /** The local calendar day (not the UTC day in `now`). */
  today: string,
  id = newId("diary"),
): PreschoolState {
  requireStaffFor(records, actor, input.student);
  checkDiaryDate(
    input.date,
    today,
    actor.role === "teacher" ? "teacher" : "school-admin",
    activeYearStart(records),
  );
  const school = schoolOf(state, actor.school);
  const existing = diaryFor(school, input.student, input.date);
  const content = cleanDiaryContent(input, savesAsSend(existing, send));
  const changed =
    !existing || diaryContentKey(existing) !== diaryContentKey(content);
  const outcome = diarySendOutcome(existing, changed, send);
  if (outcome === "unchanged") return state;
  const resent = outcome === "resent";
  const row: Diary = {
    ...content,
    student: input.student,
    date: input.date,
    id: existing?.id ?? id,
    author: personName(records, actor),
    status: outcome === "draft" ? "Draft" : "Sent",
    section: sectionOf(records, input.student),
    sentAt: outcome === "published" || resent ? now : existing?.sentAt,
    sentVersion:
      (existing?.sentVersion ?? (existing?.status === "Sent" ? 1 : 0)) +
      (outcome === "published" || resent ? 1 : 0),
    // A new version is unread again for every guardian; replies stay.
    readAt: resent ? undefined : existing?.readAt,
    reply: existing?.reply,
    ...(existing?.receipts
      ? {
          receipts: resent
            ? existing.receipts.map(({ guardian, reply, repliedAt }) => ({
                guardian,
                ...(reply ? { reply, repliedAt } : {}),
              }))
            : existing.receipts,
        }
      : {}),
  };
  return put(state, actor.school, {
    diaries: existing
      ? school.diaries.map((item) => (item.id === existing.id ? row : item))
      : [...school.diaries, row],
  });
}

/**
 * Diaries the actor can read: a parent only sent ones for their own child;
 * a teacher only those written while the child was in one of their classes
 * (a child who moves class doesn't bring their history along).
 */
export function visibleDiaries(
  school: PreschoolSchool,
  records: AcademicSchool,
  actor: AssignmentActor,
) {
  const taught =
    actor.role === "teacher"
      ? new Set(teacherSections(records, actor.person).map((item) => item.id))
      : undefined;
  return school.diaries.filter(
    (item) =>
      canSeeChild(records, actor, item.student) &&
      (actor.role !== "parent" || item.status === "Sent") &&
      (!taught || !item.section || taught.has(item.section)),
  );
}

/** A guardian reads a diary: their own receipt, and the staff summary. */
export function markDiaryRead(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  id: string,
  now: string,
): PreschoolState {
  const school = schoolOf(state, actor.school);
  const row = school.diaries.find((item) => item.id === id);
  if (!row || row.status !== "Sent" || actor.role !== "parent") return state;
  if (receiptOf(row, actor.person).readAt) return state;
  requireFamilyOf(records, actor, row.student);
  const receipts = row.receipts ?? [];
  const mine = receipts.find((item) => item.guardian === actor.person);
  return put(state, actor.school, {
    diaries: school.diaries.map((item) =>
      item.id === id
        ? {
            ...item,
            readAt: item.readAt ?? now,
            receipts: mine
              ? receipts.map((r) => (r === mine ? { ...r, readAt: now } : r))
              : [...receipts, { guardian: actor.person, readAt: now }],
          }
        : item,
    ),
  });
}

/** One reply per guardian; the first reply is the staff summary. */
export function replyToDiary(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  id: string,
  reply: string,
  now = new Date().toISOString(),
): PreschoolState {
  const school = schoolOf(state, actor.school);
  const row = school.diaries.find((item) => item.id === id);
  requireRule(row?.status === "Sent", "This diary isn't available.");
  requireFamilyOf(records, actor, row.student);
  const text = checkDiaryReply(row, actor.person, reply);
  const receipts = row.receipts ?? [];
  const mine = receipts.find((item) => item.guardian === actor.person);
  const added = { reply: text, repliedAt: now };
  return put(state, actor.school, {
    diaries: school.diaries.map((item) =>
      item.id === id
        ? {
            ...item,
            reply: item.reply ?? text,
            receipts: mine
              ? receipts.map((r) => (r === mine ? { ...r, ...added } : r))
              : [...receipts, { guardian: actor.person, ...added }],
          }
        : item,
    ),
  });
}

/** Staff delete a draft; a sent diary stays. */
export function deleteDiaryDraft(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  id: string,
): PreschoolState {
  const school = schoolOf(state, actor.school);
  const row = school.diaries.find((item) => item.id === id);
  requireRule(row, "This diary isn't available.");
  requireStaffFor(records, actor, row.student);
  requireRule(row.status === "Draft", "A sent diary can't be deleted.");
  return put(state, actor.school, {
    diaries: school.diaries.filter((item) => item.id !== id),
  });
}

/* ========================================================================
   Health (4B.3: rules in services/care/health-model.ts)
   ======================================================================== */

export {
  bloodGroups,
  healthOf,
  healthView,
  medicineAuthorised,
  phoneLabel,
  seesVaccinations,
} from "./care/health-model";

export function saveHealth(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  student: string,
  change: (profile: HealthProfile) => HealthProfile,
  now: string,
): PreschoolState {
  return put(
    state,
    actor.school,
    health.saveHealth(
      schoolOf(state, actor.school),
      records,
      actor,
      student,
      change,
      now,
    ),
  );
}

export function authoriseMedicine(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  student: string,
  medicine: string,
  now: string,
): PreschoolState {
  return put(
    state,
    actor.school,
    health.authoriseMedicine(
      schoolOf(state, actor.school),
      records,
      actor,
      student,
      medicine,
      now,
    ),
  );
}

export function reportIncident(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  input: Pick<
    Incident,
    "student" | "date" | "time" | "kind" | "description" | "action"
  >,
  today: string,
  id = newId("incident"),
): PreschoolState {
  return put(
    state,
    actor.school,
    health.reportIncident(
      schoolOf(state, actor.school),
      records,
      actor,
      input,
      today,
      id,
    ),
  );
}

export function acknowledgeIncident(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  id: string,
  note: string,
  now: string,
): PreschoolState {
  return put(
    state,
    actor.school,
    health.acknowledgeIncident(
      schoolOf(state, actor.school),
      records,
      actor,
      id,
      note,
      now,
    ),
  );
}

export function correctIncident(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  id: string,
  note: string,
  now: string,
): PreschoolState {
  return put(
    state,
    actor.school,
    health.correctIncident(
      schoolOf(state, actor.school),
      records,
      actor,
      id,
      note,
      now,
    ),
  );
}

/* ========================================================================
   Emergency contacts and broadcasts (4B.5: rules in
   services/care/emergency-model.ts)
   ======================================================================== */

export {
  acknowledgedBy,
  broadcastFamilies,
  broadcastLive,
  contactsOf,
  defaultExpiryHours,
  expiryChoices,
  recipientsOf,
} from "./care/emergency-model";

export function broadcastsFor(
  school: PreschoolSchool,
  records: AcademicSchool,
  actor: AssignmentActor,
) {
  return emergency.broadcastsFor(school, records, actor);
}

export function saveContact(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  input: Pick<EmergencyContact, "student" | "name" | "relation" | "phone"> & {
    id?: string;
  },
  id = newId("contact"),
): PreschoolState {
  return put(
    state,
    actor.school,
    emergency.saveContact(
      schoolOf(state, actor.school),
      records,
      actor,
      input,
      id,
    ),
  );
}

/** Removes a contact or moves it up one place in the calling order. */
export function changeContact(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  id: string,
  change: "remove" | "up",
): PreschoolState {
  return put(
    state,
    actor.school,
    emergency.changeContact(
      schoolOf(state, actor.school),
      records,
      actor,
      id,
      change,
    ),
  );
}

export function sendBroadcast(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  input: Pick<
    Broadcast,
    "title" | "message" | "category" | "audience" | "channels"
  >,
  now: string,
  id = newId("broadcast"),
): PreschoolState {
  return put(
    state,
    actor.school,
    emergency.sendBroadcast(
      schoolOf(state, actor.school),
      records,
      actor,
      input,
      now,
      id,
    ),
  );
}

export function acknowledgeBroadcast(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  id: string,
): PreschoolState {
  return put(
    state,
    actor.school,
    emergency.acknowledgeBroadcast(
      schoolOf(state, actor.school),
      records,
      actor,
      id,
    ),
  );
}

export function closeBroadcast(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  id: string,
): PreschoolState {
  return put(
    state,
    actor.school,
    emergency.closeBroadcast(schoolOf(state, actor.school), records, actor, id),
  );
}
/* ========================================================================
   Decoding
   ======================================================================== */

/**
 * The demo is anchored to a day: diaries, check-ins and trips are seeded for
 * "today". When the saved data belongs to an earlier day, a fresh seed for
 * today replaces it, so the demo always has a live school day to show.
 */
export function decodePreschoolState(
  raw: string | null,
  today: string,
  seed: (day: string) => PreschoolState,
): PreschoolState {
  if (!raw) return seed(today);
  try {
    const data = JSON.parse(raw) as PreschoolState;
    if (
      data?.version !== 1 ||
      data.day !== today ||
      !data.schools ||
      typeof data.schools !== "object"
    )
      return seed(today);
    const keys = Object.keys(emptySchool) as (keyof PreschoolSchool)[];
    const valid = Object.values(data.schools).every(
      (school) => school && keys.every((key) => Array.isArray(school[key])),
    );
    return valid ? data : seed(today);
  } catch {
    return seed(today);
  }
}
