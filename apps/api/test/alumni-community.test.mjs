import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomBytes, randomInt } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { codeIn, startApi } from "./helpers.mjs";

// Phase 4C alumni and community: confirmed exits and graduation, session
// revocation without touching other roles, guardian-managed minors, the
// alumni portal, privacy and consent, CSV import, module switches, tenant
// isolation and academic compatibility.
const require = createRequire(import.meta.url);
const { hashPassword } = require("../dist/modules/auth/password.js");
const { productModules } = require("../dist/modules/platform/modules.js");
const { readImport, csvCell, ageOn } = require("../dist/modules/alumni/alumni-rules.js");

let api;
let owner;
let seeded = false;
const suffix = randomBytes(3).toString("hex");
const password = "Alumni2026pw";
const email = (who) => "verify-alumni-" + who + "-" + suffix + "@example.test";
const gPhone = "+9196" + String(randomInt(10_000_000, 99_999_999));
const schools = {};
const ids = {};
const tokens = {};
const call = (path, options) => api.call(path, options);
const get = (path, token) => call(path, { token });
const post = (path, token, body) => call(path, { method: "POST", token, body });
const put = (path, token, body) => call(path, { method: "PUT", token, body });
const login = (code, identifier, role) =>
  post("/auth/login", undefined, { schoolCode: code, identifier, password, role });

async function onboard(key) {
  const code = ("VA" + key + suffix).toUpperCase().slice(0, 8);
  const adminEmail = email("admin-" + key);
  const made = await post("/platform/schools", owner, {
    name: "Alumni " + key + " " + suffix,
    code,
    subdomain: "verify-alumni-" + key + "-" + suffix,
    status: "ACTIVE",
    adminName: "Admin " + key,
    adminEmail,
    productType: "school",
  });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  await api.db.user.update({
    where: { email: adminEmail },
    data: { passwordHash: await hashPassword(password) },
  });
  schools[key] = {
    id: made.json.school.id,
    code,
    admin: (await login(code, adminEmail)).json.accessToken,
  };
}

