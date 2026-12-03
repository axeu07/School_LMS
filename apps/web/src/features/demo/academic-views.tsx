"use client";

/* Admin-only views for the record lists: insight tiles, the timetable week
   grid, the class × subject coverage grid and detailed record bodies. They
   only read school data; every change still goes through the workspace. */

import type { CSSProperties, ReactNode } from "react";
import type { AcademicSchool, AcademicTable } from "@/services/academic-model";
import { Icon as AxIcon, type IconName } from "@/components/icons/icon";
import { attendancePercentage } from "@/services/attendance-model";

type Row = Record<string, string>;
type Session = AcademicSchool["sessions"][number];

export const weekDays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

/* Subject colours: fixed order, never cycled. Past eight, subjects are grey. */
const subjectPalette = [
  "#2f6fd0",
  "#d9822b",
  "#14917f",
  "#8b55d6",
  "#cf4f7c",
  "#6f8f1f",
  "#b88a00",
  "#47658f",
];
export function subjectColour(school: AcademicSchool, subject?: string) {
  const index = school.subjects.findIndex((item) => item.id === subject);
  return subjectPalette[index] ?? "#8a948e";
}

export const initialsOf = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");

const byId = <T extends { id: string }>(list: T[], id?: string) =>
  list.find((item) => item.id === id);

/** "Class 10 · A" without the year. */
export function shortClass(school: AcademicSchool, section?: string) {
  const row = byId(school.sections, section);
  return row ? row.grade + " · " + row.name : "—";
}
export function yearOf(school: AcademicSchool, section?: string) {
  const row = byId(school.sections, section);
  return byId(school.years, row?.year)?.name ?? "";
}

export const toMinutes = (time = "") => {
  const [h, m] = time.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
const duration = (s: Pick<Session, "start" | "end">) =>
  Math.max(0, toMinutes(s.end) - toMinutes(s.start));
const hours = (minutes: number) =>
  minutes % 60 ? (minutes / 60).toFixed(1) + " h" : minutes / 60 + " h";

/** Session id → reasons it clashes with another period on the same day. */
export function findClashes(school: AcademicSchool) {
  const result = new Map<string, string[]>();
  const add = (id: string, reason: string) => {
    const list = result.get(id) ?? [];
    if (!list.includes(reason)) list.push(reason);
    result.set(id, list);
  };
  for (const day of weekDays) {
    const list = school.sessions.filter((item) => item.day === day);
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (!(
          toMinutes(a.start) < toMinutes(b.end) &&
          toMinutes(b.start) < toMinutes(a.end)
        ))
          continue;
        const x = byId(school.allocations, a.allocation);
        const y = byId(school.allocations, b.allocation);
        const reasons = [
          x && y && x.teacher === y.teacher && "Teacher double-booked",
          x && y && x.section === y.section && "Class double-booked",
          a.room.trim() &&
            a.room.trim().toLowerCase() === b.room.trim().toLowerCase() &&
            "Room double-booked",
        ].filter(Boolean) as string[];
        for (const reason of reasons) {
          add(a.id, reason);
          add(b.id, reason);
        }
      }
  }
  return result;
}

const periodsOf = (school: AcademicSchool, allocation: string) =>
  school.sessions.filter((item) => item.allocation === allocation);

const plural = (n: number, word: string) =>
  n + " " + word + (n === 1 ? "" : "s");

/* ---------- Small parts ---------- */

export function Chip({
  tone,
  children,
}: {
  tone: string;
  children: ReactNode;
}) {
  return <span className={"ax-chip ax-" + tone}>{children}</span>;
}

export function Person({ name, small }: { name: string; small?: string }) {
  return (
    <span className="ax-who ax-who-sm">
      <span className="ax-avatar" aria-hidden="true">
        {initialsOf(name)}
      </span>
      <span>
        <b>{name || "—"}</b>
        {small && <small>{small}</small>}
      </span>
    </span>
  );
}

export function SubjectTag({
  school,
  subject,
}: {
  school: AcademicSchool;
  subject?: string;
}) {
  return (
    <span
      className="ax-subject"
      style={{ "--sub": subjectColour(school, subject) } as CSSProperties}
    >
      <span className="ax-subject-dot" aria-hidden="true" />
      {byId(school.subjects, subject)?.name ?? "—"}
    </span>
  );
}

