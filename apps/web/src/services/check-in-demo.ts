"use client";

import type { DemoRole } from "@/types/demo";
import { localCalendarDate } from "./assignment-model";
import {
  campusProblem,
  campusVerdict,
  isWeakFix,
  verdictMessage,
  type Campus,
  type Fix,
} from "./care/check-in-rules";
import {
  hoursOf,
  hoursProblem,
  judgeDay,
  readRules,
  rulesProblem,
  type DayRules,
  type Hours,
} from "./care/day-rules";
import { createLocalStore } from "./local-store";
import type {
  CampusInput,
  CheckInActions,
  CheckInView,
  DayChange,
  MarkInput,
  Punch,
  Recalculation,
  WorkPerson,
} from "./server-check-in";
import type { StaffMark } from "./server-staff";

/**
 * Check-in for the browser demo and the Android app, which have no server:
 * campuses, check-ins and selfies are kept on this device only, with the
 * same rules the server applies (check-in-rules.ts).
 */
type StoredPunch = Punch & { image: string };
export type DemoCheckIns = {
  campuses: Campus[];
  rules: DayRules;
  /** People's own hours, where they differ from the school's. */
  hours: Record<string, Hours>;
  marks: StaffMark[];
  punches: StoredPunch[];
};
type DemoState = { schools: Record<string, DemoCheckIns> };

/** `salary` caps a day's cuts at half a day's pay. */
export type DemoPerson = WorkPerson & { salary?: number };

/** Browser storage is small: only the newest selfies are kept. */
const keptSelfies = 30;
const emptySchool: DemoCheckIns = {
  campuses: [],
  rules: readRules({ start: "08:00", end: "15:00" }),
  hours: {},
  marks: [],
  punches: [],
};
const seed: DemoState = { schools: {} };

export const demoCheckInStore = createLocalStore<DemoState>(
  "school-lms-check-in",
  seed,
  (raw) => {
    try {
      const value = JSON.parse(raw ?? "null") as DemoState | null;
      return value?.schools ? value : seed;
    } catch {
      return seed;
    }
  },
);

/** Records saved by an older version have no rules yet. */
export const demoSchoolOf = (state: DemoState, school: string) => ({
  ...emptySchool,
  ...state.schools[school],
});

/** The person's own hours, as the office last set them on this device. */
export const demoOwnHours = <T extends { id: string } & Hours>(
  state: DemoCheckIns,
  person: T,
): T => ({ ...person, ...state.hours[person.id] });

const demoJudge = (
  state: DemoCheckIns,
  person: DemoPerson,
  date: string,
  times: { checkIn: string; checkOut: string },
) =>
  judgeDay(
    state.rules,
    hoursOf(state.rules, demoOwnHours(state, person)),
    times,
    {
      dayPay:
        (person.salary ?? 0) /
        new Date(
          Number(date.slice(0, 4)),
          Number(date.slice(5, 7)),
          0,
        ).getDate(),
    },
  );

/**
 * Example times for a teacher's past days, by the calendar's day statuses:
 * mostly on time, now and then late, judged by the school's rules.
 */
export function demoSampleMarks(
  state: DemoCheckIns,
  person: DemoPerson,
  days: { date: string; status: string }[],
): StaffMark[] {
  const hours = hoursOf(state.rules, demoOwnHours(state, person));
  const start = hours.start || "08:00";
  const end = hours.end || "15:00";
  const seed = [...person.id].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  const plus = (time: string, by: number) => {
    const total =
      (Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + by + 1440) %
      1440;
    return (
      String(Math.floor(total / 60)).padStart(2, "0") +
      ":" +
      String(total % 60).padStart(2, "0")
    );
  };
  return days.flatMap(({ date, status }): StaffMark[] => {
    const base = { member: person.id, date, note: "" };
    if (status === "absent")
      return [
        { ...base, status: "On leave" as const, checkIn: "", checkOut: "" },
      ];
    if (status !== "present" && status !== "half") return [];
    const roll = seed + Number(date.slice(8)) * 7;
    const times = {
      checkIn: plus(start, roll % 11 === 0 ? 22 : -(roll % 13)),
      checkOut: plus(end, roll % 17),
    };
    return [
      status === "half"
        ? { ...base, status: "Half day" as const, ...times }
        : { ...base, ...times, ...demoJudge(state, person, date, times) },
    ];
  });
}

const clock = (now: Date) =>
  String(now.getHours()).padStart(2, "0") +
  ":" +
  String(now.getMinutes()).padStart(2, "0");

function requireRule(valid: unknown, message: string): asserts valid {
  if (!valid) throw new Error(message);
}

const withMark = (marks: StaffMark[], next: StaffMark) => [
  ...marks.filter(
    (item) => !(item.member === next.member && item.date === next.date),
  ),
  next,
];

