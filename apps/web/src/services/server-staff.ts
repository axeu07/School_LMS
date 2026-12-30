"use client";

import { createServerStore } from "./care/server-store";

/**
 * Support staff (guards, wardens, caretakers…) for a client school, from the
 * server (apps/api/src/modules/staff). Every command returns the caller's
 * view for the day and month it was asked about.
 */
export const staffStatuses = [
  "Present",
  "Late",
  "Half day",
  "Absent",
  "On leave",
] as const;
export type StaffStatus = (typeof staffStatuses)[number];

export type StaffAccount =
  "active" | "invited" | "confirming" | "not-invited" | "no-email";

export type StaffMember = {
  id: string;
  name: string;
  designation: string;
  status: "Active" | "Inactive";
  email: string;
  phone: string;
  employeeCode: string;
  shiftStart: string;
  shiftEnd: string;
  joinedOn: string;
  monthlySalary: number;
  account?: StaffAccount;
};

export type StaffMark = {
  member: string;
  date: string;
  status: StaffStatus;
  checkIn: string;
  checkOut: string;
  note: string;
  /** What the attendance rules made of the day (care/day-rules.ts). */
  lateCut?: number;
  earlyCut?: number;
  overtime?: number;
  meals?: number;
  reason?: string;
  /** Decided by the rules from their own check-in, not by the office. */
  self?: boolean;
};

export type Payslip = {
  id: string;
  member: string;
  name: string;
  designation: string;
  month: string;
  basic: number;
  allowances: number;
  deductions: number;
  /** Late and early cuts, part of the deductions. */
  cuts?: number;
  /** Overtime days and meal money, on top of the salary. */
  extras?: number;
  net: number;
  workingDays: number;
  presentDays: number;
  halfDays: number;
  absentDays: number;
  status: "Draft" | "Paid";
  paidOn: string;
  note: string;
};

export type StaffView = {
  /** office: School Admin; directory: teachers (names and jobs); self: a staff member. */
  scope: "office" | "directory" | "self";
  canManage: boolean;
  canPayroll: boolean;
  today: string;
  now: string;
  date: string;
  month: string;
  designations: string[];
  statuses: StaffStatus[];
  staff: StaffMember[];
  me: StaffMember | null;
  todayMark: StaffMark | null;
  day: StaffMark[];
  monthMarks: StaffMark[];
  summary: Record<string, Record<StaffStatus, number>>;
  payslips: Payslip[];
};

export type StaffInput = {
  id?: string;
  name: string;
  email?: string;
  phone?: string;
  designation: string;
  employeeCode?: string;
  shiftStart?: string;
  shiftEnd?: string;
  joinedOn?: string;
  monthlySalary?: number;
  active: boolean;
};

const store = createServerStore<StaffView>("/school/staff");

export const useServerStaff = store.useView;

const query = (at: { date?: string; month?: string }) => {
  const params = new URLSearchParams(
    Object.entries(at).filter(([, value]) => value) as [string, string][],
  ).toString();
  return params ? "?" + params : "";
};

export const staffServer = {
  /** Shows another day (attendance) or month (summary, payroll). */
  show: (at: { date?: string; month?: string }) => store.load(query(at), true),
  save: (input: StaffInput, at: { date?: string; month?: string }) =>
    store.run("/members" + query(at), "PUT", input),
  mark: (
    date: string,
    marks: Pick<
      StaffMark,
      "member" | "status" | "checkIn" | "checkOut" | "note"
    >[],
    at: { month?: string },
  ) => store.run("/attendance" + query(at), "POST", { date, marks }),
  generate: (month: string) => store.run("/payroll", "POST", { month }),
  adjust: (
    id: string,
    input: { allowances: number; deductions: number; note?: string },
  ) => store.run("/payroll/" + id, "PUT", input),
  pay: (ids: string[]) => store.run("/payroll/pay", "POST", { ids }),
};
