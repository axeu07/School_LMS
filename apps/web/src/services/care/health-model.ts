import {
  currentEnrollment,
  linkedStudents,
  normalizePhone,
  requireRule,
  validDate,
  type AcademicSchool,
} from "@/services/academic-model";
import type { AssignmentActor } from "@/services/assignment-model";

/**
 * Health and medical records (Phase 4B.3): health profiles, medicines and
 * their parental authorisation, vaccinations, incidents, acknowledgements
 * and correction notes. One set of rules for the browser demo and the API
 * (scripts/sync-lms-models.js copies this file to modules/health/lms).
 *
 * Who sees what (agreed with the school, 4 Dec 2026):
 * - School Admin: every child.
 * - Teacher: the children of their own sections, care information only
 *   (allergies, conditions, medicines, blood group, doctor). Vaccinations
 *   stay with the family and the office.
 * - Parent: their linked children.
 * Commands work on one school's slice and return a new slice.
 */

/* ========================================================================
   Types
   ======================================================================== */

export type Allergy = {
  id: string;
  name: string;
  severity: "Mild" | "Moderate" | "Severe";
  reaction: string;
  action: string;
};
export type Medicine = {
  id: string;
  name: string;
  dose: string;
  time: string;
  until: string;
  notes: string;
  /**
   * When a linked parent explicitly authorised staff to give it, and who.
   * Entering a medicine is not an authorisation; changing one clears it.
   */
  authorisedAt?: string;
  authorisedBy?: string;
};
export type Vaccination = {
  id: string;
  name: string;
  due: string;
  /** Date given, or "" when pending. */
  given: string;
};
export type HealthProfile = {
  student: string;
  bloodGroup: string;
  conditions: string;
  allergies: Allergy[];
  medicines: Medicine[];
  vaccinations: Vaccination[];
  doctor: { name: string; clinic: string; phone: string };
  updatedAt: string;
};

export const incidentKinds = [
  "Minor injury",
  "Bump to the head",
  "Illness",
  "Allergic reaction",
  "Other",
] as const;
export type IncidentCorrection = { at: string; by: string; note: string };
export type Incident = {
  id: string;
  student: string;
  date: string;
  time: string;
  kind: (typeof incidentKinds)[number];
  description: string;
  action: string;
  reportedBy: string;
  status: "Awaiting acknowledgement" | "Acknowledged";
  ackAt?: string;
  ackBy?: string;
  parentNote?: string;
  /** Dated notes added later; the original report never changes. */
  corrections?: IncidentCorrection[];
};

/** The part of a school's care records this module owns. */
export type HealthSchool = { health: HealthProfile[]; incidents: Incident[] };

export const bloodGroups = [
  "A+",
  "A−",
  "B+",
  "B−",
  "AB+",
  "AB−",
  "O+",
  "O−",
  "Not known",
] as const;

/* ========================================================================
   Who can see which child (the preschool rules, kept here so the server
   copy needs nothing else)
   ======================================================================== */