export function ClassTag({
  school,
  section,
}: {
  school: AcademicSchool;
  section?: string;
}) {
  return (
    <span className="ax-class">
      <b>{shortClass(school, section)}</b>
      <small>{yearOf(school, section)}</small>
    </span>
  );
}

type Tile = {
  label: string;
  value: string | number;
  note: string;
  tone: string;
  icon: IconName;
};

export function Tiles({ tiles }: { tiles: Tile[] }) {
  if (!tiles.length) return null;
  return (
    <div className="ax-insights">
      {tiles.map((tile) => (
        <div className="ax-insight" key={tile.label} data-tone={tile.tone}>
          <span className="ax-insight-icon" aria-hidden="true">
            <AxIcon name={tile.icon} />
          </span>
          <span>
            <small>{tile.label}</small>
            <b>{tile.value}</b>
            <Chip tone={tile.tone}>{tile.note}</Chip>
          </span>
        </div>
      ))}
    </div>
  );
}

/* ---------- Insight tiles per list ---------- */

export function insightsFor(
  table: AcademicTable,
  school: AcademicSchool,
  rows: Row[],
  clashes: Map<string, string[]>,
): Tile[] {
  const enrolled = (section: string) =>
    school.enrollments.filter(
      (item) => item.section === section && item.status === "Enrolled",
    ).length;
  switch (table) {
    case "sessions": {
      const minutes = rows.reduce(
        (sum, row) => sum + duration(row as unknown as Session),
        0,
      );
      const perDay = weekDays
        .map((day) => [day, rows.filter((row) => row.day === day).length])
        .sort((a, b) => Number(b[1]) - Number(a[1]));
      const clashCount = rows.filter((row) => clashes.has(row.id)).length;
      return [
        {
          label: "Periods a week",
          value: rows.length,
          note: hours(minutes) + " teaching",
          tone: "info",
          icon: "clock",
        },
        {
          label: "Clashes",
          value: clashCount,
          note: clashCount ? "Fix before publishing" : "None found",
          tone: clashCount ? "bad" : "ok",
          icon: clashCount ? "alert" : "ok",
        },
        {
          label: "Busiest day",
          value: perDay[0]?.[1] ? String(perDay[0][0]).slice(0, 3) : "—",
          note: (perDay[0]?.[1] ?? 0) + " periods",
          tone: "idle",
          icon: "calendar",
        },
        {
          label: "Rooms in use",
          value: new Set(rows.map((row) => row.room.trim()).filter(Boolean))
            .size,
          note: "Rooms and online",
          tone: "idle",
          icon: "pin",
        },
      ];
    }
    case "allocations": {
      const unscheduled = rows.filter(
        (row) => !periodsOf(school, row.id).length,
      ).length;
      const gaps =
        school.sections.filter((item) => item.status === "Active").length *
          school.subjects.length -
        new Set(school.allocations.map((a) => a.section + a.subject)).size;
      return [
        {
          label: "Allocations",
          value: rows.length,
          note: new Set(rows.map((row) => row.teacher)).size + " teachers",
          tone: "info",
          icon: "teacher",
        },
        {
          label: "Not timetabled",
          value: unscheduled,
          note: unscheduled ? "No periods yet" : "All scheduled",
          tone: unscheduled ? "warn" : "ok",
          icon: "clock",
        },
        {
          label: "Open subjects",
          value: Math.max(0, gaps),
          note: gaps > 0 ? "Class × subject with no teacher" : "All covered",
          tone: gaps > 0 ? "warn" : "ok",
          icon: "book",
        },
        {
          label: "Classes covered",
          value: new Set(rows.map((row) => row.section)).size,
          note: "of " + school.sections.length + " classes",
          tone: "idle",
          icon: "class",
        },
      ];
    }
    case "sections": {
      const seats = rows.reduce(
        (sum, row) => sum + Number(row.capacity || 0),
        0,
      );
      const filled = rows.reduce((sum, row) => sum + enrolled(row.id), 0);
      const noLead = rows.filter((row) => !row.coordinator).length;
      return [
        {
          label: "Classes",
          value: rows.length,
          note:
            rows.filter((row) => row.status === "Active").length + " active",
          tone: "info",
          icon: "class",
        },
        {
          label: "Students enrolled",
          value: filled,
          note: seats ? Math.round((filled / seats) * 100) + "% of seats" : "—",
          tone: "ok",
          icon: "students",
        },
        {
          label: "Seats free",
          value: Math.max(0, seats - filled),
          note: "Across these classes",
          tone: "idle",
          icon: "userplus",
        },
        {
          label: "No coordinator",
          value: noLead,
          note: noLead ? "Assign a teacher" : "All assigned",
          tone: noLead ? "warn" : "ok",
          icon: "teacher",
        },
      ];
    }
    case "teachers": {
      const load = rows.map(
        (row) =>
          school.sessions.filter(
            (s) => byId(school.allocations, s.allocation)?.teacher === row.id,
          ).length,
      );
      const idle = rows.filter(
        (row) => !school.allocations.some((a) => a.teacher === row.id),
      ).length;
      return [
        {
          label: "Teachers",
          value: rows.length,
          note:
            rows.filter((row) => row.status === "Active").length + " active",
          tone: "info",
          icon: "teacher",
        },
        {
          label: "Periods a week",
          value: load.reduce((a, b) => a + b, 0),
          note:
            "Avg " +
            (rows.length
              ? (load.reduce((a, b) => a + b, 0) / rows.length).toFixed(1)
              : 0) +
            " each",
          tone: "idle",
          icon: "clock",
        },
        {
          label: "Not allocated",
          value: idle,
          note: idle ? "No class or subject" : "All teaching",
          tone: idle ? "warn" : "ok",
          icon: "alert",
        },
        {
          label: "Coordinators",
          value: new Set(
            school.sections.map((s) => s.coordinator).filter(Boolean),
          ).size,
          note: "Lead a class",
          tone: "idle",
          icon: "class",
        },
      ];
    }
    case "students": {
      const enrolledIds = new Set(
        school.enrollments
          .filter((e) => e.status === "Enrolled")
          .map((e) => e.student),
      );
      const notEnrolled = rows.filter((row) => !enrolledIds.has(row.id)).length;
      const noFamily = rows.filter(
        (row) => !school.links.some((l) => l.student === row.id),
      ).length;
      const low = rows.filter((row) => {
        const value = attendancePercentage(
          school.attendance.flatMap((a) =>
            a.marks[row.id]
              ? [{ ...a, marks: { [row.id]: a.marks[row.id] } }]
              : [],
          ),
        );
        return value !== undefined && value < 75;
      }).length;
      return [
        {
          label: "Students",
          value: rows.length,
          note: rows.length - notEnrolled + " enrolled",
          tone: "info",
          icon: "students",
        },
        {
          label: "Not enrolled",
          value: notEnrolled,
          note: notEnrolled ? "Put in a class" : "All in a class",
          tone: notEnrolled ? "warn" : "ok",
          icon: "class",
        },
        {
          label: "Attendance below 75%",
          value: low,
          note: low ? "Follow up" : "None",
          tone: low ? "bad" : "ok",
          icon: "attend",
        },
        {
          label: "No parent linked",
          value: noFamily,
          note: noFamily ? "Add a contact" : "All linked",
          tone: noFamily ? "warn" : "ok",
          icon: "link",
        },
      ];
    }
    case "subjects": {
      const unused = rows.filter(
        (row) => !school.allocations.some((a) => a.subject === row.id),
      ).length;
      return [
        {
          label: "Subjects",
          value: rows.length,
          note: "In the catalogue",
          tone: "info",
          icon: "book",
        },
        {
          label: "Not allocated",
          value: unused,
          note: unused ? "No teacher yet" : "All taught",
          tone: unused ? "warn" : "ok",
          icon: "alert",
        },
        {
          label: "Periods a week",
          value: school.sessions.length,
          note: "All subjects",
          tone: "idle",
          icon: "clock",
        },
      ];
    }
    default:
      return [];
  }
}

