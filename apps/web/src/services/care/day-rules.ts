/**
 * What kind of day a check-in and check-out make, and what it does to pay:
 * the school's attendance rules, as in HR Intel's day rules. The office sets
 * them in Administration → Attendance Settings. Pure sums, no clock. No
 * imports: copied to the API by apps/api/scripts/sync-lms-models.js.
 */
export type DayStatus = "Present" | "Late" | "Half day" | "Absent" | "On leave";
export type Hours = { start: string; end: string };

/** Coming late, or leaving early. */
export type TimeRule = {
  on: boolean;
  /** Minutes that are forgiven. */
  grace: number;
  /** half: the day becomes a half day. cut: `amount` for every `every` minutes. */
  action: "half" | "cut";
  amount: number;
  every: number;
  /** More than this many minutes makes the day Absent. 0 = never. */
  absentAfter: number;
};
export type MealRule = {
  key: "breakfast" | "lunch" | "dinner";
  on: boolean;
  at: string;
  amount: number;
  /** Paid every day they come in, not only when in at the meal's time. */
  everyDay: boolean;
  /** Also paid on a half day. */
  half: boolean;
};
export type DayRules = Hours & {
  /** Off: check-ins are only Present or Late, and nothing is cut. */
  on: boolean;
  late: TimeRule;
  early: TimeRule;
  /** In after the middle of the day, or out before it, is Absent. */
  halfPoint: boolean;
  /** In after this time is Absent, instead of the middle. "" = the middle. */
  halfInAt: string;
  /** A day's cuts never pass half a day's pay. */
  capHalfDay: boolean;
  leavePaid: boolean;
  /** Every this many absences in a month cost one more day's pay. 0 = off. */
  absencesPerDayOff: number;
  overtime: { on: boolean; halfAfter: number; fullAfter: number };
  meals: MealRule[];
};

/** With the rules off, checking in this long after the start is Late. */
export const usualGrace = 15;
export const mealNames = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};

const usualTimeRule: TimeRule = {
  on: true,
  grace: usualGrace,
  action: "half",
  amount: 50,
  every: 15,
  absentAfter: 0,
};
export const usualRules: DayRules = {
  on: false,
  start: "",
  end: "",
  late: usualTimeRule,
  early: { ...usualTimeRule, grace: 0 },
  halfPoint: true,
  halfInAt: "",
  capHalfDay: true,
  leavePaid: true,
  absencesPerDayOff: 0,
  overtime: { on: false, halfAfter: 4, fullAfter: 6 },
  meals: [
    ["breakfast", "08:30", 60],
    ["lunch", "13:00", 70],
    ["dinner", "20:30", 70],
  ].map(([key, at, amount]) => ({
    key: key as MealRule["key"],
    on: false,
    at: at as string,
    amount: amount as number,
    everyDay: false,
    half: true,
  })),
};

/** Fills in what is missing or of the wrong type; keeps nothing unknown. */
function complete<T extends object>(usual: T, value: unknown): T {
  const given = (value && typeof value === "object" ? value : {}) as Partial<T>;
  return Object.fromEntries(
    Object.entries(usual).map(([key, fallback]) => {
      const next = given[key as keyof T];
      if (Array.isArray(fallback)) return [key, fallback];
      if (typeof fallback === "object") return [key, complete(fallback, next)];
      return [key, typeof next === typeof fallback ? next : fallback];
    }),
  ) as T;
}

/** Stored or received rules, made complete. */
export function readRules(value: unknown): DayRules {
  const rules = complete(usualRules, value);
  const meals = (value as Partial<DayRules> | null)?.meals;
  return {
    ...rules,
    meals: usualRules.meals.map((meal) => ({
      ...complete(
        meal,
        Array.isArray(meals) && meals.find((item) => item?.key === meal.key),
      ),
      key: meal.key,
    })),
  };
}

const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isTime = (value: string) => clock.test(value);
const minutes = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
/** Minutes from one time to the next, past midnight if need be. */
const span = (from: string, to: string) =>
  (minutes(to) - minutes(from) + 1440) % 1440;
