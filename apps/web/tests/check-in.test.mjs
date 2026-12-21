import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/"))
      return next(
        new URL("../src/" + specifier.slice(2) + ".ts", import.meta.url).href,
        context,
      );
    if (
      specifier.startsWith(".") &&
      !specifier.endsWith(".ts") &&
      context.parentURL?.endsWith(".ts")
    )
      return next(specifier + ".ts", context);
    return next(specifier, context);
  },
});

// Check-in without a server (the browser demo and the Android app): the same
// rules as the API, on this device's records.
const {
  demoCheckInView,
  demoMark,
  demoPunch,
  demoRecalculate,
  demoSampleMarks,
  demoSaveCampus,
  demoSaveHours,
  demoSaveRules,
  demoSchoolOf,
  demoWaive,
} = await import("../src/services/check-in-demo.ts");
const {
  hoursOf,
  judgeDay,
  monthPay,
  readRules,
  rulesInWords,
  rulesProblem,
  usualRules,
} = await import("../src/services/care/day-rules.ts");

const gate = { latitude: 30.3165, longitude: 78.0322 };
const fix = (metres = 0, extra = {}) => ({
  latitude: gate.latitude + metres / 111_195,
  longitude: gate.longitude,
  accuracy: 10,
  mocked: false,
  ...extra,
});
const at = (time) => new Date("2026-12-21T" + time + ":00");
const teacher = {
  id: "t1",
  name: "Neha",
  kind: "teacher",
  job: "Teacher",
  start: "",
  end: "",
};
const image = "data:image/jpeg;base64,AAAA";
// A new school: 08:00 to 15:00, rules off.
const empty = demoSchoolOf({ schools: {} }, "s");
const school = demoSaveCampus(empty, {
  name: " Main campus ",
  ...gate,
  radius: 100,
});

test("a campus is checked and saved; editing keeps one", () => {
  assert.equal(school.campuses[0].name, "Main campus");
  assert.throws(
    () => demoSaveCampus(empty, { name: "Main", ...gate, radius: 5 }),
    /radius/,
  );
  const wider = demoSaveCampus(school, { ...school.campuses[0], radius: 200 });
  assert.equal(wider.campuses.length, 1);
  assert.equal(wider.campuses[0].radius, 200);
});

test("check-in needs a photo, a location and the campus", () => {
  const go = (action, photo, where, time = "08:05") =>
    demoPunch(school, teacher, action, photo, where, at(time));
  assert.throws(() => go("in", "", fix()), /photo/);
  assert.throws(() => go("in", image, null), /Turn on location/);
  assert.throws(() => go("in", image, fix(900)), /900 m from Main campus/);
  assert.throws(() => go("out", image, fix()), /Check in first/);
  assert.equal(go("in", image, fix(50)).marks[0].status, "Present");
  assert.equal(go("in", image, fix(50), "08:16").marks[0].status, "Late");
});

test("in, then out, once each; the office sees both with flags", () => {
  let state = demoPunch(school, teacher, "in", image, fix(), at("08:05"));
  assert.throws(
    () => demoPunch(state, teacher, "in", image, fix(), at("08:06")),
    /checked in at 08:05/,
  );
  state = demoPunch(
    state,
    teacher,
    "out",
    image,
    fix(20, { accuracy: 400, mocked: true }),
    at("14:30"),
  );
  assert.throws(
    () => demoPunch(state, teacher, "out", image, fix(), at("14:31")),
    /checked out at 14:30/,
  );
  const view = (role) =>
    demoCheckInView(state, role, teacher, [teacher], {}, at("15:00"));
  assert.equal(view("teacher").todayMark.checkOut, "14:30");
  const office = view("school-admin");
  assert.equal(office.punches.length, 2);
  assert.deepEqual(
    [office.punches[1].mocked, office.punches[1].weak],
    [true, true],
  );
  const other = { ...teacher, id: "t2" };
  assert.equal(
    demoCheckInView(state, "teacher", other, [], {}, at("15:00")).punches
      .length,
    0,
  );
});

