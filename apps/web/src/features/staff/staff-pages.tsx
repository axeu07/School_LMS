"use client";

import { useState, type FormEvent } from "react";
import {
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  Clock,
  IndianRupee,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  ReceiptText,
  UserCheck,
  UserCog,
  Users,
} from "lucide-react";
import { useDemo } from "@/features/demo/demo-context";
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
import { sampleStaffView } from "./staff-demo";

/* ---------- Shared ---------- */

const rupees = (value: number) => "₹" + value.toLocaleString("en-IN");
const monthLabel = (month: string) =>
  new Date(month + "-01T00:00:00Z").toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
const dayLabel = (date: string) =>
  new Date(date + "T00:00:00Z").toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
const statusTone: Record<StaffStatus, Tone> = {
  Present: "good",
  Late: "warn",
  "Half day": "warn",
  Absent: "danger",
  "On leave": "info",
};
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
    : member.shiftStart || "—";

const loading = (
  <div className="pk-loading" aria-busy="true">
    <span />
    <span />
    <span />
  </div>
);

/** The server's view for a client school, or the demo sample. */
function useStaff() {
  const client = useIsClientSchool();
  const { role } = useDemo();
  const server = useServerStaff(client);
  return {
    client,
    view: client ? server.view : sampleStaffView(role),
    error: client ? server.error : undefined,
  };
}