before(async () => {
  api = await startApi();
  const signed = await post("/auth/login", undefined, {
    identifier: "platform.owner@example.test",
    password: "Demo@1234",
  });
  seeded = signed.status === 200;
  if (!seeded) return;
  owner = signed.json.accessToken;
  await onboard("a");
  await onboard("b");
  const built = await post("/school/academics/changes", schools.a.admin, {
    changes: [
      { table: "years", record: { id: "y", name: "2026-27", start: "2026-04-01", end: "2027-03-31", status: "Active" } },
      { table: "subjects", record: { id: "m", name: "Maths", code: "MA" } },
      { table: "teachers", record: { id: "t", name: "Tara Teacher", email: email("teacher"), availability: "", status: "Active" } },
      { table: "teachers", record: { id: "t2", name: "Tom Teacher", email: email("teacher2"), availability: "", status: "Active" } },
      { table: "sections", record: { id: "x", grade: "Grade 12", name: "A", year: "y", capacity: "30", coordinator: "t", status: "Active" } },
      { table: "sections", record: { id: "z", grade: "Grade 11", name: "A", year: "y", capacity: "30", coordinator: "t", status: "Active" } },
      { table: "students", record: { id: "s1", name: "Asha Adult", code: "AL-1" } },
      { table: "students", record: { id: "s2", name: "Mira Minor", code: "AL-2" } },
      { table: "students", record: { id: "s3", name: "Wes Withdrawn", code: "AL-3" } },
      { table: "enrollments", record: { id: "e1", student: "s1", section: "x", status: "Enrolled" } },
      { table: "enrollments", record: { id: "e2", student: "s2", section: "x", status: "Enrolled" } },
      { table: "enrollments", record: { id: "e3", student: "s3", section: "z", status: "Enrolled" } },
      { table: "allocations", record: { id: "al", teacher: "t", subject: "m", section: "x" } },
      { table: "guardians", record: { id: "g", name: "Gita Guardian", email: email("g"), phone: gPhone } },
      // Tara is also a parent (dual role): her Parent profile must survive her exit.
      { table: "guardians", record: { id: "tg", name: "Tara Teacher", email: email("teacher"), phone: "" } },
      { table: "links", record: { id: "l1", guardian: "g", student: "s1", relationship: "Mother", primary: "Yes" } },
      { table: "links", record: { id: "l2", guardian: "g", student: "s2", relationship: "Mother", primary: "Yes" } },
      { table: "links", record: { id: "l3", guardian: "tg", student: "s3", relationship: "Mother", primary: "Yes" } },
    ],
  });
  assert.equal(built.status, 200, JSON.stringify(built.json));
  const doc = built.json;
  Object.assign(ids, {
    s1: doc.students.find((r) => r.code === "AL-1").id,
    s2: doc.students.find((r) => r.code === "AL-2").id,
    s3: doc.students.find((r) => r.code === "AL-3").id,
    t: doc.teachers.find((r) => r.name === "Tara Teacher").id,
    t2: doc.teachers.find((r) => r.name === "Tom Teacher").id,
    x: doc.sections.find((r) => r.grade === "Grade 12").id,
    e1: doc.enrollments.find((r) => r.status === "Enrolled" && r.section === doc.sections.find((s) => s.grade === "Grade 12").id).id,
  });
  for (const who of ["teacher", "teacher2"])
    await api.db.user.update({
      where: { email: email(who) },
      data: { passwordHash: await hashPassword(password) },
    });
  tokens.teacher = (await login(schools.a.code, email("teacher"), "teacher")).json.accessToken;
  tokens.teacherParent = (await login(schools.a.code, email("teacher"), "parent")).json.accessToken;
  await post("/auth/otp/request", undefined, { schoolCode: schools.a.code, phone: gPhone });
  const sms = api.outbox.findLast((m) => m.channel === "sms" && m.to === gPhone);
  tokens.parent = (
    await post("/auth/otp/verify", undefined, { schoolCode: schools.a.code, phone: gPhone, code: codeIn(sms.text) })
  ).json.accessToken;
});

after(async () => {
  if (api && seeded) {
    const { db } = api;
    for (const { id: schoolId } of Object.values(schools)) {
      const where = { schoolId };
      const members = await db.schoolMembership.findMany({ where, select: { userId: true } });
      await db.$transaction([
        db.alumniOpportunityResponse.deleteMany({ where }),
        db.alumniPostResponse.deleteMany({ where }),
        db.alumniOpportunity.deleteMany({ where }),
        db.alumniPost.deleteMany({ where }),
        db.alumniPhoto.deleteMany({ where }),
        db.alumniProfile.deleteMany({ where }),
        db.memberExit.deleteMany({ where }),
        db.inAppNotification.deleteMany({ where }),
        db.consentRecord.deleteMany({ where }),
        db.dataRequest.deleteMany({ where }),
        db.parentStudentRelationship.deleteMany({ where }),
        db.teacherAssignment.deleteMany({ where }),
        db.enrollment.deleteMany({ where }),
        db.section.deleteMany({ where }),
        db.subject.deleteMany({ where }),
        db.class.deleteMany({ where }),
        db.academicYear.deleteMany({ where }),
        db.membershipRole.deleteMany({ where }),
        db.schoolMembership.deleteMany({ where }),
        db.rolePermission.deleteMany({ where }),
        db.role.deleteMany({ where }),
        db.school.delete({ where: { id: schoolId } }),
      ]);
      await db.user.deleteMany({
        where: { id: { in: members.map((m) => m.userId) }, schoolMemberships: { none: {} } },
      });
    }
  }
  await api?.app.close();
});

