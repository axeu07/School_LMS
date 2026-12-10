import { BadRequestException } from "@nestjs/common";
import { normalizePhone } from "../auth/phone";

/**
 * The LMS's academic record rules, ported from saveAcademicRecord() and
 * removeAcademicRecord() in apps/web/src/services/academic-model.ts. They
 * run on the same records shape the web app uses, so the API accepts and
 * rejects exactly what the workspace does. Keep both in step.
 */
export type AcademicTables = {
  years: { name: string; start: string; end: string; status: string };
  sections: {
    grade: string;
    name: string;
    year: string;
    capacity: string;
    coordinator: string;
    status: string;
  };
  subjects: { name: string; code: string };
  teachers: {
    name: string;
    email: string;
    availability: string;
    status: string;
  };
  allocations: { teacher: string; subject: string; section: string };
  students: { name: string; code: string };
  enrollments: { student: string; section: string; status: string };
  /** phone: the mobile number a parent signs in with (optional). */
  guardians: { name: string; email: string; phone: string };
  links: {
    guardian: string;
    student: string;
    relationship: string;
    primary: string;
  };
  sessions: {
    allocation: string;
    day: string;
    start: string;
    end: string;
    room: string;
  };
  announcements: {
    name: string;
    message: string;
    audience: string;
    section: string;
    status: string;
  };
};
export type AcademicTable = keyof AcademicTables;
export type Entry<K extends AcademicTable> = AcademicTables[K] & { id: string };
export type AcademicDoc = { [K in AcademicTable]: Entry<K>[] } & {
  // Moved to the server in later subphases; empty until then.
  assignments: unknown[];
  submissions: unknown[];
  attendance: unknown[];
};

export const academicTables = [
  "years",
  "sections",
  "subjects",
  "teachers",
  "allocations",
  "students",
  "enrollments",
  "guardians",
  "links",
  "sessions",
  "announcements",
] as const satisfies readonly AcademicTable[];

/** Fields each table accepts; anything else is dropped. */
export const tableFields: {
  [K in AcademicTable]: (keyof AcademicTables[K])[];
} = {
  years: ["name", "start", "end", "status"],
  sections: ["grade", "name", "year", "capacity", "coordinator", "status"],
  subjects: ["name", "code"],
  teachers: ["name", "email", "availability", "status"],
  allocations: ["teacher", "subject", "section"],
  students: ["name", "code"],
  enrollments: ["student", "section", "status"],
  guardians: ["name", "email", "phone"],
  links: ["guardian", "student", "relationship", "primary"],
  sessions: ["allocation", "day", "start", "end", "room"],
  announcements: ["name", "message", "audience", "section", "status"],
};

export const removableTables = ["links", "sessions", "announcements"] as const;

export function rule(valid: unknown, message: string): asserts valid {
  if (!valid) throw new BadRequestException(message);
}

export function validDate(value: string) {
  const date = new Date(value);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(+date) &&
    date.toISOString().slice(0, 10) === value
  );
}

/** Trims every field and keeps only the table's own fields. */
export function cleanRecord<K extends AcademicTable>(
  table: K,
  input: Record<string, unknown>,
): Entry<K> {
  const value: Record<string, string> = { id: String(input.id ?? "").trim() };
  for (const field of tableFields[table] as string[]) {
    const raw = input[field];
    rule(
      raw === undefined || raw === null || typeof raw !== "object",
      "Complete all required fields.",
    );
    value[field] = String(raw ?? "").trim();
    rule(value[field].length <= 2000, "That value is too long.");
  }
  rule(value.id && value.id.length <= 80, "Select a valid record.");
  return value as unknown as Entry<K>;
}