/* ---------- Timetable week grid ---------- */

export function TimetableGrid({
  school,
  rows,
  clashes,
  now,
  onOpen,
  onAdd,
}: {
  school: AcademicSchool;
  rows: Row[];
  clashes: Map<string, string[]>;
  now?: Date;
  onOpen: (id: string) => void;
  onAdd: (prefill: Row) => void;
}) {
  const sessions = rows as unknown as Session[];
  const days = weekDays.filter(
    (day, index) => index < 6 || sessions.some((s) => s.day === day),
  );
  const slots = [
    ...new Map(
      sessions
        .map((s) => [s.start + "-" + s.end, { start: s.start, end: s.end }])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))) as [
        string,
        { start: string; end: string },
      ][],
    ).values(),
  ];
  const date = now;
  const today = date ? weekDays[(date.getDay() + 6) % 7] : "";
  const minute = date ? date.getHours() * 60 + date.getMinutes() : -1;
  const load = school.teachers
    .map((teacher) => ({
      teacher,
      count: sessions.filter(
        (s) => byId(school.allocations, s.allocation)?.teacher === teacher.id,
      ).length,
    }))
    .filter((item) => item.count)
    .sort((a, b) => b.count - a.count);
  const most = Math.max(1, ...load.map((item) => item.count));

  if (!sessions.length)
    return (
      <div className="ax-empty ax-empty-lg">
        <AxIcon name="clock" size={28} />
        <b>No periods yet</b>
        <span>Add a period to start this week&apos;s timetable.</span>
        <button
          type="button"
          className="button button-primary"
          onClick={() => onAdd({})}
        >
          <AxIcon name="plus" />
          Add period
        </button>
      </div>
    );

  return (
    <div className="ax-tt-wrap">
      <div
        className="ax-tt"
        role="grid"
        aria-label="Weekly timetable"
        style={{ "--days": days.length } as CSSProperties}
      >
        <div className="ax-tt-corner" role="columnheader">
          <AxIcon name="clock" />
        </div>
        {days.map((day) => (
          <div
            className="ax-tt-day"
            role="columnheader"
            key={day}
            data-today={day === today || undefined}
          >
            <b>{day.slice(0, 3)}</b>
            <small>
              {day === today
                ? "Today"
                : plural(
                    sessions.filter((s) => s.day === day).length,
                    "period",
                  )}
            </small>
          </div>
        ))}
        {slots.map((slot, index) => {
          const previous = slots[index - 1];
          const gap = previous
            ? toMinutes(slot.start) - toMinutes(previous.end)
            : 0;
          const live =
            minute >= toMinutes(slot.start) && minute < toMinutes(slot.end);
          return (
            <div className="ax-tt-row" role="row" key={slot.start + slot.end}>
              {gap >= 10 && (
                <div className="ax-tt-break">
                  <span>
                    Break · {gap} min · {previous.end}–{slot.start}
                  </span>
                </div>
              )}
              <div className="ax-tt-time" role="rowheader">
                <b>{slot.start}</b>
                <small>{slot.end}</small>
                <small>{duration(slot)} min</small>
              </div>
              {days.map((day) => {
                const here = sessions.filter(
                  (s) =>
                    s.day === day &&
                    s.start === slot.start &&
                    s.end === slot.end,
                );
                return (
                  <div
                    className="ax-tt-cell"
                    role="gridcell"
                    key={day}
                    data-today={day === today || undefined}
                    data-now={(day === today && live) || undefined}
                  >
                    {here.map((s) => {
                      const allocation = byId(school.allocations, s.allocation);
                      const teacher = byId(
                        school.teachers,
                        allocation?.teacher,
                      );
                      const reasons = clashes.get(s.id);
                      return (
                        <button
                          type="button"
                          key={s.id}
                          className="ax-tt-card"
                          data-clash={reasons ? true : undefined}
                          title={reasons?.join(", ")}
                          style={
                            {
                              "--sub": subjectColour(
                                school,
                                allocation?.subject,
                              ),
                            } as CSSProperties
                          }
                          onClick={() => onOpen(s.id)}
                        >
                          <span className="ax-tt-sub">
                            {byId(school.subjects, allocation?.subject)?.name ??
                              "—"}
                          </span>
                          <span className="ax-tt-class">
                            {shortClass(school, allocation?.section)}
                          </span>
                          <span className="ax-tt-meta">
                            <span className="ax-avatar" aria-hidden="true">
                              {initialsOf(teacher?.name)}
                            </span>
                            {teacher?.name ?? "—"}
                          </span>
                          <span className="ax-tt-meta">
                            <AxIcon name="pin" size={13} />
                            {s.room || "No room"}
                          </span>
                          {reasons && (
                            <span className="ax-chip ax-bad">
                              <AxIcon name="alert" size={12} />
                              Clash
                            </span>
                          )}
                        </button>
                      );
                    })}
                    {!here.length && (
                      <button
                        type="button"
                        className="ax-tt-add"
                        aria-label={"Add period " + day + " " + slot.start}
                        onClick={() =>
                          onAdd({ day, start: slot.start, end: slot.end })
                        }
                      >
                        <AxIcon name="plus" size={14} />
                        Free
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <aside className="ax-load" aria-label="Teacher load this week">
        <h3>Teacher load</h3>
        <ul>
          {load.map(({ teacher, count }) => (
            <li key={teacher.id}>
              <span className="ax-avatar" aria-hidden="true">
                {initialsOf(teacher.name)}
              </span>
              <span className="ax-load-name">{teacher.name}</span>
              <span className="ax-load-bar" aria-hidden="true">
                <i style={{ width: (count / most) * 100 + "%" }} />
              </span>
              <b>{count}</b>
            </li>
          ))}
        </ul>
        <h3>Subjects</h3>
        <ul className="ax-legend">
          {school.subjects
            .filter((subject) =>
              sessions.some(
                (s) =>
                  byId(school.allocations, s.allocation)?.subject ===
                  subject.id,
              ),
            )
            .map((subject) => (
              <li key={subject.id}>
                <SubjectTag school={school} subject={subject.id} />
              </li>
            ))}
        </ul>
      </aside>
    </div>
  );
}

/* ---------- Class × subject coverage ---------- */

export function CoverageGrid({
  school,
  sections,
  rows,
  subjectFilter,
  onOpen,
  onAdd,
}: {
  school: AcademicSchool;
  sections: AcademicSchool["sections"];
  rows: Row[];
  subjectFilter?: string;
  onOpen: (id: string) => void;
  onAdd: (prefill: Row) => void;
}) {
  const subjects = school.subjects.filter(
    (item) => !subjectFilter || item.id === subjectFilter,
  );
  if (!sections.length || !subjects.length)
    return <p className="ax-empty">No classes or subjects match.</p>;
  return (
    <div className="ax-matrix-wrap">
      <table className="ax-matrix">
        <caption className="sr-only">
          Who teaches each subject per class
        </caption>
        <thead>
          <tr>
            <th scope="col">Class</th>
            {subjects.map((subject) => (
              <th scope="col" key={subject.id}>
                <SubjectTag school={school} subject={subject.id} />
              </th>
            ))}
            <th scope="col">Covered</th>
          </tr>
        </thead>
        <tbody>
          {sections.map((section) => {
            const covered = subjects.filter((subject) =>
              school.allocations.some(
                (a) => a.section === section.id && a.subject === subject.id,
              ),
            ).length;
            return (
              <tr key={section.id}>
                <th scope="row">
                  <ClassTag school={school} section={section.id} />
                </th>
                {subjects.map((subject) => {
                  const here = rows.filter(
                    (row) =>
                      row.section === section.id && row.subject === subject.id,
                  );
                  return (
                    <td key={subject.id}>
                      {here.map((row) => {
                        const periods = periodsOf(school, row.id).length;
                        const name =
                          byId(school.teachers, row.teacher)?.name ?? "—";
                        return (
                          <button
                            type="button"
                            className="ax-mx-cell"
                            key={row.id}
                            onClick={() => onOpen(row.id)}
                          >
                            <span className="ax-avatar" aria-hidden="true">
                              {initialsOf(name)}
                            </span>
                            <span>
                              <b>{name}</b>
                              {periods ? (
                                <small>{periods} a week</small>
                              ) : (
                                <small className="ax-warn-text">
                                  Not timetabled
                                </small>
                              )}
                            </span>
                          </button>
                        );
                      })}
                      {!here.length && (
                        <button
                          type="button"
                          className="ax-mx-add"
                          onClick={() =>
                            onAdd({ section: section.id, subject: subject.id })
                          }
                        >
                          <AxIcon name="plus" size={14} />
                          Assign
                        </button>
                      )}
                    </td>
                  );
                })}
                <td>
                  <span className="ax-meter" aria-hidden="true">
                    <i
                      style={{
                        width: (covered / subjects.length) * 100 + "%",
                      }}
                    />
                  </span>
                  <small className="ax-num">
                    {covered}/{subjects.length}
                  </small>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- Record modal bodies for every list except students ---------- */

function PeriodList({
  school,
  periods,
  show,
}: {
  school: AcademicSchool;
  periods: Session[];
  show: "class" | "teacher" | "both";
}) {
  if (!periods.length)
    return <p className="ax-empty">No periods on the timetable yet.</p>;
  return (
    <ul className="ax-list">
      {[...periods]
        .sort(
          (a, b) =>
            weekDays.indexOf(a.day) - weekDays.indexOf(b.day) ||
            a.start.localeCompare(b.start),
        )
        .map((s) => {
          const allocation = byId(school.allocations, s.allocation);
          const teacher = byId(school.teachers, allocation?.teacher)?.name;
          return (
            <li key={s.id}>
              <span className="ax-when">
                <b>{s.day.slice(0, 3)}</b>
                <small>{s.start}</small>
              </span>
              <span>
                <SubjectTag school={school} subject={allocation?.subject} />
                <small>
                  {[
                    show !== "teacher" &&
                      shortClass(school, allocation?.section),
                    show !== "class" && teacher,
                    s.start + "–" + s.end,
                    s.room,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
            </li>
          );
        })}
    </ul>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="ax-rsec">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

/** Header line and chips for the record modal. */
export function recordSummary(
  table: AcademicTable,
  school: AcademicSchool,
  row: Row,
): { sub: string; chips: [string, string][]; icon?: IconName } {
  switch (table) {
    case "teachers":
      return {
        sub: row.email,
        chips: [[row.status === "Active" ? "ok" : "idle", row.status]],
      };
    case "sections":
      return {
        sub: yearOf(school, row.id) + " · capacity " + row.capacity,
        chips: [[row.status === "Active" ? "ok" : "idle", row.status]],
        icon: "class",
      };
    case "subjects":
      return { sub: "Code " + row.code, chips: [], icon: "book" };
    case "allocations":
      return {
        sub:
          (byId(school.teachers, row.teacher)?.name ?? "—") +
          " · " +
          shortClass(school, row.section),
        chips: [
          periodsOf(school, row.id).length
            ? ["ok", periodsOf(school, row.id).length + " periods a week"]
            : ["warn", "Not timetabled"],
        ],
        icon: "teacher",
      };
    case "sessions": {
      const allocation = byId(school.allocations, row.allocation);
      return {
        sub:
          row.day +
          " · " +
          row.start +
          "–" +
          row.end +
          " · " +
          shortClass(school, allocation?.section),
        chips: findClashes(school).has(row.id)
          ? [["bad", "Clash"]]
          : [["ok", "No clash"]],
        icon: "clock",
      };
    }
    case "years":
      return {
        sub: row.start + " to " + row.end,
        chips: [[row.status === "Active" ? "ok" : "idle", row.status]],
        icon: "calendar",
      };
    case "guardians":
      return { sub: row.email, chips: [] };
    default:
      return { sub: "", chips: [] };
  }
}

/** Display name for the record modal header. */
export function recordName(
  table: AcademicTable,
  school: AcademicSchool,
  row: Row,
  fallback: string,
) {
  if (table === "allocations" || table === "sessions") {
    const allocation =
      table === "sessions" ? byId(school.allocations, row.allocation) : row;
    return byId(school.subjects, allocation?.subject)?.name ?? fallback;
  }
  if (table === "sections") return shortClass(school, row.id);
  return fallback;
}

export function RecordDetails({
  table,
  school,
  row,
}: {
  table: AcademicTable;
  school: AcademicSchool;
  row: Row;
}) {
  const tiles = (items: [string, string | number, ReactNode][]) => (
    <div className="ax-tiles">
      {items.map(([label, value, note]) => (
        <div className="ax-tile" key={label}>
          <small>{label}</small>
          <b>{value}</b>
          {note}
        </div>
      ))}
    </div>
  );
  const sessionsFor = (allocations: string[]) =>
    school.sessions.filter((s) => allocations.includes(s.allocation));

  if (table === "teachers") {
    const mine = school.allocations.filter((a) => a.teacher === row.id);
    const periods = sessionsFor(mine.map((a) => a.id));
    const leads = school.sections.filter((s) => s.coordinator === row.id);
    return (
      <>
        {tiles([
          [
            "Classes",
            new Set(mine.map((a) => a.section)).size,
            <Chip tone="info" key="c">
              Teaching
            </Chip>,
          ],
          [
            "Subjects",
            new Set(mine.map((a) => a.subject)).size,
            <Chip tone="idle" key="s">
              Allocated
            </Chip>,
          ],
          [
            "Periods a week",
            periods.length,
            <Chip tone="idle" key="p">
              {hours(periods.reduce((n, s) => n + duration(s), 0))}
            </Chip>,
          ],
          [
            "Coordinator of",
            leads.length,
            <Chip tone={leads.length ? "ok" : "idle"} key="l">
              {leads.map((s) => s.grade + " · " + s.name).join(", ") || "None"}
            </Chip>,
          ],
        ])}
        <Section title="Teaches">
          <ul className="ax-list">
            {mine.length ? (
              mine.map((a) => (
                <li key={a.id}>
                  <SubjectTag school={school} subject={a.subject} />
                  <ClassTag school={school} section={a.section} />
                  <Chip tone={periodsOf(school, a.id).length ? "ok" : "warn"}>
                    {periodsOf(school, a.id).length
                      ? periodsOf(school, a.id).length + " a week"
                      : "Not timetabled"}
                  </Chip>
                </li>
              ))
            ) : (
              <li className="ax-empty">No allocations yet.</li>
            )}
          </ul>
        </Section>
        <Section title="Week">
          <PeriodList school={school} periods={periods} show="class" />
        </Section>
        {row.availability && (
          <Section title="Availability">
            <p className="ax-note">{row.availability}</p>
          </Section>
        )}
      </>
    );
  }

  if (table === "sections") {
    const students = school.enrollments.filter(
      (e) => e.section === row.id && e.status === "Enrolled",
    );
    const mine = school.allocations.filter((a) => a.section === row.id);
    const periods = sessionsFor(mine.map((a) => a.id));
    const capacity = Number(row.capacity || 0);
    return (
      <>
        {tiles([
          [
            "Students",
            students.length + " / " + (capacity || "—"),
            <Chip
              tone={capacity && students.length >= capacity ? "warn" : "ok"}
              key="s"
            >
              {capacity
                ? Math.max(0, capacity - students.length) + " seats free"
                : "No limit"}
            </Chip>,
          ],
          [
            "Subjects",
            new Set(mine.map((a) => a.subject)).size,
            <Chip tone="idle" key="b">
              of {school.subjects.length}
            </Chip>,
          ],
          [
            "Periods a week",
            periods.length,
            <Chip tone="idle" key="p">
              {hours(periods.reduce((n, s) => n + duration(s), 0))}
            </Chip>,
          ],
          [
            "Coordinator",
            byId(school.teachers, row.coordinator)?.name ?? "—",
            <Chip tone={row.coordinator ? "ok" : "warn"} key="c">
              {row.coordinator ? "Assigned" : "Not set"}
            </Chip>,
          ],
        ])}
        <Section title="Subjects and teachers">
          <ul className="ax-list">
            {school.subjects.map((subject) => {
              const a = mine.find((item) => item.subject === subject.id);
              return (
                <li key={subject.id}>
                  <SubjectTag school={school} subject={subject.id} />
                  {a ? (
                    <Person
                      name={byId(school.teachers, a.teacher)?.name ?? "—"}
                    />
                  ) : (
                    <Chip tone="warn">No teacher</Chip>
                  )}
                </li>
              );
            })}
          </ul>
        </Section>
        <Section title="Students">
          <ul className="ax-list ax-list-grid">
            {students.length ? (
              students.map((e) => (
                <li key={e.id}>
                  <Person
                    name={byId(school.students, e.student)?.name ?? "—"}
                    small={byId(school.students, e.student)?.code}
                  />
                </li>
              ))
            ) : (
              <li className="ax-empty">No students enrolled.</li>
            )}
          </ul>
        </Section>
      </>
    );
  }

  if (table === "subjects") {
    const mine = school.allocations.filter((a) => a.subject === row.id);
    const periods = sessionsFor(mine.map((a) => a.id));
    return (
      <>
        {tiles([
          [
            "Classes",
            new Set(mine.map((a) => a.section)).size,
            <Chip tone="info" key="c">
              Taught in
            </Chip>,
          ],
          [
            "Teachers",
            new Set(mine.map((a) => a.teacher)).size,
            <Chip tone="idle" key="t">
              Allocated
            </Chip>,
          ],
          [
            "Periods a week",
            periods.length,
            <Chip tone="idle" key="p">
              {hours(periods.reduce((n, s) => n + duration(s), 0))}
            </Chip>,
          ],
        ])}
        <Section title="Who teaches it">
          <ul className="ax-list">
            {mine.length ? (
              mine.map((a) => (
                <li key={a.id}>
                  <Person
                    name={byId(school.teachers, a.teacher)?.name ?? "—"}
                  />
                  <ClassTag school={school} section={a.section} />
                </li>
              ))
            ) : (
              <li className="ax-empty">Not allocated to any class.</li>
            )}
          </ul>
        </Section>
        <Section title="Week">
          <PeriodList school={school} periods={periods} show="both" />
        </Section>
      </>
    );
  }

  if (table === "allocations") {
    const periods = periodsOf(school, row.id);
    const minutes = periods.reduce((n, s) => n + duration(s), 0);
    return (
      <>
        {tiles([
          [
            "Teacher",
            byId(school.teachers, row.teacher)?.name ?? "—",
            <Chip tone="idle" key="t">
              {byId(school.teachers, row.teacher)?.status ?? ""}
            </Chip>,
          ],
          [
            "Class",
            shortClass(school, row.section),
            <Chip tone="info" key="c">
              {yearOf(school, row.section)}
            </Chip>,
          ],
          [
            "Periods a week",
            periods.length,
            <Chip tone={periods.length ? "ok" : "warn"} key="p">
              {periods.length ? hours(minutes) : "Add periods"}
            </Chip>,
          ],
        ])}
        <Section title="Timetable">
          <PeriodList school={school} periods={periods} show="both" />
        </Section>
      </>
    );
  }

  if (table === "sessions") {
    const allocation = byId(school.allocations, row.allocation);
    const reasons = findClashes(school).get(row.id);
    return (
      <>
        {tiles([
          [
            "Day",
            row.day,
            <Chip tone="idle" key="d">
              Every week
            </Chip>,
          ],
          [
            "Time",
            row.start + "–" + row.end,
            <Chip tone="idle" key="t">
              {duration(row as unknown as Session)} min
            </Chip>,
          ],
          [
            "Room",
            row.room || "—",
            <Chip tone="idle" key="r">
              Room or online
            </Chip>,
          ],
          [
            "Clash check",
            reasons ? reasons.length : "None",
            <Chip tone={reasons ? "bad" : "ok"} key="k">
              {reasons ? reasons.join(", ") : "All clear"}
            </Chip>,
          ],
        ])}
        <dl className="ax-kv">
          <dt>Subject</dt>
          <dd>
            <SubjectTag school={school} subject={allocation?.subject} />
          </dd>
          <dt>Teacher</dt>
          <dd>{byId(school.teachers, allocation?.teacher)?.name ?? "—"}</dd>
          <dt>Class</dt>
          <dd>{shortClass(school, allocation?.section)}</dd>
        </dl>
      </>
    );
  }

  if (table === "years") {
    const sections = school.sections.filter((s) => s.year === row.id);
    return (
      <>
        {tiles([
          [
            "Classes",
            sections.length,
            <Chip tone="idle" key="c">
              This year
            </Chip>,
          ],
          [
            "Students",
            school.enrollments.filter(
              (e) =>
                sections.some((s) => s.id === e.section) &&
                e.status === "Enrolled",
            ).length,
            <Chip tone="ok" key="s">
              Enrolled
            </Chip>,
          ],
          [
            "Status",
            row.status,
            <Chip tone={row.status === "Active" ? "ok" : "idle"} key="st">
              {row.start} → {row.end}
            </Chip>,
          ],
        ])}
        <Section title="Classes">
          <ul className="ax-list ax-list-grid">
            {sections.map((s) => (
              <li key={s.id}>
                <ClassTag school={school} section={s.id} />
              </li>
            ))}
          </ul>
        </Section>
      </>
    );
  }

  if (table === "guardians") {
    const links = school.links.filter((l) => l.guardian === row.id);
    return (
      <Section title="Children">
        <ul className="ax-list">
          {links.length ? (
            links.map((l) => (
              <li key={l.id}>
                <Person
                  name={byId(school.students, l.student)?.name ?? "—"}
                  small={l.relationship}
                />
                {l.primary === "Yes" && <Chip tone="ok">Primary contact</Chip>}
              </li>
            ))
          ) : (
            <li className="ax-empty">No children linked.</li>
          )}
        </ul>
      </Section>
    );
  }
  return null;
}
