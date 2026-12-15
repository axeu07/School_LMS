/**
 * Demo data for a client demo: "Oak & Ivy Early Years", one real (client)
 * preschool with a week or two of believable records.
 *
 *   npm run build -w @school-lms/api
 *   node apps/api/scripts/oak-ivy-demo.mjs            (re)create the school
 *   node apps/api/scripts/oak-ivy-demo.mjs --remove   delete it, create nothing
 *
 * Needs the local database in apps/api/.env.local, already migrated and seeded
 * (npm run db:seed -w @school-lms/api: it makes the platform owner).
 *
 * The API is booted in this process and filled through its HTTP endpoints, so
 * the business rules apply. Email and SMS are captured and never sent. Prisma
 * is used only for passwords, the theme flag, back-dated gate and trip rows,
 * and removing the school. Refuses to run when NODE_ENV=production.
 *
 * Sign-in accounts (password OakIvy@2026), school code OAKIVY:
 *   admin@oakivy.test    School Admin  Ritika Negi
 *   teacher@oakivy.test  Teacher       Neha Rawat (the only teacher)
 *   parent@oakivy.test   Parent        Ankit Sharma (father of Anaya Sharma)
 *   staff@oakivy.test    Staff         Ramesh Bisht (security guard)
 *   vendor@oakivy.test   Vendor        Rakesh Sharma (Sharma Book Depot)
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { startApi } from "../test/helpers.mjs";

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to run in production.");
  process.exit(1);
}

const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");
const {
  TransportLocationService,
} = require("../dist/modules/transport/gps/location.js");

const removeOnly = process.argv.includes("--remove");
const PASSWORD = "OakIvy@2026";
const CODE = "OAKIVY";
const SUBDOMAIN = "oakandivy";
const EMAILS = {
  admin: "admin@oakivy.test",
  teacher: "teacher@oakivy.test",
  parent: "parent@oakivy.test",
  staff: "staff@oakivy.test",
  vendor: "vendor@oakivy.test",
};
// The school website's tree mark on a cobalt badge (same drawing as
// apps/web/src/services/oak-ivy-logo.ts, tilePalette).
const LOGO_FILE = new URL("./oak-ivy-mark.svg", import.meta.url);
const skipped = [];
const made = {};

// ---------- dates (Asia/Kolkata) ----------
const stamp = (date = new Date()) =>
  Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
const nowParts = stamp();
const today = `${nowParts.year}-${nowParts.month}-${nowParts.day}`;
const shift = (date, days) => {
  const value = new Date(date + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};
const weekday = (date) => new Date(date + "T00:00:00Z").getUTCDay();
const isSchoolDay = (date) => ![0, 6].includes(weekday(date));
const dateOnly = (date) => new Date(date + "T00:00:00Z");
const at = (date, time) => new Date(`${date}T${time}:00+05:30`);
const schoolDays = [];
for (let d = today; schoolDays.length < 15; d = shift(d, -1))
  if (isSchoolDay(d)) schoolDays.unshift(d);
const latest = schoolDays[schoolDays.length - 1];
const liveToday = latest === today;
const nextSchoolDay = (() => {
  let d = shift(today, 1);
  while (!isSchoolDay(d)) d = shift(d, 1);
  return d;
})();
// The academic year runs April to March; the year starting in April.
const yearStartCal =
  Number(today.slice(5, 7)) >= 4
    ? Number(today.slice(0, 4))
    : Number(today.slice(0, 4)) - 1;
const year = {
  name: `${yearStartCal}-${String(yearStartCal + 1).slice(2)}`,
  start: `${yearStartCal}-04-01`,
  end: `${yearStartCal + 1}-03-31`,
};

// ---------- API plumbing ----------
let api;
const call = (path, options) => api.call(path, options);
const send = (method) => (path, token, body) =>
  call(path, { method, token, body });
const post = send("POST");
const put = send("PUT");
const get = (path, token) => call(path, { token });
const ok = (res, label) => {
  if (res.status < 200 || res.status >= 300)
    throw new Error(`${label}: HTTP ${res.status} ${JSON.stringify(res.json)}`);
  return res.json;
};
/** Runs an optional piece; on failure notes it and carries on. */
async function step(label, fn) {
  try {
    await fn();
    console.log("  ok      " + label);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    skipped.push(label + ": " + reason.slice(0, 220));
    console.log("  SKIPPED " + label + " -> " + reason.slice(0, 160));
  }
}
async function signIn(identifier) {
  const res = await post("/auth/login", undefined, {
    schoolCode: CODE,
    identifier,
    password: PASSWORD,
  });
  if (res.json?.chooseSchool) {
    const option = res.json.options[0];
    const chosen = await post("/auth/select", undefined, {
      selectionToken: res.json.selectionToken,
      profile: option.profile,
    });
    return ok(chosen, "select " + identifier).accessToken;
  }
  return ok(res, "sign in " + identifier).accessToken;
}

// ---------- removing the school ----------
async function removeSchool() {
  const { db } = api;
  const school = await db.school.findFirst({
    where: { OR: [{ code: CODE }, { subdomain: SUBDOMAIN }] },
    select: { id: true, isDemo: true },
  });
  if (school?.isDemo)
    throw new Error("Refusing to delete a browser-demo school.");
  let userIds = [];
  if (school) {
    userIds = (
      await db.schoolMembership.findMany({
        where: { schoolId: school.id },
        select: { userId: true },
      })
    ).map((m) => m.userId);
    const tables = (
      await db.$queryRawUnsafe(
        `SELECT table_name AS t FROM information_schema.columns
         WHERE column_name = 'schoolId' AND table_schema = 'public' AND table_name <> 'School'`,
      )
    ).map((row) => row.t);
    // Fee, health, gate and similar records are protected from deletion; the
    // whole school goes with triggers and foreign keys off for this one
    // transaction (local superuser only, like the test clean-up).
    await db.$transaction([
      db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
      ...tables.map((t) =>
        db.$executeRawUnsafe(
          `DELETE FROM "${t}" WHERE "schoolId" = '${school.id}'::uuid`,
        ),
      ),
      db.$executeRawUnsafe(
        `DELETE FROM "School" WHERE id = '${school.id}'::uuid`,
      ),
    ]);
  }
  const gone = await db.user.deleteMany({
    where: {
      OR: [{ id: { in: userIds } }, { email: { in: Object.values(EMAILS) } }],
      schoolMemberships: { none: {} },
    },
  });
  console.log(
    school
      ? `Removed Oak & Ivy and ${gone.count} user accounts.`
      : "No Oak & Ivy school found.",
  );
}

