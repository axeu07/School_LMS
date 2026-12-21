"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  Clock,
  IndianRupee,
  LogIn,
  Pencil,
  Plus,
  ReceiptText,
  Scale,
  UserCheck,
  UserCog,
  Users,
} from "lucide-react";
import { useDemo } from "@/features/demo/demo-context";
import { roleHref } from "@/features/demo/navigation";
import { PageHeader } from "@/features/demo/page-header";
import { useIsClientSchool } from "@/features/demo/school-modules";
import { useToast } from "@/features/demo/toast";
import {
  Avatar,
  Card,
  Empty,
  Modal,
  Note,
  Pill,
  Stat,
  type Tone,
} from "@/features/preschool/ui";
import {
  staffServer,
  staffStatuses,
  useServerStaff,
  type Payslip,
  type StaffAccount,
  type StaffInput,
  type StaffMark,
  type StaffMember,
  type StaffStatus,
  type StaffView,
} from "@/services/server-staff";
import {
  demoCheckInStore,
  demoOwnHours,
  demoSchoolOf,
  type DemoCheckIns,
} from "@/services/check-in-demo";
import { useLocalStore } from "@/services/local-store";
import { RulesInWords } from "./attendance-settings";
import { DayResult, MyDays, Proof } from "./check-in";
import { DayCard, MyDayCard } from "./day-card";
import { MarkCard } from "./mark-card";
import { sampleStaffView } from "./staff-demo";
import { dayLabel, Gate, monthLabel, useAct } from "./staff-shared";
import { useCheckIn } from "./use-check-in";
import { MyTasksCard, useOpenTaskCount } from "./task-pages";

/* ---------- Shared ---------- */

const rupees = (value: number) => "₹" + value.toLocaleString("en-IN");
const accountLabel: Record<StaffAccount, [string, Tone]> = {
  active: ["Signed in", "good"],
  invited: ["Invited", "info"],
  confirming: ["Awaiting acceptance", "info"],
  "not-invited": ["Not invited", "muted"],
  "no-email": ["No email: can't sign in", "muted"],
};
const shiftOf = (member: StaffMember) =>
  member.shiftStart && member.shiftEnd
    ? member.shiftStart + "–" + member.shiftEnd
    : member.shiftStart || "School hours";

/**
 * The server's view for a client school, or the demo sample with the
 * check-ins made on this device. `date` picks the demo's day.
 */
function useStaff(date?: string) {
  const client = useIsClientSchool();
  const { role, schoolId } = useDemo();
  const server = useServerStaff(client);
  const state = demoSchoolOf(useLocalStore(demoCheckInStore), schoolId);
  return {
    client,
    view: client ? server.view : withDevice(sampleStaffView(role, date), state),
    error: client ? server.error : undefined,
  };
}

/** The sample with the check-ins and hours saved on this device in place. */
function withDevice(view: StaffView, state: DemoCheckIns): StaffView {
  const merge = (sample: StaffMark[], own: StaffMark[]) => [
    ...sample.filter(
      (a) => !own.some((b) => a.member === b.member && a.date === b.date),
    ),
    ...own,
  ];
  const known = state.marks.filter((mark) =>
    view.staff.some((member) => member.id === mark.member),
  );
  return {
    ...view,
    staff: view.staff.map((member) => {
      const { start, end } = demoOwnHours(state, {
        id: member.id,
        start: member.shiftStart,
        end: member.shiftEnd,
      });
      return { ...member, shiftStart: start, shiftEnd: end };
    }),
    day: merge(
      view.day,
      known.filter(
        (mark) => view.scope === "office" && mark.date === view.date,
      ),
    ),
    monthMarks: merge(
      view.monthMarks,
      known.filter(
        (mark) => view.scope === "self" && mark.date.startsWith(view.month),
      ),
    ),
  };
}

function SampleNote({ client }: { client: boolean }) {
  if (client) return null;
  return (
    <Note>
      Sample data. For a client school, support staff, their attendance and
      payroll are saved on the LessonBox server.
    </Note>
  );
}

/* ---------- School Admin / Teacher: Support Staff ---------- */

const blank: StaffInput = {
  name: "",
  email: "",
  phone: "",
  designation: "",
  employeeCode: "",
  joinedOn: "",
  active: true,
};

