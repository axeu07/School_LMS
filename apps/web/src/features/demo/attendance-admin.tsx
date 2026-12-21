"use client";

/* School admin's Attendance page: tabs instead of one long scroll.
   Read-only: marking stays with teachers (AttendanceWorkspace). */

import { useState } from "react";
import type { AcademicSchool, Attendance } from "@/services/academic-model";
import type { AssignmentActor } from "@/services/assignment-model";
import { attendancePercentage } from "@/services/attendance-model";
import { approvedLeaveOn, leaveSchool } from "@/services/leave-model";
import { useLeaveState } from "@/services/leave-store";
import { Icon as AxIcon } from "@/components/icons/icon";
import {
  StudentAttendanceCalendar,
  TeacherAttendanceCalendar,
} from "./attendance-heatmap";
import { CheckInLogPanel } from "@/features/staff/check-in-log";
import { useSectionAllowed } from "./school-modules";
import { ClassTag, Person, Tiles, initialsOf } from "./academic-views";

type Tab = "overview" | "students" | "teachers" | "checkins" | "register";
const tabs: [
  Tab,
  string,
  "chart" | "students" | "teacher" | "attend" | "calendar",
][] = [
  ["overview", "Overview", "chart"],
  ["students", "Students", "students"],
  ["teachers", "Teachers", "teacher"],
  ["checkins", "Check-in logs", "attend"],
  ["register", "Daily register", "calendar"],
];

const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/** "2026-11-20" → "Fri, 20 Nov". */
const niceDate = (date: string) => {
  const d = new Date(date + "T00:00:00");
  return weekday[d.getDay()] + ", " + d.getDate() + " " + month[d.getMonth()];
};
const tone = (value?: number) =>
  value === undefined
    ? "idle"
    : value < 75
      ? "bad"
      : value < 85
        ? "warn"
        : "ok";

function Meter({ value }: { value?: number }) {
  if (value === undefined) return <span className="ax-muted">No record</span>;
  return (
    <span className="ax-cellmeter" data-tone={tone(value)}>
      <span className="ax-meter" aria-hidden="true">
        <i style={{ width: value + "%" }} />
      </span>
      <b className="ax-num">{value}%</b>
    </span>
  );
}

