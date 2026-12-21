"use client";

import {
  Fragment,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useOfflineNotice } from "./offline-status";
import { Card } from "@/components/ui/card";
import { attendancePercentage } from "@/services/attendance-model";
import {
  removeAcademicRecord,
  saveAcademicRecord,
  visibleAnnouncements,
  type AcademicSchool,
  type AcademicTable,
  type Actor,
  type Entry,
} from "@/services/academic-model";
import { updateAcademicState } from "@/services/academic-store";
import { Plus } from "lucide-react";
import { usePeopleAccounts } from "./people-accounts";
import { Icon as AxIcon, type IconName } from "@/components/icons/icon";
import { useNow } from "@/services/learning-store";
import {
  ClassTag,
  CoverageGrid,
  Person,
  RecordDetails,
  SubjectTag,
  Tiles,
  TimetableGrid,
  findClashes,
  insightsFor,
  recordName,
  recordSummary,
  shortClass,
  toMinutes,
  weekDays,
} from "./academic-views";

type Field = [
  key: string,
  label: string,
  source?: AcademicTable | string[],
  optional?: boolean,
];
const days = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const statuses = (...values: string[]) => values;
const config: Record<
  AcademicTable,
  { title: string; fields: Field[]; removable?: boolean }
> = {
  years: {
    title: "Academic years",
    fields: [
      ["name", "Year identifier"],
      ["start", "Start date"],
      ["end", "End date"],
      ["status", "Status", statuses("Draft", "Active", "Archived")],
    ],
  },
  sections: {
    title: "Classes and sections",
    fields: [
      ["grade", "Class / grade"],
      ["name", "Section"],
      ["year", "Academic year", "years"],
      ["capacity", "Capacity"],
      ["coordinator", "Coordinator", "teachers", true],
      ["status", "Status", statuses("Active", "Archived")],
    ],
  },
  subjects: {
    title: "Subjects",
    fields: [
      ["name", "Subject"],
      ["code", "Code"],
    ],
  },
  teachers: {
    title: "Teachers",
    fields: [
      ["name", "Name"],
      ["email", "Email"],
      ["availability", "Availability"],
      ["status", "Status", statuses("Active", "Inactive")],
    ],
  },
  allocations: {
    title: "Teaching allocations",
    fields: [
      ["teacher", "Teacher", "teachers"],
      ["subject", "Subject", "subjects"],
      ["section", "Section", "sections"],
    ],
  },
  students: {
    title: "Students",
    fields: [
      ["name", "Name"],
      ["code", "Student number"],
    ],
  },
  enrollments: {
    title: "Enrollments",
    fields: [
      ["student", "Student", "students"],
      ["section", "Section", "sections"],
      ["status", "Status", statuses("Enrolled", "Withdrawn", "Graduated")],
    ],
  },
  guardians: {
    title: "Parents and guardians",
    fields: [
      ["name", "Name"],
      ["email", "Email"],
    ],
  },
  links: {
    title: "Guardian relationships",
    fields: [
      ["guardian", "Guardian", "guardians"],
      ["student", "Student", "students"],
      [
        "relationship",
        "Relationship",
        statuses("Parent", "Guardian", "Grandparent", "Other"),
      ],
      ["primary", "Primary contact", statuses("No", "Yes")],
    ],
    removable: true,
  },
  sessions: {
    title: "Timetable",
    fields: [
      ["allocation", "Teaching allocation", "allocations"],
      ["day", "Day", days],
      ["start", "Start time"],
      ["end", "End time"],
      ["room", "Room or online session"],
    ],
    removable: true,
  },
  announcements: {
    title: "Announcements",
    fields: [
      ["name", "Title"],
      ["message", "Message"],
      ["audience", "Audience", statuses("All", "teacher", "student", "parent")],
      ["section", "Section", "sections", true],
      ["status", "Status", statuses("Draft", "Published")],
    ],
    removable: true,
  },
};

/** What one record is called, for buttons and dialog titles. */
const noun: Record<AcademicTable, string> = {
  years: "academic year",
  sections: "class",
  subjects: "subject",
  teachers: "teacher",
  allocations: "allocation",
  students: "student",
  enrollments: "enrolment",
  guardians: "parent or guardian",
  links: "relationship",
  sessions: "period",
  announcements: "announcement",
};
/** Form header icon and one-line purpose. */
const formMeta: Record<AcademicTable, [IconName, string]> = {
  years: ["calendar", "A school year with its start and end dates."],
  sections: ["class", "A class and section for one academic year."],
  subjects: ["book", "A subject taught at the school."],
  teachers: ["teacher", "A teacher who can be given classes."],
  allocations: ["teacher", "Who teaches which subject to which class."],
  students: ["students", "A student's name and number."],
  enrollments: ["class", "Put a student in a class."],
  guardians: ["user", "A parent or guardian's contact details."],
  links: ["link", "Connect a parent or guardian to a student."],
  sessions: ["clock", "One weekly period for a teaching allocation."],
  announcements: ["megaphone", "A notice for the school or one class."],
};
/** Tab names when a page holds two tables, so a tab never repeats the page title. */
const tabName: Partial<Record<AcademicTable, string>> = {
  students: "Directory",
  enrollments: "Enrolments",
  guardians: "Directory",
  links: "Relationships",
};
const people: AcademicTable[] = ["students", "teachers", "guardians"];
const initialsOf = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
const title = (text: string) => text[0].toUpperCase() + text.slice(1);

function label(
  school: AcademicSchool,
  table: AcademicTable,
  id: string,
): string {
  const row = school[table].find((item) => item.id === id);
  if (!row) return "—";
  if ("grade" in row)
    return (
      row.grade +
      " · " +
      row.name +
      " (" +
      label(school, "years", row.year) +
      ")"
    );
  if ("teacher" in row)
    return [
      label(school, "subjects", row.subject),
      label(school, "teachers", row.teacher),
      label(school, "sections", row.section),
    ].join(" · ");
  return "name" in row ? row.name : id;
}

function fieldType(key: string, table: AcademicTable) {
  if (key === "start" || key === "end")
    return table === "sessions" ? "time" : "date";
  if (key === "capacity") return "number";
  if (key === "phone") return "tel";
  return key === "email" ? "email" : "text";
}

export const academicConfig = config;

const sameEmail = (a?: string, b?: string) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** CRUD workspace for one or more academic tables (shown as tabs). */
/** Status word → chip colour: live is green, stopped is grey. */
function statusTone(status: string) {
  if (["Active", "Enrolled", "Published"].includes(status)) return "ok";
  if (status === "Draft") return "warn";
  if (status === "Withdrawn") return "bad";
  return "idle";
}