test("a person the office marked away can't check in", () => {
  const away = demoMark(school, "2026-12-21", [
    {
      member: "t1",
      status: "On leave",
      checkIn: "08:00",
      checkOut: "",
      note: "",
    },
  ]);
  assert.equal(away.marks[0].checkIn, "");
  assert.throws(
    () => demoPunch(away, teacher, "in", image, fix(), at("08:05")),
    /marked you on leave/,
  );
});

test("only the newest 30 selfies stay on the device", () => {
  let state = school;
  for (let index = 0; index < 32; index += 1)
    state = demoPunch(
      state,
      { ...teacher, id: "p" + index },
      "in",
      image,
      fix(),
      at("08:00"),
    );
  assert.equal(state.punches.length, 32);
  assert.equal(state.punches.filter((item) => item.photo).length, 30);
  assert.equal(state.punches[0].image, "");
});

test("the dial's sums: spans, labels, arcs and the on-time run", async () => {
  const dial = await import("../src/features/staff/shift-dial.ts");
  assert.equal(dial.spanMinutes("09:02", "16:10"), 428);
  assert.equal(dial.spanMinutes("22:00", "06:00"), 480);
  assert.deepEqual([428, 480, 45, 0].map(dial.durationLabel), [
    "7h 8m",
    "8h",
    "45m",
    "0m",
  ]);
  assert.deepEqual(["00:05", "09:05", "12:00", "23:59"].map(dial.clock12), [
    "12:05 AM",
    "9:05 AM",
    "12:00 PM",
    "11:59 PM",
  ]);
  // 3 o'clock is on the right; three hours from noon end there.
  assert.deepEqual(dial.dialPoint(dial.dialAngle("15:00")), { x: 300, y: 170 });
  assert.equal(dial.dialArc("12:00", 180), "M 170 40 A 130 130 0 0 1 300 170");
  assert.equal(dial.dialArc("12:00", 0), "");
  const day = (date, status) => ({ date: "2026-12-" + date, status });
  const marks = [
    day("14", "Late"),
    day("15", "Present"),
    day("16", "On leave"),
    day("18", "Present"),
    day("21", "Present"),
  ];
  assert.equal(dial.onTimeStreak(marks, "2026-12-21"), 3);
  assert.equal(dial.onTimeStreak(marks, "2026-12-14"), 0);
  assert.equal(dial.onTimeStreak([], "2026-12-21"), 0);
});

/* ---------- The attendance rules ---------- */

const on = (extra = {}) =>
  readRules({
    ...usualRules,
    on: true,
    start: "09:00",
    end: "17:00",
    ...extra,
  });
const cutRule = (extra = {}) => ({
  ...usualRules.late,
  action: "cut",
  amount: 50,
  every: 15,
  ...extra,
});
const judge = (rules, checkIn, checkOut = "", about = {}, own) =>
  judgeDay(rules, hoursOf(rules, own), { checkIn, checkOut }, about);

test("rules off: Late after 15 minutes, and nothing else", () => {
  const off = { ...on(), on: false };
  assert.equal(judge(off, "09:15").status, "Present");
  assert.deepEqual(judge(off, "16:59", "17:00"), {
    status: "Late",
    reason: "",
    lateCut: 0,
    earlyCut: 0,
    overtime: 0,
    meals: 0,
  });
});

test("late and early: the grace, half days, cuts and limits", () => {
  const half = on();
  assert.equal(judge(half, "09:15").status, "Present");
  assert.equal(judge(half, "09:16").status, "Half day");
  assert.equal(judge(half, "08:30", "17:00").status, "Present");
  assert.equal(judge(half, "09:00", "16:59").status, "Half day");
  const cut = on({ late: cutRule(), early: cutRule({ grace: 0, amount: 20 }) });
  // One block for each started 15 minutes past the grace.
  assert.deepEqual(
    ["09:15", "09:16", "09:30", "09:31"].map((at) => judge(cut, at).lateCut),
    [0, 50, 50, 100],
  );
  const both = judge(cut, "09:20", "16:40");
  assert.deepEqual(
    [both.status, both.lateCut, both.earlyCut],
    ["Late", 50, 40],
  );
  assert.match(both.reason, /20 min after 9:00 AM.*20 min early.*₹90 cut/);
  // Never more than half a day's pay.
  const most = judge(cut, "11:00", "16:40", { dayPay: 500 });
  assert.deepEqual([most.lateCut, most.earlyCut], [250, 0]);
  assert.equal(
    judge({ ...cut, capHalfDay: false }, "11:00", "", { dayPay: 500 }).lateCut,
    350,
  );
  const strict = on({ late: cutRule({ absentAfter: 60 }) });
  assert.equal(judge(strict, "10:00").status, "Late");
  const absent = judge(strict, "10:01");
  assert.deepEqual([absent.status, absent.lateCut], ["Absent", 0]);
});

