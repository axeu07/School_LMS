import { BadRequestException } from "@nestjs/common";

/**
 * Phase 4C alumni rules (approved 2026-12-05): pure functions shared by the
 * lifecycle and alumni services and the tests.
 */

export const adultAge = 18;
export const studentReasons = ["Graduated", "Withdrawn"] as const;
export const staffReasons = ["Resigned", "Retired", "Exited"] as const;
export type Capacity = "student" | "staff";
export const employmentStatuses = [
  "",
  "Employed",
  "Self-employed",
  "Studying",
  "Seeking work",
  "Not working",
  "Retired",
] as const;
export const opportunityKinds = [
  "mentoring",
  "guest-lecture",
  "internship",
  "job",
  "school-support",
] as const;
export const postKinds = ["announcement", "event", "reunion"] as const;
export const eventResponses = ["Going", "Maybe", "Not going"] as const;
/** Contribution preferences, as stored (filter key -> column). */
export const offers = {
  mentoring: "offersMentoring",
  "guest-lectures": "offersGuestLectures",
  internships: "offersInternships",
  jobs: "offersJobs",
  "school-support": "offersSchoolSupport",
} as const;
export type OfferKey = keyof typeof offers;
/** A profile not updated for this long is "out of date" (reminders). */
export const staleDays = 365;
export const maxImportRows = 500;

export function rule(condition: unknown, message: string): asserts condition {
  if (!condition) throw new BadRequestException(message);
}

export const isDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value + "T00:00:00Z")) &&
  new Date(value + "T00:00:00Z").toISOString().startsWith(value);
export const asDate = (value: string) => new Date(value + "T00:00:00Z");
export const day = (value: Date) => value.toISOString().slice(0, 10);

/** Full years between a date of birth and a day (both YYYY-MM-DD). */
export function ageOn(birth: string, today: string) {
  const [by, bm, bd] = birth.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

export const isAdult = (birth: string | null | undefined, today: string) =>
  !!birth && ageOn(birth, today) >= adultAge;

/** Plausible date of birth: a real date, 3 to 110 years ago. */
export function birthProblem(birth: string, today: string) {
  if (!isDate(birth)) return "Enter the date of birth as YYYY-MM-DD.";
  const age = ageOn(birth, today);
  return age < 3 || age > 110 ? "Check the date of birth." : "";
}

export const trimmed = (value: unknown, max: number) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

export const emailOk = (value: string) =>
  value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/** http(s) links only, so a profile can't carry a script link. */
export function linkProblem(value: string) {
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? ""
      : "Links must start with https://";
  } catch {
    return "Enter a full link, starting with https://";
  }
}

type Entry = Record<string, string>;

/** A list of small records: keeps the named fields, trimmed, drops empty rows. */
export function cleanList(
  value: unknown,
  fields: Record<string, number>,
  max: number,
): Entry[] {
  if (!Array.isArray(value)) return [];
  rule(value.length <= max, "Add at most " + max + " entries.");
  return value
    .map((item: unknown) => {
      const raw = (item ?? {}) as Record<string, unknown>;
      return Object.fromEntries(
        Object.entries(fields).map(([key, size]) => [
          key,
          trimmed(raw[key], size),
        ]),
      );
    })
    .filter((item) => Object.values(item).some(Boolean));
}

export const educationFields = {
  institution: 160,
  qualification: 120,
  field: 120,
  year: 4,
};
export const careerFields = {
  company: 120,
  designation: 120,
  from: 7,
  to: 7,
};
export const achievementFields = { title: 160, year: 4, detail: 500 };

/** What counts towards a complete profile (shown as a percentage). */
export function completeness(profile: {
  photo: boolean;
  bio: string;
  city: string;
  country: string;
  employmentStatus: string;
  education: unknown;
  company: string;
  linkedin: string;
  portfolio: string;
  website: string;
  contactVerified: boolean;
  achievements: unknown;
}) {
  const checks: [string, boolean][] = [
    ["Photo", profile.photo],
    ["About you", profile.bio.length >= 20],
    ["Current city and country", !!profile.city && !!profile.country],
    ["Employment status", !!profile.employmentStatus],
    [
      "Education",
      Array.isArray(profile.education) && profile.education.length > 0,
    ],
    [
      "Current work or study",
      !!profile.company || profile.employmentStatus === "Studying",
    ],
    [
      "A professional link",
      !!(profile.linkedin || profile.portfolio || profile.website),
    ],
    ["Verified contact", profile.contactVerified],
    [
      "Achievements",
      Array.isArray(profile.achievements) && profile.achievements.length > 0,
    ],
  ];
  const done = checks.filter(([, ok]) => ok).length;
  return {
    percent: Math.round((done / checks.length) * 100),
    missing: checks.filter(([, ok]) => !ok).map(([label]) => label),
  };
}