/** Minutes `time` is after `start`; negative when before it. */
const after = (time: string, start: string) =>
  ((span(start, time) + 720) % 1440) - 720;
const plus = (time: string, extra: number) => {
  const total = (((minutes(time) + extra) % 1440) + 1440) % 1440;
  return (
    String(Math.floor(total / 60)).padStart(2, "0") +
    ":" +
    String(total % 60).padStart(2, "0")
  );
};
/** "09:05" as "9:05 AM". */
const said = (time: string) => {
  const hours = Number(time.slice(0, 2));
  return (hours % 12 || 12) + time.slice(2, 5) + (hours < 12 ? " AM" : " PM");
};

/** Why a person's or the school's hours can't be saved, or "". */
export function hoursProblem({ start, end }: Hours) {
  if (!isTime(start) || !isTime(end))
    return "Enter both a check-in and a check-out time.";
  return start === end ? "Check-in and check-out can't be the same time." : "";
}

/** Why the rules can't be saved, or "". */
export function rulesProblem(rules: DayRules) {
  const whole = (value: number, low: number, high: number) =>
    Number.isInteger(value) && value >= low && value <= high;
  if (rules.on || rules.start || rules.end) {
    const problem = hoursProblem(rules);
    if (problem) return "School hours: " + problem;
  }
  const sides = [
    ["Coming late", rules.late],
    ["Leaving early", rules.early],
  ] as const;
  for (const [name, side] of sides) {
    if (!["half", "cut"].includes(side.action))
      return name + ": choose a half day or a money cut.";
    if (!whole(side.grace, 0, 240))
      return name + ": the grace must be 0 to 240 minutes.";
    if (!whole(side.absentAfter, 0, 720))
      return name + ": the absent limit must be 0 to 720 minutes.";
    if (side.on && side.absentAfter && side.absentAfter <= side.grace)
      return name + ": the absent limit must be longer than the grace.";
    if (!whole(side.amount, 1, 5000)) return name + ": cut ₹1 to ₹5,000.";
    if (!whole(side.every, 1, 240))
      return name + ": cut for every 1 to 240 minutes.";
  }
  if (rules.halfInAt) {
    const at = isTime(rules.halfInAt) ? span(rules.start, rules.halfInAt) : 0;
    if (!at || at >= span(rules.start, rules.end))
      return "Absent if in after: choose a time inside the school hours.";
    if (rules.late.on && at <= rules.late.grace)
      return "Absent if in after: choose a time later than the grace.";
  }
  if (!whole(rules.absencesPerDayOff, 0, 26))
    return "Absences for one more day's pay must be 0 to 26 (0 = off).";
  const { halfAfter, fullAfter } = rules.overtime;
  if (!(halfAfter > 0 && fullAfter > halfAfter && fullAfter <= 16))
    return "Overtime: a full day needs more hours than a half day, up to 16.";
  for (const meal of rules.meals)
    if (!isTime(meal.at) || !whole(meal.amount, 0, 5000))
      return mealNames[meal.key] + ": enter a time and ₹0 to ₹5,000.";
  return "";
}

/** A person's own hours, or the school's when they have none. */
export const hoursOf = (rules: DayRules, own?: Hours | null): Hours =>
  own?.start
    ? { start: own.start, end: own.end }
    : { start: rules.start, end: rules.end };

export type Judged = {
  status: DayStatus;
  /** In plain words, when there is something to say. */
  reason: string;
  /** Whole rupees. */
  lateCut: number;
  earlyCut: number;
  /** Extra days earned: 0, 0.5 or 1. */
  overtime: number;
  meals: number;
};