/** Checks a person in or out, or throws what they should read. */
export function demoPunch(
  state: DemoCheckIns,
  person: DemoPerson,
  action: "in" | "out",
  image: string,
  fix: Fix | null,
  now: Date,
): DemoCheckIns {
  requireRule(image, "Take a photo to check " + action + ".");
  const date = localCalendarDate(now);
  const time = clock(now);
  const current = state.marks.find(
    (item) => item.member === person.id && item.date === date,
  );
  if (action === "in") {
    requireRule(
      !current?.checkIn,
      "You checked in at " + current?.checkIn + " today.",
    );
    requireRule(
      !current || !["Absent", "On leave"].includes(current.status),
      "The office has marked you " +
        current?.status.toLowerCase() +
        " today. Ask them to change it.",
    );
  } else {
    requireRule(current?.checkIn, "Check in first.");
    requireRule(
      !current.checkOut,
      "You checked out at " + current.checkOut + ".",
    );
  }
  const verdict = campusVerdict(state.campuses, fix);
  requireRule(verdict.ok, verdictMessage(verdict, action));
  const times = {
    checkIn: action === "in" ? time : current!.checkIn,
    checkOut: action === "in" ? "" : time,
  };
  const mark: StaffMark =
    current && !current.self
      ? // The office decided this day: only the time is added.
        { ...current, ...times }
      : {
          member: person.id,
          date,
          note: current?.note ?? "",
          self: true,
          ...times,
          ...demoJudge(state, person, date, times),
        };
  const punch: StoredPunch = {
    id: [person.id, date, action].join("|"),
    member: person.id,
    date,
    kind: action,
    time,
    campus: verdict.campus?.name ?? "",
    distance: verdict.distance,
    accuracy: fix?.accuracy ?? null,
    located: !!fix,
    weak: isWeakFix(fix),
    mocked: fix?.mocked ?? false,
    photo: true,
    image,
  };
  const punches = [
    ...state.punches.filter((item) => item.id !== punch.id),
    punch,
  ].map((item, index, all) =>
    index < all.length - keptSelfies
      ? { ...item, image: "", photo: false }
      : item,
  );
  return { ...state, marks: withMark(state.marks, mark), punches };
}

export function demoSaveCampus(
  state: DemoCheckIns,
  input: CampusInput,
): DemoCheckIns {
  const problem = campusProblem(input);
  requireRule(!problem, problem);
  const campus: Campus = {
    ...input,
    name: input.name.trim(),
    id: input.id ?? "campus-" + Date.now(),
  };
  return {
    ...state,
    campuses: input.id
      ? state.campuses.map((item) => (item.id === campus.id ? campus : item))
      : [...state.campuses, campus],
  };
}

export function demoMark(
  state: DemoCheckIns,
  date: string,
  marks: MarkInput[],
): DemoCheckIns {
  return {
    ...state,
    marks: marks.reduce((all, mark) => {
      const before = all.find(
        (item) => item.member === mark.member && item.date === date,
      );
      // The same status and times keep what the rules made of the day.
      if (
        before?.status === mark.status &&
        before.checkIn === mark.checkIn &&
        before.checkOut === mark.checkOut
      )
        return withMark(all, { ...before, note: mark.note });
      const away = mark.status === "Absent" || mark.status === "On leave";
      return withMark(all, {
        ...mark,
        date,
        ...(away ? { checkIn: "", checkOut: "" } : {}),
      });
    }, state.marks),
  };
}

export function demoSaveRules(
  state: DemoCheckIns,
  input: DayRules,
): DemoCheckIns {
  const rules = readRules(input);
  const problem = rulesProblem(rules);
  requireRule(!problem, problem);
  return { ...state, rules };
}

export function demoSaveHours(
  state: DemoCheckIns,
  members: string[],
  hours: Hours,
): DemoCheckIns {
  requireRule(members.length, "Choose who these times are for.");
  const problem = hours.start || hours.end ? hoursProblem(hours) : "";
  requireRule(!problem, problem);
  return {
    ...state,
    hours: {
      ...state.hours,
      ...Object.fromEntries(members.map((id) => [id, hours])),
    },
  };
}