// ---------- the data ----------
const children = [
  ["Anaya Sharma", "Ankit Sharma", "Father"],
  ["Aarav Bisht", "Rohit Bisht", "Father"],
  ["Vihaan Rawat", "Sunita Rawat", "Mother"],
  ["Myra Thapa", "Deepa Thapa", "Mother"],
  ["Kabir Negi", "Manoj Negi", "Father"],
  ["Ishita Joshi", "Neelam Joshi", "Mother"],
  ["Reyansh Gupta", "Vikas Gupta", "Father"],
  ["Saanvi Pant", "Kavita Pant", "Mother"],
  ["Advik Rana", "Pradeep Rana", "Father"],
  ["Diya Chauhan", "Rekha Chauhan", "Mother"],
  ["Arjun Bhatt", "Mukesh Bhatt", "Father"],
  ["Kiara Semwal", "Anita Semwal", "Mother"],
];
const first = (name) => name.split(" ")[0];
const slug = (name) => name.toLowerCase().replace(/[^a-z]+/g, ".");
const subjects = [
  ["Circle time", "CT"],
  ["Jolly Phonics", "JP"],
  ["Montessori", "MO"],
  ["Numeracy", "NU"],
  ["Storytelling", "ST"],
  ["Art & sensory play", "AR"],
];
const riders = {
  0: "Jakhan",
  1: "Rajpur Road",
  3: "Kishanpur",
  4: "Malsi",
  9: "Jakhan",
};
const stops = [
  ["Rajpur Road", "07:35", "13:30", 30.3552, 78.0644],
  ["Jakhan", "07:45", "13:40", 30.3868, 78.0929],
  ["Kishanpur", "07:55", "13:50", 30.3401, 78.0408],
  ["Malsi", "08:05", "14:00", 30.3957, 78.0964],
];
const activityOptions = [
  "Circle time",
  "Story time",
  "Painting",
  "Outdoor play",
  "Music & movement",
  "Blocks & puzzles",
  "Sand & water",
  "Phonics",
  "Numbers",
  "Garden walk",
];
const notes = [
  (n) => `${n} had a lovely, busy day and shared her snack with a friend.`,
  (n) => `${n} loved the story today and told us all about the little bear.`,
  (n) => `${n} was very helpful at tidy-up time. Well done!`,
  (n) => `${n} painted a big green tree today. It is going on our wall.`,
  (n) => `${n} counted up to ten all by herself. So proud!`,
  (n) => `A calm and cheerful day. ${n} enjoyed playing in the garden.`,
  (n) => `${n} tried a new puzzle and did not give up. Lovely to see.`,
  (n) => `${n} sang along during music time and made everyone smile.`,
];
const levels = ["All", "All", "Most", "All", "Some", "Most"];
const moods = ["happy", "happy", "calm", "happy", "calm", "sleepy", "happy"];
const mix = (i, d, m) => Math.abs((i * 7 + d * 13 + i * d * 3 + 5) % m);