test("rules: product defaults, ages, CSV parsing and injection-safe cells", () => {
  assert.ok(productModules("school").includes("alumni"));
  assert.ok(!productModules("preschool").includes("alumni"));
  assert.ok(!productModules("custom").includes("alumni"));
  assert.equal(ageOn("2008-12-06", "2026-12-05"), 17);
  assert.equal(ageOn("2008-12-05", "2026-12-05"), 18);
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  const rows = readImport('type,name,batch\nstudent,"Lee, Ann",2015\nteacher,X,3000\n', "2026-12-05");
  assert.equal(rows[0].name, "Lee, Ann");
  assert.equal(rows[0].problems.length, 0);
  assert.ok(rows[1].problems.length >= 2);
});

test("graduation: final-year only, confirmed, transactional and idempotent", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const view = await get("/school/lifecycle", schools.a.admin);
  assert.equal(view.status, 200, JSON.stringify(view.json));
  const grade12 = view.json.classes.find((c) => c.name === "Grade 12");
  const body = { section: ids.x, effectiveOn: "2026-12-01", students: [ids.s1, ids.s2] };
  // Not a final-year class yet; teachers can't graduate anyone.
  assert.match((await post("/school/lifecycle/graduate", schools.a.admin, body)).json.message, /final-year/);
  assert.equal((await post("/school/lifecycle/graduate", tokens.teacher, body)).status, 403);
  assert.equal((await put("/school/lifecycle/classes/" + grade12.id, schools.a.admin, { graduating: true })).status, 200);
  // A student from another section can't be slipped in.
  assert.equal((await post("/school/lifecycle/graduate", schools.a.admin, { ...body, students: [ids.s1, ids.s3] })).status, 400);
  assert.equal(await api.db.memberExit.count({ where: { schoolId: schools.a.id } }), 0, "nothing half-done");
  const preview = await get("/school/lifecycle/graduate/" + ids.x, schools.a.admin);
  assert.deepEqual(preview.json.students.map((s) => s.graduated), [false, false]);
  const done = await post("/school/lifecycle/graduate", schools.a.admin, body);
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(done.json.graduated, 2);
  const again = await post("/school/lifecycle/graduate", schools.a.admin, body);
  assert.equal(again.json.graduated, 0);
  assert.equal(again.json.alreadyGraduated, 2);
  assert.equal(await api.db.memberExit.count({ where: { schoolId: schools.a.id, reason: "Graduated" } }), 2);
  // Former students stay in the record; rosters exclude them.
  const doc = (await get("/school/academics", schools.a.admin)).json;
  assert.ok(doc.students.some((s) => s.id === ids.s1));
  assert.equal(doc.enrollments.find((e) => e.student === ids.s1).status, "Graduated");
  // Graduated is set only by Graduate class and can't be edited.
  const edit = await post("/school/academics/changes", schools.a.admin, {
    changes: [{ table: "enrollments", record: { id: ids.e1, student: ids.s1, section: ids.x, status: "Enrolled" } }],
  });
  assert.equal(edit.status, 400);
  assert.match(edit.json.message, /graduated enrollment/);
  // Both are students without a verified age: guardian-managed, no sign-in.
  const profiles = await api.db.alumniProfile.findMany({ where: { schoolId: schools.a.id } });
  assert.equal(profiles.length, 2);
  assert.ok(profiles.every((p) => !p.adultVerifiedAt));
  const alumniRoles = await api.db.membershipRole.findMany({
    where: { schoolId: schools.a.id, role: { code: "alumni" } },
  });
  assert.ok(alumniRoles.every((r) => !r.isActive));
  ids.p1 = profiles.find((p) => p.membershipId === ids.s1).id;
  ids.p2 = profiles.find((p) => p.membershipId === ids.s2).id;
});