/** Judges a month's check-ins again; days the office decided are kept. */
export function demoRecalculate(
  state: DemoCheckIns,
  people: DemoPerson[],
  month: string,
): { state: DemoCheckIns; changes: DayChange[]; kept: number } {
  const changes: DayChange[] = [];
  let kept = 0;
  const marks = state.marks.map((mark) => {
    const person = people.find((item) => item.id === mark.member);
    if (!person || !mark.date.startsWith(month)) return mark;
    if (!mark.self || !mark.checkIn) {
      kept += 1;
      return mark;
    }
    const next = { ...mark, ...demoJudge(state, person, mark.date, mark) };
    const cutOf = (item: StaffMark) =>
      (item.lateCut ?? 0) + (item.earlyCut ?? 0);
    if (
      next.status === mark.status &&
      next.reason === (mark.reason ?? "") &&
      cutOf(next) === cutOf(mark) &&
      next.overtime === (mark.overtime ?? 0) &&
      next.meals === (mark.meals ?? 0)
    )
      return mark;
    changes.push({
      member: person.id,
      name: person.name,
      date: mark.date,
      from: mark.status,
      to: next.status,
      cutBefore: cutOf(mark),
      cutAfter: cutOf(next),
      reason: next.reason,
    });
    return next;
  });
  return { state: { ...state, marks }, changes, kept };
}

export function demoWaive(
  state: DemoCheckIns,
  member: string,
  date: string,
): DemoCheckIns {
  return {
    ...state,
    marks: state.marks.map((mark) => {
      const cut = (mark.lateCut ?? 0) + (mark.earlyCut ?? 0);
      return mark.member === member && mark.date === date && cut
        ? {
            ...mark,
            lateCut: 0,
            earlyCut: 0,
            self: false,
            reason: "₹" + cut + " cut waived by the office",
          }
        : mark;
    }),
  };
}

/** The same view the server would return for this person or the office. */
export function demoCheckInView(
  state: DemoCheckIns,
  role: DemoRole,
  person: DemoPerson,
  people: DemoPerson[],
  at: { date?: string; month?: string },
  now: Date,
): CheckInView {
  const office = role === "school-admin";
  const today = localCalendarDate(now);
  const date = at.date ?? today;
  const month = at.month ?? today.slice(0, 7);
  const shown = <T extends { member: string; date: string }>(rows: T[]) =>
    rows.filter((row) =>
      office
        ? row.date === date
        : row.member === person.id && row.date.startsWith(month),
    );
  const own = hoursOf(state.rules, demoOwnHours(state, person));
  return {
    scope: office ? "office" : "self",
    canManage: office,
    today,
    date,
    month,
    campuses: state.campuses,
    rules: state.rules,
    people: office ? people.map((item) => demoOwnHours(state, item)) : [],
    startsAt: office ? "" : own.start,
    endsAt: office ? "" : own.end,
    teachers: office
      ? people
          .filter((item) => item.kind === "teacher")
          .map(({ id, name }) => ({ id, name, leave: "" }))
      : [],
    marks: shown(state.marks),
    todayMark: office
      ? null
      : (state.marks.find(
          (item) => item.member === person.id && item.date === today,
        ) ?? null),
    punches: shown(state.punches),
  };
}

/** The demo's commands: the server's, on this device's records. */
export function demoActions(
  school: string,
  person: DemoPerson,
  people: DemoPerson[],
  show: CheckInActions["show"],
): CheckInActions {
  const change = async (work: (state: DemoCheckIns) => DemoCheckIns) =>
    demoCheckInStore.update((state) => ({
      schools: {
        ...state.schools,
        [school]: work(demoSchoolOf(state, school)),
      },
    }));
  return {
    show,
    punch: (action, photo, fix) =>
      change((state) =>
        demoPunch(state, person, action, photo, fix, new Date()),
      ),
    photo: async (id) => {
      const found = demoSchoolOf(
        demoCheckInStore.snapshot(),
        school,
      ).punches.find((item) => item.id === id)?.image;
      requireRule(found, "The photo isn't available.");
      return found;
    },
    log: async (month) => {
      const state = demoSchoolOf(demoCheckInStore.snapshot(), school);
      return {
        marks: state.marks.filter((mark) => mark.date.startsWith(month)),
        punches: state.punches.filter((row) => row.date.startsWith(month)),
      };
    },
    saveCampus: (input) => change((state) => demoSaveCampus(state, input)),
    removeCampus: (id) =>
      change((state) => ({
        ...state,
        campuses: state.campuses.filter((item) => item.id !== id),
      })),
    saveRules: (rules) => change((state) => demoSaveRules(state, rules)),
    saveHours: (members, hours) =>
      change((state) => demoSaveHours(state, members, hours)),
    recalculate: async (month, apply) => {
      let result: Recalculation = { changes: [], kept: 0, applied: apply };
      const work = (state: DemoCheckIns) => {
        const next = demoRecalculate(state, people, month);
        result = { changes: next.changes, kept: next.kept, applied: apply };
        return next.state;
      };
      if (apply) await change(work);
      else work(demoSchoolOf(demoCheckInStore.snapshot(), school));
      return result;
    },
    waive: (member, date) => change((state) => demoWaive(state, member, date)),
    markTeachers: (date, marks) =>
      change((state) => demoMark(state, date, marks)),
  };
}