async function main() {
  api = await startApi();
  console.log(`Today (Asia/Kolkata): ${today}`);
  await removeSchool();
  if (removeOnly) return;

  const owner = ok(
    await post("/auth/login", undefined, {
      identifier: "platform.owner@example.test",
      password: "Demo@1234",
    }),
    "platform owner sign-in (run npm run db:seed first)",
  ).accessToken;

  // ----- school, branding, accounts -----
  const onboarded = ok(
    await post("/platform/schools", owner, {
      name: "Oak & Ivy Early Years",
      code: CODE,
      subdomain: SUBDOMAIN,
      location: "Dehradun",
      status: "ACTIVE",
      productType: "preschool",
      primary: "#2447D8",
      adminName: "Ritika Negi",
      adminEmail: EMAILS.admin,
    }),
    "onboard school",
  );
  const schoolId = onboarded.school.id;
  const passwordHash = await hashPassword(PASSWORD);
  const { db } = api;
  const setPassword = (email) =>
    db.user.update({ where: { email }, data: { passwordHash } });
  await setPassword(EMAILS.admin);
  const admin = await signIn(EMAILS.admin);

  let logo = "";
  try {
    logo =
      "data:image/svg+xml;base64," + readFileSync(LOGO_FILE).toString("base64");
  } catch {
    skipped.push("logo: " + LOGO_FILE + " not found");
  }
  const branding = {
    displayName: "Oak & Ivy Early Years",
    tagline: "Dehradun · Early years, 1½ to 6",
    primary: "#2447D8",
    logo,
    code: CODE,
    subdomain: SUBDOMAIN,
    welcome:
      "Welcome to Oak & Ivy Early Years. Sign in to follow your child's day.",
  };
  let saved = await put("/school/branding", admin, branding);
  if (saved.status >= 300 && logo) {
    skipped.push(
      "logo refused by branding rules: " +
        JSON.stringify(saved.json).slice(0, 120),
    );
    saved = await put("/school/branding", admin, { ...branding, logo: "" });
  }
  ok(saved, "branding");
  const row = await db.school.findUnique({
    where: { id: schoolId },
    select: { theme: true },
  });
  await db.school.update({
    where: { id: schoolId },
    data: { theme: { ...(row.theme ?? {}), preset: "oak-ivy" } },
  });
  console.log("  ok      school, branding, theme preset oak-ivy");

  // ----- academics -----
  const changes = [
    { table: "years", record: { id: "y", ...year, status: "Active" } },
    ...subjects.map(([name, code], i) => ({
      table: "subjects",
      record: { id: "sub" + i, name, code },
    })),
    {
      table: "teachers",
      record: {
        id: "t",
        name: "Neha Rawat",
        email: EMAILS.teacher,
        availability: "",
        status: "Active",
      },
    },
    {
      table: "sections",
      record: {
        id: "x",
        grade: "Nursery",
        name: "Seedlings",
        year: "y",
        capacity: "20",
        coordinator: "t",
        status: "Active",
      },
    },
    ...subjects.map((_, i) => ({
      table: "allocations",
      record: { id: "al" + i, teacher: "t", subject: "sub" + i, section: "x" },
    })),
  ];
  children.forEach(([name, guardian, relation], i) => {
    const code = "OI-" + String(i + 1).padStart(3, "0");
    changes.push({ table: "students", record: { id: "s" + i, name, code } });
    changes.push({
      table: "enrollments",
      record: {
        id: "e" + i,
        student: "s" + i,
        section: "x",
        status: "Enrolled",
      },
    });
    changes.push({
      table: "guardians",
      record: {
        id: "g" + i,
        name: guardian,
        email: i === 0 ? EMAILS.parent : `${slug(guardian)}@oakivy.test`,
        phone: i === 0 ? "+919000000101" : "",
      },
    });
    changes.push({
      table: "links",
      record: {
        id: "l" + i,
        guardian: "g" + i,
        student: "s" + i,
        relationship: relation,
        primary: "Yes",
      },
    });
  });
  changes.push({
    table: "guardians",
    record: {
      id: "gm",
      name: "Pooja Sharma",
      email: "pooja.sharma@oakivy.test",
      phone: "",
    },
  });
  changes.push({
    table: "links",
    record: {
      id: "lm",
      guardian: "gm",
      student: "s0",
      relationship: "Mother",
      primary: "No",
    },
  });
  const doc = ok(
    await post("/school/academics/changes", admin, { changes }),
    "academics",
  );
  const sid = children.map(
    (_, i) =>
      doc.students.find(
        (s) => s.code === "OI-" + String(i + 1).padStart(3, "0"),
      ).id,
  );
  const gid = children.map((_, i) => {
    const email =
      i === 0 ? EMAILS.parent : `${slug(children[i][1])}@oakivy.test`;
    return doc.guardians.find((g) => g.email === email).id;
  });
  const ids = {
    year: doc.years[0].id,
    section: doc.sections.find((s) => s.name === "Seedlings").id,
    teacher: doc.teachers.find((t) => t.email === EMAILS.teacher).id,
    pooja: doc.guardians.find((g) => g.name === "Pooja Sharma").id,
  };
  await setPassword(EMAILS.teacher);
  await setPassword(EMAILS.parent);
  const teacher = await signIn(EMAILS.teacher);
  const parent = await signIn(EMAILS.parent);
  console.log(
    "  ok      academics: year, 6 areas, Seedlings, 12 children, guardians, 3 sign-ins",
  );

  // ----- attendance -----
  const anaya = sid[0];
  const attendance = {}; // date -> { student -> status }
  schoolDays.forEach((date, d) => {
    const marks = {};
    sid.forEach((student, i) => {
      let status = "Present";
      const r = mix(i, d, 29);
      if (i === 0) {
        if (d === schoolDays.length - 9) status = "Absent";
        else if (d === schoolDays.length - 3) status = "Late";
      } else if (r === 0 || (r === 1 && i % 3 === 0)) status = "Absent";
      else if (r >= 2 && r <= 3) status = "Late";
      marks[student] = status;
    });
    attendance[date] = marks;
  });
  await step("attendance (15 school days, by the teacher)", async () => {
    for (const date of schoolDays)
      ok(
        await post("/school/attendance", teacher, {
          section: ids.section,
          date,
          marks: attendance[date],
        }),
        "attendance " + date,
      );
  });
  const present = (date, i) => attendance[date]?.[sid[i]] !== "Absent";

  // ----- diary -----
  await step("daily diary (last 5 school days, sent to parents)", async () => {
    const days = schoolDays.slice(-5).filter((d) => d >= shift(today, -7));
    let count = 0;
    for (const date of days) {
      const isLatest = date === latest && liveToday;
      let sentToday = 0;
      for (let i = 0; i < sid.length; i++) {
        if (!present(date, i)) continue;
        const d = schoolDays.indexOf(date);
        // Today is partly filled: the first children are sent, two are drafts, the rest not started.
        let send = true;
        if (isLatest) {
          if (sentToday >= 7 + 2) continue;
          send = sentToday < 7;
          sentToday++;
        }
        const k = mix(i, d, 97);
        const napStart = ["12:15", "12:30", "12:45", "13:00"][k % 4];
        const napEnd = ["13:05", "13:20", "13:30", "13:45"][(k + 1) % 4];
        const activities = [
          ...new Set(
            [0, 3, 5, 7].map(
              (n) => activityOptions[(k + n) % activityOptions.length],
            ),
          ),
        ].slice(0, 2 + (k % 3));
        const body = {
          student: sid[i],
          date,
          meals: {
            breakfast: levels[k % 6],
            lunch: levels[(k + 2) % 6],
            snack: levels[(k + 4) % 6],
          },
          napStart: k % 11 === 0 ? "" : napStart,
          napEnd: k % 11 === 0 ? "" : napEnd,
          mood: moods[k % 7],
          potty: 1 + (k % 3),
          diaper: 0,
          activities,
          note: notes[(k + i) % notes.length](first(children[i][0])),
          send,
        };
        ok(
          await put("/school/diary", teacher, body),
          `diary ${children[i][0]} ${date}`,
        );
        count++;
      }
    }
    made.diaries = count;
  });

  // ----- health -----
  await step("health: Anaya's profile (by her father)", async () => {
    ok(
      await put("/school/health/profiles/" + anaya, parent, {
        bloodGroup: "O+",
        conditions: "",
        allergies: [
          {
            id: "new-1",
            name: "Peanuts",
            severity: "Mild",
            reaction: "Itchy mouth and a few hives",
            action:
              "Wash hands and face, give the antihistamine, and call the parents",
          },
        ],
        medicines: [],
        vaccinations: [
          { id: "new-2", name: "BCG", due: "2023-06-14", given: "2023-06-14" },
          {
            id: "new-3",
            name: "DPT booster 1",
            due: "2024-09-20",
            given: "2024-09-20",
          },
          {
            id: "new-4",
            name: "MMR 1",
            due: "2024-12-05",
            given: "2024-12-05",
          },
          {
            id: "new-5",
            name: "Hepatitis A",
            due: "2025-03-11",
            given: "2025-03-11",
          },
          { id: "new-6", name: "DPT booster 2", due: "2027-01-15", given: "" },
        ],
        doctor: {
          name: "Dr Meera Kapoor",
          clinic: "Doon Child Clinic",
          phone: "9000000110",
        },
      }),
      "Anaya health profile",
    );
  });
  await step("health: a few other children (by the office)", async () => {
    const other = (i, body) =>
      put("/school/health/profiles/" + sid[i], admin, {
        bloodGroup: "Not known",
        conditions: "",
        allergies: [],
        medicines: [],
        vaccinations: [],
        doctor: { name: "", clinic: "", phone: "" },
        ...body,
      });
    ok(
      await other(1, {
        bloodGroup: "B+",
        allergies: [
          {
            id: "n1",
            name: "Milk",
            severity: "Mild",
            reaction: "Upset stomach",
            action: "Offer water and call the parents",
          },
        ],
      }),
      "Aarav",
    );
    ok(
      await other(4, {
        bloodGroup: "A+",
        conditions: "Wears glasses; please remind him to keep them on",
      }),
      "Kabir",
    );
    ok(
      await other(7, {
        bloodGroup: "O−",
        conditions: "Mild dust sensitivity; may sneeze in the sand pit",
      }),
      "Saanvi",
    );
  });
  await step("health: minor incident (scraped knee) for Anaya", async () => {
    ok(
      await post("/school/health/incidents", teacher, {
        student: anaya,
        time: "10:20",
        kind: "Minor injury",
        description:
          "Scraped her left knee while running in the garden. She cried briefly and was fine after a cuddle.",
        action:
          "Cleaned with water, applied a plaster and sat with her for a few minutes.",
      }),
      "incident",
    );
  });

  // ----- emergency contacts -----
  await step(
    "emergency contacts (Anaya by her father, others by the office)",
    async () => {
      const asParent = (body) =>
        put("/school/emergency/contacts", parent, { student: anaya, ...body });
      ok(
        await asParent({
          name: "Ankit Sharma",
          relation: "Father",
          phone: "9000000101",
        }),
        "contact 1",
      );
      ok(
        await asParent({
          name: "Pooja Sharma",
          relation: "Mother",
          phone: "9000000102",
        }),
        "contact 2",
      );
      ok(
        await asParent({
          name: "Kamla Sharma",
          relation: "Grandmother",
          phone: "9000000103",
        }),
        "contact 3",
      );
      for (let i = 1; i < sid.length; i++)
        ok(
          await put("/school/emergency/contacts", admin, {
            student: sid[i],
            name: children[i][1],
            relation: children[i][2],
            phone: "90000002" + String(i).padStart(2, "0"),
          }),
          "contact " + children[i][0],
        );
      ok(
        await put("/school/emergency/settings", admin, {
          broadcastExpiryHours: 24,
        }),
        "emergency settings",
      );
    },
  );

  // ----- pickup -----
  await step("pickup: settings, authorised people, a pass", async () => {
    ok(
      await put("/school/pickup/settings", admin, { passWindowMinutes: 60 }),
      "pickup settings",
    );
    const person = async (name, relation, phone) => {
      const added = ok(
        await post("/school/pickup/people", parent, {
          student: anaya,
          name,
          relation,
          phone,
        }),
        "pickup person " + name,
      );
      const row = added.pickupPeople.find((p) => p.name === name);
      ok(
        await post(`/school/pickup/people/${row.id}/approve`, admin),
        "approve " + name,
      );
    };
    await person("Kamla Sharma", "Grandmother", "9000000103");
    await person("Ankit Sharma", "Father", "9000000101");
    ok(
      await post("/school/pickup/passes", parent, {
        student: anaya,
        date: nextSchoolDay,
        time: "12:45",
        name: "Kamla Sharma",
        relation: "Grandmother",
        phone: "9000000103",
        note: "Collecting Anaya for a clinic visit",
      }),
      "pickup pass",
    );
  });

  // ----- transport -----
  const gps = api.app.get(TransportLocationService);
  const bus = { vehicle: null, stops: {} };
  await step(
    "transport: Van 1, Rajpur Road route, 4 stops, 5 riders",
    async () => {
      const route = ok(
        await post("/school/transport/routes", admin, {
          name: "Rajpur Road",
          minutes: 40,
        }),
        "route",
      ).routes[0].id;
      let view;
      for (const [name, am, pm, latitude, longitude] of stops)
        view = ok(
          await post("/school/transport/stops", admin, {
            route,
            name,
            am,
            pm,
            latitude,
            longitude,
          }),
          "stop " + name,
        );
      for (const s of view.routes.find((r) => r.id === route).stops)
        bus.stops[s.name] = s.id;
      const v = ok(
        await post("/school/transport/vehicles", admin, {
          number: "UK 07 TA 2026",
          label: "Oak & Ivy Van 1",
          kind: "Van",
          capacity: 12,
          driver: "Surender Negi",
          driverPhone: "9000000120",
          attendant: "Bimla Devi",
          attendantPhone: "9000000121",
          route,
          trackerProvider: "device",
          trackerId: "oakivy-van-1",
        }),
        "vehicle",
      );
      bus.vehicle = v.vehicles.find((x) => x.label === "Oak & Ivy Van 1").id;
      for (const [i, stop] of Object.entries(riders))
        ok(
          await post("/school/transport/riders", admin, {
            student: sid[i],
            vehicle: bus.vehicle,
            stop: bus.stops[stop],
          }),
          "rider " + children[i][0],
        );
    },
  );

  // ----- gate and trip history (past days written directly, today through the API) -----
  const teacherName = "Neha Rawat";
  const rideTimes = {
    board: ["07:41", "07:51", "08:01", "08:11"],
    back: ["13:10", "13:20", "13:30", "13:40"],
  };
  await step("pickup gate + transport trips: past days and today", async () => {
    const past = schoolDays
      .slice(-5, liveToday ? -1 : undefined)
      .filter((d) => d !== today);
    const stopOrder = stops.map((s) => s[0]);
    const rows = { gate: [], trips: [] };
    past.forEach((date, d) => {
      sid.forEach((student, i) => {
        if (!present(date, i)) return;
        const bySchoolBus = i in riders && (i !== 0 || d % 2 === 0); // Anaya rides the van on some days only
        const k = mix(i, d, 40);
        const inTime = bySchoolBus
          ? "08:2" + (k % 8)
          : "08:" + String(30 + (k % 25));
        const outTime = bySchoolBus
          ? "13:1" + (k % 8)
          : "12:" + String(50 + (k % 9));
        const grandma = i === 0 && !bySchoolBus && d % 2 === 1;
        const base = {
          schoolId,
          studentMembershipId: student,
          date: dateOnly(date),
          recordedByMembershipId: ids.teacher,
          recordedByName: teacherName,
        };
        rows.gate.push({
          ...base,
          kind: "in",
          time: inTime,
          at: at(date, inTime),
          person: bySchoolBus ? "School bus" : children[i][1],
          method: bySchoolBus ? "School bus" : "Parent",
          collectorId: bySchoolBus ? null : gid[i],
        });
        rows.gate.push({
          ...base,
          kind: "out",
          time: outTime,
          at: at(date, outTime),
          idChecked: !bySchoolBus,
          person: bySchoolBus
            ? "School bus"
            : grandma
              ? "Kamla Sharma"
              : children[i][1],
          method: bySchoolBus
            ? "School bus"
            : grandma
              ? "Authorised person"
              : "Parent",
          collectorId: bySchoolBus ? null : grandma ? null : gid[i],
        });
        if (bySchoolBus) {
          const stop = riders[i];
          const slot = stopOrder.indexOf(stop);
          const tbase = {
            schoolId,
            vehicleId: bus.vehicle,
            studentMembershipId: student,
            date: dateOnly(date),
            recordedByMembershipId: ids.teacher,
            recordedByName: teacherName,
          };
          rows.trips.push({
            ...tbase,
            kind: "Boarded",
            time: rideTimes.board[slot],
            at: at(date, rideTimes.board[slot]),
            stopName: stop,
          });
          rows.trips.push({
            ...tbase,
            kind: "Reached school",
            time: inTime,
            at: at(date, inTime),
            stopName: "School",
          });
          rows.trips.push({
            ...tbase,
            kind: "Left school",
            time: outTime,
            at: at(date, outTime),
            stopName: "School",
          });
          rows.trips.push({
            ...tbase,
            kind: "Dropped at stop",
            time: rideTimes.back[slot],
            at: at(date, rideTimes.back[slot]),
            stopName: stop,
          });
        }
      });
    });
    // Anaya's grandmother collects on some days: her pickup person id.
    const people = (await get("/school/pickup", admin)).json.pickupPeople;
    const kamla = people.find(
      (p) => p.name === "Kamla Sharma" && p.student === anaya,
    );
    for (const g of rows.gate)
      if (g.person === "Kamla Sharma") g.collectorId = kamla?.id ?? null;
    await db.gateEvent.createMany({ data: rows.gate });
    if (bus.vehicle)
      await db.transportTripEvent.createMany({ data: rows.trips });
    made.gate = rows.gate.length;
    made.trips = rows.trips.length;

    if (liveToday) {
      const fix = [];
      for (let i = 0; i < sid.length; i++) {
        if (!present(today, i)) continue;
        const k = mix(i, 99, 25);
        const time =
          i in riders ? "08:" + String(10 + (k % 12)) : "08:" + String(30 + k);
        if (i in riders && bus.vehicle) {
          const slot = stopOrder.indexOf(riders[i]);
          ok(
            await post("/school/transport/trips", teacher, {
              student: sid[i],
              kind: "Boarded",
            }),
            "boarded",
          );
          ok(
            await post("/school/transport/trips", teacher, {
              student: sid[i],
              kind: "Reached school",
            }),
            "reached",
          );
          ok(
            await post("/school/pickup/gate/check-in", teacher, {
              student: sid[i],
              method: "School bus",
            }),
            "gate in",
          );
          fix.push(
            db.transportTripEvent.updateMany({
              where: {
                schoolId,
                studentMembershipId: sid[i],
                date: dateOnly(today),
                kind: "Boarded",
              },
              data: {
                time: rideTimes.board[slot],
                at: at(today, rideTimes.board[slot]),
              },
            }),
            db.transportTripEvent.updateMany({
              where: {
                schoolId,
                studentMembershipId: sid[i],
                date: dateOnly(today),
                kind: "Reached school",
              },
              data: { time, at: at(today, time) },
            }),
          );
        } else if (i === 0) {
          ok(
            await post("/school/pickup/gate/check-in", teacher, {
              student: sid[i],
              method: "Parent",
              collector: gid[0],
            }),
            "gate in Anaya",
          );
        } else {
          await db.gateEvent.create({
            data: {
              schoolId,
              studentMembershipId: sid[i],
              date: dateOnly(today),
              kind: "in",
              time,
              at: at(today, time),
              person: children[i][1],
              method: "Parent",
              collectorId: gid[i],
              recordedByMembershipId: ids.teacher,
              recordedByName: teacherName,
            },
          });
          continue;
        }
        fix.push(
          db.gateEvent.updateMany({
            where: {
              schoolId,
              studentMembershipId: sid[i],
              date: dateOnly(today),
              kind: "in",
            },
            data: { time, at: at(today, time) },
          }),
        );
      }
      await db.$transaction([
        db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
        ...fix,
      ]);
    }
  });
  await step("transport: live position for Find my bus", async () => {
    const result = await gps.record("device", "oakivy-van-1", {
      latitude: 30.3868,
      longitude: 78.0929,
      speedKmh: 18,
      recordedAt: new Date().toISOString(),
    });
    if (result !== "stored") throw new Error("position " + result);
  });

  // ----- fees -----
  await step("fees: structure, invoices, payments", async () => {
    const change = (changes) =>
      post("/school/fees/changes", admin, { changes });
    const plan = (id, name, a, b) => ({
      id,
      year: ids.year,
      grade: "Nursery",
      name,
      amount: a + b,
      due: "",
      installments: [
        { label: "Term 1", amount: a, due: `${yearStartCal}-04-10` },
        { label: "Term 2", amount: b, due: `${yearStartCal}-12-20` },
      ],
    });
    ok(
      await change([
        {
          table: "structure",
          record: plan("fee-tuition", "Tuition", 24000, 24000),
        },
        { table: "structure", record: plan("fee-meals", "Meals", 6000, 6000) },
        {
          table: "structure",
          record: plan("fee-transport", "Transport", 7000, 7000),
        },
        {
          table: "structure",
          record: plan("fee-activity", "Activity", 3000, 3000),
        },
      ]),
      "fee structure",
    );
    let state = ok(
      await change(
        ["fee-tuition", "fee-meals", "fee-transport", "fee-activity"].map(
          (fee, n) => ({
            table: "invoices",
            record: { id: "new-" + n, fee },
          }),
        ),
      ),
      "invoices",
    );
    // Transport is billed only to the children who ride the van.
    const rideIds = Object.keys(riders).map((i) => sid[i]);
    await db.$transaction([
      db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
      db.feeInvoice.deleteMany({
        where: {
          schoolId,
          feeId: "fee-transport",
          studentMembershipId: { notIn: rideIds },
        },
      }),
      db.$executeRawUnsafe(
        `UPDATE "FeeInvoice" SET "issuedOn" = "dueOn" - 14 WHERE "schoolId" = '${schoolId}'::uuid`,
      ),
    ]);
    state = (await get("/school/fees", admin)).json;
    const methods = ["UPI", "Cash", "Bank transfer", "Cheque"];
    const payments = [];
    for (const inv of state.invoices) {
      const i = sid.indexOf(inv.student);
      const term = inv.installment;
      let amount = 0;
      let paidOn;
      if (term === 1) {
        amount = inv.amount;
        if (i === 10 && inv.fee === "fee-tuition") amount = 14000; // part paid
        if (i === 11 && ["fee-tuition", "fee-activity"].includes(inv.fee))
          amount = 0; // overdue
        paidOn = `${yearStartCal}-04-0${2 + (i % 8)}`;
      } else if ([3, 6, 8].includes(i)) {
        amount = inv.amount;
        paidOn = shift(today, -(2 + (i % 4)));
      }
      if (!amount) continue;
      const method = methods[(i + term) % 4];
      payments.push({
        table: "payments",
        record: {
          invoice: inv.id,
          amount,
          method,
          paidOn,
          reference:
            method === "Cash"
              ? ""
              : method === "UPI"
                ? "UPI" + (410000 + i * 137 + term)
                : method === "Cheque"
                  ? "CHQ " + (20300 + i)
                  : "NEFT" + (880000 + i * 91),
        },
      });
    }
    ok(await change(payments), "payments");
    made.invoices = state.invoices.length;
    made.payments = payments.length;
  });

  // ----- communication -----
  await step("calendar events and a PTM", async () => {
    const event = (
      id,
      title,
      description,
      category,
      startDate,
      endDate,
      extra = {},
    ) => ({
      id,
      title,
      description,
      category,
      year: ids.year,
      startDate,
      endDate,
      startTime: "",
      endTime: "",
      allDay: true,
      location: "",
      meetingUrl: "",
      audience: ["teacher", "student", "parent"],
      sections: [],
      status: "Published",
      cancelReason: "",
      ...extra,
    });
    const ahead = (days) => shift(today, days);
    const futureWeekday = (days) => {
      let d = ahead(days);
      while (!isSchoolDay(d)) d = shift(d, 1);
      return d;
    };
    const ptmDay = futureWeekday(8);
    const events = [
      event(
        "ev-children",
        "Children's Day celebration",
        "Songs, a puppet show and sweets for every child.",
        "school-event",
        shift(today, -14),
        shift(today, -14),
        {
          startTime: "10:00",
          endTime: "12:00",
          allDay: false,
          location: "Activity hall",
        },
      ),
      event(
        "ev-ptm",
        "Parent-teacher meetings",
        "Fifteen-minute chats with Ms Neha about how your child is settling in. Book a slot in the app.",
        "ptm",
        ptmDay,
        ptmDay,
        {
          startTime: "10:00",
          endTime: "12:00",
          allDay: false,
          location: "Seedlings room",
          audience: ["teacher", "parent"],
          ptm: { teachers: [ids.teacher], duration: 15 },
        },
      ),
      event(
        "ev-craft",
        "Christmas craft day",
        "Paper stars, cotton-wool snowmen and a little carol singing. Please send an old shirt for painting.",
        "class-activity",
        futureWeekday(12),
        futureWeekday(12),
        {
          startTime: "09:30",
          endTime: "11:30",
          allDay: false,
          location: "Seedlings room",
          sections: [ids.section],
        },
      ),
      event(
        "ev-winter",
        "Winter break",
        "School is closed for the winter break and reopens after the weekend.",
        "holiday",
        ahead(18),
        ahead(29),
      ),
      event(
        "ev-annual",
        "Annual Day",
        "Our little ones perform on stage. Parents are warmly invited. Details and seating to follow.",
        "school-event",
        `${yearStartCal + 1}-02-05`,
        `${yearStartCal + 1}-02-05`,
        {
          startTime: "16:00",
          endTime: "18:30",
          allDay: false,
          location: "Oak & Ivy campus",
        },
      ),
    ].filter((e) => e.startDate >= year.start && e.endDate <= year.end);
    ok(
      await post("/school/communication/changes", admin, {
        changes: events.map((record) => ({ table: "events", record })),
      }),
      "events",
    );
    // Anaya's father books a PTM slot.
    const view = (await get("/school/communication", parent)).json;
    const slot =
      view.ptmSlots.find((s) => s.eventId === "ev-ptm") ?? view.ptmSlots[0];
    if (slot)
      ok(
        await post("/school/communication/changes", parent, {
          changes: [
            {
              table: "ptmBookings",
              record: {
                id: "ptm-anaya",
                eventId: slot.eventId,
                slotId: slot.id,
                teacherId: ids.teacher,
                parentId: gid[0],
                studentId: anaya,
                status: "Confirmed",
                createdAt: "",
                updatedAt: "",
                notes: "",
              },
            },
          ],
        }),
        "PTM booking",
      );
  });
  await step("message thread teacher <-> parent", async () => {
    const changes = (token, list) =>
      post("/school/communication/changes", token, { changes: list });
    ok(
      await changes(parent, [
        {
          table: "conversations",
          record: {
            id: "conv-anaya",
            studentId: anaya,
            parentId: gid[0],
            teacherId: ids.teacher,
            topic: "Student Progress",
            title: "How is Anaya settling in?",
            status: "Open",
          },
        },
        {
          table: "messages",
          record: {
            id: "msg-1",
            conversationId: "conv-anaya",
            messageBody:
              "Good morning Ms Neha. Anaya has been talking about her new friends at home. How is she doing in class?",
          },
        },
      ]),
      "thread start",
    );
    ok(
      await changes(teacher, [
        {
          table: "messages",
          record: {
            id: "msg-2",
            conversationId: "conv-anaya",
            messageBody:
              "Good morning Mr Sharma. She is doing really well. She leads circle time songs now and shares her snack with her friends.",
          },
        },
      ]),
      "teacher reply",
    );
    ok(
      await changes(parent, [
        {
          table: "messages",
          record: {
            id: "msg-3",
            conversationId: "conv-anaya",
            messageBody:
              "That is lovely to hear, thank you! We will see you at the parent-teacher meeting.",
          },
        },
      ]),
      "parent reply",
    );
  });

  // ----- leave -----
  await step(
    "leave request by the parent (approved by the teacher)",
    async () => {
      let start = shift(today, 4);
      while (!isSchoolDay(start)) start = shift(start, 1);
      const end = start;
      const id = "leave-anaya";
      const created = ok(
        await post("/school/leave/changes", parent, {
          changes: [
            {
              table: "requests",
              record: {
                id,
                status: "Pending Teacher",
                type: "Family Emergency",
                subject: anaya,
                start,
                end,
                duration: "Full day",
                reason:
                  "Family function in Haridwar. We will be travelling the night before.",
                contact: "",
              },
            },
          ],
        }),
        "leave request",
      );
      const mine =
        created.requests.find((r) => r.id === id) ?? created.requests[0];
      ok(
        await post("/school/leave/changes", teacher, {
          changes: [
            {
              table: "requests",
              record: {
                ...mine,
                status: "Approved",
                history: [
                  ...mine.history,
                  { note: "Approved. Enjoy the function!" },
                ],
              },
            },
          ],
        }),
        "leave approval",
      );
    },
  );

  // ----- support staff: guard, caretaker, helper, van driver -----
  await step("support staff, attendance and payroll", async () => {
    const team = [
      ["Ramesh Bisht", EMAILS.staff, "Security guard", "07:00", "15:00", 15000],
      [
        "Sunita Devi",
        "sunita.devi@oakivy.test",
        "Caretaker",
        "08:00",
        "16:00",
        13000,
      ],
      [
        "Meena Rawat",
        "meena.rawat@oakivy.test",
        "Ayah / helper",
        "08:30",
        "14:30",
        11000,
      ],
      [
        "Mohan Singh",
        "mohan.singh@oakivy.test",
        "Driver",
        "07:30",
        "14:30",
        17000,
      ],
    ];
    let view;
    for (const [name, email, designation, shiftStart, shiftEnd, salary] of team)
      view = ok(
        await put("/school/staff/members", admin, {
          name,
          email,
          designation,
          shiftStart,
          shiftEnd,
          joinedOn: "2025-04-01",
          monthlySalary: salary,
          active: true,
        }),
        "add " + name,
      );
    const staffIds = view.staff.map((member) => member.id);
    const shiftOf = new Map(view.staff.map((member) => [member.id, member]));
    const late = (i, d) => mix(i, d, 9) === 0;
    const absent = (i, d) => mix(i, d, 17) === 3;
    for (const [d, date] of schoolDays.entries()) {
      if (date === today) continue; // today is checked in live
      ok(
        await post("/school/staff/attendance", admin, {
          date,
          marks: staffIds.map((member, i) => ({
            member,
            status: absent(i, d) ? "Absent" : late(i, d) ? "Late" : "Present",
            checkIn: absent(i, d)
              ? ""
              : late(i, d)
                ? "08:20"
                : shiftOf.get(member).shiftStart,
            checkOut: absent(i, d) ? "" : shiftOf.get(member).shiftEnd,
          })),
        }),
        "staff attendance " + date,
      );
    }
    // Last month paid; this month's drafts ready to check.
    const lastMonth = shift(today.slice(0, 7) + "-01", -1).slice(0, 7);
    const paid = ok(
      await post("/school/staff/payroll", admin, { month: lastMonth }),
      "payroll " + lastMonth,
    );
    ok(
      await post("/school/staff/payroll/pay", admin, {
        ids: paid.payslips.map((slip) => slip.id),
      }),
      "pay " + lastMonth,
    );
    ok(
      await post("/school/staff/payroll", admin, { month: today.slice(0, 7) }),
      "payroll this month",
    );
    await setPassword(EMAILS.staff);
    made.staff = team.length;

    // Tasks: from the office and a teacher, and one staff request each way
    // (one approved, one still waiting for the teacher).
    const guard = await signIn(EMAILS.staff);
    const idOf = (first) =>
      view.staff.find((member) => member.name.startsWith(first)).id;
    const assign = async (token, body, label) =>
      ok(await post("/school/tasks", token, body), label);
    await assign(
      admin,
      {
        title: "Check the CCTV cameras at the main gate",
        details: "Two cameras showed no picture this morning.",
        priority: "High",
        dueOn: today,
        assignee: idOf("Ramesh"),
      },
      "task cctv",
    );
    await assign(
      teacher,
      {
        title: "Lock the activity room after the last class",
        assignee: idOf("Ramesh"),
        dueOn: today,
      },
      "task lock",
    );
    const mine = (await get("/school/tasks", guard)).json.mine;
    ok(
      await post(
        "/school/tasks/" +
          mine.find((t) => t.title.startsWith("Lock")).id +
          "/status",
        guard,
        { status: "In progress", note: "After the 1 pm pickup." },
      ),
      "task progress",
    );
    await assign(
      admin,
      {
        title: "Fill the van with diesel before Friday's trip",
        assignee: idOf("Mohan"),
        dueOn: shift(today, 3),
      },
      "task diesel",
    );
    const tasks = (await get("/school/tasks", guard)).json;
    const neha = tasks.approvers.find((p) => p.role === "Teacher").id;
    const ritika = tasks.approvers.find((p) => p.role === "School Admin").id;
    const swing = await assign(
      guard,
      {
        title: "Fix the loose swing in the play area",
        priority: "High",
        assignee: idOf("Sunita"),
        approver: ritika,
        dueOn: shift(today, 2),
      },
      "task swing request",
    );
    ok(
      await post(
        "/school/tasks/" +
          swing.created.find((t) => t.title.startsWith("Fix")).id +
          "/decision",
        admin,
        { approve: true, note: "Approved. Please finish before Friday." },
      ),
      "task swing approved",
    );
    await assign(
      guard,
      {
        title: "Clean the art room after the paint activity",
        assignee: idOf("Meena"),
        approver: neha,
        dueOn: shift(today, 1),
      },
      "task art room request",
    );
  });

  // ----- vendors: books, uniforms and stationery, with orders and a chat -----
  await step("vendors, orders and messages", async () => {
    let view;
    for (const [company, category, name, email, phone] of [
      [
        "Sharma Book Depot",
        "Books",
        "Rakesh Sharma",
        EMAILS.vendor,
        "9810012301",
      ],
      [
        "Smart Uniforms",
        "Uniforms",
        "Pooja Verma",
        "pooja.verma@oakivy.test",
        "9810012302",
      ],
      [
        "Pen & Paper Co.",
        "Stationery",
        "Imran Khan",
        "imran.khan@oakivy.test",
        "9810012303",
      ],
    ])
      view = ok(
        await put("/school/vendors/members", admin, {
          company,
          category,
          name,
          email,
          phone,
          address: "Rajpur Road, Dehradun",
          active: true,
        }),
        "add " + company,
      );
    await setPassword(EMAILS.vendor);
    const books = await signIn(EMAILS.vendor);
    const idOf = (company) =>
      view.vendors.find((vendor) => vendor.company === company).id;
    const place = async (company, title, days, items, more = {}) => {
      const placed = ok(
        await post("/school/vendors/orders", admin, {
          vendor: idOf(company),
          title,
          expectedOn: shift(today, days),
          items: items.map(([name, quantity, unitPrice, unit = "pcs"]) => ({
            name,
            quantity,
            unit,
            unitPrice,
          })),
          ...more,
        }),
        "order " + title,
      );
      return placed.orders.find((order) => order.title === title).id;
    };
    const move = async (token, order, status, note) =>
      ok(
        await post("/school/vendors/orders/" + order + "/status", token, {
          status,
          note,
        }),
        status + " " + order,
      );
    const readers = await place("Sharma Book Depot", "Story cards", 1, [
      ["Animal story cards", 12, 180, "sets"],
      ["Alphabet flash cards", 12, 150, "sets"],
    ]);
    await move(books, readers, "Accepted");
    await move(books, readers, "Dispatched", "Sent by our own van.");
    await move(books, readers, "Delivered");
    await move(admin, readers, "Received", "All 24 sets are in order.");
    const nursery = await place(
      "Sharma Book Depot",
      "Books for Nursery",
      3,
      [
        ["Picture reader", 15, 220],
        ["Colouring book", 15, 90],
        ["Number practice book", 15, 110],
      ],
      { forClass: "Nursery", notes: "Please pack one set for each child." },
    );
    await move(books, nursery, "Accepted", "We have everything in stock.");
    await move(books, nursery, "Packed", "Packed as 15 sets.");
    await place("Sharma Book Depot", "Library story books", 10, [
      ["Picture story books", 40, 160],
    ]);
    await place("Smart Uniforms", "Winter sweaters", 7, [
      ["Navy sweater, size 22", 8, 650],
      ["Navy sweater, size 24", 7, 680],
    ]);
    const say = async (token, body, order) =>
      ok(
        await post(
          "/school/vendors/threads/" + idOf("Sharma Book Depot"),
          token,
          {
            body,
            order,
          },
        ),
        "vendor message",
      );
    await say(
      admin,
      "Hello, can the Nursery books reach us before Friday?",
      nursery,
    );
    await say(books, "Yes. They are packed and leave tomorrow morning.");
    await say(admin, "Wonderful, thank you. The guard will take them in.");
    await say(books, "Please also check the new library order price list.");
    made.vendors = view.vendors.length;
    made.vendorOrders = 4;
  });

  // ----- accounts check -----
  const withPassword = await db.user.findMany({
    where: {
      schoolMemberships: { some: { schoolId } },
      passwordHash: { not: null },
    },
    select: { email: true },
  });
  made.passwordAccounts = withPassword.map((u) => u.email).sort();

  // ----- verify: sign in as each account and read the main endpoints -----
  console.log("\nVerification:");
  const endpoints = [
    "/auth/me",
    "/school/academics",
    "/school/attendance/../leave",
    "/school/diary",
    "/school/health",
    "/school/emergency",
    "/school/pickup",
    "/school/transport",
    "/school/fees",
    "/school/communication",
    "/school/staff",
    "/school/tasks",
    "/school/vendors",
  ].map((p) => p.replace("/school/attendance/../leave", "/school/leave"));
  for (const [role, email] of Object.entries(EMAILS)) {
    const token = await signIn(email);
    const sizes = [];
    for (const path of endpoints) {
      const res = await get(path, token);
      const json = res.json;
      const n =
        json && typeof json === "object"
          ? Object.values(json)
              .filter(Array.isArray)
              .reduce((a, v) => a + v.length, 0)
          : 0;
      sizes.push(
        `${path.replace("/school/", "")}:${res.status}${res.status === 200 ? "/" + n : ""}`,
      );
    }
    console.log(`  ${role.padEnd(8)} ${sizes.join("  ")}`);
  }
  console.log("\nAccounts with a password:", made.passwordAccounts.join(", "));
  console.log(
    "Counts:",
    JSON.stringify({ ...made, passwordAccounts: undefined }),
  );
  if (skipped.length) {
    console.log("\nSkipped:");
    for (const line of skipped) console.log("  - " + line);
  }
  console.log(
    `\nOak & Ivy is ready. Sign in with school code ${CODE}, password ${PASSWORD}.`,
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.stack : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await api?.app.close();
  });