test("staff exit: only the teacher profile closes, its sessions end, Parent stays", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  assert.equal((await get("/school/academics", tokens.teacher)).status, 200);
  const own = await post("/school/lifecycle/exits", schools.a.admin, {
    member: (await api.db.schoolMembership.findFirst({ where: { schoolId: schools.a.id, user: { email: email("admin-a") } } })).id,
    capacity: "staff", reason: "Resigned", effectiveOn: "2026-12-01",
  });
  assert.match(own.json.message, /your own exit/);
  const exit = await post("/school/lifecycle/exits", schools.a.admin, {
    member: ids.t, capacity: "staff", reason: "Resigned", effectiveOn: "2026-12-01", note: "Moved city (private)",
  });
  assert.equal(exit.status, 200, JSON.stringify(exit.json));
  assert.equal((await get("/school/academics", tokens.teacher)).status, 401, "teacher session ended");
  assert.equal((await get("/me/children", tokens.teacherParent)).status === 401, false, "parent session kept");
  // A repeat is refused, and the private note never reaches the audit trail.
  const repeat = await post("/school/lifecycle/exits", schools.a.admin, {
    member: ids.t, capacity: "staff", reason: "Resigned", effectiveOn: "2026-12-01",
  });
  assert.equal(repeat.status, 400);
  const audit = await api.db.auditEvent.findMany({ where: { schoolId: schools.a.id, action: { startsWith: "lifecycle." } } });
  assert.ok(audit.length && audit.every((row) => !JSON.stringify(row.detail).includes("Moved city")));
  // The academic editor can't quietly bring her back.
  const doc = (await get("/school/academics", schools.a.admin)).json;
  const reopen = await post("/school/academics/changes", schools.a.admin, {
    changes: [{ table: "teachers", record: { ...doc.teachers.find((r) => r.id === ids.t), status: "Active" } }],
  });
  assert.equal(reopen.status, 400);
  assert.match(reopen.json.message, /Rejoin/);
  // Staff are adults: the Alumni profile opens next to Parent.
  const signed = await login(schools.a.code, email("teacher"), "alumni");
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  tokens.tara = signed.json.accessToken;
  assert.equal((await get("/school/alumni/me", tokens.tara)).json.profile.types[0], "staff");
  assert.equal((await get("/school/academics", tokens.tara)).status, 403, "no teaching permissions");
});

test("guardian-managed minors: guardians edit, no activation until adulthood is verified", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const mine = await get("/school/alumni/guardian", tokens.parent);
  assert.equal(mine.status, 200, JSON.stringify(mine.json));
  assert.equal(mine.json.children.length, 2);
  assert.equal((await put("/school/alumni/guardian/" + ids.p2, tokens.parent, { bio: "Loves chess" })).status, 400, "consent first");
  assert.equal((await put("/school/alumni/guardian/" + ids.p2 + "/consent", tokens.parent, { consent: true })).status, 200);
  const saved = await put("/school/alumni/guardian/" + ids.p2, tokens.parent, { bio: "Loves chess", visibility: "alumni", company: "X" });
  assert.equal(saved.status, 200);
  const row = await api.db.alumniProfile.findUnique({ where: { id: ids.p2 } });
  assert.equal(row.bio, "Loves chess");
  assert.equal(row.visibility, "school", "a guardian can't list a minor");
  assert.equal(row.company, "", "career fields are the adult's own");
  // No invite and no adulthood without proof of age.
  assert.match((await post("/school/alumni/profiles/" + ids.p2 + "/invite", schools.a.admin)).json.message, /18 or over/);
  assert.match((await post("/school/alumni/profiles/" + ids.p2 + "/adult", schools.a.admin, { dateOfBirth: "2012-01-01" })).json.message, /under 18/);
  assert.equal((await post("/school/alumni/profiles/" + ids.p1 + "/adult", tokens.teacherParent, { dateOfBirth: "2000-01-01" })).status, 403);
  assert.equal((await post("/school/alumni/profiles/" + ids.p1 + "/adult", schools.a.admin, { dateOfBirth: "2000-01-01" })).status, 200);
  // Once adult, the profile is private to them, even from the parent.
  assert.equal((await get("/school/alumni/guardian", tokens.parent)).json.children.length, 1);
  assert.equal((await put("/school/alumni/guardian/" + ids.p1, tokens.parent, { bio: "x" })).status, 404);
});