function useAct(client: boolean) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<unknown>, success: string) => {
    if (!client) {
      toast.show(
        "This is sample data. Sign in to a client school to save staff records.",
        "error",
      );
      return false;
    }
    setBusy(true);
    try {
      await work();
      toast.show(success);
      return true;
    } catch (failure) {
      toast.show((failure as Error).message, "error");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { toast, busy, act };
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

function Gate({
  view,
  error,
  children,
}: {
  view: StaffView | undefined;
  error?: string;
  children: (view: StaffView) => React.ReactNode;
}) {
  if (error) return <Empty>{error}</Empty>;
  if (!view) return loading;
  return <>{children(view)}</>;
}

/* ---------- School Admin / Teacher: Support Staff ---------- */

const blank: StaffInput = {
  name: "",
  email: "",
  phone: "",
  designation: "",
  employeeCode: "",
  shiftStart: "",
  shiftEnd: "",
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
                                    shiftStart: member.shiftStart,
                                    shiftEnd: member.shiftEnd,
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
                  <div className="field-row">
                    <label>
                      Shift starts
                      <input
                        type="time"
                        value={editing.shiftStart ?? ""}
                        onChange={(e) =>
                          setEditing({ ...editing, shiftStart: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Shift ends
                      <input
                        type="time"
                        value={editing.shiftEnd ?? ""}
                        onChange={(e) =>
                          setEditing({ ...editing, shiftEnd: e.target.value })
                        }
                      />
                    </label>
                  </div>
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

type Draft = Pick<StaffMark, "status" | "checkIn" | "checkOut" | "note">;

export function StaffAttendancePage() {
  const { client, view, error } = useStaff();
  const { toast, busy, act } = useAct(client);
  const [edits, setEdits] = useState<{
    date: string;
    marks: Record<string, Draft>;
  }>({ date: "", marks: {} });
  return (
    <Gate view={view} error={error}>
      {(view) => {
        const active = view.staff.filter((item) => item.status === "Active");
        const saved = Object.fromEntries(
          view.day.map((mark) => [mark.member, mark]),
        );
        const changes = edits.date === view.date ? edits.marks : {};
        const draftOf = (id: string): Draft | undefined =>
          changes[id] ?? saved[id];
        const change = (id: string, next: Partial<Draft>) => {
          const current = draftOf(id) ?? {
            status: "Present" as StaffStatus,
            checkIn: "",
            checkOut: "",
            note: "",
          };
          setEdits({
            date: view.date,
            marks: { ...changes, [id]: { ...current, ...next } },
          });
        };
        const unsaved = Object.keys(changes).length;
        const save = () =>
          void act(
            () =>
              staffServer.mark(
                view.date,
                Object.entries(changes).map(([member, mark]) => ({
                  member,
                  ...mark,
                })),
                { month: view.month },
              ),
            "Attendance saved for " + dayLabel(view.date) + ".",
          ).then((ok) => ok && setEdits({ date: "", marks: {} }));
        const unmarked = active.filter((item) => !draftOf(item.id));
        return (
          <div className="pk-stack">
            {toast.element}
            <SampleNote client={client} />
            <Card
              title={"Attendance · " + dayLabel(view.date)}
              icon={ClipboardCheck}
              subtitle="Staff who check in on their phone appear here with their times. Mark the rest, then save."
              actions={
                <div className="pk-toolbar">
                  <input
                    type="date"
                    aria-label="Day"
                    value={view.date}
                    max={view.today}
                    onChange={(e) =>
                      e.target.value &&
                      void staffServer.show({
                        date: e.target.value,
                        month: view.month,
                      })
                    }
                  />
                  {view.canManage && unmarked.length > 0 && (
                    <button
                      type="button"
                      className="button button-outline"
                      onClick={() =>
                        setEdits({
                          date: view.date,
                          marks: {
                            ...changes,
                            ...Object.fromEntries(
                              unmarked.map((item) => [
                                item.id,
                                {
                                  status: "Present" as StaffStatus,
                                  checkIn: "",
                                  checkOut: "",
                                  note: "",
                                },
                              ]),
                            ),
                          },
                        })
                      }
                    >
                      Mark the rest present
                    </button>
                  )}
                  {view.canManage && (
                    <button
                      type="button"
                      className="button button-primary"
                      disabled={busy || !unsaved}
                      onClick={save}
                    >
                      Save{unsaved ? " (" + unsaved + ")" : ""}
                    </button>
                  )}
                </div>
              }
            >
              {active.length ? (
                <div className="table-scroll">
                  <table className="pk-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Status</th>
                        <th>In</th>
                        <th>Out</th>
                        <th>Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {active.map((member) => {
                        const mark = draftOf(member.id);
                        const away =
                          mark?.status === "Absent" ||
                          mark?.status === "On leave";
                        return (
                          <tr key={member.id}>
                            <td>
                              <strong>{member.name}</strong>
                              <br />
                              <small className="pk-muted">
                                {member.designation} · {shiftOf(member)}
                              </small>
                            </td>
                            <td>
                              <div
                                className="pk-segment"
                                role="group"
                                aria-label={"Status for " + member.name}
                              >
                                {staffStatuses.map((status) => (
                                  <button
                                    key={status}
                                    type="button"
                                    aria-pressed={mark?.status === status}
                                    disabled={!view.canManage}
                                    onClick={() =>
                                      change(member.id, { status })
                                    }
                                  >
                                    {status}
                                  </button>
                                ))}
                              </div>
                            </td>
                            <td>
                              <input
                                type="time"
                                aria-label={"Check-in for " + member.name}
                                value={mark?.checkIn ?? ""}
                                disabled={!view.canManage || away}
                                onChange={(e) =>
                                  change(member.id, { checkIn: e.target.value })
                                }
                              />
                            </td>
                            <td>
                              <input
                                type="time"
                                aria-label={"Check-out for " + member.name}
                                value={mark?.checkOut ?? ""}
                                disabled={!view.canManage || away}
                                onChange={(e) =>
                                  change(member.id, {
                                    checkOut: e.target.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <input
                                aria-label={"Note for " + member.name}
                                value={mark?.note ?? ""}
                                maxLength={200}
                                disabled={!view.canManage}
                                onChange={(e) =>
                                  change(member.id, { note: e.target.value })
                                }
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>Add support staff first (People → Support Staff).</Empty>
              )}
            </Card>
            <MonthSummary view={view} />
          </div>
        );
      }}
    </Gate>
  );
}

function MonthPicker({
  view,
  onPick,
}: {
  view: StaffView;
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
              subtitle="Payslips start from each monthly salary. Absent days and half days are unpaid; approved leave is paid. Adjust a draft, then mark it paid."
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
                          <td>{rupees(slip.allowances)}</td>
                          <td>{rupees(slip.deductions)}</td>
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
                        editing.basic + editing.allowances - editing.deductions,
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

function TodayCard({
  view,
  busy,
  act,
}: {
  view: StaffView;
  busy: boolean;
  act: (work: () => Promise<unknown>, success: string) => Promise<boolean>;
}) {
  const mark = view.todayMark;
  const away = mark?.status === "Absent" || mark?.status === "On leave";
  return (
    <Card
      title={"Today · " + dayLabel(view.today)}
      icon={Clock}
      subtitle={
        view.me?.shiftStart
          ? "Your shift: " + shiftOf(view.me)
          : "Check in when you arrive and out when you leave."
      }
    >
      <div className="pk-row">
        {mark ? (
          <Pill tone={statusTone[mark.status]}>{mark.status}</Pill>
        ) : (
          <Pill tone="muted">Not checked in</Pill>
        )}
        {mark?.checkIn && <span>In {mark.checkIn}</span>}
        {mark?.checkOut && <span>· Out {mark.checkOut}</span>}
        <span className="pk-spacer" />
        {!away && !mark?.checkIn && (
          <button
            type="button"
            className="button button-primary"
            disabled={busy}
            onClick={() =>
              void act(
                () => staffServer.checkIn("in", { month: view.month }),
                "Checked in. Have a good day!",
              )
            }
          >
            <LogIn size={16} aria-hidden="true" /> Check in
          </button>
        )}
        {!away && mark?.checkIn && !mark.checkOut && (
          <button
            type="button"
            className="button button-outline"
            disabled={busy}
            onClick={() =>
              void act(
                () => staffServer.checkIn("out", { month: view.month }),
                "Checked out. See you tomorrow!",
              )
            }
          >
            <LogOut size={16} aria-hidden="true" /> Check out
          </button>
        )}
      </div>
    </Card>
  );
}

const countOf = (marks: StaffMark[], ...statuses: StaffStatus[]) =>
  marks.filter((mark) => statuses.includes(mark.status)).length;

export function MyAttendancePage() {
  const { client, view, error } = useStaff();
  const { toast, busy, act } = useAct(client);
  return (
    <Gate view={view} error={error}>
      {(view) => (
        <div className="pk-stack">
          {toast.element}
          <SampleNote client={client} />
          <TodayCard view={view} busy={busy} act={act} />
          <div className="pk-stats">
            <Stat
              icon={UserCheck}
              label="Days present"
              value={countOf(view.monthMarks, "Present", "Late")}
              hint={monthLabel(view.month)}
              tone="good"
            />
            <Stat
              icon={Clock}
              label="Late"
              value={countOf(view.monthMarks, "Late")}
            />
            <Stat
              icon={CalendarCheck}
              label="Half days · absent"
              value={
                countOf(view.monthMarks, "Half day") +
                " · " +
                countOf(view.monthMarks, "Absent")
              }
            />
          </div>
          <Card
            title={"My attendance · " + monthLabel(view.month)}
            icon={ClipboardCheck}
            actions={
              <MonthPicker
                view={view}
                onPick={(month) => void staffServer.show({ month })}
              />
            }
          >
            {view.monthMarks.length ? (
              <ul className="pk-list">
                {[...view.monthMarks].reverse().map((mark) => (
                  <li key={mark.date}>
                    <span>
                      <strong>{dayLabel(mark.date)}</strong>
                      <small>
                        {[
                          mark.checkIn && "In " + mark.checkIn,
                          mark.checkOut && "Out " + mark.checkOut,
                          mark.note,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </small>
                    </span>
                    <Pill tone={statusTone[mark.status]}>{mark.status}</Pill>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No attendance recorded this month yet.</Empty>
            )}
          </Card>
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
              <tr>
                <td>Deductions</td>
                <td>− {rupees(open.deductions)}</td>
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

/** Tasks given to this staff member. The task system fills this in next. */
export function MyTasksPage() {
  return (
    <div className="pk-stack">
      <Card
        title="My tasks"
        icon={ClipboardList}
        subtitle="Tasks from teachers and the school office, and tasks you give to other staff."
      >
        <Empty>
          No tasks assigned to you right now. New tasks will appear here.
        </Empty>
      </Card>
    </div>
  );
}

/** The Staff dashboard: today, this month, latest pay and tasks. */
export function StaffHome() {
  const { client, view, error } = useStaff();
  const { toast, busy, act } = useAct(client);
  return (
    <>
      <PageHeader title="Dashboard" description="Your day at school." />
      <div className="page-body">
        <Gate view={view} error={error}>
          {(view) => {
            const latest = view.payslips[0];
            return (
              <div className="pk-stack">
                {toast.element}
                <SampleNote client={client} />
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
                    value={0}
                    hint="Tasks from the office appear here"
                  />
                  <Stat
                    icon={IndianRupee}
                    label="Latest pay"
                    value={latest ? rupees(latest.net) : "—"}
                    hint={latest ? monthLabel(latest.month) : undefined}
                  />
                </div>
                <TodayCard view={view} busy={busy} act={act} />
                <div className="pk-columns">
                  <Card title="My tasks" icon={ClipboardList}>
                    <Empty>
                      No tasks assigned to you right now. Tasks from teachers
                      and the school office will appear here.
                    </Empty>
                  </Card>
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