export function AcademicWorkspace({
  actor,
  school,
  tables,
  linkPeople = false,
}: {
  actor: Actor;
  school: AcademicSchool;
  tables: AcademicTable[];
  /**
   * A server-backed school: a new teacher or guardian whose email belongs
   * to someone already here is linked to that person (one account, one
   * sign-in), never created twice.
   */
  linkPeople?: boolean;
}) {
  const [table, setTable] = useState<AcademicTable>(tables[0]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [year, setYear] = useState("");
  const [grade, setGrade] = useState("");
  const [sectionName, setSectionName] = useState("");
  const [fieldFilters, setFieldFilters] = useState<Record<string, string>>({});
  const [formVersion, setFormVersion] = useState(0);
  const [editing, setEditing] = useState<Record<string, string>>();
  const [detail, setDetail] = useState<string>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useOfflineNotice(setNotice);
  const [confirmation, setConfirmation] = useState<string>();
  const [typedEmail, setTypedEmail] = useState("");
  const formDialog = useRef<HTMLDialogElement>(null);
  const recordDialog = useRef<HTMLDialogElement>(null);
  const [recordTab, setRecordTab] = useState("overview");
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>();
  const [view, setView] = useState<"grid" | "list">("grid");
  const [step, setStep] = useState(0);
  const now = useNow(60_000);
  const confirmDialog = useRef<HTMLDialogElement>(null);
  // Client schools: parents sign in with their mobile number.
  const definition =
    linkPeople && table === "guardians"
      ? {
          ...config.guardians,
          fields: [
            ...config.guardians.fields,
            ["phone", "Mobile number", undefined, true] as Field,
          ],
        }
      : config[table];
  const accounts = usePeopleAccounts(
    linkPeople,
    table === "teachers"
      ? "teacher"
      : table === "students"
        ? "student"
        : table === "guardians"
          ? "parent"
          : undefined,
    school,
  );
  const choices = definition.fields.find(([key]) => key === "status")?.[2];
  const display = (row: Record<string, string>, [key, , source]: Field) =>
    typeof source === "string" ? label(school, source, row[key]) : row[key];
  /* Class / section scoping: every table except years can be narrowed to
     the class sections a record belongs to. */
  const scoped = table !== "years";
  const enrolledSections = (student: string) =>
    school.enrollments
      .filter((item) => item.student === student && item.status === "Enrolled")
      .map((item) => item.section);
  /** Section ids a row relates to; undefined means "applies to every section". */
  const sectionIdsOf = (row: Record<string, string>): string[] | undefined => {
    switch (table) {
      case "sections":
        return [row.id];
      case "allocations":
      case "enrollments":
        return [row.section];
      case "announcements":
        return row.section ? [row.section] : undefined;
      case "sessions":
        return school.allocations
          .filter((item) => item.id === row.allocation)
          .map((item) => item.section);
      case "students":
        return enrolledSections(row.id);
      case "links":
        return enrolledSections(row.student);
      case "guardians":
        return school.links
          .filter((item) => item.guardian === row.id)
          .flatMap((item) => enrolledSections(item.student));
      case "teachers":
        return [
          ...school.allocations
            .filter((item) => item.teacher === row.id)
            .map((item) => item.section),
          ...school.sections
            .filter((item) => item.coordinator === row.id)
            .map((item) => item.id),
        ];
      case "subjects":
        return school.allocations
          .filter((item) => item.subject === row.id)
          .map((item) => item.section);
      default:
        return undefined;
    }
  };
  const sectionMatches = (item: AcademicSchool["sections"][number]) =>
    (!year || item.year === year) &&
    (!grade || item.grade === grade) &&
    (!sectionName || item.name === sectionName);
  const inScope = (row: Record<string, string>) => {
    if (!scoped || (!year && !grade && !sectionName)) return true;
    const ids = sectionIdsOf(row);
    return (
      ids === undefined ||
      school.sections.some(
        (item) => ids.includes(item.id) && sectionMatches(item),
      )
    );
  };
  const unique = (values: string[]) =>
    [...new Set(values)].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }),
    );
  const gradeOptions = unique(
    school.sections
      .filter((item) => !year || item.year === year)
      .map((item) => item.grade),
  );
  const sectionOptions = unique(
    school.sections
      .filter(
        (item) =>
          (!year || item.year === year) && (!grade || item.grade === grade),
      )
      .map((item) => item.name),
  );
  /* Dropdown filters for the table's own list / reference columns. */
  const filterFields = definition.fields.filter(
    ([key, , source]) =>
      key !== "status" &&
      (Array.isArray(source) ||
        source === "teachers" ||
        source === "subjects" ||
        source === "students" ||
        source === "guardians"),
  );
  const filtersActive =
    !!query ||
    !!status ||
    (scoped && (!!year || !!grade || !!sectionName)) ||
    Object.values(fieldFilters).some(Boolean);
  function clearFilters() {
    setQuery("");
    setStatus("");
    setYear("");
    setGrade("");
    setSectionName("");
    setFieldFilters({});
  }
  /* Extra read-only columns that make each list worth scanning. */
  const attendanceOf = (student: string) =>
    attendancePercentage(
      school.attendance.flatMap((session) =>
        session.marks[student]
          ? [{ ...session, marks: { [student]: session.marks[student] } }]
          : [],
      ),
    );
  const currentSection = (student: string) =>
    school.enrollments.find(
      (item) => item.student === student && item.status === "Enrolled",
    )?.section;
  const periodsFor = (match: (allocation: Entry<"allocations">) => boolean) =>
    school.sessions.filter((session) => {
      const allocation = school.allocations.find(
        (item) => item.id === session.allocation,
      );
      return allocation ? match(allocation) : false;
    }).length;
  const enrolledIn = (section: string) =>
    school.enrollments.filter(
      (item) => item.section === section && item.status === "Enrolled",
    ).length;
  type Extra = {
    key: string;
    title: string;
    value: (row: Record<string, string>) => string | number;
    render: (row: Record<string, string>) => ReactNode;
  };
  const meter = (value: number, max: number, text: string, tone = "") => (
    <span className="ax-cellmeter" data-tone={tone || undefined}>
      <span className="ax-meter" aria-hidden="true">
        <i style={{ width: Math.min(100, (value / (max || 1)) * 100) + "%" }} />
      </span>
      <b className="ax-num">{text}</b>
    </span>
  );
  const extras: Partial<Record<AcademicTable, Extra[]>> = {
    students: [
      {
        key: "x-class",
        title: "Class",
        value: (row) => shortClass(school, currentSection(row.id)),
        render: (row) =>
          currentSection(row.id) ? (
            <ClassTag school={school} section={currentSection(row.id)} />
          ) : (
            <span className="ax-chip ax-warn">Not enrolled</span>
          ),
      },
      {
        key: "x-attendance",
        title: "Attendance",
        value: (row) => attendanceOf(row.id) ?? -1,
        render: (row) => {
          const value = attendanceOf(row.id);
          return value === undefined ? (
            <span className="ax-muted">No record</span>
          ) : (
            meter(
              value,
              100,
              value + "%",
              value < 75 ? "bad" : value < 85 ? "warn" : "ok",
            )
          );
        },
      },
      {
        key: "x-guardian",
        title: "Primary contact",
        value: (row) => {
          const link =
            school.links.find(
              (item) => item.student === row.id && item.primary === "Yes",
            ) ?? school.links.find((item) => item.student === row.id);
          return link ? label(school, "guardians", link.guardian) : "";
        },
        render: (row) => {
          const link =
            school.links.find(
              (item) => item.student === row.id && item.primary === "Yes",
            ) ?? school.links.find((item) => item.student === row.id);
          return link ? (
            <Person
              name={label(school, "guardians", link.guardian)}
              small={link.relationship}
            />
          ) : (
            <span className="ax-chip ax-warn">None linked</span>
          );
        },
      },
      {
        key: "x-graded",
        title: "Graded work",
        value: (row) =>
          school.submissions.filter(
            (item) => item.student === row.id && item.status === "Graded",
          ).length,
        render: (row) => (
          <b className="ax-num">
            {
              school.submissions.filter(
                (item) => item.student === row.id && item.status === "Graded",
              ).length
            }
          </b>
        ),
      },
    ],
    teachers: [
      {
        key: "x-classes",
        title: "Classes",
        value: (row) =>
          new Set(
            school.allocations
              .filter((item) => item.teacher === row.id)
              .map((item) => item.section),
          ).size,
        render: (row) => {
          const list = [
            ...new Set(
              school.allocations
                .filter((item) => item.teacher === row.id)
                .map((item) => item.section),
            ),
          ];
          return list.length ? (
            <span className="ax-tags">
              {list.map((id) => (
                <span className="ax-tag" key={id}>
                  {shortClass(school, id)}
                </span>
              ))}
            </span>
          ) : (
            <span className="ax-chip ax-warn">Not allocated</span>
          );
        },
      },
      {
        key: "x-load",
        title: "Periods a week",
        value: (row) => periodsFor((item) => item.teacher === row.id),
        render: (row) =>
          meter(
            periodsFor((item) => item.teacher === row.id),
            Math.max(
              1,
              ...school.teachers.map((t) =>
                periodsFor((item) => item.teacher === t.id),
              ),
            ),
            String(periodsFor((item) => item.teacher === row.id)),
          ),
      },
    ],
    allocations: [
      {
        key: "x-periods",
        title: "Periods a week",
        value: (row) => periodsFor((item) => item.id === row.id),
        render: (row) => {
          const count = periodsFor((item) => item.id === row.id);
          return count ? (
            <b className="ax-num">{count}</b>
          ) : (
            <span className="ax-chip ax-warn">Not timetabled</span>
          );
        },
      },
    ],
    subjects: [
      {
        key: "x-classes",
        title: "Classes",
        value: (row) =>
          new Set(
            school.allocations
              .filter((item) => item.subject === row.id)
              .map((item) => item.section),
          ).size,
        render: (row) => {
          const list = [
            ...new Set(
              school.allocations
                .filter((item) => item.subject === row.id)
                .map((item) => item.section),
            ),
          ];
          return list.length ? (
            <span className="ax-tags">
              {list.map((id) => (
                <span className="ax-tag" key={id}>
                  {shortClass(school, id)}
                </span>
              ))}
            </span>
          ) : (
            <span className="ax-chip ax-warn">Not allocated</span>
          );
        },
      },
      {
        key: "x-teachers",
        title: "Teachers",
        value: (row) =>
          new Set(
            school.allocations
              .filter((item) => item.subject === row.id)
              .map((item) => item.teacher),
          ).size,
        render: (row) => (
          <b className="ax-num">
            {
              new Set(
                school.allocations
                  .filter((item) => item.subject === row.id)
                  .map((item) => item.teacher),
              ).size
            }
          </b>
        ),
      },
      {
        key: "x-periods",
        title: "Periods a week",
        value: (row) => periodsFor((item) => item.subject === row.id),
        render: (row) => (
          <b className="ax-num">
            {periodsFor((item) => item.subject === row.id)}
          </b>
        ),
      },
    ],
    sections: [
      {
        key: "x-enrolled",
        title: "Enrolled",
        value: (row) => enrolledIn(row.id),
        render: (row) =>
          meter(
            enrolledIn(row.id),
            Number(row.capacity || 0),
            enrolledIn(row.id) + " / " + (row.capacity || "—"),
            Number(row.capacity) && enrolledIn(row.id) >= Number(row.capacity)
              ? "warn"
              : "",
          ),
      },
    ],
    guardians: [
      {
        key: "x-children",
        title: "Children",
        value: (row) =>
          school.links.filter((item) => item.guardian === row.id).length,
        render: (row) => {
          const list = school.links.filter((item) => item.guardian === row.id);
          return list.length ? (
            <span className="ax-tags">
              {list.map((item) => (
                <span className="ax-tag" key={item.id}>
                  {label(school, "students", item.student)}
                </span>
              ))}
            </span>
          ) : (
            <span className="ax-chip ax-warn">None linked</span>
          );
        },
      },
    ],
    sessions: [
      {
        key: "x-length",
        title: "Length",
        value: (row) => toMinutes(row.end) - toMinutes(row.start),
        render: (row) => (
          <span className="ax-muted">
            {toMinutes(row.end) - toMinutes(row.start)} min
          </span>
        ),
      },
    ],
  };
  const extraColumns = extras[table] ?? [];
  const sortValue = (row: Record<string, string>, key: string) => {
    const extra = extraColumns.find((item) => item.key === key);
    if (extra) return extra.value(row);
    if (key === "day") return weekDays.indexOf(row.day);
    if (key === "capacity") return Number(row.capacity || 0);
    const field = definition.fields.find(([name]) => name === key);
    return field ? display(row, field) || "" : "";
  };
  /** Rich cell for a defined field. */
  const cell = (row: Record<string, string>, field: Field, index: number) => {
    const [key, , source] = field;
    const text = display(row, field);
    if (index === 0 && people.includes(table))
      return (
        <span className="ax-who">
          <span className="ax-avatar" aria-hidden="true">
            {initialsOf(text)}
          </span>
          <span>
            <b>{text || "—"}</b>
            {table === "students" && <small>{row.code}</small>}
            {table !== "students" && row.email && <small>{row.email}</small>}
            {teacherAndGuardian(row) && (
              <span className="pill pill-info">Teacher + Parent/Guardian</span>
            )}
            {accounts.pill(row.id)}
          </span>
        </span>
      );
    if (key === "status" && text)
      return <span className={"ax-chip ax-" + statusTone(text)}>{text}</span>;
    if (!row[key]) return <span className="ax-muted">—</span>;
    if (
      source === "teachers" ||
      source === "students" ||
      source === "guardians"
    )
      return <Person name={text} />;
    if (source === "sections")
      return <ClassTag school={school} section={row[key]} />;
    if (source === "subjects")
      return <SubjectTag school={school} subject={row[key]} />;
    if (source === "allocations") {
      const allocation = school.allocations.find(
        (item) => item.id === row[key],
      );
      return (
        <span className="ax-stack">
          <SubjectTag school={school} subject={allocation?.subject} />
          <small>
            {label(school, "teachers", allocation?.teacher ?? "")} ·{" "}
            {shortClass(school, allocation?.section)}
          </small>
        </span>
      );
    }
    if (key === "start" || key === "end")
      return <span className="ax-num">{text}</span>;
    return text;
  };
  const hiddenFields: Partial<Record<AcademicTable, string[]>> = {
    students: ["code"],
    teachers: ["email"],
    guardians: ["email"],
  };
  const columns = definition.fields
    .map((field, index) => ({ field, index }))
    .filter(({ field }) => !hiddenFields[table]?.includes(field[0]));
  const toggleSort = (key: string) =>
    setSort((current) =>
      current?.key !== key
        ? { key, dir: 1 }
        : current.dir === 1
          ? { key, dir: -1 }
          : undefined,
    );
  const sortHead = (key: string, text: string) => (
    <th
      key={key}
      scope="col"
      aria-sort={
        sort?.key === key
          ? sort.dir === 1
            ? "ascending"
            : "descending"
          : undefined
      }
    >
      <button
        type="button"
        className="ax-sort"
        data-on={sort?.key === key || undefined}
        onClick={() => toggleSort(key)}
      >
        {text}
        <AxIcon
          name={sort?.key === key ? (sort.dir === 1 ? "up" : "down") : "sort"}
          size={13}
        />
      </button>
    </th>
  );
  const clashes = findClashes(school);
  const records = (school[table] as Record<string, string>[])
    .filter(
      (row) =>
        (!status || row.status === status) &&
        inScope(row) &&
        filterFields.every(
          ([key]) => !fieldFilters[key] || row[key] === fieldFilters[key],
        ) &&
        definition.fields.some((field) =>
          display(row, field)
            ?.toLowerCase()
            .includes(query.trim().toLowerCase()),
        ),
    )
    .sort((a, b) => {
      if (!sort)
        return display(a, definition.fields[0]).localeCompare(
          display(b, definition.fields[0]),
        );
      const x = sortValue(a, sort.key);
      const y = sortValue(b, sort.key);
      return (
        (typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x).localeCompare(String(y), undefined, { numeric: true })) *
        sort.dir
      );
    });
  const selected = (school[table] as Record<string, string>[]).find(
    (item) => item.id === detail,
  );
  /**
   * Someone who is both an active teacher and a parent or guardian here (a
   * guardian counts while at least one child is linked to them).
   */
  const hasChild = (id: string) =>
    school.links.some((item) => item.guardian === id);
  const teacherAndGuardian = (row: Record<string, string>) =>
    table === "teachers"
      ? row.status === "Active" &&
        school.guardians.some(
          (item) =>
            (item.id === row.id || sameEmail(item.email, row.email)) &&
            hasChild(item.id),
        )
      : table === "guardians" &&
        hasChild(row.id) &&
        school.teachers.some(
          (item) =>
            item.status === "Active" &&
            (item.id === row.id || sameEmail(item.email, row.email)),
        );
  /** The existing person a new teacher or guardian would be linked to. */
  const linkTarget = (email: string) =>
    linkPeople &&
    !editing?.id &&
    (table === "teachers" || table === "guardians")
      ? (table === "guardians" ? school.teachers : school.guardians).find(
          (item) => sameEmail(item.email, email),
        )
      : undefined;
  const linking = linkTarget(typedEmail);

  /**
   * Adding a student also enrols them; adding a parent also links their
   * child. One form, in two steps, instead of two pages.
   */
  const combined =
    editing && !editing.id && (table === "students" || table === "guardians")
      ? table
      : undefined;

  const stepGroups: Partial<Record<AcademicTable, [string, string[]][]>> = {
    sections: [
      ["Class", ["grade", "name", "year"]],
      ["Setup", ["capacity", "coordinator", "status"]],
    ],
    sessions: [
      ["What", ["allocation", "day"]],
      ["When and where", ["start", "end", "room"]],
    ],
  };
  const formSteps = (
    stepGroups[table] ?? [["Details", definition.fields.map(([key]) => key)]]
  ).map(([name, keys]) => ({ name, keys }));

  function openForm(row?: Record<string, string>) {
    setEditing(row ?? {});
    setTypedEmail("");
    setStep(0);
    setFormVersion((version) => version + 1);
    setError("");
    formDialog.current?.showModal();
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const all = Object.fromEntries(new FormData(event.currentTarget)) as Record<
      string,
      string
    >;
    // Fields of the record itself; "also." fields belong to the combined
    // steps (class, parent or child) and become records of their own.
    const fields = Object.fromEntries(
      Object.entries(all).filter(([key]) => !key.startsWith("also.")),
    );
    const linked = linkTarget(fields.email ?? "");
    const id = editing?.id ?? linked?.id ?? crypto.randomUUID();
    // A linked person keeps their one name: it's shared by both roles.
    const record = linked
      ? { ...fields, id, name: linked.name }
      : { ...fields, id };
    try {
      // One update: the student (or parent), their class and their link are
      // saved together, so a failure leaves nothing half-done.
      updateAcademicState((state) => {
        let next = saveAcademicRecord(
          state,
          actor,
          table,
          record as Entry<typeof table>,
        );
        if (combined === "students") {
          if (all["also.section"])
            next = saveAcademicRecord(next, actor, "enrollments", {
              id: crypto.randomUUID(),
              student: id,
              section: all["also.section"],
              status: "Enrolled",
            });
        }
        if (combined === "guardians" && all["also.student"])
          next = saveAcademicRecord(next, actor, "links", {
            id: crypto.randomUUID(),
            guardian: id,
            student: all["also.student"],
            relationship: all["also.relationship"] || "Parent",
            // Unless chosen, the first parent linked becomes the primary
            // contact; adding a second parent doesn't replace them.
            primary:
              all["also.primary"] ||
              (school.links.some(
                (item) =>
                  item.student === all["also.student"] &&
                  item.primary === "Yes",
              )
                ? "No"
                : "Yes"),
          });
        return next;
      });
      setNotice(
        combined === "students"
          ? "Student saved" + (all["also.section"] ? " and enrolled" : "") + "."
          : combined === "guardians" && all["also.student"]
            ? "Parent saved and linked to their child."
            : "Record saved.",
      );
      formDialog.current?.close();
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  function confirm() {
    try {
      if (
        confirmation &&
        (table === "sessions" || table === "links" || table === "announcements")
      ) {
        const id = confirmation;
        updateAcademicState((state) =>
          removeAcademicRecord(state, actor, table, id),
        );
        setNotice("Record removed.");
      }
      setDetail(undefined);
      confirmDialog.current?.close();
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  function openDetail(id: string) {
    setDetail(id);
    setRecordTab("overview");
    recordDialog.current?.showModal();
  }

  function ask(id: string) {
    setError("");
    setConfirmation(id);
    confirmDialog.current?.showModal();
  }

  /** The record's own fields, as in every Add or Edit form. */
  const recordFields = definition.fields.map(
    ([key, title, source, optional]) => (
      <label key={key}>
        {title}
        {source ? (
          <select
            name={key}
            required={!optional}
            defaultValue={editing?.[key] ?? ""}
          >
            <option value="">
              {optional ? "None" : "Select " + title.toLowerCase()}
            </option>
            {Array.isArray(source)
              ? source.map((item) => <option key={item}>{item}</option>)
              : school[source].map(({ id }) => (
                  <option key={id} value={id}>
                    {label(school, source, id)}
                  </option>
                ))}
          </select>
        ) : key === "message" ? (
          <textarea name={key} defaultValue={editing?.[key]} required />
        ) : (
          <input
            name={key}
            type={fieldType(key, table)}
            defaultValue={editing?.[key]}
            required={!optional && key !== "availability"}
            onChange={
              key === "email"
                ? (event) => setTypedEmail(event.target.value)
                : undefined
            }
          />
        )}
        {key === "email" && linking && (
          <small className="field-hint" role="status">
            {linking.name} is already{" "}
            {table === "guardians" ? "a teacher" : "a parent or guardian"} at
            this school. Saving adds the{" "}
            {table === "guardians" ? "Parent/Guardian" : "Teacher"} role to the
            same person, who keeps one sign-in.
          </small>
        )}
      </label>
    ),
  );
  /** How a parent is related to the child, for the combined steps. */
  const relationshipFields = (
    <>
      <label>
        Relationship
        <select name="also.relationship" defaultValue="Parent">
          {["Parent", "Guardian", "Grandparent", "Other"].map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      </label>
      <label>
        Primary contact
        <select name="also.primary" defaultValue="">
          <option value="">Yes, if the child has none yet</option>
          <option>Yes</option>
          <option>No</option>
        </select>
      </label>
    </>
  );

  /** A field's input, by key (recordFields keeps the email link hint). */
  const fieldFor = (key: string) =>
    recordFields[definition.fields.findIndex(([name]) => name === key)];
  /**
   * The form's steps. Adding a student also enrols them, and adding a parent
   * also links their child: one form with one more step, not two pages.
   */
  const steps: { name: string; content: ReactNode }[] = [
    ...formSteps.map((group) => ({
      name:
        combined === "guardians" && group.name === "Details"
          ? "Parent"
          : combined === "students" && group.name === "Details"
            ? "Student"
            : group.name,
      content: group.keys.map(fieldFor),
    })),
    ...(combined === "students"
      ? [
          {
            name: "Class",
            content: (
              <label>
                Class and section
                <select name="also.section" defaultValue="">
                  <option value="">Enrol later</option>
                  {school.sections
                    .filter(
                      (item) =>
                        item.status === "Active" &&
                        school.years.find((year) => year.id === item.year)
                          ?.status !== "Archived",
                    )
                    .map(({ id, capacity }) => {
                      const full =
                        school.enrollments.filter(
                          (item) =>
                            item.section === id && item.status === "Enrolled",
                        ).length >= +capacity;
                      return (
                        <option key={id} value={id} disabled={full}>
                          {label(school, "sections", id)}
                          {full ? " (full)" : ""}
                        </option>
                      );
                    })}
                </select>
                <span className="field-hint">
                  The student is enrolled in this class straight away.
                </span>
              </label>
            ),
          },
        ]
      : combined === "guardians"
        ? [
            {
              name: "Child",
              content: (
                <>
                  <label>
                    Child
                    <select name="also.student" defaultValue="">
                      <option value="">Link later</option>
                      {school.students.map(({ id }) => (
                        <option key={id} value={id}>
                          {label(school, "students", id)}
                        </option>
                      ))}
                    </select>
                    <span className="field-hint">
                      More children can be linked later from Guardian
                      relationships.
                    </span>
                  </label>
                  {relationshipFields}
                </>
              ),
            },
          ]
        : []),
  ];

  const detailPanel = selected && (
    <section className="academic-detail" aria-label="Record details">
      <dl>
        {definition.fields.map((field) => (
          <div key={field[0]}>
            <dt>{field[1]}</dt>
            <dd>{display(selected, field) || "—"}</dd>
          </div>
        ))}
      </dl>
      {(table === "teachers" ||
        table === "sections" ||
        table === "subjects") && (
        <ul>
          {school.allocations
            .filter(
              (item) =>
                item[
                  table === "teachers"
                    ? "teacher"
                    : table === "subjects"
                      ? "subject"
                      : "section"
                ] === selected.id,
            )
            .map((item) => (
              <li key={item.id}>
                {label(school, "allocations", item.id)}
                {school.sessions
                  .filter((session) => session.allocation === item.id)
                  .map((session) => (
                    <div key={session.id}>
                      {session.day} {session.start}–{session.end} ·{" "}
                      {session.room}
                    </div>
                  ))}
              </li>
            ))}
        </ul>
      )}
      {(table === "guardians" || table === "students") && (
        <ul>
          {school.links
            .filter(
              (item) =>
                item[table === "guardians" ? "guardian" : "student"] ===
                selected.id,
            )
            .map((item) => (
              <li key={item.id}>
                {table === "guardians"
                  ? label(school, "students", item.student)
                  : label(school, "guardians", item.guardian)}{" "}
                · {item.relationship}
                {item.primary === "Yes" && " · Primary contact"}
              </li>
            ))}
          {table === "students" &&
            school.enrollments
              .filter((item) => item.student === selected.id)
              .map((item) => (
                <li key={item.id}>
                  {label(school, "sections", item.section)} · {item.status}
                </li>
              ))}
        </ul>
      )}
      {table === "students" &&
        (() => {
          const attendance = attendancePercentage(
            school.attendance.flatMap((session) =>
              session.marks[selected.id]
                ? [
                    {
                      ...session,
                      marks: { [selected.id]: session.marks[selected.id] },
                    },
                  ]
                : [],
            ),
          );
          const grades = school.submissions.filter(
            (item) => item.student === selected.id && item.status === "Graded",
          );
          return (
            <section aria-label="Academic overview">
              <h4>Academic overview</h4>
              <p>
                {attendance === undefined
                  ? "No attendance recorded"
                  : attendance + "% recorded attendance"}
              </p>
              {grades.length ? (
                <ul>
                  {grades.map((grade) => {
                    const assignment = school.assignments.find(
                      (item) => item.id === grade.assignment,
                    );
                    return (
                      <li key={grade.assignment}>
                        {assignment?.title} · {grade.marks}/
                        {assignment?.maximum} · {grade.feedback}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p>No graded assignments yet.</p>
              )}
            </section>
          );
        })()}
      {table === "announcements" && (
        <ul>
          {(["teacher", "student", "parent"] as const).map((role) => {
            const people =
              role === "teacher"
                ? school.teachers
                : role === "student"
                  ? school.students
                  : school.links;
            const visible = people.some((person) =>
              "guardian" in person
                ? visibleAnnouncements(
                    school,
                    role,
                    person.guardian,
                    person.student,
                  ).some((item) => item.id === selected.id)
                : visibleAnnouncements(school, role, person.id).some(
                    (item) => item.id === selected.id,
                  ),
            );
            return (
              <li key={role}>
                {role[0].toUpperCase() + role.slice(1)} preview ·{" "}
                {visible ? selected.message : "Hidden for this audience"}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );

  return (
    <Card className="dash-card academic-workspace">
      {tables.length > 1 && (
        <nav
          className="segmented-tabs ax-tabs ax-folder"
          aria-label="Record types"
        >
          {tables.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={key === table}
              onClick={() => {
                setTable(key);
                setFieldFilters({});
                setQuery("");
                setStatus("");
                setDetail(undefined);
                setNotice("");
              }}
            >
              {tabName[key] ?? config[key].title}
              <span className="tab-count">{school[key].length}</span>
            </button>
          ))}
        </nav>
      )}
      <div className="academic-toolbar">
        <div className="sr-only">
          <h2 className="workspace-title">{definition.title}</h2>
        </div>
        <label className="ax-search">
          <AxIcon name="search" />
          <span className="sr-only">Search</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={
              table === "students"
                ? "Name or student number"
                : "Search " + definition.title.toLowerCase()
            }
          />
        </label>
        {Array.isArray(choices) && (
          <label>
            Status{" "}
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="">All statuses</option>
              {choices.map((choice) => (
                <option key={choice}>{choice}</option>
              ))}
            </select>
          </label>
        )}
        {scoped && (
          <>
            <label>
              Academic year{" "}
              <select
                value={year}
                onChange={(event) => {
                  setYear(event.target.value);
                  setGrade("");
                  setSectionName("");
                }}
              >
                <option value="">All years</option>
                {school.years.map((item) => (
                  <option value={item.id} key={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Class{" "}
              <select
                value={grade}
                onChange={(event) => {
                  setGrade(event.target.value);
                  setSectionName("");
                }}
              >
                <option value="">All classes</option>
                {gradeOptions.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
            <label>
              Section{" "}
              <select
                value={sectionName}
                onChange={(event) => setSectionName(event.target.value)}
              >
                <option value="">All sections</option>
                {sectionOptions.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
          </>
        )}
        {filterFields.map(([key, title, source]) => (
          <label key={key}>
            {title}{" "}
            <select
              value={fieldFilters[key] ?? ""}
              onChange={(event) =>
                setFieldFilters((current) => ({
                  ...current,
                  [key]: event.target.value,
                }))
              }
            >
              <option value="">All</option>
              {Array.isArray(source)
                ? source.map((item) => <option key={item}>{item}</option>)
                : (school[source as AcademicTable] as { id: string }[])
                    .map((item) => ({
                      id: item.id,
                      name: label(school, source as AcademicTable, item.id),
                    }))
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((item) => (
                      <option value={item.id} key={item.id}>
                        {item.name}
                      </option>
                    ))}
            </select>
          </label>
        ))}
        {filtersActive && (
          <button type="button" className="text-button" onClick={clearFilters}>
            Clear filters
          </button>
        )}
        {accounts.bulk(records.map((row) => row.id))}
        <button
          type="button"
          className="button button-primary"
          onClick={() => openForm()}
        >
          <Plus size={16} aria-hidden="true" />
          Add {noun[table]}
        </button>
      </div>
      <p role="status">{notice}</p>
      {accounts.element}
      <Tiles tiles={insightsFor(table, school, records, clashes)} />
      <section className="ax-panel" aria-label={definition.title}>
        {(table === "sessions" || table === "allocations") && (
          <div className="ax-panel-head">
            <div className="ax-seg" role="group" aria-label="View">
              <button
                type="button"
                aria-pressed={view === "grid"}
                onClick={() => setView("grid")}
              >
                <AxIcon name={table === "sessions" ? "calendar" : "class"} />
                {table === "sessions" ? "Week" : "Coverage"}
              </button>
              <button
                type="button"
                aria-pressed={view === "list"}
                onClick={() => setView("list")}
              >
                <AxIcon name="menu" />
                List
              </button>
            </div>
            <span className="ax-muted">
              {table === "sessions"
                ? view === "grid"
                  ? "Click a period to open it, or a free slot to add one."
                  : "Every period, sortable."
                : view === "grid"
                  ? "Who teaches each subject in each class."
                  : "Every allocation, sortable."}
            </span>
          </div>
        )}
        {table === "sessions" && view === "grid" && (
          <TimetableGrid
            school={school}
            rows={records}
            clashes={clashes}
            now={now}
            onOpen={openDetail}
            onAdd={(prefill) => openForm(prefill)}
          />
        )}
        {table === "allocations" && view === "grid" && (
          <CoverageGrid
            school={school}
            sections={school.sections.filter(sectionMatches)}
            rows={records}
            subjectFilter={fieldFilters.subject}
            onOpen={openDetail}
            onAdd={(prefill) => openForm(prefill)}
          />
        )}
        {(view === "list" ||
          (table !== "sessions" && table !== "allocations")) && (
          <>
            <div className="academic-table">
              <table>
                <caption className="sr-only">{definition.title}</caption>
                <thead>
                  <tr>
                    {columns.map(({ field: [key, title] }) =>
                      sortHead(key, title),
                    )}
                    {extraColumns.map((extra) =>
                      sortHead(extra.key, extra.title),
                    )}
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((row) => (
                    <Fragment key={row.id}>
                      <tr
                        className={
                          detail === row.id ? "is-expanded" : undefined
                        }
                        onClick={(event) => {
                          if (
                            !(event.target as HTMLElement).closest("button,a")
                          )
                            openDetail(row.id);
                        }}
                      >
                        {columns.map(({ field, index }) => (
                          <td key={field[0]}>{cell(row, field, index)}</td>
                        ))}
                        {extraColumns.map((extra) => (
                          <td key={extra.key}>{extra.render(row)}</td>
                        ))}
                        <td className="ax-row-actions">
                          {accounts.action(row.id)}
                          <button
                            type="button"
                            className="ax-icon-btn"
                            aria-label={
                              "View " + display(row, definition.fields[0])
                            }
                            onClick={() => openDetail(row.id)}
                          >
                            <AxIcon name="eye" />
                          </button>
                          <button
                            type="button"
                            className="ax-icon-btn"
                            aria-label={
                              "Edit " + display(row, definition.fields[0])
                            }
                            onClick={() => openForm(row)}
                          >
                            <AxIcon name="pencil" />
                          </button>
                          {definition.removable && (
                            <button
                              type="button"
                              className="ax-icon-btn ax-danger"
                              aria-label={
                                "Remove " + display(row, definition.fields[0])
                              }
                              onClick={() => ask(row.id)}
                            >
                              <AxIcon name="trash" />
                            </button>
                          )}
                        </td>
                      </tr>
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            {!records.length && (
              <p className="ax-empty">No matching records.</p>
            )}
            <p className="ax-foot">
              Showing {records.length} of {school[table].length}
              {sort && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setSort(undefined)}
                >
                  Reset sort
                </button>
              )}
            </p>
          </>
        )}
      </section>
      <dialog
        ref={recordDialog}
        className="ax-record"
        aria-labelledby="record-title"
        onClose={() => setDetail(undefined)}
        onClick={(event) => {
          if (event.target === event.currentTarget)
            recordDialog.current?.close();
        }}
      >
        {selected && (
          <RecordView
            school={school}
            table={table}
            row={selected}
            name={display(selected, definition.fields[0])}
            tab={recordTab}
            onTab={setRecordTab}
            onEdit={() => {
              recordDialog.current?.close();
              openForm(selected);
            }}
            onClose={() => recordDialog.current?.close()}
          >
            {detailPanel}
          </RecordView>
        )}
      </dialog>
      <dialog
        ref={formDialog}
        className="search-dialog academic-dialog ax-form"
        aria-labelledby="academic-form-title"
        onClick={(event) => {
          if (event.target === event.currentTarget) formDialog.current?.close();
        }}
      >
        <header className="ax-form-head">
          <span className="ax-form-icon" aria-hidden="true">
            <AxIcon name={formMeta[table][0]} size={22} />
          </span>
          <div>
            <h2 id="academic-form-title">
              {(editing?.id ? "Edit " : "Add ") + noun[table]}
            </h2>
            <p>{formMeta[table][1]}</p>
          </div>
          <button
            type="button"
            className="ax-icon-btn"
            aria-label="Close"
            onClick={() => formDialog.current?.close()}
          >
            <AxIcon name="x" />
          </button>
        </header>
        {steps.length > 1 && (
          <ol className="ax-steps">
            {steps.map((group, index) => (
              <li
                key={group.name}
                data-state={
                  index < step ? "done" : index === step ? "now" : undefined
                }
              >
                <span>
                  {index < step ? <AxIcon name="check" size={13} /> : index + 1}
                </span>
                {group.name}
              </li>
            ))}
          </ol>
        )}
        {editing && (
          <form onSubmit={save} key={formVersion}>
            <div className="ax-form-body">
              {steps.map((group, index) => (
                <fieldset
                  key={group.name}
                  className="ax-form-grid"
                  hidden={index !== step}
                >
                  <legend className="sr-only">{group.name}</legend>
                  {group.content}
                </fieldset>
              ))}
            </div>
            {error && <p role="alert">{error}</p>}
            <footer className="ax-form-foot">
              <button
                type="button"
                className="button button-outline"
                onClick={() =>
                  step ? setStep(step - 1) : formDialog.current?.close()
                }
              >
                {step ? "Back" : "Cancel"}
              </button>
              {step < steps.length - 1 ? (
                <button
                  type="button"
                  className="button button-primary"
                  onClick={(event) => {
                    const set =
                      event.currentTarget.form?.querySelectorAll("fieldset")[
                        step
                      ];
                    const fields = set
                      ? [
                          ...set.querySelectorAll<
                            HTMLInputElement | HTMLSelectElement
                          >("input,select,textarea"),
                        ]
                      : [];
                    if (fields.every((field) => field.reportValidity()))
                      setStep(step + 1);
                  }}
                >
                  Next
                  <AxIcon name="right" />
                </button>
              ) : (
                <button type="submit" className="button button-primary">
                  <AxIcon name="check" />
                  {combined === "students"
                    ? "Save student"
                    : combined === "guardians"
                      ? "Save parent"
                      : "Save " + noun[table]}
                </button>
              )}
            </footer>
          </form>
        )}
      </dialog>
      <dialog
        ref={confirmDialog}
        className="search-dialog academic-dialog"
        aria-labelledby="academic-confirm-title"
      >
        <h2 id="academic-confirm-title">Remove this {noun[table]}?</h2>
        <p>It is removed from the demo school.</p>
        {error && <p role="alert">{error}</p>}
        <div className="academic-toolbar">
          <button
            type="button"
            className="button button-outline"
            onClick={() => confirmDialog.current?.close()}
          >
            Cancel
          </button>
          <button
            type="button"
            className="button button-danger"
            onClick={confirm}
          >
            Remove
          </button>
        </div>
      </dialog>
    </Card>
  );
}

/** Centred record view. Students get tabs; other records show their details. */
function RecordView({
  school,
  table,
  row,
  name,
  tab,
  onTab,
  onEdit,
  onClose,
  children,
}: {
  school: AcademicSchool;
  table: AcademicTable;
  row: Record<string, string>;
  name: string;
  tab: string;
  onTab: (tab: string) => void;
  onEdit: () => void;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const student = table === "students";
  const summary = recordSummary(table, school, row);
  const shown = student ? name : recordName(table, school, row, name);
  const enrolments = school.enrollments.filter(
    (item) => item.student === row.id,
  );
  const current = enrolments.find((item) => item.status === "Enrolled");
  const family = school.links.filter((item) => item.student === row.id);
  const attendance = attendancePercentage(
    school.attendance.flatMap((session) =>
      session.marks[row.id]
        ? [{ ...session, marks: { [row.id]: session.marks[row.id] } }]
        : [],
    ),
  );
  const grades = school.submissions.filter(
    (item) => item.student === row.id && item.status === "Graded",
  );
  const tabs = [
    ["overview", "Overview"],
    ["enrolment", "Enrolment"],
    ["family", "Family"],
    ["results", "Results"],
  ];
  /** "Class 6 · B (2026-2027)" → "Class 6 · B" for tight spaces. */
  const className = (section: string) =>
    label(school, "sections", section).replace(/\s*\(.*\)$/, "");
  const chip = (tone: string, text: string) => (
    <span className={"ax-chip ax-" + tone}>{text}</span>
  );
  return (
    <div className="ax-record-inner">
      <header className="ax-record-head">
        <span className="ax-avatar ax-avatar-lg" aria-hidden="true">
          {summary.icon ? (
            <AxIcon name={summary.icon} size={26} />
          ) : (
            initialsOf(shown)
          )}
        </span>
        <div className="ax-record-title">
          <h2 id="record-title">{shown}</h2>
          <p>
            {student
              ? [
                  row.code,
                  current ? className(current.section) : "Not enrolled",
                ].join(" · ")
              : summary.sub || title(noun[table])}
          </p>
          {!student && summary.chips.length > 0 && (
            <div className="ax-record-chips">
              {summary.chips.map(([tone, text]) => (
                <span key={text}>{chip(tone, text)}</span>
              ))}
            </div>
          )}
          {student && (
            <div className="ax-record-chips">
              {current ? chip("ok", "Enrolled") : chip("idle", "Not enrolled")}
              {attendance !== undefined &&
                chip(
                  attendance < 85 ? "warn" : "ok",
                  attendance + "% attendance",
                )}
            </div>
          )}
        </div>
        <button
          type="button"
          className="button button-outline"
          onClick={onEdit}
        >
          <AxIcon name="pencil" />
          Edit
        </button>
        <button
          type="button"
          className="ax-icon-btn ax-on-brand"
          aria-label="Close"
          onClick={onClose}
        >
          <AxIcon name="x" />
        </button>
      </header>
      {student && (
        <nav className="ax-tabs ax-record-tabs" aria-label="Student record">
          {tabs.map(([key, text]) => (
            <button
              key={key}
              type="button"
              aria-pressed={tab === key}
              onClick={() => onTab(key)}
            >
              {text}
            </button>
          ))}
        </nav>
      )}
      <div className="ax-record-body">
        {!student && (RecordDetails({ table, school, row }) ?? children)}
        {student && tab === "overview" && (
          <>
            <div className="ax-tiles">
              <div className="ax-tile">
                <small>Attendance</small>
                <b>{attendance === undefined ? "—" : attendance + "%"}</b>
                {attendance === undefined
                  ? chip("idle", "Not recorded")
                  : attendance < 85
                    ? chip("warn", "Below target")
                    : chip("ok", "On target")}
              </div>
              <div className="ax-tile">
                <small>Class</small>
                <b>{current ? className(current.section) : "—"}</b>
                {chip(
                  "info",
                  current
                    ? (label(school, "sections", current.section).match(
                        /\((.*)\)$/,
                      )?.[1] ?? "This year")
                    : "Not enrolled",
                )}
              </div>
              <div className="ax-tile">
                <small>Guardians</small>
                <b>{family.length}</b>
                {chip(
                  family.length ? "ok" : "warn",
                  family.length ? "Linked" : "None linked",
                )}
              </div>
              <div className="ax-tile">
                <small>Graded work</small>
                <b>{grades.length}</b>
                {chip("idle", "Assignments")}
              </div>
            </div>
            <dl className="ax-kv">
              <dt>Name</dt>
              <dd>{row.name}</dd>
              <dt>Student number</dt>
              <dd>{row.code}</dd>
              <dt>Class</dt>
              <dd>
                {current ? label(school, "sections", current.section) : "—"}
              </dd>
              <dt>Primary contact</dt>
              <dd>
                {(() => {
                  const primary =
                    family.find((item) => item.primary === "Yes") ?? family[0];
                  return primary
                    ? label(school, "guardians", primary.guardian)
                    : "—";
                })()}
              </dd>
            </dl>
          </>
        )}
        {student && tab === "enrolment" && (
          <ul className="ax-list">
            {enrolments.length ? (
              enrolments.map((item) => (
                <li key={item.id}>
                  <AxIcon name="class" />
                  <span>
                    <b>{label(school, "sections", item.section)}</b>
                    <small>Class and section</small>
                  </span>
                  {chip(
                    item.status === "Enrolled" ? "ok" : "idle",
                    item.status,
                  )}
                </li>
              ))
            ) : (
              <li className="ax-empty">No enrolments yet.</li>
            )}
          </ul>
        )}
        {student && tab === "family" && (
          <ul className="ax-list">
            {family.length ? (
              family.map((item) => (
                <li key={item.id}>
                  <span className="ax-avatar" aria-hidden="true">
                    {initialsOf(label(school, "guardians", item.guardian))}
                  </span>
                  <span>
                    <b>{label(school, "guardians", item.guardian)}</b>
                    <small>
                      {item.relationship}
                      {" · "}
                      {school.guardians.find((g) => g.id === item.guardian)
                        ?.email ?? ""}
                    </small>
                  </span>
                  {item.primary === "Yes" && chip("ok", "Primary contact")}
                </li>
              ))
            ) : (
              <li className="ax-empty">No parent or guardian linked yet.</li>
            )}
          </ul>
        )}
        {student && tab === "results" && (
          <ul className="ax-list">
            {grades.length ? (
              grades.map((grade) => {
                const assignment = school.assignments.find(
                  (item) => item.id === grade.assignment,
                );
                return (
                  <li key={grade.assignment}>
                    <AxIcon name="award" />
                    <span>
                      <b>{assignment?.title}</b>
                      <small>{grade.feedback}</small>
                    </span>
                    <b className="ax-num">
                      {grade.marks}/{assignment?.maximum}
                    </b>
                  </li>
                );
              })
            ) : (
              <li className="ax-empty">No graded assignments yet.</li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