test("alumni portal: long-term access, consent, verified contacts and peers", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  // The office hands over a code for the student number (no email on file).
  const invite = await post("/school/alumni/profiles/" + ids.p1 + "/invite", schools.a.admin);
  assert.equal(invite.status, 200, JSON.stringify(invite.json));
  assert.match(invite.json.code, /^\d{6}$/);
  const setup = await post("/auth/account/setup", undefined, {
    schoolCode: schools.a.code, identifier: "AL-1", code: invite.json.code, newPassword: password,
  });
  assert.ok(setup.status < 300, JSON.stringify(setup.json));
  const signed = await login(schools.a.code, "AL-1");
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  tokens.asha = signed.json.accessToken;
  assert.equal(signed.json.role ?? signed.json.profile?.role ?? "alumni", "alumni");
  assert.equal((await put("/school/alumni/me", tokens.asha, { bio: "Hello" })).status, 400, "consent first");
  await put("/school/alumni/me/consent", tokens.asha, { consent: true });
  assert.equal((await put("/school/alumni/me", tokens.asha, { linkedin: "javascript:alert(1)" })).status, 400);
  const personal = email("asha-personal");
  const saved = await put("/school/alumni/me", tokens.asha, {
    bio: "Engineer and mentor at heart.", city: "Pune", country: "India", employmentStatus: "Employed",
    company: "Acme", industry: "Software", contactEmail: personal, offersMentoring: true, visibility: "alumni",
    education: [{ institution: "IIT", qualification: "BTech", field: "CS", year: "2022" }],
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.ok(saved.json.profile.completeness.percent > 0);
  assert.equal(saved.json.profile.contactEmailVerified, false);
  assert.equal((await post("/school/alumni/me/contact/send", tokens.asha, { channel: "email" })).status, 200);
  const mail = api.outbox.findLast((m) => m.channel === "email" && m.to === personal);
  assert.equal((await post("/school/alumni/me/contact/verify", tokens.asha, { channel: "phone", code: codeIn(mail.text) })).status, 400, "a code works only for its channel");
  const verified = await post("/school/alumni/me/contact/verify", tokens.asha, { channel: "email", code: codeIn(mail.text) });
  assert.equal(verified.status, 200, JSON.stringify(verified.json) + " " + mail.text);
  assert.equal((await post("/school/alumni/me/contact/sign-in-email", tokens.asha)).status, 200);
  assert.equal((await login(schools.a.code, personal)).status, 200, "signs in with the verified personal email");
  // The school sees the profile but not her personal email until she allows contact.
  const detail = (await get("/school/alumni/profiles/" + ids.p1, schools.a.admin)).json;
  assert.equal(detail.selfReported.city, "Pune");
  assert.equal(detail.selfReported.contactEmail, "");
  let csv = (await get("/school/alumni/export", schools.a.admin)).json.csv;
  assert.ok(!csv.includes(personal));
  await put("/school/alumni/me", tokens.asha, { schoolMayContact: true });
  csv = (await get("/school/alumni/export?offer=mentoring", schools.a.admin)).json.csv;
  assert.ok(csv.includes(personal) && csv.includes("Asha Adult"));
  assert.ok(!csv.includes("Mira Minor"), "filters apply to the export");
  assert.equal((await get("/school/alumni/export", tokens.tara)).status, 403);
  // Fellow alumni: Asha is listed; Tara (school-only) isn't; no contact details.
  const peers = (await get("/school/alumni/peers", tokens.tara)).json;
  assert.equal(peers.rows.length, 1);
  assert.equal(peers.rows[0].name, "Asha Adult");
  assert.ok(!JSON.stringify(peers).includes(personal));
  assert.equal((await get("/school/alumni/peers", tokens.asha)).json.rows.length, 0);
  // Directory filters and statistics for the office.
  const dir = (await get("/school/alumni/directory?industry=soft&type=student", schools.a.admin)).json;
  assert.equal(dir.total, 1);
  const stats = (await get("/school/alumni/stats", schools.a.admin)).json;
  assert.equal(stats.total, 3);
  assert.equal(stats.byIndustry[0].label, "Software");
});

test("events, opportunities and reminders reach the right alumni in the bell", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const made = await post("/school/alumni/posts", schools.a.admin, {
    kind: "reunion", title: "Batch 2026 reunion", body: "Join us!", eventDate: "2027-01-10", eventTime: "18:00", location: "Hall", batches: ["2026"],
  });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const id = made.json.posts[0].id;
  assert.equal((await put("/school/alumni/posts/" + id + "/status", schools.a.admin, { status: "Published" })).status, 200);
  assert.equal((await put("/school/alumni/posts/" + id + "/response", tokens.asha, { response: "Going" })).status, 200);
  const job = await post("/school/alumni/opportunities", schools.a.admin, {
    kind: "mentoring", title: "Mentor our Grade 12", details: "One hour a month.",
  });
  const opp = job.json.opportunities[0].id;
  assert.equal((await put("/school/alumni/opportunities/" + opp + "/offer", tokens.asha, { message: "Happy to help" })).status, 200);
  const bell = await api.db.inAppNotification.findMany({ where: { schoolId: schools.a.id, kind: "alumni" } });
  assert.ok(bell.some((n) => n.recipientMembershipId === ids.s1 && n.title.includes("reunion")));
  assert.ok(bell.some((n) => n.recipientMembershipId === ids.s1 && n.title.includes("Mentor")), "opted-in mentor hears about it");
  assert.ok(!bell.some((n) => n.recipientMembershipId === ids.t && n.title.includes("Mentor")), "others don't");
  assert.ok(bell.some((n) => n.recipientMembershipId === null && n.title.includes("offered")));
  const comm = (await get("/school/communication", tokens.asha)).json;
  assert.ok(comm.notifications.some((n) => n.title.includes("reunion")), "the shared bell shows it");
  const remind = await post("/school/alumni/reminders", schools.a.admin, { ids: [ids.p1, ids.p2] });
  assert.deepEqual(remind.json, { sent: 1, skipped: 1 }, "guardian-managed minors aren't reminded");
  assert.equal((await put("/school/alumni/opportunities/" + opp + "/responses/" + ids.p1, schools.a.admin, { status: "Accepted" })).status, 200);
});