/** Applies one save to the records, enforcing the LMS rules. */
export function saveRecord<K extends AcademicTable>(
  school: AcademicDoc,
  table: K,
  value: Entry<K>,
): AcademicDoc {
  const fields = value as unknown as Record<string, string>;
  const get = <T extends AcademicTable>(key: T, id: string) => {
    const match = (school[key] as unknown as Entry<T>[]).find(
      (item) => item.id === id,
    );
    rule(match, "Select a record from this school.");
    return match;
  };
  const unique = (key: AcademicTable, names: string[]) =>
    !school[key].some(
      (item) =>
        item.id !== value.id &&
        names.every(
          (name) =>
            (item as Record<string, string>)[name]?.toLowerCase() ===
            fields[name]?.toLowerCase(),
        ),
    );
  const needed = (...keys: string[]) =>
    rule(
      keys.every((key) => fields[key]),
      "Complete all required fields.",
    );
  const allowed = (key: string, choices: string[]) =>
    rule(choices.includes(fields[key]), "Select a valid " + key + ".");
  let next = { ...school };
  switch (table) {
    case "years": {
      needed("name");
      allowed("status", ["Draft", "Active", "Archived"]);
      rule(
        validDate(fields.start) &&
          validDate(fields.end) &&
          fields.start < fields.end,
        "Enter valid dates with the start before the end.",
      );
      rule(unique("years", ["name"]), "That academic year already exists.");
      if (fields.status === "Active") {
        rule(
          school.years.find((year) => year.id === value.id)?.status !==
            "Archived",
          "Restore the archived year to Draft before activating it.",
        );
        next = {
          ...next,
          years: school.years.map((year) =>
            year.status === "Active" ? { ...year, status: "Draft" } : year,
          ),
        };
      }
      break;
    }
    case "sections": {
      needed("grade", "name");
      allowed("status", ["Active", "Archived"]);
      const year = get("years", fields.year);
      if (fields.coordinator) get("teachers", fields.coordinator);
      const roster = school.enrollments.filter(
        (item) => item.section === value.id,
      );
      rule(
        Number.isInteger(+fields.capacity) &&
          +fields.capacity > 0 &&
          +fields.capacity >=
            roster.filter((item) => item.status === "Enrolled").length,
        "Capacity must be a positive whole number and cover current enrollments.",
      );
      rule(
        !roster.length ||
          school.sections.find((item) => item.id === value.id)?.year ===
            fields.year,
        "A section with enrollment history must stay in its academic year.",
      );
      rule(
        fields.status === "Archived" || year.status !== "Archived",
        "Choose an open academic year.",
      );
      rule(
        unique("sections", ["grade", "name", "year"]),
        "This section already exists in the academic year.",
      );
      break;
    }
    case "subjects":
    case "students":
      needed("name", "code");
      rule(unique(table, ["code"]), "This code is already in use.");
      break;
    case "teachers":
    case "guardians":
      needed("name", "email");
      rule(
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email),
        "Enter a valid email address.",
      );
      rule(unique(table, ["email"]), "This email is already in use.");
      if (table === "teachers") allowed("status", ["Active", "Inactive"]);
      if (table === "guardians" && fields.phone) {
        const phone = normalizePhone(fields.phone);
        rule(phone, "Enter a valid mobile number, e.g. 98200 11001.");
        fields.phone = phone;
        rule(unique(table, ["phone"]), "This mobile number is already in use.");
      }
      break;
    case "allocations":
      get("subjects", fields.subject);
      rule(
        get("teachers", fields.teacher).status === "Active",
        "Choose an active teacher.",
      );
      rule(
        get("sections", fields.section).status === "Active",
        "Choose an active section.",
      );
      rule(
        unique("allocations", ["teacher", "subject", "section"]),
        "This teacher allocation already exists.",
      );
      rule(
        !(
          school.sessions.some((session) => session.allocation === value.id) ||
          (school.assignments as { allocation?: string }[]).some(
            (item) => item.allocation === value.id,
          )
        ) ||
          school.allocations.some(
            (item) =>
              item.id === value.id &&
              item.teacher === fields.teacher &&
              item.section === fields.section,
          ),
        "An allocation with sessions or assignments must keep its teacher and section.",
      );
      break;
    case "enrollments": {
      get("students", fields.student);
      allowed("status", ["Enrolled", "Withdrawn", "Graduated"]);
      const section = get("sections", fields.section);
      rule(
        fields.status !== "Enrolled" ||
          (section.status === "Active" &&
            get("years", section.year).status !== "Archived"),
        "Choose an open section and year.",
      );
      rule(
        !school.enrollments.some(
          (item) =>
            item.id !== value.id &&
            item.student === fields.student &&
            school.sections.find((group) => group.id === item.section)?.year ===
              section.year,
        ),
        "This student already has an enrollment in that academic year.",
      );
      rule(
        fields.status !== "Enrolled" ||
          school.enrollments.filter(
            (item) =>
              item.id !== value.id &&
              item.section === section.id &&
              item.status === "Enrolled",
          ).length < +section.capacity,
        "This section is at capacity.",
      );
      break;
    }
    case "links":
      get("guardians", fields.guardian);
      get("students", fields.student);
      needed("relationship");
      allowed("primary", ["Yes", "No"]);
      rule(
        unique("links", ["guardian", "student"]),
        "This guardian is already linked to the student.",
      );
      if (fields.primary === "Yes")
        next.links = school.links.map((item) =>
          item.student === fields.student ? { ...item, primary: "No" } : item,
        );
      break;
    case "sessions": {
      needed("room");
      allowed("day", [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
      ]);
      const allocation = get("allocations", fields.allocation);
      const section = get("sections", allocation.section);
      rule(
        section.status === "Active" &&
          get("years", section.year).status !== "Archived" &&
          get("teachers", allocation.teacher).status === "Active",
        "Choose an open section and active teacher.",
      );
      const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
      rule(
        time.test(fields.start) &&
          time.test(fields.end) &&
          fields.start < fields.end,
        "Enter a start time before the end time.",
      );
      const conflict = school.sessions.some((session) => {
        if (
          session.id === value.id ||
          session.day !== fields.day ||
          session.start >= fields.end ||
          session.end <= fields.start
        )
          return false;
        const other = get("allocations", session.allocation);
        return (
          get("sections", other.section).year === section.year &&
          (other.teacher === allocation.teacher ||
            other.section === allocation.section)
        );
      });
      rule(
        !conflict,
        "The teacher or section already has an overlapping session.",
      );
      break;
    }
    case "announcements":
      needed("name", "message");
      allowed("audience", ["All", "teacher", "student", "parent"]);
      allowed("status", ["Draft", "Published"]);
      if (fields.section) get("sections", fields.section);
      break;
  }
  const rows = next[table] as unknown as Entry<K>[];
  return {
    ...next,
    [table]: rows.some((item) => item.id === value.id)
      ? rows.map((item) => (item.id === value.id ? value : item))
      : [...rows, value],
  };
}