test("the half-day point, chosen times, leave and people's own hours", () => {
  const rules = on({ late: cutRule() });
  assert.equal(judge(rules, "12:59").status, "Late");
  assert.equal(judge(rules, "13:00").status, "Absent");
  assert.equal(judge(rules, "09:00", "12:59").status, "Absent");
  assert.equal(judge({ ...rules, halfPoint: false }, "13:30").status, "Late");
  const chosen = { ...rules, halfInAt: "11:00" };
  assert.equal(judge(chosen, "11:00").status, "Late");
  assert.equal(judge(chosen, "11:01").status, "Absent");
  // The chosen time moves with a person's own hours.
  const own = { start: "07:00", end: "15:00" };
  assert.equal(judge(chosen, "09:00", "", {}, own).status, "Late");
  assert.equal(judge(chosen, "09:01", "", {}, own).status, "Absent");
  const leave = judge(rules, "13:05", "17:00", { halfLeave: "First half" });
  assert.deepEqual([leave.status, leave.lateCut], ["Half day", 0]);
  // A night shift crosses midnight.
  const night = { start: "22:00", end: "06:00" };
  assert.equal(judge(rules, "21:50", "06:00", {}, night).status, "Present");
  assert.equal(judge(rules, "22:20", "06:00", {}, night).lateCut, 50);
});

test("overtime and meal money", () => {
  const rules = on({
    overtime: { on: true, halfAfter: 2, fullAfter: 4 },
    meals: usualRules.meals.map((meal) => ({
      ...meal,
      on: meal.key !== "breakfast",
    })),
  });
  assert.equal(judge(rules, "09:00", "18:59").overtime, 0);
  assert.equal(judge(rules, "09:00", "19:00").overtime, 0.5);
  assert.equal(judge(rules, "07:00", "17:00").overtime, 0, "early earns none");
  const long = judge(rules, "09:00", "21:00");
  assert.deepEqual([long.overtime, long.meals], [1, 140]);
  assert.equal(judge(rules, "09:00").meals, 0, "not until they leave");
});

test("a month's pay: absences, cuts, unpaid leave, extras", () => {
  const day = (status, extra = {}) => ({
    status,
    lateCut: 0,
    earlyCut: 0,
    overtime: 0,
    meals: 0,
    ...extra,
  });
  const marks = [
    day("Present", { overtime: 1, meals: 70 }),
    day("Late", { lateCut: 100, earlyCut: 50 }),
    day("Half day"),
    ...Array.from({ length: 3 }, () => day("Absent")),
    day("On leave"),
  ];
  assert.deepEqual(monthPay(on(), 30000, 30, marks), {
    presentDays: 2,
    halfDays: 1,
    absentDays: 3,
    cuts: 150,
    extras: 1070,
    deductions: 3650,
  });
  const strict = on({ leavePaid: false, absencesPerDayOff: 3 });
  assert.equal(monthPay(strict, 30000, 30, marks).deductions, 5650);
  const off = { ...strict, on: false };
  assert.equal(monthPay(off, 30000, 30, marks).deductions, 3650);
});

test("bad rules are refused; missing parts are filled in", () => {
  assert.equal(rulesProblem(on()), "");
  assert.equal(rulesProblem(readRules({})), "");
  assert.deepEqual(readRules({ on: "yes", late: { grace: "5" }, x: 1 }), {
    ...usualRules,
  });
  for (const [wrong, message] of [
    [{ start: "" }, /School hours/],
    [{ end: "09:00" }, /same time/],
    [{ late: cutRule({ grace: -1 }) }, /grace/],
    [{ late: cutRule({ grace: 30, absentAfter: 20 }) }, /longer than/],
    [{ early: cutRule({ every: 0 }) }, /every/],
    [{ halfInAt: "18:00" }, /inside the school hours/],
    [{ overtime: { on: true, halfAfter: 4, fullAfter: 3 } }, /Overtime/],
    [{ absencesPerDayOff: 1.5 }, /0 to 26/],
  ])
    assert.match(rulesProblem(on(wrong)), message);
});