/** Active sections a teacher teaches or coordinates. */
export function careSections(records: AcademicSchool, teacher: string) {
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

/** The child's current section, if enrolled. */
export function careSectionOf(records: AcademicSchool, student: string) {
  return currentEnrollment(records, student)?.section;
}

/** IDs of the children the actor may see. */
export function careChildren(records: AcademicSchool, actor: AssignmentActor) {
  if (actor.role === "parent")
    return linkedStudents(records, actor.person).map((item) => item.id);
  if (actor.role === "teacher") {
    const sections = new Set(
      careSections(records, actor.person).map((item) => item.id),
    );
    return records.students
      .filter((item) => sections.has(careSectionOf(records, item.id) ?? ""))
      .map((item) => item.id);
  }
  if (actor.role === "school-admin")
    return records.students
      .filter((item) => careSectionOf(records, item.id))
      .map((item) => item.id);
  return [];
}

export function careCanSee(
  records: AcademicSchool,
  actor: AssignmentActor,
  student: string,
) {
  return careChildren(records, actor).includes(student);
}

/** Teachers of the child's current section (allocations and coordinator). */
export function careTeachersOf(records: AcademicSchool, student: string) {
  const section = careSectionOf(records, student);
  if (!section) return [];
  return [
    ...new Set([
      ...records.allocations
        .filter((item) => item.section === section)
        .map((item) => item.teacher),
      ...records.sections
        .filter((item) => item.id === section && item.coordinator)
        .map((item) => item.coordinator as string),
    ]),
  ].filter((id) => careSections(records, id).some((s) => s.id === section));
}

export function carePersonName(
  records: AcademicSchool,
  actor: AssignmentActor,
) {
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

const isStaff = (actor: AssignmentActor) =>
  actor.role === "teacher" || actor.role === "school-admin";

function requireStaffFor(
  records: AcademicSchool,
  actor: AssignmentActor,
  student: string,
) {
  requireRule(
    isStaff(actor) && careCanSee(records, actor, student),
    "Only the child's teachers or the school office can do this.",
  );
}

function requireFamilyOf(
  records: AcademicSchool,
  actor: AssignmentActor,
  student: string,
) {
  requireRule(
    actor.role === "parent" && careCanSee(records, actor, student),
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
      careCanSee(records, actor, student),
    "Only the child's parents or the school office can change this.",
  );
}

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const validTime = (value: string) => timePattern.test(value);

/** "+91 98200 11001" for an Indian number; other numbers as stored. */
export function phoneLabel(phone: string) {
  const match = /^\+91(\d{5})(\d{5})$/.exec(phone.replace(/\s/g, ""));
  return match ? "+91 " + match[1] + " " + match[2] : phone;
}

/* ========================================================================
   Health profiles
   ======================================================================== */

export function healthOf(school: HealthSchool, student: string): HealthProfile {
  return (
    school.health.find((item) => item.student === student) ?? {
      student,
      bloodGroup: "Not known",
      conditions: "",
      allergies: [],
      medicines: [],
      vaccinations: [],
      doctor: { name: "", clinic: "", phone: "" },
      updatedAt: "",
    }
  );
}

/** Whether staff may give the medicine: a parent authorised it as it stands. */
export const medicineAuthorised = (item: Medicine) => !!item.authorisedAt;

const sameMedicine = (a: Medicine, b: Medicine) =>
  a.name === b.name &&
  a.dose === b.dose &&
  a.time === b.time &&
  a.until === b.until &&
  a.notes === b.notes;

/**
 * Saves a child's health profile. Authorisations are never taken from the
 * change: an unchanged medicine keeps its authorisation, a new or changed
 * one needs a parent to authorise it again (authoriseMedicine).
 */
export function saveHealth<S extends HealthSchool>(
  school: S,
  records: AcademicSchool,
  actor: AssignmentActor,
  student: string,
  change: (profile: HealthProfile) => HealthProfile,
  now: string,
): S {
  requireFamilyOrOffice(records, actor, student);
  const before = healthOf(school, student);
  const changed = change(before);
  const next: HealthProfile = {
    ...changed,
    student,
    conditions: changed.conditions.trim(),
    medicines: changed.medicines.map((item) => {
      const plain = { ...item };
      delete plain.authorisedAt;
      delete plain.authorisedBy;
      const old = before.medicines.find((row) => row.id === item.id);
      return old && old.authorisedAt && sameMedicine(old, item)
        ? {
            ...plain,
            authorisedAt: old.authorisedAt,
            authorisedBy: old.authorisedBy,
          }
        : plain;
    }),
    updatedAt: now,
  };
  requireRule(
    (bloodGroups as readonly string[]).includes(next.bloodGroup),
    "Choose a blood group.",
  );
  requireRule(
    next.conditions.length <= 1000,
    "Keep conditions under 1000 characters.",
  );
  requireRule(
    next.allergies.length <= 30 &&
      next.medicines.length <= 20 &&
      next.vaccinations.length <= 60,
    "This profile has too many entries.",
  );
  requireRule(
    next.allergies.every(
      (item) =>
        item.name.trim().length >= 2 &&
        item.action.trim().length >= 3 &&
        ["Mild", "Moderate", "Severe"].includes(item.severity),
    ),
    "Each allergy needs a name and what staff should do.",
  );
  requireRule(
    next.medicines.every(
      (item) =>
        item.name.trim().length >= 2 &&
        item.dose.trim() &&
        validTime(item.time) &&
        validDate(item.until),
    ),
    "Each medicine needs a name, dose, time and end date.",
  );
  requireRule(
    next.vaccinations.every(
      (item) =>
        item.name.trim() &&
        validDate(item.due) &&
        (!item.given || validDate(item.given)),
    ),
    "Each vaccination needs a name and valid dates.",
  );
  // Any valid number works (clinic landlines too); stored in E.164.
  if (next.doctor.phone.trim()) {
    const phone = normalizePhone(next.doctor.phone);
    requireRule(phone, "Enter the doctor's phone number with its area code.");
    if (phone !== normalizePhone(before.doctor.phone))
      next.doctor = { ...next.doctor, phone };
  } else next.doctor = { ...next.doctor, phone: "" };
  return {
    ...school,
    health: [...school.health.filter((item) => item.student !== student), next],
  };
}

/** A linked parent authorises staff to give a medicine as it stands. */
export function authoriseMedicine<S extends HealthSchool>(
  school: S,
  records: AcademicSchool,
  actor: AssignmentActor,
  student: string,
  medicine: string,
  now: string,
): S {
  requireFamilyOf(records, actor, student);
  const profile = healthOf(school, student);
  const row = profile.medicines.find((item) => item.id === medicine);
  requireRule(row, "This medicine isn't on the list.");
  if (row.authorisedAt) return school;
  const by = carePersonName(records, actor);
  return {
    ...school,
    health: school.health.map((item) =>
      item.student === student
        ? {
            ...item,
            medicines: item.medicines.map((m) =>
              m.id === medicine
                ? { ...m, authorisedAt: now, authorisedBy: by }
                : m,
            ),
          }
        : item,
    ),
  };
}

/* ========================================================================
   Incidents
   ======================================================================== */

let counter = 0;
function newId(prefix: string) {
  counter += 1;
  return (
    prefix +
    "-" +
    Date.now().toString(36) +
    counter.toString(36) +
    Math.random().toString(36).slice(2, 6)
  );
}

export function reportIncident<S extends HealthSchool>(
  school: S,
  records: AcademicSchool,
  actor: AssignmentActor,
  input: Pick<
    Incident,
    "student" | "date" | "time" | "kind" | "description" | "action"
  >,
  today: string,
  id = newId("incident"),
): S {
  requireStaffFor(records, actor, input.student);
  requireRule(
    validDate(input.date) && input.date <= today,
    "Choose today or an earlier date.",
  );
  requireRule(validTime(input.time), "Enter the time it happened.");
  requireRule(incidentKinds.includes(input.kind), "Choose what happened.");
  requireRule(
    input.description.trim().length >= 10,
    "Describe what happened in at least 10 characters.",
  );
  requireRule(
    input.action.trim().length >= 5,
    "Say what first aid or care was given.",
  );
  requireRule(
    input.description.trim().length <= 2000 &&
      input.action.trim().length <= 2000,
    "Keep the report under 2000 characters.",
  );
  return {
    ...school,
    incidents: [
      {
        student: input.student,
        date: input.date,
        time: input.time,
        kind: input.kind,
        id,
        description: input.description.trim(),
        action: input.action.trim(),
        reportedBy: carePersonName(records, actor),
        status: "Awaiting acknowledgement",
      },
      ...school.incidents,
    ],
  };
}

export function acknowledgeIncident<S extends HealthSchool>(
  school: S,
  records: AcademicSchool,
  actor: AssignmentActor,
  id: string,
  note: string,
  now: string,
): S {
  const row = school.incidents.find((item) => item.id === id);
  requireRule(row, "This report isn't available.");
  requireFamilyOf(records, actor, row.student);
  requireRule(
    row.status === "Awaiting acknowledgement",
    "You have already acknowledged this report.",
  );
  return {
    ...school,
    incidents: school.incidents.map((item) =>
      item.id === id
        ? {
            ...item,
            status: "Acknowledged",
            ackAt: now,
            ackBy: carePersonName(records, actor),
            parentNote: note.trim().slice(0, 300) || undefined,
          }
        : item,
    ),
  };
}

/** Adds a dated correction note; the original report stays as it was. */
export function correctIncident<S extends HealthSchool>(
  school: S,
  records: AcademicSchool,
  actor: AssignmentActor,
  id: string,
  note: string,
  now: string,
): S {
  const row = school.incidents.find((item) => item.id === id);
  requireRule(row, "This report isn't available.");
  requireStaffFor(records, actor, row.student);
  const text = note.trim();
  requireRule(
    text.length >= 5 && text.length <= 500,
    "Write a correction of 5 to 500 characters.",
  );
  return {
    ...school,
    incidents: school.incidents.map((item) =>
      item.id === id
        ? {
            ...item,
            corrections: [
              ...(item.corrections ?? []),
              { at: now, by: carePersonName(records, actor), note: text },
            ],
          }
        : item,
    ),
  };
}

/* ========================================================================
   What each profile sees
   ======================================================================== */

/** Whether the actor may see vaccinations (family and office only). */
export const seesVaccinations = (actor: AssignmentActor) =>
  actor.role === "parent" || actor.role === "school-admin";

/**
 * The health records the actor may see: profiles and incidents of their
 * children, without vaccinations for teachers.
 */
export function healthView(
  school: HealthSchool,
  records: AcademicSchool,
  actor: AssignmentActor,
): HealthSchool {
  const ids = new Set(careChildren(records, actor));
  const vaccines = seesVaccinations(actor);
  return {
    health: school.health
      .filter((item) => ids.has(item.student))
      .map((item) => (vaccines ? item : { ...item, vaccinations: [] })),
    incidents: school.incidents.filter((item) => ids.has(item.student)),
  };
}

/* ========================================================================
   Data export (the child's privacy export)
   ======================================================================== */

/**
 * The child's health section of a data export. Staff are named by role
 * only ("School staff"): their names are third parties' data.
 */
export function healthExport(school: HealthSchool, student: string) {
  const profile = school.health.find((item) => item.student === student);
  return {
    profile: profile
      ? {
          bloodGroup: profile.bloodGroup,
          conditions: profile.conditions,
          allergies: profile.allergies.map(
            ({ name, severity, reaction, action }) => ({
              name,
              severity,
              reaction,
              action,
            }),
          ),
          medicines: profile.medicines.map((item) => ({
            name: item.name,
            dose: item.dose,
            time: item.time,
            until: item.until,
            notes: item.notes,
            authorisedAt: item.authorisedAt ?? null,
          })),
          vaccinations: profile.vaccinations.map(({ name, due, given }) => ({
            name,
            due,
            given: given || null,
          })),
          doctor: profile.doctor,
          updatedAt: profile.updatedAt,
        }
      : null,
    incidents: school.incidents
      .filter((item) => item.student === student)
      .map((item) => ({
        date: item.date,
        time: item.time,
        kind: item.kind,
        description: item.description,
        careGiven: item.action,
        reportedBy: "School staff",
        status: item.status,
        acknowledgedAt: item.ackAt ?? null,
        parentNote: item.parentNote ?? null,
        corrections: (item.corrections ?? []).map(({ at, note }) => ({
          at,
          note,
        })),
      })),
  };
}