export function removeRecord(
  school: AcademicDoc,
  table: (typeof removableTables)[number],
  id: string,
): AcademicDoc {
  rule(
    school[table].some((item) => item.id === id),
    "This record is unavailable in this school.",
  );
  return {
    ...school,
    [table]: (school[table] as { id: string }[]).filter(
      (item) => item.id !== id,
    ),
  };
}

/**
 * Carries out a deletion request (anonymizeStudent() in privacy-model.ts):
 * removes the student's identity and guardian links and withdraws their
 * enrollments. Anonymised academic history is kept, as schools are usually
 * required to retain it.
 */
export function anonymizeStudent(
  school: AcademicDoc,
  studentId: string,
): AcademicDoc {
  rule(
    school.students.some((item) => item.id === studentId),
    "This student is unavailable.",
  );
  return {
    ...school,
    students: school.students.map((item) =>
      item.id === studentId
        ? {
            ...item,
            name: "Erased student",
            code:
              "ERASED-" +
              studentId
                .replace(/[^A-Za-z0-9]/g, "")
                .slice(-6)
                .toUpperCase(),
          }
        : item,
    ),
    links: school.links.filter((item) => item.student !== studentId),
    enrollments: school.enrollments.map((item) =>
      item.student === studentId ? { ...item, status: "Withdrawn" } : item,
    ),
  };
}