// ---------- CSV ----------

/** RFC 4180 parsing: quoted fields, doubled quotes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field === "") quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  rule(!quoted, "The file has an unclosed quote.");
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
}

/**
 * One CSV cell. Cells a spreadsheet would run as a formula (=, +, -, @,
 * tab, CR) are prefixed with an apostrophe (CSV injection).
 */
export function csvCell(value: unknown) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

export const csvLine = (cells: unknown[]) => cells.map(csvCell).join(",");

export const importColumns = [
  "type",
  "name",
  "email",
  "phone",
  "student_number",
  "batch",
  "reason",
  "last_position",
  "date_of_birth",
] as const;

export type ImportRow = {
  line: number;
  type: Capacity;
  name: string;
  email: string;
  phone: string;
  studentNumber: string;
  batch: string;
  reason: string;
  lastPosition: string;
  dateOfBirth: string;
  problems: string[];
  warnings: string[];
};

/** Reads and checks the rows of an alumni import (no database lookups). */
export function readImport(text: string, today: string): ImportRow[] {
  rule(text.length <= 1_000_000, "The file is too large (1 MB at most).");
  const rows = parseCsv(text);
  rule(rows.length >= 2, "The file needs a header row and at least one row.");
  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const missing = ["type", "name", "batch"].filter(
    (key) => !header.includes(key),
  );
  rule(!missing.length, "Missing columns: " + missing.join(", ") + ".");
  rule(
    rows.length - 1 <= maxImportRows,
    "Import at most " + maxImportRows + " rows at a time.",
  );
  const at = (cells: string[], key: string) => {
    const index = header.indexOf(key);
    return index < 0 ? "" : (cells[index] ?? "").trim();
  };
  const year = Number(today.slice(0, 4));
  return rows.slice(1).map((cells, index) => {
    const type = at(cells, "type").toLowerCase();
    const capacity: Capacity = type === "staff" ? "staff" : "student";
    const reason =
      at(cells, "reason") || (capacity === "student" ? "Graduated" : "Exited");
    const phone = at(cells, "phone").replace(/[\s-]/g, "");
    const row: ImportRow = {
      line: index + 2,
      type: capacity,
      name: at(cells, "name"),
      email: at(cells, "email").toLowerCase(),
      phone,
      studentNumber: at(cells, "student_number"),
      batch: at(cells, "batch"),
      reason,
      lastPosition: at(cells, "last_position"),
      dateOfBirth: at(cells, "date_of_birth"),
      problems: [],
      warnings: [],
    };
    const problem = (text: string) => row.problems.push(text);
    if (type !== "student" && type !== "staff")
      problem('Type must be "student" or "staff".');
    if (row.name.length < 2 || row.name.length > 160)
      problem("Enter a name of 2 to 160 characters.");
    if (row.email && !emailOk(row.email)) problem("Check the email address.");
    if (row.phone && !/^\+?\d{10,15}$/.test(row.phone))
      problem("Check the mobile number.");
    if (!/^\d{4}$/.test(row.batch) || +row.batch < 1900 || +row.batch > year)
      problem("Batch must be a year, up to " + year + ".");
    const reasons: readonly string[] =
      capacity === "student" ? studentReasons : staffReasons;
    if (!reasons.includes(row.reason))
      problem("Reason must be one of: " + reasons.join(", ") + ".");
    if (row.lastPosition.length > 200) problem("Last position is too long.");
    if (row.studentNumber.length > 40) problem("Student number is too long.");
    if (row.dateOfBirth) {
      const issue = birthProblem(row.dateOfBirth, today);
      if (issue) problem(issue);
    }
    if (capacity === "staff" && row.studentNumber)
      problem("Staff rows don't take a student number.");
    if (!row.email && !row.studentNumber)
      row.warnings.push(
        "No email or student number: they can't be invited to sign in.",
      );
    if (
      capacity === "student" &&
      !(row.dateOfBirth && isAdult(row.dateOfBirth, today))
    )
      row.warnings.push(
        "Guardian-managed until the school verifies they are 18 or over.",
      );
    return row;
  });
}