export function AdminAttendance({
  school,
  actor,
}: {
  school: AcademicSchool;
  actor: AssignmentActor;
}) {
  const [tab, setTab] = useState<Tab>("overview");
  const [section, setSection] = useState("");
  const [student, setStudent] = useState("");
  const [teacher, setTeacher] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({
    key: "date",
    dir: -1,
  });
  const leave = leaveSchool(useLeaveState(), actor.school);
  // Check-ins need the same access as Staff Attendance.
  const seesLogs = useSectionAllowed("school-admin")("staff-attendance");

  const records = school.attendance.filter(
    (item) => !section || item.section === section,
  );
  const onlyFor = (id: string) =>
    school.attendance.flatMap((item) =>
      item.marks[id] ? [{ ...item, marks: { [id]: item.marks[id] } }] : [],
    );
  const sectionOf = (id: string) =>
    school.enrollments.find(
      (item) => item.student === id && item.status === "Enrolled",
    )?.section;
  const students = school.students.filter((item) => {
    const own = sectionOf(item.id);
    return own && (!section || own === section);
  });
  const staff = school.teachers.filter((item) => item.status === "Active");
  const pickedStudent = students.some((item) => item.id === student)
    ? student
    : (students[0]?.id ?? "");
  const pickedTeacher = staff.some((item) => item.id === teacher)
    ? teacher
    : (staff[0]?.id ?? "");

  const count = (list: Attendance[], status: string) =>
    list.reduce(
      (sum, item) =>
        sum +
        Object.values(item.marks).filter((mark) => mark === status).length,
      0,
    );
  const excused = (item: Attendance) =>
    Object.entries(item.marks).filter(
      ([id, mark]) =>
        mark === "Absent" && approvedLeaveOn(leave, "student", id, item.date),
    ).length;
  const overall = attendancePercentage(records);
  const absences = count(records, "Absent");
  const excusedTotal = records.reduce((sum, item) => sum + excused(item), 0);
  const studentRates = students
    .map((item) => ({
      student: item,
      rate: attendancePercentage(onlyFor(item.id)),
      absent: count(onlyFor(item.id), "Absent"),
    }))
    .sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101));
  const low = studentRates.filter((item) => (item.rate ?? 100) < 75);
  const days = new Set(records.map((item) => item.date)).size;
  const sections = school.sections.filter(
    (item) => !section || item.id === section,
  );

  const open = (id: string) => {
    setStudent(id);
    setTab("students");
  };

  const registerValue = (item: Attendance, key: string) => {
    switch (key) {
      case "date":
        return item.date;
      case "class":
        return school.sections.find((s) => s.id === item.section)?.grade ?? "";
      case "rate":
        return attendancePercentage([item]) ?? -1;
      default:
        return count([item], key);
    }
  };
  const register = [...records].sort((a, b) => {
    const x = registerValue(a, sort.key);
    const y = registerValue(b, sort.key);
    return (
      (typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y), undefined, { numeric: true })) *
      sort.dir
    );
  });
  const head = (key: string, text: string) => (
    <th
      scope="col"
      aria-sort={
        sort.key === key
          ? sort.dir === 1
            ? "ascending"
            : "descending"
          : undefined
      }
    >
      <button
        type="button"
        className="ax-sort"
        data-on={sort.key === key || undefined}
        onClick={() =>
          setSort((current) => ({
            key,
            dir: current.key === key ? (current.dir === 1 ? -1 : 1) : 1,
          }))
        }
      >
        {text}
        <AxIcon
          name={sort.key === key ? (sort.dir === 1 ? "up" : "down") : "sort"}
          size={13}
        />
      </button>
    </th>
  );

  return (
    <div className="academic-workspace ax-attendance">
      <nav className="segmented-tabs ax-tabs ax-folder" aria-label="Attendance">
        {tabs
          .filter(([key]) => key !== "checkins" || seesLogs)
          .map(([key, text, icon]) => (
            <button
              key={key}
              type="button"
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
            >
              <AxIcon name={icon} size={16} />
              {text}
              {key === "students" && low.length > 0 && (
                <span className="tab-count ax-tab-alert">{low.length}</span>
              )}
            </button>
          ))}
      </nav>
      {tab !== "checkins" && (
        <div className="academic-toolbar">
          <label>
            Class{" "}
            <select
              value={section}
              onChange={(event) => setSection(event.target.value)}
            >
              <option value="">All classes</option>
              {school.sections.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.grade} · {item.name}
                </option>
              ))}
            </select>
          </label>
          {tab === "students" && (
            <label>
              Student{" "}
              <select
                value={pickedStudent}
                onChange={(event) => setStudent(event.target.value)}
              >
                {students.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {tab === "teachers" && (
            <label>
              Teacher{" "}
              <select
                value={pickedTeacher}
                onChange={(event) => setTeacher(event.target.value)}
              >
                {staff.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <span className="ax-muted ax-toolbar-note">
            Late counts as attended
          </span>
        </div>
      )}

      {tab === "overview" && (
        <>
          <Tiles
            tiles={[
              {
                label: "Attendance",
                value: overall === undefined ? "—" : overall + "%",
                note:
                  overall === undefined
                    ? "Not recorded"
                    : overall < 85
                      ? "Below 85% target"
                      : "On target",
                tone: tone(overall),
                icon: "attend",
              },
              {
                label: "Days recorded",
                value: days,
                note: records.length + " class registers",
                tone: "info",
                icon: "calendar",
              },
              {
                label: "Absences",
                value: absences,
                note: excusedTotal + " on approved leave",
                tone: absences ? "warn" : "ok",
                icon: "alert",
              },
              {
                label: "Below 75%",
                value: low.length,
                note: low.length ? "Need follow-up" : "None",
                tone: low.length ? "bad" : "ok",
                icon: "students",
              },
            ]}
          />
          <div className="ax-att-grid">
            <section className="ax-panel">
              <header className="ax-panel-head">
                <b>By class</b>
              </header>
              <table className="ax-simple">
                <thead>
                  <tr>
                    <th scope="col">Class</th>
                    <th scope="col">Attendance</th>
                    <th scope="col">Absences</th>
                    <th scope="col">Last register</th>
                  </tr>
                </thead>
                <tbody>
                  {sections.map((item) => {
                    const own = school.attendance.filter(
                      (record) => record.section === item.id,
                    );
                    const last = own
                      .map((r) => r.date)
                      .sort()
                      .at(-1);
                    return (
                      <tr key={item.id}>
                        <td>
                          <ClassTag school={school} section={item.id} />
                        </td>
                        <td>
                          <Meter value={attendancePercentage(own)} />
                        </td>
                        <td className="ax-num">{count(own, "Absent")}</td>
                        <td>
                          {last ? (
                            niceDate(last)
                          ) : (
                            <span className="ax-chip ax-warn">
                              Never marked
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
            <section className="ax-panel">
              <header className="ax-panel-head">
                <b>Lowest attendance</b>
                <span className="ax-muted">Open a student to see the year</span>
              </header>
              <ul className="ax-rank">
                {studentRates.slice(0, 6).map((item) => (
                  <li key={item.student.id}>
                    <button type="button" onClick={() => open(item.student.id)}>
                      <Person
                        name={item.student.name}
                        small={
                          ClassTagText(school, sectionOf(item.student.id)) +
                          " · " +
                          item.absent +
                          " absent"
                        }
                      />
                      <Meter value={item.rate} />
                    </button>
                  </li>
                ))}
                {!studentRates.length && (
                  <li className="ax-empty">No students in this class.</li>
                )}
              </ul>
            </section>
          </div>
        </>
      )}

      {tab === "students" && pickedStudent && (
        <section className="ax-panel ax-pad">
          <header className="ax-cal-head">
            <span className="ax-avatar ax-avatar-md" aria-hidden="true">
              {initialsOf(
                students.find((item) => item.id === pickedStudent)?.name,
              )}
            </span>
            <div>
              <b>{students.find((item) => item.id === pickedStudent)?.name}</b>
              <small>{ClassTagText(school, sectionOf(pickedStudent))}</small>
            </div>
          </header>
          <StudentAttendanceCalendar
            school={school}
            schoolId={actor.school}
            student={pickedStudent}
            section={sectionOf(pickedStudent)}
          />
        </section>
      )}

      {tab === "teachers" && pickedTeacher && (
        <section className="ax-panel ax-pad">
          <header className="ax-cal-head">
            <span className="ax-avatar ax-avatar-md" aria-hidden="true">
              {initialsOf(
                staff.find((item) => item.id === pickedTeacher)?.name,
              )}
            </span>
            <div>
              <b>{staff.find((item) => item.id === pickedTeacher)?.name}</b>
              <small>Teacher</small>
            </div>
          </header>
          <TeacherAttendanceCalendar
            school={school}
            schoolId={actor.school}
            teacher={pickedTeacher}
          />
        </section>
      )}
      {tab === "teachers" && pickedTeacher && seesLogs && (
        <CheckInLogPanel school={school} person={pickedTeacher} />
      )}

      {tab === "checkins" && seesLogs && <CheckInLogPanel school={school} />}

      {tab === "register" && (
        <section className="ax-panel">
          <div className="academic-table">
            <table>
              <caption className="sr-only">
                Class registers. Excused counts absences covered by approved
                leave.
              </caption>
              <thead>
                <tr>
                  {head("date", "Date")}
                  {head("class", "Class")}
                  {head("rate", "Attendance")}
                  {head("Present", "Present")}
                  {head("Late", "Late")}
                  {head("Absent", "Absent")}
                  <th scope="col">Excused</th>
                </tr>
              </thead>
              <tbody>
                {register.map((item) => (
                  <tr key={item.section + item.date}>
                    <td>
                      <b>{niceDate(item.date)}</b>
                    </td>
                    <td>
                      <ClassTag school={school} section={item.section} />
                    </td>
                    <td>
                      <Meter value={attendancePercentage([item])} />
                    </td>
                    <td className="ax-num">{count([item], "Present")}</td>
                    <td className="ax-num">{count([item], "Late")}</td>
                    <td>
                      {count([item], "Absent") ? (
                        <span className="ax-chip ax-bad">
                          {count([item], "Absent")}
                        </span>
                      ) : (
                        <span className="ax-num">0</span>
                      )}
                    </td>
                    <td className="ax-num">{excused(item) || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!register.length && (
            <p className="ax-empty">No registers for this class yet.</p>
          )}
          <p className="ax-foot">{register.length} registers</p>
        </section>
      )}
    </div>
  );
}

function ClassTagText(school: AcademicSchool, section?: string) {
  const row = school.sections.find((item) => item.id === section);
  return row ? row.grade + " · " + row.name : "Not enrolled";
}
