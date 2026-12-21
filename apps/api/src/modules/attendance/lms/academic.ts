/**
 * What the LMS attendance, leave and assignment models (copied from the web app, see
 * scripts/sync-lms-models.js) import from the web's academic and
 * assignment models: the same types and helpers, ported verbatim.
 */
import {
  validDate as academicValidDate,
  type AcademicDoc,
  type AcademicTable,
  type Entry as AcademicEntry,
} from "../../academics/academic-rules";

export type DemoRole =
  | "super-admin"
  | "school-admin"
  | "teacher"
  | "student"
  | "parent";
/** A school's slug: the LMS models key records by it. */
export type SchoolId = string;
export type AttendanceStatus = "Present" | "Absent" | "Late";
export type Attendance = {
  section: string;
  date: string;
  marks: Record<string, AttendanceStatus>;
};
export type Assignment = {
  id: string;
  allocation: string;
  title: string;
  instructions: string;
  due: string;
  maximum: number;
  published: boolean;
};
export type Submission = {
  assignment: string;
  student: string;
  text: string;
  status: "Draft" | "Submitted" | "Graded" | "Revision required";
  marks?: number;
  feedback?: string;
  /** Handed in offline: when it was written, and when it arrived. */
  offline?: { written: string; received: string };
};
export type AcademicSchool = Omit<
  AcademicDoc,
  "attendance" | "assignments" | "submissions"
> & {
  attendance: Attendance[];
  assignments: Assignment[];
  submissions: Submission[];
};
export type AcademicState = {
  version: 1;
  schools: Record<SchoolId, AcademicSchool>;
};
export type Entry<K extends AcademicTable> = AcademicEntry<K>;
export type Actor = { role: DemoRole; school: SchoolId };
export type AssignmentActor = Actor & { person: string; child?: string };

/** An LMS rule failed: the message is shown to the person as it is. */
export class RuleError extends Error {}

export function requireRule(valid: unknown, message: string): asserts valid {
  if (!valid) throw new RuleError(message);
}

export const validDate = academicValidDate;

export function linkedStudents(school: AcademicSchool, guardian: string) {
  const ids = new Set(
    school.links
      .filter((link) => link.guardian === guardian)
      .map((link) => link.student),
  );
  return school.students.filter((student) => ids.has(student.id));
}

export function currentEnrollment(school: AcademicSchool, student: string) {
  const year = school.years.find((item) => item.status === "Active");
  return school.enrollments.find(
    (item) =>
      item.student === student &&
      item.status === "Enrolled" &&
      school.sections.some(
        (section) =>
          section.id === item.section &&
          section.year === year?.id &&
          section.status === "Active",
      ),
  );
}

export function activeAllocations(
  school: AcademicSchool,
  actor: AssignmentActor,
) {
  if (actor.role === "teacher") {
    if (
      !school.teachers.some(
        (item) => item.id === actor.person && item.status === "Active",
      )
    )
      return [];
    return school.allocations.filter(
      (item) =>
        item.teacher === actor.person &&
        school.sections.some(
          (section) =>
            section.id === item.section &&
            section.status === "Active" &&
            school.years.some(
              (year) => year.id === section.year && year.status === "Active",
            ),
        ),
    );
  }
  const student =
    actor.role === "student"
      ? actor.person
      : actor.role === "parent"
        ? linkedStudents(school, actor.person).find(
            (item) => item.id === actor.child,
          )?.id
        : undefined;
  const enrollment = student ? currentEnrollment(school, student) : undefined;
  return school.allocations.filter(
    (item) => item.section === enrollment?.section,
  );
}

/**
 * Today in the school's time zone (the web model uses the browser's).
 * The services pass the school's date explicitly; this default is only a
 * fallback.
 */
export function localCalendarDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