test("CSV import: preview, duplicates, explicit confirmation, no automatic access", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const bad = "type,name,email,student_number,batch,date_of_birth\n" +
    "student,Old Timer,,AL-1,2001,\n" +
    "staff,Rita Retired," + email("rita") + ",,2019,\n" +
    "staff,Rita Again," + email("rita") + ",,2019,\n";
  const preview = await post("/school/alumni/import/preview", schools.a.admin, { csv: bad });
  assert.equal(preview.status, 200, JSON.stringify(preview.json));
  assert.equal(preview.json.blocked, 2);
  assert.match(preview.json.rows[0].problems.join(), /student number is already used/);
  assert.equal((await post("/school/alumni/import/confirm", schools.a.admin, { csv: bad, confirm: true })).status, 400);
  assert.equal((await post("/school/alumni/import/confirm", schools.a.admin, { csv: bad })).status, 400, "confirmation required");
  const good = "type,name,email,batch,date_of_birth\n" +
    "staff,Rita Retired," + email("rita") + ",2019,\n" +
    "student,Kid Kumar,,2025,2015-05-05\n";
  const done = await post("/school/alumni/import/confirm", schools.a.admin, { csv: good, confirm: true });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(done.json.imported, 2);
  // Rita is open but has no password: she signs in only after an invite.
  const rita = await api.db.user.findUnique({ where: { email: email("rita") } });
  assert.equal(rita.passwordHash, null);
  assert.equal((await post("/school/alumni/import/confirm", schools.a.admin, { csv: good, confirm: true })).status, 400, "no duplicates on a second run");
  const kid = await api.db.alumniProfile.findFirst({ where: { schoolId: schools.a.id, member: { user: { displayName: "Kid Kumar" } } } });
  assert.equal(kid.adultVerifiedAt, null);
  // Tenant isolation: school B sees none of it.
  assert.equal((await get("/school/alumni/profiles/" + ids.p1, schools.b.admin)).status, 404);
  assert.equal((await get("/school/alumni/directory", schools.b.admin)).json.total, 0);
});