export function SupportStaffPage() {
  const { client, view, error } = useStaff();
  const { toast, busy, act } = useAct(client);
  const [editing, setEditing] = useState<StaffInput | null>(null);
  return (
    <Gate view={view} error={error}>
      {(view) => {
        if (view.scope === "directory") return <Directory view={view} />;
        const active = view.staff.filter((item) => item.status === "Active");
        const present = view.day.filter((mark) =>
          ["Present", "Late", "Half day"].includes(mark.status),
        ).length;
        const notSignedIn = active.filter(
          (item) => item.account && item.account !== "active",
        ).length;
        const save = (event: FormEvent) => {
          event.preventDefault();
          if (!editing) return;
          const input: StaffInput = {
            ...editing,
            monthlySalary: view.canPayroll
              ? Number(editing.monthlySalary ?? 0)
              : undefined,
          };
          void act(
            () => staffServer.save(input, { date: view.date }),
            editing.id
              ? "Saved."
              : input.email
                ? "Added. They've been emailed an invite to set a password."
                : "Added. Add an email so they can sign in.",
          ).then((ok) => ok && setEditing(null));
        };
        return (
          <div className="pk-stack">
            {toast.element}
            <SampleNote client={client} />
            <div className="pk-stats">
              <Stat icon={Users} label="Active staff" value={active.length} />
              <Stat
                icon={UserCheck}
                label="At work today"
                value={present + " / " + active.length}
                tone={present === active.length ? "good" : undefined}
              />
              <Stat
                icon={LogIn}
                label="Not signed in yet"
                value={notSignedIn}
                hint="Invited by email when added"
                tone={notSignedIn ? "warn" : "good"}
              />
            </div>
            <Card
              title="Support staff"
              icon={UserCog}
              subtitle="Guards, wardens, caretakers and other non-teaching staff. Each gets their own Staff sign-in for attendance, payslips and tasks."
              actions={
                view.canManage && (
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => setEditing({ ...blank })}
                  >
                    <Plus size={16} aria-hidden="true" /> Add staff
                  </button>
                )
              }
            >
              {view.staff.length ? (
                <div className="table-scroll">
                  <table className="pk-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Job</th>
                        <th>Shift</th>
                        <th>Joined</th>
                        {view.canPayroll && <th>Salary</th>}
                        <th>Sign-in</th>
                        <th>Status</th>
                        {view.canManage && <th aria-label="Actions" />}
                      </tr>
                    </thead>
                    <tbody>
                      {view.staff.map((member) => (
                        <tr key={member.id}>
                          <td>
                            <span className="pk-row">
                              <Avatar name={member.name} size={30} />
                              <span>
                                <strong>{member.name}</strong>
                                <br />
                                <small className="pk-muted">
                                  {[
                                    member.employeeCode,
                                    member.email || member.phone,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </small>
                              </span>
                            </span>
                          </td>
                          <td>{member.designation}</td>
                          <td>{shiftOf(member)}</td>
                          <td>{member.joinedOn || "—"}</td>
                          {view.canPayroll && (
                            <td>
                              {member.monthlySalary
                                ? rupees(member.monthlySalary)
                                : "—"}
                            </td>
                          )}
                          <td>
                            {member.account && (
                              <Pill tone={accountLabel[member.account][1]}>
                                {accountLabel[member.account][0]}
                              </Pill>
                            )}
                          </td>
                          <td>
                            <Pill
                              tone={
                                member.status === "Active" ? "good" : "muted"
                              }
                            >
                              {member.status}
                            </Pill>
                          </td>
                          {view.canManage && (
                            <td>
                              <button
                                type="button"
                                className="button button-outline"
                                onClick={() =>
                                  setEditing({
                                    id: member.id,
                                    name: member.name,
                                    email: member.email,
                                    phone: member.phone,
                                    designation: member.designation,
                                    employeeCode: member.employeeCode,
                                    joinedOn: member.joinedOn,
                                    monthlySalary: member.monthlySalary,
                                    active: member.status === "Active",
                                  })
                                }
                              >
                                <Pencil size={14} aria-hidden="true" /> Edit
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>
                  No support staff yet. Add your guards, wardens and caretakers.
                </Empty>
              )}
            </Card>
            <Modal
              open={!!editing}
              title={editing?.id ? "Edit staff member" : "Add staff member"}
              onClose={() => setEditing(null)}
              wide
            >
              {editing && (
                <form className="pk-form" onSubmit={save}>
                  <div className="field-row">
                    <label>
                      Full name
                      <input
                        required
                        value={editing.name}
                        onChange={(e) =>
                          setEditing({ ...editing, name: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Job
                      <input
                        required
                        list="staff-designations"
                        placeholder="e.g. Security guard"
                        value={editing.designation}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            designation: e.target.value,
                          })
                        }
                      />
                      <datalist id="staff-designations">
                        {view.designations.map((item) => (
                          <option key={item} value={item} />
                        ))}
                      </datalist>
                    </label>
                  </div>
                  <div className="field-row">
                    <label>
                      Email (for sign-in)
                      <input
                        type="email"
                        value={editing.email ?? ""}
                        onChange={(e) =>
                          setEditing({ ...editing, email: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Mobile number
                      <input
                        type="tel"
                        value={editing.phone ?? ""}
                        onChange={(e) =>
                          setEditing({ ...editing, phone: e.target.value })
                        }
                      />
                    </label>
                  </div>
                  <div className="field-row">
                    <label>
                      Staff number (optional)
                      <input
                        value={editing.employeeCode ?? ""}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            employeeCode: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      Joined on
                      <input
                        type="date"
                        value={editing.joinedOn ?? ""}
                        onChange={(e) =>
                          setEditing({ ...editing, joinedOn: e.target.value })
                        }
                      />
                    </label>
                  </div>
                  <p className="pk-muted">
                    Check-in and check-out times are set in{" "}
                    <Link
                      href={roleHref("school-admin", "attendance-settings")}
                    >
                      Attendance Settings
                    </Link>
                    .
                  </p>
                  {view.canPayroll && (
                    <label>
                      Monthly salary (₹)
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={editing.monthlySalary ?? 0}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            monthlySalary: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                  )}
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={editing.active}
                      onChange={(e) =>
                        setEditing({ ...editing, active: e.target.checked })
                      }
                    />
                    Active (can sign in and is marked in attendance)
                  </label>
                  <div className="pk-row">
                    <span className="pk-spacer" />
                    <button
                      type="button"
                      className="button button-outline"
                      onClick={() => setEditing(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="button button-primary"
                      disabled={busy}
                    >
                      {editing.id ? "Save" : "Add staff member"}
                    </button>
                  </div>
                </form>
              )}
            </Modal>
          </div>
        );
      }}
    </Gate>
  );
}

/** Teachers: who the support staff are (names and jobs only). */
function Directory({ view }: { view: StaffView }) {
  return (
    <Card
      title="Support staff"
      icon={UserCog}
      subtitle="The school's guards, wardens, caretakers and other staff."
    >
      {view.staff.length ? (
        <ul className="pk-list">
          {view.staff.map((member) => (
            <li key={member.id}>
              <Avatar name={member.name} size={32} />
              <span>
                <strong>{member.name}</strong>
                <small>{member.designation}</small>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>No support staff have been added yet.</Empty>
      )}
    </Card>
  );
}

/* ---------- School Admin: Staff Attendance ---------- */

export function StaffAttendancePage() {
  const checkIn = useCheckIn();
  const { client, view, error } = useStaff(checkIn.view?.date);
  const staff = useAct(client);
  // Campuses and teacher marks are saved in the demo too, on this device.
  const own = useAct(true);
  return (
    <Gate view={view} error={error}>
      {(view) => (
        <Gate view={checkIn.view} error={checkIn.error}>
          {(day) => {
            // Both lists show the same day.
            const show = (date: string) => {
              if (client) void staffServer.show({ date, month: view.month });
              void checkIn.actions.show({ date });
            };
            const proof = (id: string, name: string, marks: StaffMark[]) => (
              <>
                <DayResult
                  mark={marks.find((item) => item.member === id)}
                  name={name}
                  onWaive={
                    day.canManage
                      ? () =>
                          void own.act(
                            async () => {
                              await checkIn.actions.waive(id, day.date);
                              // Support staff's days are in the staff records.
                              if (client)
                                await staffServer.show({
                                  date: day.date,
                                  month: view.month,
                                });
                            },
                            "Cut waived for " + name + ".",
                          )
                      : undefined
                  }
                />
                <Proof
                  name={name}
                  punches={day.punches.filter((item) => item.member === id)}
                  load={checkIn.actions.photo}
                />
              </>
            );
            return (
              <div className="pk-stack">
                {staff.toast.element}
                {own.toast.element}
                <SampleNote client={client} />
                <Note>
                  {day.campuses.length
                    ? "Check-in works only at " +
                      day.campuses.map((item) => item.name).join(", ") +
                      ". "
                    : "No campus is set, so people can check in from anywhere. "}
                  <Link href={roleHref("school-admin", "attendance-settings")}>
                    Attendance settings
                  </Link>
                </Note>
                <MarkCard
                  title="Support staff"
                  icon={ClipboardCheck}
                  subtitle="Staff who check in on campus appear here with their times and photos. Mark the rest, then save."
                  empty="Add support staff first (People → Support Staff)."
                  people={view.staff
                    .filter((item) => item.status === "Active")
                    .map((item) => ({
                      id: item.id,
                      name: item.name,
                      detail: (
                        <>
                          <br />
                          <small className="pk-muted">
                            {item.designation} · {shiftOf(item)}
                          </small>
                          {proof(item.id, item.name, view.day)}
                        </>
                      ),
                    }))}
                  marks={view.day}
                  date={view.date}
                  today={view.today}
                  canManage={view.canManage}
                  busy={staff.busy}
                  onDate={show}
                  onSave={(marks) =>
                    staff.act(
                      () =>
                        staffServer.mark(view.date, marks, {
                          month: view.month,
                        }),
                      "Attendance saved for " + dayLabel(view.date) + ".",
                    )
                  }
                />
                <MarkCard
                  title="Teachers"
                  icon={UserCheck}
                  subtitle="Teachers check in the same way. Mark anyone on duty off campus by hand."
                  empty="Add teachers first (People → Teachers)."
                  people={day.teachers.map((item) => ({
                    id: item.id,
                    name: item.name,
                    detail: (
                      <>
                        {item.leave && (
                          <>
                            <br />
                            <small className="pk-muted">
                              Approved leave · {item.leave}
                            </small>
                          </>
                        )}
                        {proof(item.id, item.name, day.marks)}
                      </>
                    ),
                  }))}
                  marks={day.marks}
                  date={day.date}
                  today={day.today}
                  canManage={day.canManage}
                  busy={own.busy}
                  onDate={show}
                  onSave={(marks) =>
                    own.act(
                      () => checkIn.actions.markTeachers(day.date, marks),
                      "Attendance saved for " + dayLabel(day.date) + ".",
                    )
                  }
                />
                <MonthSummary view={view} />
              </div>
            );
          }}
        </Gate>
      )}
    </Gate>
  );
}

function MonthPicker({
  view,
  onPick,
}: {
  view: Pick<StaffView, "date" | "month" | "today">;
  onPick?: (month: string) => void;
}) {
  return (
    <input
      type="month"
      aria-label="Month"
      value={view.month}
      max={view.today.slice(0, 7)}
      onChange={(e) =>
        e.target.value &&
        (onPick
          ? onPick(e.target.value)
          : void staffServer.show({ date: view.date, month: e.target.value }))
      }
    />
  );
}

function MonthSummary({ view }: { view: StaffView }) {
  return (
    <Card
      title={"Month summary · " + monthLabel(view.month)}
      icon={CalendarCheck}
      actions={<MonthPicker view={view} />}
    >
      <div className="table-scroll">
        <table className="pk-table">
          <thead>
            <tr>
              <th>Name</th>
              {staffStatuses.map((status) => (
                <th key={status}>{status}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.staff.map((member) => (
              <tr key={member.id}>
                <td>{member.name}</td>
                {staffStatuses.map((status) => (
                  <td key={status}>{view.summary[member.id]?.[status] ?? 0}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/* ---------- School Admin: Payroll ---------- */

export function PayrollPage() {
  const { client, view, error } = useStaff();
  const { toast, busy, act } = useAct(client);
  const [editing, setEditing] = useState<Payslip | null>(null);
  return (
    <Gate view={view} error={error}>
      {(view) => {
        if (!view.canPayroll)
          return <Empty>Only the School Admin runs payroll.</Empty>;
        const drafts = view.payslips.filter((slip) => slip.status === "Draft");
        const total = view.payslips.reduce((sum, slip) => sum + slip.net, 0);
        return (
          <div className="pk-stack">
            {toast.element}
            <SampleNote client={client} />
            <div className="pk-stats">
              <Stat
                icon={IndianRupee}
                label={"Net pay · " + monthLabel(view.month)}
                value={rupees(total)}
              />
              <Stat
                icon={ReceiptText}
                label="Payslips"
                value={view.payslips.length}
                hint={
                  drafts.length ? drafts.length + " not paid yet" : "All paid"
                }
                tone={drafts.length ? "warn" : "good"}
              />
            </div>
            <Card
              title={"Payroll · " + monthLabel(view.month)}
              icon={IndianRupee}
              subtitle="Payslips start from each monthly salary, less absent and half days, by the rules in Attendance Settings. Adjust a draft, then mark it paid."
              actions={
                <div className="pk-toolbar">
                  <MonthPicker
                    view={view}
                    onPick={(month) => void staffServer.show({ month })}
                  />
                  <button
                    type="button"
                    className="button button-outline"
                    disabled={busy}
                    onClick={() =>
                      void act(
                        () => staffServer.generate(view.month),
                        "Payslips are ready to check.",
                      )
                    }
                  >
                    {view.payslips.length
                      ? "Recalculate drafts"
                      : "Create payslips"}
                  </button>
                  {drafts.length > 0 && (
                    <button
                      type="button"
                      className="button button-primary"
                      disabled={busy}
                      onClick={() =>
                        void act(
                          () => staffServer.pay(drafts.map((slip) => slip.id)),
                          "Marked " + drafts.length + " payslips paid.",
                        )
                      }
                    >
                      Mark all paid
                    </button>
                  )}
                </div>
              }
            >
              {view.payslips.length ? (
                <div className="table-scroll">
                  <table className="pk-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Days</th>
                        <th>Salary</th>
                        <th>Allowances</th>
                        <th>Deductions</th>
                        <th>Net pay</th>
                        <th>Status</th>
                        <th aria-label="Actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {view.payslips.map((slip) => (
                        <tr key={slip.id}>
                          <td>
                            <strong>{slip.name}</strong>
                            <br />
                            <small className="pk-muted">
                              {slip.designation}
                            </small>
                          </td>
                          <td>
                            <small>
                              {slip.presentDays} present · {slip.halfDays} half
                              · {slip.absentDays} absent
                            </small>
                          </td>
                          <td>{rupees(slip.basic)}</td>
                          <td>
                            {rupees(slip.allowances + (slip.extras ?? 0))}
                            {!!slip.extras && (
                              <>
                                <br />
                                <small className="pk-muted">
                                  {rupees(slip.extras)} overtime and meals
                                </small>
                              </>
                            )}
                          </td>
                          <td>
                            {rupees(slip.deductions)}
                            {!!slip.cuts && (
                              <>
                                <br />
                                <small className="pk-muted">
                                  {rupees(slip.cuts)} late or early
                                </small>
                              </>
                            )}
                          </td>
                          <td>
                            <strong>{rupees(slip.net)}</strong>
                          </td>
                          <td>
                            <Pill
                              tone={slip.status === "Paid" ? "good" : "warn"}
                            >
                              {slip.status === "Paid"
                                ? "Paid " + slip.paidOn
                                : "Draft"}
                            </Pill>
                          </td>
                          <td>
                            {slip.status === "Draft" && (
                              <span className="pk-row">
                                <button
                                  type="button"
                                  className="button button-outline"
                                  onClick={() => setEditing(slip)}
                                >
                                  Adjust
                                </button>
                                <button
                                  type="button"
                                  className="button button-outline"
                                  disabled={busy}
                                  onClick={() =>
                                    void act(
                                      () => staffServer.pay([slip.id]),
                                      slip.name + "'s payslip is marked paid.",
                                    )
                                  }
                                >
                                  Mark paid
                                </button>
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>
                  No payslips for {monthLabel(view.month)} yet. Set salaries in
                  Support Staff, then create payslips.
                </Empty>
              )}
            </Card>
            <Modal
              open={!!editing}
              title={editing ? "Adjust " + editing.name + "'s payslip" : ""}
              onClose={() => setEditing(null)}
            >
              {editing && (
                <form
                  className="pk-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void act(
                      () =>
                        staffServer.adjust(editing.id, {
                          allowances: editing.allowances,
                          deductions: editing.deductions,
                          note: editing.note,
                        }),
                      "Payslip updated.",
                    ).then((ok) => ok && setEditing(null));
                  }}
                >
                  <p className="pk-muted">
                    Salary {rupees(editing.basic)} · {editing.presentDays} days
                    present, {editing.halfDays} half days, {editing.absentDays}{" "}
                    absent of {editing.workingDays}.
                    {!!editing.cuts &&
                      " Deductions include " +
                        rupees(editing.cuts) +
                        " late or early."}
                    {!!editing.extras &&
                      " " +
                        rupees(editing.extras) +
                        " overtime and meals is added."}
                  </p>
                  <div className="field-row">
                    <label>
                      Allowances (₹)
                      <input
                        type="number"
                        min={0}
                        value={editing.allowances}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            allowances: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      Deductions (₹)
                      <input
                        type="number"
                        min={0}
                        value={editing.deductions}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            deductions: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                  </div>
                  <label>
                    Note on the payslip
                    <input
                      maxLength={200}
                      value={editing.note}
                      onChange={(e) =>
                        setEditing({ ...editing, note: e.target.value })
                      }
                    />
                  </label>
                  <p>
                    Net pay:{" "}
                    <strong>
                      {rupees(
                        editing.basic +
                          editing.allowances +
                          (editing.extras ?? 0) -
                          editing.deductions,
                      )}
                    </strong>
                  </p>
                  <div className="pk-row">
                    <span className="pk-spacer" />
                    <button
                      type="submit"
                      className="button button-primary"
                      disabled={busy}
                    >
                      Save
                    </button>
                  </div>
                </form>
              )}
            </Modal>
          </div>
        );
      }}
    </Gate>
  );
}

/* ---------- Staff: their own day, attendance and payslips ---------- */

const countOf = (marks: StaffMark[], ...statuses: StaffStatus[]) =>
  marks.filter((mark) => statuses.includes(mark.status)).length;

/** Support staff and teachers: check in, and their own month. */
export function MyAttendancePage() {
  const { data, role } = useDemo();
  const { client, view, error, actions } = useCheckIn();
  const toast = useToast();
  return (
    <Gate view={view} error={error}>
      {(view) => (
        <div className="pk-stack">
          {toast.element}
          {!client && (
            <Note>
              Demo: your check-ins and photos stay on this device. For a client
              school they are saved on the LessonBox server.
            </Note>
          )}
          <DayCard
            view={view}
            actions={actions}
            onSaved={(message) => {
              // The Staff dashboard's month totals come from these records.
              if (client && role === "staff")
                void staffServer.show({ month: view.month });
              toast.show(message);
            }}
          />
          <div className="pk-stats">
            <Stat
              icon={UserCheck}
              label="Days present"
              value={countOf(view.marks, "Present", "Late")}
              hint={monthLabel(view.month)}
              tone="good"
            />
            <Stat
              icon={Clock}
              label="Late"
              value={countOf(view.marks, "Late")}
            />
            <Stat
              icon={CalendarCheck}
              label="Half days · absent"
              value={
                countOf(view.marks, "Half day") +
                " · " +
                countOf(view.marks, "Absent")
              }
            />
          </div>
          <Card
            title={"My attendance · " + monthLabel(view.month)}
            icon={ClipboardCheck}
            actions={
              <MonthPicker
                view={view}
                onPick={(month) => void actions.show({ month })}
              />
            }
          >
            <MyDays view={view} name={data.person.name} load={actions.photo} />
          </Card>
          {view.rules.on && (
            <Card title="Attendance rules" icon={Scale}>
              <RulesInWords
                rules={view.rules}
                own={{ start: view.startsAt, end: view.endsAt }}
              />
            </Card>
          )}
        </div>
      )}
    </Gate>
  );
}

function PayslipList({ slips }: { slips: Payslip[] }) {
  const [open, setOpen] = useState<Payslip | null>(null);
  if (!slips.length) return <Empty>No payslips yet.</Empty>;
  return (
    <>
      <ul className="pk-list">
        {slips.map((slip) => (
          <li key={slip.id}>
            <span>
              <strong>{monthLabel(slip.month)}</strong>
              <small>
                Net pay {rupees(slip.net)}
                {slip.paidOn ? " · paid " + slip.paidOn : ""}
              </small>
            </span>
            <Pill tone={slip.status === "Paid" ? "good" : "warn"}>
              {slip.status === "Paid" ? "Paid" : "Being prepared"}
            </Pill>
            <button
              type="button"
              className="button button-outline"
              onClick={() => setOpen(slip)}
            >
              View
            </button>
          </li>
        ))}
      </ul>
      <Modal
        open={!!open}
        title={open ? "Payslip · " + monthLabel(open.month) : ""}
        onClose={() => setOpen(null)}
      >
        {open && (
          <table className="pk-table">
            <tbody>
              <tr>
                <td>Monthly salary</td>
                <td>{rupees(open.basic)}</td>
              </tr>
              <tr>
                <td>Allowances</td>
                <td>+ {rupees(open.allowances)}</td>
              </tr>
              {!!open.extras && (
                <tr>
                  <td>Overtime and meals</td>
                  <td>+ {rupees(open.extras)}</td>
                </tr>
              )}
              <tr>
                <td>Deductions</td>
                <td>
                  − {rupees(open.deductions)}
                  {!!open.cuts && " (" + rupees(open.cuts) + " late or early)"}
                </td>
              </tr>
              <tr>
                <td>
                  <strong>Net pay</strong>
                </td>
                <td>
                  <strong>{rupees(open.net)}</strong>
                </td>
              </tr>
              <tr>
                <td>Attendance</td>
                <td>
                  {open.presentDays} present · {open.halfDays} half ·{" "}
                  {open.absentDays} absent of {open.workingDays} days
                </td>
              </tr>
              {open.note && (
                <tr>
                  <td>Note</td>
                  <td>{open.note}</td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </Modal>
    </>
  );
}

export function MyPayslipsPage() {
  const { client, view, error } = useStaff();
  return (
    <Gate view={view} error={error}>
      {(view) => (
        <div className="pk-stack">
          <SampleNote client={client} />
          <Card
            title="My payslips"
            icon={ReceiptText}
            subtitle="Your monthly pay. Ask the school office if something looks wrong."
          >
            <PayslipList slips={view.payslips} />
          </Card>
        </div>
      )}
    </Gate>
  );
}

/** The Staff dashboard: today, this month, latest pay and tasks. */
export function StaffHome() {
  const { client, view, error } = useStaff();
  const openTasks = useOpenTaskCount();
  return (
    <>
      <PageHeader title="Dashboard" description="Your day at school." />
      <div className="page-body">
        <Gate view={view} error={error}>
          {(view) => {
            const latest = view.payslips[0];
            return (
              <div className="pk-stack">
                <SampleNote client={client} />
                <MyDayCard href={roleHref("staff", "my-attendance")} />
                <div className="pk-stats">
                  <Stat
                    icon={UserCheck}
                    label="Days present this month"
                    value={countOf(view.monthMarks, "Present", "Late")}
                    tone="good"
                  />
                  <Stat
                    icon={ClipboardList}
                    label="Tasks to do"
                    value={openTasks}
                    tone={openTasks ? "warn" : "good"}
                  />
                  <Stat
                    icon={IndianRupee}
                    label="Latest pay"
                    value={latest ? rupees(latest.net) : "—"}
                    hint={latest ? monthLabel(latest.month) : undefined}
                  />
                </div>
                <div className="pk-columns">
                  <MyTasksCard />
                  <Card title="Payslips" icon={ReceiptText}>
                    <PayslipList slips={view.payslips.slice(0, 3)} />
                  </Card>
                </div>
              </div>
            );
          }}
        </Gate>
      </div>
    </>
  );
}