test("the rules in words, for the school and for one person", () => {
  const rules = on({ late: cutRule(), halfInAt: "11:00" });
  const words = rulesInWords(rules).join("\n");
  assert.match(words, /School hours are 9:00 AM to 5:00 PM/);
  assert.match(words, /In after 9:15 AM: ₹50 cut for every 15 minutes/);
  assert.match(words, /In after 11:00 AM, or out before 1:00 PM: absent/);
  const own = rulesInWords(rules, { start: "07:00", end: "15:00" }).join("\n");
  assert.match(own, /Your hours are 7:00 AM to 3:00 PM/);
  assert.match(own, /In after 9:00 AM, or out before 11:00 AM: absent/);
  assert.doesNotMatch(
    rulesInWords(rules, { start: "07:00", end: "" }).join("\n"),
    /Out before|out before|NaN/,
  );
});

test("on the device: hours for many, recalculating, waiving", () => {
  const guard = { ...teacher, id: "g1", kind: "staff", salary: 31000 };
  const people = [teacher, guard];
  let state = demoPunch(school, teacher, "in", image, fix(), at("08:40"));
  state = demoPunch(state, guard, "in", image, fix(), at("08:40"));
  assert.equal(state.marks[0].status, "Late");
  state = demoSaveRules(state, on({ late: cutRule(), start: "08:00" }));
  assert.throws(() => demoSaveHours(state, [], { start: "", end: "" }), /who/);
  assert.throws(
    () => demoSaveHours(state, ["t1"], { start: "08:30", end: "" }),
    /both/,
  );
  // One person's own hours: 08:40 is within the grace of 08:30.
  state = demoSaveHours(state, ["t1"], { start: "08:30", end: "15:30" });
  const first = demoRecalculate(state, people, "2026-12");
  assert.deepEqual(
    first.changes.map((item) => [item.member, item.to, item.cutAfter]),
    [
      ["t1", "Present", 0],
      ["g1", "Late", 100],
    ],
  );
  assert.equal(state.marks[1].lateCut, 0, "a preview changes nothing");
  state = first.state;
  // Saving the sheet unchanged keeps the cut; waiving forgives it for good.
  const mark = state.marks.find((item) => item.member === "g1");
  const same = demoMark(state, mark.date, [{ ...mark, note: "Rain" }]);
  assert.equal(same.marks.find((m) => m.member === "g1").lateCut, 100);
  state = demoWaive(state, "g1", mark.date);
  const again = demoRecalculate(state, people, "2026-12");
  assert.deepEqual([again.changes.length, again.kept], [0, 1]);
  // Back to the school's hours.
  state = demoSaveHours(state, ["t1"], { start: "", end: "" });
  const view = demoCheckInView(
    state,
    "teacher",
    teacher,
    people,
    {},
    at("09:00"),
  );
  assert.deepEqual([view.startsAt, view.endsAt], ["08:00", "17:00"]);
  assert.deepEqual(view.people, [], "others' hours are for the office only");
});

test("sample days follow the calendar and the person's hours", () => {
  const days = [
    { date: "2026-12-14", status: "present" },
    { date: "2026-12-15", status: "absent" },
    { date: "2026-12-16", status: "holiday" },
    { date: "2026-12-17", status: "half" },
  ];
  const marks = demoSampleMarks(empty, teacher, days);
  assert.deepEqual(
    marks.map((mark) => mark.date.slice(8)),
    ["14", "15", "17"],
  );
  assert.ok(["Present", "Late"].includes(marks[0].status));
  assert.match(marks[0].checkIn, /^0[78]:\d\d$/);
  assert.match(marks[0].checkOut, /^15:\d\d$/);
  assert.deepEqual([marks[1].status, marks[1].checkIn], ["On leave", ""]);
  assert.equal(marks[2].status, "Half day");
});