/** What the rules make of one day. `checkOut` is "" while still in. */
export function judgeDay(
  rules: DayRules,
  hours: Hours,
  day: { checkIn: string; checkOut: string },
  about: { dayPay?: number; halfLeave?: string } = {},
): Judged {
  const { start, end } = hours;
  const result: Judged = {
    status: "Present",
    reason: "",
    lateCut: 0,
    earlyCut: 0,
    overtime: 0,
    meals: 0,
  };
  const late = start ? after(day.checkIn, start) : 0;
  if (!rules.on) {
    if (late > usualGrace) result.status = "Late";
    return result;
  }
  const reasons: string[] = [];
  const rank = ["Present", "Late", "Half day", "Absent"];
  const mark = (status: DayStatus, reason: string) => {
    if (rank.indexOf(status) <= rank.indexOf(result.status)) return;
    result.status = status;
    reasons.push(reason);
  };
  const length = start && end ? span(start, end) : 0;
  const middle = Math.floor(length / 2);
  const out = day.checkOut ? late + span(day.checkIn, day.checkOut) : null;

  if (about.halfLeave) mark("Half day", "Approved leave: " + about.halfLeave);
  else if (start) {
    const came = "In at " + said(day.checkIn);
    // The chosen time moves with each person's own hours.
    const chosen =
      rules.halfInAt && rules.start ? span(rules.start, rules.halfInAt) : 0;
    if (
      rules.late.on &&
      rules.late.absentAfter &&
      late > rules.late.absentAfter
    )
      mark("Absent", came + ", " + late + " min late");
    else if (
      rules.halfPoint &&
      length &&
      (chosen ? late > Math.min(chosen, length) : late >= middle)
    )
      mark("Absent", came + ", after " + said(plus(start, chosen || middle)));
    else if (late > rules.late.grace) {
      const by = came + ", " + late + " min after " + said(start);
      if (rules.late.on && rules.late.action === "half") mark("Half day", by);
      else {
        mark("Late", by);
        if (rules.late.on)
          result.lateCut =
            Math.ceil((late - rules.late.grace) / rules.late.every) *
            rules.late.amount;
      }
    }
    if (out !== null && length) {
      const early = length - out;
      const left = "Out at " + said(day.checkOut);
      if (
        rules.early.on &&
        rules.early.absentAfter &&
        early > rules.early.absentAfter
      )
        mark("Absent", left + ", " + early + " min early");
      else if (rules.halfPoint && out < middle)
        mark("Absent", left + ", before " + said(plus(start, middle)));
      else if (rules.early.on && early > rules.early.grace) {
        const by = left + ", " + early + " min early";
        if (rules.early.action === "half") mark("Half day", by);
        else {
          reasons.push(by);
          result.earlyCut =
            Math.ceil((early - rules.early.grace) / rules.early.every) *
            rules.early.amount;
        }
      }
    }
  }
  if (result.status === "Absent") result.lateCut = result.earlyCut = 0;

  // A cut never costs more than a half day would.
  const most =
    rules.capHalfDay && about.dayPay ? Math.round(about.dayPay / 2) : Infinity;
  const cuts = result.lateCut + result.earlyCut;
  if (cuts > most) {
    result.lateCut = Math.min(result.lateCut, most);
    result.earlyCut = most - result.lateCut;
  }
  if (cuts)
    reasons.push(
      "₹" +
        Math.min(cuts, most) +
        " cut" +
        (cuts > most ? " (half a day's pay, the most)" : ""),
    );

  if (out !== null && result.status !== "Absent") {
    // Within the grace counts from the start; coming early earns nothing.
    const extra = out - length;
    if (rules.overtime.on && length) {
      if (extra >= rules.overtime.fullAfter * 60) result.overtime = 1;
      else if (extra >= rules.overtime.halfAfter * 60) result.overtime = 0.5;
      if (result.overtime)
        reasons.push(
          "+" + (result.overtime === 1 ? "1 day" : "half a day") + " overtime",
        );
    }
  }
  if (result.status !== "Absent")
    for (const meal of rules.meals) {
      if (!meal.on || (result.status === "Half day" && !meal.half)) continue;
      const there =
        day.checkOut &&
        span(day.checkIn, meal.at) <= span(day.checkIn, day.checkOut);
      if (meal.everyDay || there) result.meals += meal.amount;
    }
  if (result.meals) reasons.push("₹" + result.meals + " meal money");
  result.reason = reasons.join(" · ").slice(0, 200);
  return result;
}

