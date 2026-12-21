import type { DemoRole } from "@/types/demo";
import {
  staffStatuses,
  type Payslip,
  type StaffMark,
  type StaffMember,
  type StaffStatus,
  type StaffView,
} from "@/services/server-staff";

/**
 * Sample support staff for the browser demo (demo schools keep no staff
 * records). Client schools read theirs from the server (server-staff.ts).
 */
const pad = (value: number) => String(value).padStart(2, "0");
const iso = (date: Date) =>
  date.getFullYear() +
  "-" +
  pad(date.getMonth() + 1) +
  "-" +
  pad(date.getDate());

const people: StaffMember[] = [
  ["Ramesh Kumar", "Security guard", "07:00", "15:00", 16000],
  ["Sunita Devi", "Caretaker", "08:00", "16:00", 14000],
  ["Mohan Singh", "Driver", "07:00", "14:00", 18000],
  ["Kavita Rawat", "Warden", "09:00", "18:00", 21000],
  ["Prakash Negi", "Gardener", "08:00", "13:00", 11000],
].map(([name, designation, shiftStart, shiftEnd, salary], index) => ({
  id: "demo-staff-" + (index + 1),
  name: name as string,
  designation: designation as string,
  status: "Active",
  email: (name as string).toLowerCase().replace(" ", ".") + "@example.test",
  phone: "",
  employeeCode: "S-" + pad(index + 1),
  shiftStart: shiftStart as string,
  shiftEnd: shiftEnd as string,
  joinedOn: "2024-0" + (index + 3) + "-01",
  monthlySalary: salary as number,
  account: index === 4 ? "invited" : "active",
}));

/** A plausible status for one person on one past day. */
function statusOn(person: number, day: number): StaffStatus {
  const roll = (person * 7 + day * 3) % 23;
  if (roll === 0) return "Absent";
  if (roll === 5) return "Late";
  if (roll === 11) return "Half day";
  return "Present";
}

/** `date` is the day the office looks at (today when omitted). */
export function sampleStaffView(role: DemoRole, date?: string): StaffView {
  const now = new Date();
  const today = iso(now);
  const month = today.slice(0, 7);
  const days = Array.from({ length: now.getDate() }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), index + 1);
    return { date: iso(date), sunday: date.getDay() === 0 };
  }).filter((day) => !day.sunday);
  const marks: StaffMark[] = people.flatMap((member, person) =>
    days.map(({ date }, day) => {
      const status = statusOn(person, day);
      const away = status === "Absent";
      return {
        member: member.id,
        date,
        status,
        checkIn: away ? "" : status === "Late" ? "08:40" : member.shiftStart,
        checkOut: away || date === today ? "" : member.shiftEnd,
        note: "",
      };
    }),
  );
  const summary = Object.fromEntries(
    people.map((member) => [
      member.id,
      Object.fromEntries(
        staffStatuses.map((status) => [
          status,
          marks.filter(
            (mark) => mark.member === member.id && mark.status === status,
          ).length,
        ]),
      ) as Record<StaffStatus, number>,
    ]),
  );
  const last = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastMonth = iso(last).slice(0, 7);
  const payslips: Payslip[] = people.map((member, index) => ({
    id: "demo-slip-" + index,
    member: member.id,
    name: member.name,
    designation: member.designation,
    month: lastMonth,
    basic: member.monthlySalary,
    allowances: index === 3 ? 1500 : 0,
    deductions: index === 0 ? 533 : 0,
    net:
      member.monthlySalary + (index === 3 ? 1500 : 0) - (index === 0 ? 533 : 0),
    workingDays: 30,
    presentDays: index === 0 ? 25 : 26,
    halfDays: 0,
    absentDays: index === 0 ? 1 : 0,
    status: "Paid",
    paidOn: lastMonth + "-30",
    note: index === 3 ? "Night duty allowance" : "",
  }));
  const base = {
    canManage: role === "school-admin",
    canPayroll: role === "school-admin",
    today,
    now: "",
    date: today,
    month,
    designations: [
      "Security guard",
      "Warden",
      "Caretaker",
      "Driver",
      "Gardener",
    ],
    statuses: [...staffStatuses],
    todayMark: null,
    summary: {},
    day: [],
    monthMarks: [],
    payslips: [],
  };
  if (role === "staff") {
    const me = people[0];
    const mine = marks.filter((mark) => mark.member === me.id);
    return {
      ...base,
      scope: "self",
      staff: [me],
      me,
      // Today is left open: the visitor can check in for real.
      monthMarks: mine.filter((mark) => mark.date !== today),
      payslips: payslips.filter((slip) => slip.member === me.id),
    };
  }
  if (role === "school-admin")
    return {
      ...base,
      scope: "office",
      staff: people,
      me: null,
      date: date ?? today,
      day: marks.filter((mark) => mark.date === (date ?? today)),
      summary,
      // This month's payroll, still to be checked and paid.
      payslips: payslips.map((slip) => ({
        ...slip,
        id: slip.id + "-draft",
        month,
        status: "Draft" as const,
        paidOn: "",
      })),
    };
  return {
    ...base,
    scope: "directory",
    me: null,
    staff: people.map((member) => ({
      ...member,
      email: "",
      employeeCode: "",
      shiftStart: "",
      shiftEnd: "",
      joinedOn: "",
      monthlySalary: 0,
      account: undefined,
    })),
  };
}
