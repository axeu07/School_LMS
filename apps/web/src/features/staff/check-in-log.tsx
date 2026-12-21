"use client";

import { useEffect, useMemo, useState } from "react";
import { useDemo } from "@/features/demo/demo-context";
import { useAttendanceRange } from "@/features/demo/attendance-heatmap";
import { Note, Pill } from "@/features/preschool/ui";
import type { AcademicSchool } from "@/services/academic-model";
import { teacherAttendanceDays } from "@/services/attendance-calendar";
import {
  demoCheckInStore,
  demoSampleMarks,
  demoSchoolOf,
} from "@/services/check-in-demo";
import { metresLabel } from "@/services/care/check-in-rules";
import { leaveSchool } from "@/services/leave-model";
import { useLeaveState } from "@/services/leave-store";
import { useLocalStore } from "@/services/local-store";
import type {
  CheckInLog,
  CheckInView,
  Punch,
  WorkPerson,
} from "@/services/server-check-in";
import type { StaffMark } from "@/services/server-staff";
import type { SchoolId } from "@/types/demo";
import { Proof } from "./check-in";
import { clock12, durationLabel, spanMinutes } from "./shift-dial";
import { sampleStaffView } from "./staff-demo";
import { dayLabel, Gate, monthLabel, statusTone } from "./staff-shared";
import { useCheckIn } from "./use-check-in";

/* Operations → Attendance: when every teacher and support staff member
   checked in and out, a month at a time. Read-only; corrections are made in
   Staff → Staff Attendance. */

type Who = "all" | WorkPerson["kind"];
const rowsAtFirst = 100;

/** A client school's month from the server. */
function useServerLog(
  client: boolean,
  month: string,
  load: (month: string) => Promise<CheckInLog>,
) {
  const [state, setState] = useState<{
    month: string;
    log?: CheckInLog;
    error?: string;
  }>({ month: "" });
  useEffect(() => {
    if (!client || !month) return;
    let live = true;
    load(month)
      .then((log) => live && setState({ month, log }))
      .catch(
        (error: Error) => live && setState({ month, error: error.message }),
      );
    return () => {
      live = false;
    };
  }, [client, month, load]);
  return state.month === month ? state : { month };
}

/**
 * A demo school's month: the check-ins made on this device, and sample times
 * for the days before today of this month, so the page isn't empty.
 */
function useDemoLog(
  view: CheckInView | undefined,
  month: string,
  school: AcademicSchool,
): CheckInLog {
  const { schoolId } = useDemo();
  const state = demoSchoolOf(useLocalStore(demoCheckInStore), schoolId);
  const leave = leaveSchool(useLeaveState(), schoolId as SchoolId);
  const { holidays } = useAttendanceRange(school, schoolId as SchoolId);
  if (!view) return { marks: [], punches: [] };
  const real = state.marks.filter((mark) => mark.date.startsWith(month));
  const sample: StaffMark[] = [];
  if (month === view.today.slice(0, 7)) {
    const days = Array.from(
      { length: Number(view.today.slice(8)) - 1 },
      (_, index) => month + "-" + String(index + 1).padStart(2, "0"),
    );
    // The same sample the Staff Attendance page shows.
    for (const date of days)
      sample.push(...sampleStaffView("school-admin", date).day);
    if (days.length)
      for (const person of view.people)
        if (person.kind === "teacher")
          sample.push(
            ...demoSampleMarks(
              state,
              person,
              // The same days as the teacher's calendar above.
              teacherAttendanceDays(
                leave,
                person.id,
                holidays,
                days[0],
                days.at(-1)!,
                view.today,
              ),
            ),
          );
  }
  return {
    marks: [
      ...sample.filter(
        (mark) =>
          !real.some(
            (own) => own.member === mark.member && own.date === mark.date,
          ),
      ),
      ...real,
    ],
    punches: state.punches.filter((punch) => punch.date.startsWith(month)),
  };
}

function Time({ time, missing }: { time: string; missing: string }) {
  return time ? (
    <b className="check-in-time">{clock12(time)}</b>
  ) : (
    <span className="ax-muted">{missing}</span>
  );
}

function Place({ punches }: { punches: Punch[] }) {
  const at = punches[0];
  if (!at) return null;
  return (
    <small className="ax-muted">
      {at.campus
        ? at.campus + " · " + metresLabel(at.distance ?? 0)
        : at.located
          ? "No campus set"
          : "No location"}
    </small>
  );
}