/** A month's pay from its salary and days. Whole rupees. */
export function monthPay(
  rules: DayRules,
  salary: number,
  daysInMonth: number,
  marks: readonly (Omit<Judged, "reason" | "status"> & { status: string })[],
) {
  const count = (status: string) =>
    marks.filter((item) => item.status === status).length;
  const sum = (pick: (item: (typeof marks)[number]) => number) =>
    marks.reduce((total, item) => total + pick(item), 0);
  const absentDays = count("Absent");
  const halfDays = count("Half day");
  const lost =
    absentDays +
    halfDays / 2 +
    (rules.on && !rules.leavePaid ? count("On leave") : 0) +
    (rules.on && rules.absencesPerDayOff
      ? Math.floor(absentDays / rules.absencesPerDayOff)
      : 0);
  const day = salary / daysInMonth;
  const cuts = sum((item) => item.lateCut + item.earlyCut);
  const extras =
    Math.round(day * sum((item) => item.overtime)) + sum((item) => item.meals);
  return {
    presentDays: count("Present") + count("Late"),
    halfDays,
    absentDays,
    /** Late and early cuts, part of `deductions`. */
    cuts,
    /** Overtime days and meal money. */
    extras,
    deductions: Math.min(salary + extras, Math.round(day * lost) + cuts),
  };
}

/** The rules in plain words: for the school hours, or one person's `own`. */
export function rulesInWords(school: DayRules, own?: Hours): string[] {
  const rules =
    own?.start && isTime(own.start)
      ? {
          ...school,
          ...own,
          // The chosen time moves with each person's own hours.
          halfInAt:
            school.halfInAt && school.start && own.end
              ? plus(
                  own.start,
                  Math.min(
                    span(school.start, school.halfInAt),
                    span(own.start, own.end),
                  ),
                )
              : "",
        }
      : school;
  if (!rules.on)
    return [
      rules.start
        ? "In after " +
          said(plus(rules.start, usualGrace)) +
          ": marked Late. Nothing is cut from pay."
        : "No school hours are set, so nobody is marked Late unless they have their own times.",
    ];
  const { start, end, late, early } = rules;
  const cut = (side: TimeRule) =>
    side.action === "half"
      ? "half day"
      : "₹" + side.amount + " cut for every " + side.every + " minutes";
  const middle = Math.floor(span(start, end) / 2);
  return [
    (own ? "Your hours are " : "School hours are ") +
      said(start) +
      (end ? " to " + said(end) : "") +
      ".",
    late.on
      ? "In after " + said(plus(start, late.grace)) + ": " + cut(late) + "."
      : "Coming late is marked, but costs nothing.",
    late.on &&
      late.absentAfter &&
      "In after " + said(plus(start, late.absentAfter)) + ": absent.",
    end &&
      early.on &&
      "Out before " + said(plus(end, -early.grace)) + ": " + cut(early) + ".",
    end &&
      early.on &&
      early.absentAfter &&
      "Out before " + said(plus(end, -early.absentAfter)) + ": absent.",
    end &&
      rules.halfPoint &&
      "In after " +
        said(rules.halfInAt || plus(start, middle)) +
        ", or out before " +
        said(plus(start, middle)) +
        ": absent.",
    rules.capHalfDay &&
      [late, early].some((side) => side.on && side.action === "cut") &&
      "One day's cuts never pass half a day's pay.",
    rules.overtime.on &&
      "Staying " +
        rules.overtime.halfAfter +
        " hours past the end earns half a day; " +
        rules.overtime.fullAfter +
        " hours earns a day.",
    ...rules.meals.map(
      (meal) =>
        meal.on &&
        mealNames[meal.key] +
          ": ₹" +
          meal.amount +
          (meal.everyDay
            ? " every day."
            : " when in at " + said(meal.at) + "."),
    ),
    rules.leavePaid ? "Approved leave is paid." : "Approved leave is unpaid.",
    rules.absencesPerDayOff &&
      "Every " +
        rules.absencesPerDayOff +
        " absences in a month cost one more day's pay.",
  ].filter((line): line is string => !!line);
}
