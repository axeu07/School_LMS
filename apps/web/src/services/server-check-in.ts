"use client";

import { api } from "./api-client";
import type { Campus, Fix } from "./care/check-in-rules";
import type { DayRules, Hours } from "./care/day-rules";
import { createServerStore } from "./care/server-store";
import { deviceClock } from "./offline-rules";
import type { StaffMark } from "./server-staff";

/**
 * Geofenced check-in for staff and teachers of a client school, from the
 * server (apps/api/src/modules/staff/check-in.service.ts). Every command
 * returns the caller's view.
 */
export type Punch = {
  id: string;
  member: string;
  date: string;
  kind: "in" | "out";
  time: string;
  /** The campus judged, or "" when the school had none set. */
  campus: string;
  distance: number | null;
  accuracy: number | null;
  /** Whether a location came with it. */
  located: boolean;
  weak: boolean;
  mocked: boolean;
  /** Made without internet: the time is the phone's own. */
  offline?: boolean;
  /** Whether its selfie is still kept. */
  photo: boolean;
};

/** Someone the office sets hours for. Empty = the school's hours. */
export type WorkPerson = Hours & {
  id: string;
  name: string;
  kind: "teacher" | "staff";
  job: string;
};

/** A day that today's rules would judge differently. */
export type DayChange = {
  member: string;
  name: string;
  date: string;
  from: string;
  to: string;
  cutBefore: number;
  cutAfter: number;
  reason: string;
};
export type Recalculation = {
  changes: DayChange[];
  /** Days left alone: decided by the office, or already paid. */
  kept: number;
  applied: boolean;
};

export type CheckInView = {
  /** office: School Admin (one day, everyone); self: a person's own month. */
  scope: "office" | "self";
  canManage: boolean;
  today: string;
  date: string;
  month: string;
  campuses: Campus[];
  rules: DayRules;
  people: WorkPerson[];
  startsAt: string;
  endsAt: string;
  /** `leave`: the duration of approved leave covering the day, or "". */
  teachers: { id: string; name: string; leave: string }[];
  marks: StaffMark[];
  todayMark: StaffMark | null;
  punches: Punch[];
};

/** A month of everyone's days and check-ins, for the office. */
export type CheckInLog = { marks: StaffMark[]; punches: Punch[] };

export type CampusInput = Omit<Campus, "id"> & { id?: string };
export type MarkInput = Pick<
  StaffMark,
  "member" | "status" | "checkIn" | "checkOut" | "note"
>;
type At = { date?: string; month?: string };

/** What the check-in screens can do: on the server, or in the browser demo. */
export type CheckInActions = {
  show: (at: At) => unknown;
  punch: (
    action: "in" | "out",
    photo: string,
    fix: Fix | null,
    at: At,
  ) => Promise<unknown>;
  photo: (id: string) => Promise<string>;
  log: (month: string) => Promise<CheckInLog>;
  saveCampus: (input: CampusInput, at: At) => Promise<unknown>;
  removeCampus: (id: string, at: At) => Promise<unknown>;
  saveRules: (rules: DayRules, at: At) => Promise<unknown>;
  /** Hours for one or many people; both empty = the school's hours. */
  saveHours: (members: string[], hours: Hours, at: At) => Promise<unknown>;
  recalculate: (month: string, apply: boolean) => Promise<Recalculation>;
  /** Forgives one day's cut. */
  waive: (member: string, date: string) => Promise<unknown>;
  markTeachers: (date: string, marks: MarkInput[]) => Promise<unknown>;
};

const store = createServerStore<CheckInView>("/school/check-in");

export const useServerCheckIn = store.useView;

const query = (at: At) => {
  const params = new URLSearchParams(
    Object.entries(at).filter(([, value]) => value) as [string, string][],
  ).toString();
  return params ? "?" + params : "";
};

/** The day as it looks until a check-in made offline reaches the school. */
function punchedOffline(
  view: CheckInView,
  action: "in" | "out",
  fix: Fix | null,
): CheckInView {
  const { today, time } = deviceClock(new Date());
  const mark: StaffMark = {
    ...(view.todayMark ?? {
      member: "",
      date: today,
      status: "Present",
      checkIn: "",
      checkOut: "",
      note: "",
    }),
    ...(action === "in" ? { checkIn: time } : { checkOut: time }),
  };
  return {
    ...view,
    todayMark: mark,
    marks: [...view.marks.filter((item) => item.date !== today), mark],
    punches: [
      ...view.punches,
      {
        id: "offline-" + action,
        member: mark.member,
        date: today,
        kind: action,
        time,
        campus: "",
        distance: null,
        accuracy: fix?.accuracy ?? null,
        located: !!fix,
        weak: false,
        mocked: false,
        offline: true,
        photo: false,
      },
    ],
  };
}

export const checkInServer: CheckInActions = {
  show: (at) => store.load(query(at), true),
  punch: (action, photo, fix, at) =>
    store.run(
      query(at),
      "POST",
      {
        action,
        photo,
        ...(fix && {
          latitude: fix.latitude,
          longitude: fix.longitude,
          accuracy: fix.accuracy ?? undefined,
          mocked: fix.mocked,
        }),
      },
      undefined,
      (view) => punchedOffline(view, action, fix),
    ),
  photo: async (id) =>
    (await api<{ photo: string }>("/school/check-in/photos/" + id)).photo,
  log: (month) => api<CheckInLog>("/school/check-in/log?month=" + month),
  saveCampus: (input, at) => store.run("/campuses" + query(at), "PUT", input),
  removeCampus: (id, at) => store.run("/campuses/" + id + query(at), "DELETE"),
  saveRules: (rules, at) => store.run("/rules" + query(at), "PUT", { rules }),
  saveHours: (members, hours, at) =>
    store.run("/hours" + query(at), "PUT", { members, ...hours }),
  recalculate: (month, apply) =>
    api<Recalculation>("/school/check-in/recalculate", {
      method: "POST",
      body: { month, apply },
    }),
  waive: (member, date) =>
    store.run("/waive?date=" + date, "POST", { member, date }),
  markTeachers: (date, marks) =>
    store.run("/teachers?date=" + date, "POST", { date, marks }),
};