test("withdrawal, rejoin and module switch: exits work with alumni off", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const withdrawn = await post("/school/lifecycle/exits", schools.a.admin, {
    member: ids.s3, capacity: "student", reason: "Withdrawn", effectiveOn: "2026-12-02",
  });
  assert.equal(withdrawn.status, 200, JSON.stringify(withdrawn.json));
  const doc = (await get("/school/academics", schools.a.admin)).json;
  assert.equal(doc.enrollments.find((e) => e.student === ids.s3).status, "Withdrawn");
  // Tara's family link to s3 stays, so her Parent profile keeps working.
  assert.equal((await get("/me/children", tokens.teacherParent)).status, 200);
  // Rejoin Tara: teaching reopens, her Alumni profile pauses.
  const exits = (await get("/school/lifecycle", schools.a.admin)).json.exits;
  const tara = exits.find((e) => e.member === ids.t && !e.rejoined);
  assert.equal((await post("/school/lifecycle/exits/" + tara.id + "/rejoin", schools.a.admin)).status, 200);
  assert.equal((await get("/school/alumni/me", tokens.tara)).status, 401);
  assert.equal((await login(schools.a.code, email("teacher"), "teacher")).status, 200);
  // Switch the module off: alumni sessions end, lifecycle still works.
  const modules = productModules("school").filter((key) => key !== "alumni");
  assert.equal((await call("/platform/schools/" + schools.a.id, { method: "PATCH", token: owner, body: { modules } })).status, 200);
  assert.equal((await get("/school/alumni/me", tokens.asha)).status, 401);
  assert.equal((await login(schools.a.code, "AL-1")).status, 401);
  const exitOff = await post("/school/lifecycle/exits", schools.a.admin, {
    member: ids.t2, capacity: "staff", reason: "Retired", effectiveOn: "2026-12-03",
  });
  assert.equal(exitOff.status, 200, "an exit doesn't need the alumni module");
  assert.equal((await get("/school/alumni/directory", schools.a.admin)).status, 403);
  await call("/platform/schools/" + schools.a.id, { method: "PATCH", token: owner, body: { modules: productModules("school") } });
});

test("erasure: the alumnus erases their profile; the exit record stays", async (t) => {
  if (!seeded) return t.skip("needs the seeded database");
  const signed = await login(schools.a.code, email("asha-personal"));
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  const token = signed.json.accessToken;
  await put("/school/alumni/me/photo", token, {
    photo: "data:image/png;base64," + Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), randomBytes(40)]).toString("base64"),
  });
  assert.equal((await post("/school/alumni/me/erase", token, { confirm: "nope" })).status, 400);
  assert.equal((await post("/school/alumni/me/erase", token, { confirm: "ERASE" })).status, 200);
  const row = await api.db.alumniProfile.findUnique({ where: { id: ids.p1 } });
  assert.equal(row.bio, "");
  assert.equal(row.company, "");
  assert.ok(row.erasedAt);
  assert.equal(await api.db.alumniPhoto.count({ where: { profileId: ids.p1 } }), 0);
  assert.equal(await api.db.alumniOpportunityResponse.count({ where: { profileId: ids.p1 } }), 0);
  assert.equal(await api.db.memberExit.count({ where: { membershipId: ids.s1 } }), 1);
  assert.equal((await get("/school/alumni/me", token)).status, 401, "erasure closes alumni access");
});