/** The log of one teacher (`person`), or of everyone, with filters. */
export function CheckInLogPanel({
  school,
  person,
}: {
  school: AcademicSchool;
  person?: string;
}) {
  const { client, view, error, actions } = useCheckIn();
  const [picked, setPicked] = useState("");
  const [who, setWho] = useState<Who>("all");
  const [chosen, setChosen] = useState("");
  const [limit, setLimit] = useState(rowsAtFirst);
  const month = picked || (view?.today.slice(0, 7) ?? "");
  const server = useServerLog(client, month, actions.log);
  const demo = useDemoLog(client ? undefined : view, month, school);
  const log = client ? server.log : demo;
  const people = useMemo(
    () => new Map(view?.people.map((item) => [item.id, item])),
    [view?.people],
  );
  return (
    <Gate view={view} error={error ?? server.error}>
      {(view) => {
        const list = view.people.filter(
          (item) => who === "all" || item.kind === who,
        );
        const only =
          person ?? (list.some((item) => item.id === chosen) ? chosen : "");
        const rows = (log?.marks ?? [])
          .filter((mark) => {
            const item = people.get(mark.member);
            return only
              ? mark.member === only
              : !!item && (who === "all" || item.kind === who);
          })
          .sort(
            (a, b) =>
              b.date.localeCompare(a.date) ||
              (people.get(a.member)?.name ?? "").localeCompare(
                people.get(b.member)?.name ?? "",
              ),
          );
        const late = rows.filter((mark) => mark.status === "Late").length;
        const absent = rows.filter((mark) => mark.status === "Absent").length;
        return (
          <section className="ax-panel check-in-log">
            <header className="ax-panel-head">
              <b>Check-in and check-out log</b>
              <span className="ax-muted">
                {rows.length} {rows.length === 1 ? "day" : "days"} · {late} late
                · {absent} absent
              </span>
              <span className="check-in-log-tools">
                {!person && (
                  <>
                    <select
                      aria-label="Show"
                      value={who}
                      onChange={(event) => {
                        setWho(event.target.value as Who);
                        setLimit(rowsAtFirst);
                      }}
                    >
                      <option value="all">Teachers and staff</option>
                      <option value="teacher">Teachers</option>
                      <option value="staff">Support staff</option>
                    </select>
                    <select
                      aria-label="Person"
                      value={only}
                      onChange={(event) => {
                        setChosen(event.target.value);
                        setLimit(rowsAtFirst);
                      }}
                    >
                      <option value="">Everyone</option>
                      {list.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                <input
                  type="month"
                  aria-label="Month of the log"
                  value={month}
                  max={view.today.slice(0, 7)}
                  onChange={(event) => {
                    if (event.target.value) setPicked(event.target.value);
                    setLimit(rowsAtFirst);
                  }}
                />
              </span>
            </header>
            {!client && (
              <Note>
                Sample data: earlier days this month are examples. Check-ins
                made on this device are real and replace them.
              </Note>
            )}
            {!log ? (
              <p className="ax-empty" role="status">
                Loading…
              </p>
            ) : rows.length ? (
              <div className="academic-table">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      {!person && <th scope="col">Name</th>}
                      <th scope="col">Check in</th>
                      <th scope="col">Check out</th>
                      <th scope="col">Worked</th>
                      <th scope="col">Status</th>
                      <th scope="col">Where</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, limit).map((mark) => {
                      const item = people.get(mark.member);
                      const punches = log.punches.filter(
                        (punch) =>
                          punch.member === mark.member &&
                          punch.date === mark.date,
                      );
                      return (
                        <tr key={mark.member + mark.date}>
                          <td>
                            <b>{dayLabel(mark.date)}</b>
                          </td>
                          {!person && (
                            <td>
                              <b>{item?.name}</b>
                              <br />
                              <small className="ax-muted">{item?.job}</small>
                            </td>
                          )}
                          <td>
                            <Time time={mark.checkIn} missing="—" />
                          </td>
                          <td>
                            <Time
                              time={mark.checkOut}
                              missing={
                                !mark.checkIn
                                  ? "—"
                                  : mark.date === view.today
                                    ? "Still in"
                                    : "Not checked out"
                              }
                            />
                          </td>
                          <td>
                            {mark.checkIn && mark.checkOut
                              ? durationLabel(
                                  spanMinutes(mark.checkIn, mark.checkOut),
                                )
                              : "—"}
                          </td>
                          <td>
                            <Pill tone={statusTone[mark.status]}>
                              {mark.status}
                            </Pill>
                            {(mark.reason || mark.note) && (
                              <small className="check-in-log-why ax-muted">
                                {[mark.reason, mark.note]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </small>
                            )}
                          </td>
                          <td>
                            {punches.length ? (
                              <>
                                <Place punches={punches} />
                                <Proof
                                  name={item?.name ?? "this person"}
                                  punches={punches}
                                  load={actions.photo}
                                />
                              </>
                            ) : (
                              <small className="ax-muted">
                                {mark.self === false
                                  ? "Marked by the office"
                                  : "—"}
                              </small>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="ax-empty">
                No check-ins recorded in {monthLabel(month)}.
              </p>
            )}
            {rows.length > limit && (
              <p className="ax-foot">
                Showing {limit} of {rows.length}
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setLimit(limit + 200)}
                >
                  Show more
                </button>
              </p>
            )}
          </section>
        );
      }}
    </Gate>
  );
}
