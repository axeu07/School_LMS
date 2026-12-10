# Backend roadmap

LessonBox is moving from a browser demo to a real multi-school backend:

- **StudioDeck** is the reference for architecture, infrastructure and security.
- **The existing LMS** is the reference for every feature, workflow, role and rule.

Nothing in the LMS changes behaviour without the product owner's approval.

Status: ✅ done · 🔄 in progress · ⏳ pending · ⛔ blocked (needs a decision) · 💤 deferred (future commercial decision)

## Business model (confirmed 28 Nov 2026)

LessonBox follows StudioDeck's custom client model:

- There's no fixed pricing, no subscription packages and no plan-based feature allocation.
- The team meets each school, scopes its needs, quotes and delivers a tailored LMS.

| Requirement                                                                   | How the platform meets it                                                                                                                            |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Super Admin onboards schools by hand                                          | `POST /platform/schools` and the Super Admin **Schools** page                                                                                        |
| Each school's modules, branding, UI and configuration fit its needs           | Per-school **module switches**, branding and a configuration object (`School.settings`)                                                              |
| Super Admin enables or disables modules per school, with no plan restrictions | Module switches are **always enforced**: in the API (`@RequireModule`) and in the UI (hidden from navigation and search, blocked if opened directly) |
| Custom functionality for one school without affecting others                  | Catalogue entries marked `custom` are off for every school until switched on for one; per-school `settings`                                          |
| Every school reaches its portal through the common LessonBox landing page     | `/login`, then find your school by code, or sign in with email and pick a school                                                                     |
| Existing LMS workflows stay as they are                                       | Unchanged                                                                                                                                            |

Kept for later and **not enforced**:

- The plan and entitlement architecture: `School.plan`, `featureOverrides`, `features.ts`, `ENTITLEMENTS_ENFORCED=false`.
- It stays separate from module switches. A plan can only narrow access once enforcement is switched on.

Future provisions, not built:

- public demo login
- isolated demo accounts
- fixed pricing and plan-based features
- self-service registration
- subscriptions, billing and renewals

### Decisions on record

| Date        | Topic                        | Decision                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 28 Nov 2026 | Plan gating                  | Store plans; don't enforce. ⇒ Superseded by the custom client model above.                                                                                                                                                                                                                                                                                                                                |
| 28 Nov 2026 | First School Admin           | Invite email with a 72-hour setup code; the admin chooses their own password.                                                                                                                                                                                                                                                                                                                             |
| 28 Nov 2026 | Super Admin "Open workspace" | Audited support session as School Admin, at most 60 minutes, reason required.                                                                                                                                                                                                                                                                                                                             |
| 28 Nov 2026 | Centralised login            | School-code sign-in **and** email sign-in with a school chooser and in-app switching.                                                                                                                                                                                                                                                                                                                     |
| 28 Nov 2026 | Super Admin provisioning     | Only the **Platform Owner** may add or remove Super Admins, after re-entering their password; every change is audited.                                                                                                                                                                                                                                                                                    |
| 30 Nov 2026 | Mandatory modules            | Academics, People, Privacy and Audit are always on; every other module is configurable per school, with dependency validation.                                                                                                                                                                                                                                                                            |
| 30 Nov 2026 | Role administration          | Built-in roles keep their defaults; School Admins create school-specific custom roles under delegation and anti-escalation rules; platform roles stay separate.                                                                                                                                                                                                                                           |
| 30 Nov 2026 | One person, several roles    | One account per person; each role in a school is a separate profile with its own status; sessions and tokens are bound to one profile; permissions are never combined.                                                                                                                                                                                                                                    |
| 1 Dec 2026  | Multi-role choices approved  | A phone-code sign-in opens only Parent profiles; each custom role is its own profile; with the API on, another role's workspace address opens your own.                                                                                                                                                                                                                                                   |
| 1 Dec 2026  | Module dependencies          | Validated against the LMS workflows and enforced in the API and the UI: a change that breaks one is refused with the reason; dependent modules are never switched off silently.                                                                                                                                                                                                                           |
| 1 Dec 2026  | Account activation           | Teachers and custom staff: email invite with password setup. Parents: verified mobile code. Students: student number plus a school-issued activation code, then a password they choose. Existing accounts are linked with no password reset. Bulk imports wait as pending activation with individual and bulk invites. No shared default passwords.                                                       |
| 1 Dec 2026  | Unlinked parents             | The last unlinked child closes only the Parent profile and ends its sessions; records are kept; a new link reopens it.                                                                                                                                                                                                                                                                                    |
| 30 Nov 2026 | Fee installments             | A fee may have an installment plan: 2 to 12 dated parts adding up to the amount, each billed as its own invoice.                                                                                                                                                                                                                                                                                          |
| 30 Nov 2026 | Discounts and concessions    | Per-invoice concession: a fixed rupee amount with a reason, at most the unpaid part of the invoice. No concession rules or percentages.                                                                                                                                                                                                                                                                   |
| 30 Nov 2026 | Financial record retention   | Invoices, payments and receipts are kept, anonymised with the student, on erasure. No automatic purge.                                                                                                                                                                                                                                                                                                    |
| 30 Nov 2026 | Online overpayment           | A captured Razorpay payment is always recorded, once; any excess over the balance is flagged "Refund due" and refunded by hand. No automatic refunds.                                                                                                                                                                                                                                                     |
| 30 Nov 2026 | Waived invoices              | An invoice fully covered by a concession, with no payment, shows "Waived". Invoices settled by payments and a concession together show "Paid"; receipts and reports show collected and waived amounts separately.                                                                                                                                                                                         |
| 30 Nov 2026 | Online payment secrets       | Both the Razorpay key secret and the webhook secret are required before online payments can be switched on.                                                                                                                                                                                                                                                                                               |
| 30 Nov 2026 | Fee reminder delivery        | Deferred to the Phase 5 central notification pipeline. Phase 4 records reminders only, as the LMS does.                                                                                                                                                                                                                                                                                                   |
| 30 Nov 2026 | Refund records               | Recording a refund needs `fees.manage`, the full refund due and a transaction reference. It is audited and can't be changed afterwards.                                                                                                                                                                                                                                                                   |
| 3 Dec 2026  | Product types                | One SaaS sells several products: School LMS, Preschool LMS and Custom LMS (`School.productType`). A product sets defaults for modules, sign-in roles and the dashboard; it is not a plan or a price. The Super Admin customises each school independently; changing a product keeps the school's current setup unless defaults are applied. Product-specific features are modules on the shared services. |
| 3 Dec 2026  | Fee reminders in the bell    | An in-app fee reminder also reaches each linked parent's notification bell (kind `fee`, shown while the Fees module is on). Email, SMS and WhatsApp reminders are recorded and wait for Phase 5. Supersedes the 30 Nov deferral for in-app reminders.                                                                                                                                                     |
| 3 Dec 2026  | Refresh tokens               | Strict single use stays: no server-side grace period. The web app retries a refused refresh once with the browser's current cookie, which keeps a tab signed in after another tab refreshed first.                                                                                                                                                                                                        |

## Phase 1: Core SaaS ✅

- ✅ School onboarding:
  - school, four roles with default permissions, first School Admin, and the modules agreed with the school
  - all created in one transaction, followed by the invite
- ✅ Super Admin management:
  - directory with live counts
  - status, city, suspend and reactivate
  - per-school module switches and configuration
  - branding, invite resend
- ✅ Super Admin provisioning: Platform Owner only, with password re-entry; removing someone ends their platform sessions; audited
- ✅ Centralised login:
  - email sign-in, school chooser, switching between schools
  - school-code, student-number and parent OTP sign-in unchanged
- ✅ Personalised branding:
  - server-side rules copied from the editor
  - public lookup by code, subdomain or slug
  - unique codes and subdomains
- ✅ Module switches (`modules.ts`):
  - Foundation modules are always on: academics, people, privacy, audit.
  - Standard modules are on by default; custom modules are off by default.
  - Enforced in the API and in the UI.
- 💤 Plans and entitlements (`features.ts`): kept for future commercial use, not enforced
- ✅ Safeguards:
  - a platform role doesn't bypass school permissions
  - audited support sessions
  - school-scoped client
  - security headers, request size limit
  - suspension ends a school's sessions
- ✅ Web app connected to the API when `NEXT_PUBLIC_API_URL` is set; otherwise the browser demo is unchanged
- ✅ Migrations (additive only):
  - `20261128090000_platform_foundation`
  - `20261128120000_school_modules_platform_owner`

### Phase 1 open items

- 💤 **Plan matrix:** a deferred commercial decision. It's only needed if fixed plans are introduced. It no longer blocks anything.
- ✅ **Foundation modules** (academics, people, privacy, audit) are mandatory (confirmed 30 Nov 2026). Every other module can be switched on or off for each school.
- ✅ **Module dependency validation** (1 Dec 2026), checked against the LMS code:
  - Leave management needs Attendance: absence alerts and the approved-leave view read attendance marks.
  - Performance, marketing, leads and recruitment needs Attendance and **Assignments**: the Performance pages calculate grades from assignment marks, not exam results.
  - AI tools: no dependency. The AI pages are standalone previews.
  - A change that breaks a dependency is refused with the reason, in the Super Admin dialogs and by the API (onboarding and updates). Dependent modules are never switched off silently. The catalogue lists each module's `requires`.
- ⏳ **Newly onboarded schools:** their workspace shows a notice until their records move to the API (Phase 3).
- ✅ **Dashboard widgets** (3 Dec 2026, product types): every dashboard leaves out cards, rows, alerts and quick actions that lead to a switched-off module or a page the role can't open (`dashboard/kit.tsx`, the same rule as navigation).
- ⏳ **Logos:** stored as data URLs until S3 (Phase 5).
- ⏳ **Duplicated rules:** branding rules and the page-to-module map exist in both the web app and the API. Move them to `packages/shared`.

## Phase 2: Security ✅

- ✅ School scoping:
  - `prisma.forSchool()` / `forRequest()`
  - a test fails if any service outside sign-in, the platform console and the seed queries a school-owned table without it
- ✅ Record-level access (`AccessPolicyService`), mirroring the LMS rules:

  | Role                            | Sees                                 |
  | ------------------------------- | ------------------------------------ |
  | School Admin or support session | The whole school                     |
  | Teacher                         | Assigned sections and their students |
  | Parent                          | Linked children and their sections   |
  | Student                         | Themselves                           |
  - Anything outside the scope returns "not found".
  - `GET /me/children` lists a parent's children.

- ✅ Database audit trail:
  - triggers on School, User, memberships, roles, role permissions, role assignments, parent links, enrolments and teacher assignments
  - redacted before/after snapshots (no secrets, no logo data)
  - bookkeeping-only updates are ignored
  - identity changes are visible to Super Admins only
- ✅ Audit Log page shows the server audit trail with an API sign-in
- ✅ Rate limits:
  - per signed-in user, and per IP + account for sign-in attempts, so one school network isn't throttled as one person
  - per-IP ceilings remain
- ✅ Request IDs on every response; unexpected errors logged with the ID
- ✅ Tests:
  - no password, token or code hashes in any response
  - re-authentication failures count towards lockout and are audited
- 💤 PostgreSQL row-level security: deferred to Phase 6. The application layer enforces isolation in three ways: scoped client, composite foreign keys and guard tests. RLS needs a pooled-connection design (transaction-local school context) and a non-owner database role; it belongs with production hardening.

### Phase 2 open items

- ⏳ **Consent and data requests:** moved to Phase 3, directly after People. They act on student records and export data from every module, and those records reach the server in Phase 3. The rules come from `privacy-model.ts`.
- ✅ **Role administration:** approved 30 Nov 2026 and delivered in Phase 3a.
- ⏳ **Parent child switcher:** it still lists children from the browser demo records. It moves to `GET /me/children` with People in Phase 3.
- ⏳ **Error tracking:** Sentry moves to Phase 6, monitoring.

## Phase 3: Academic backend ✅ (pending the merge into `main`)

Each module:

- follows its current web workflow (`apps/web/src/services/*-model.ts`);
- uses `forRequest()`, `AccessPolicyService` and `@RequireModule`;
- connects its screens as it lands.

**Demo and client data are kept apart:**

|                                   | Demo schools (`School.isDemo`)               | Client schools                                                                    |
| --------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------- |
| Where the records live            | The browser demo; the API refuses them (409) | The server only                                                                   |
| New school                        | n/a                                          | Opens an empty, working workspace                                                 |
| Browser storage                   | Demo records                                 | Nothing: browser stores give the school an in-memory empty slot and never save it |
| Pages not yet moved to the server | Work as before (demo data)                   | Show a "being connected" notice                                                   |

### 3a: Academic structure, people, roles ✅ (30 Nov 2026)

- ✅ Years, classes and sections, subjects, teachers, students, guardians and links, enrolments, allocations, timetable sessions, announcements:
  - stored in relational tables, with database checks for "one active year" and "one primary guardian"
  - LMS rules ported verbatim (`modules/academics/academic-rules.ts`)
  - changes applied in one transaction under a per-school lock
  - audited by the API and the database triggers
- ✅ Each role reads only its own records:
  - teacher: their sections
  - parent: their children
  - student: themselves; staff email addresses are hidden from families
  - drafts are hidden from everyone except admins
- ✅ People are accounts:
  - a teacher or guardian with an existing account joins with it
  - a shared account's name and email can't be changed by one school
- ✅ Role administration (`/school/roles`, Roles & Permissions page):
  - built-in roles keep their defaults
  - custom roles open one of the four workspaces
  - delegation rules: you can grant only what you hold; you can't edit a role you hold or change your own roles; the last School Admin is protected
  - changes are serialised and audited
- ✅ Teacher default permissions now match the LMS: only School Admins post school announcements.
- ✅ Web:
  - server-backed records store with undo and an error notice when the server refuses a change
  - client-school dashboard built from its own records
  - "Loading your school…" until the session and records are ready
- ✅ Verified: API tests, and 10 checks in Edge (onboarding, empty workspace, saving records, rules, notices, roles, no client data in the browser, teacher view, demo isolation)

Open items:

- ✅ **Passwords for new people:** resolved by account activation in 3b.
- ✅ **Custom roles:** pages are filtered by permission (3b).
- ✅ **Shared accounts:** resolved by profiles (below). Making a teacher inactive no longer affects their Parent profile.

### 3a+: One person, several roles ✅ (30 Nov 2026)

A teacher can also be a parent at the same school, a parent at another school, and so on, with one account.

- ✅ **One identity, separate profiles.** One `User` (one set of credentials) and one membership per school. Each role assignment (`MembershipRole`) is a profile with its own status (`MembershipRole.isActive`, additive migration `20261130150000_role_profiles`).
- ✅ **Linking instead of duplicating.** When the School Admin adds a teacher or guardian whose email belongs to someone already at the school, the form says so and links that person. The server always links by email, even within one batch, and never creates a second account.
- ✅ **Tag in People management:** "Teacher + Parent/Guardian", derived from the records.
- ✅ **Sign-in:**
  - Someone with several profiles gets a profile chooser.
  - A sign-in that names its role opens that profile directly: the platform page, a student number (student), or a Parent phone code (parent).
  - A school's own sign-in page offers only that school's profiles.
- ✅ **Profile switcher** in the profile menu, with no new sign-in.
  - A switch moves the session to the new profile, keeps its absolute end, and replaces the refresh token.
  - Tokens issued for the old profile stop working at once.
- ✅ **Bound sessions.**
  - Every session stores its profile (`AuthSession.membershipRoleId`), and every access token names its school, role and profile.
  - Each request checks the token against the session, and the profile against the database (active role, membership and school).
- ✅ **Never combined.**
  - A session holds one role's permissions.
  - Parent mode sees only the linked children.
  - Teacher mode sees only teaching records: their own child appears only if they teach that child.
  - Custom roles are separate profiles too.
- ✅ **Fresh data on every switch.**
  - The web app reloads the workspace, navigation, permissions and records.
  - It drops the previous profile's cached records, and discards any response that arrives for an earlier profile; it never replays such a request.
- ✅ **Survives reloads.** The profile is kept across refresh and session restore, and the browser follows the server if another tab switched.
- ✅ **Removing one role keeps the others.**
  - Making a teacher inactive closes their teacher profiles (and ends sessions in them); their Parent profile, children and teaching records stay.
  - Unlinking their children leaves teaching untouched.
- ✅ **Fixes found on the way:**
  - Timetable slots and announcements were missing from the school-scoped client. They're now scoped and covered by the static scan.
  - Record writes now create or update explicitly (no upserts), so another school's ID fails with a conflict.
  - Token refreshes are rate-limited per session, not per network.
  - The workspace loads branding through the signed-in endpoint.
- ✅ **Verified:**
  - API: 7 new tests (one account, chooser, explicit role, Parent code, switching, forged-token refusal, restore, role removal, consistency, cross-school isolation), plus a rate-limit unit test.
  - Browser: 12 checks in Edge, and the Phase 1–2 browser checks still pass.

Decisions made while building this (approved 1 Dec 2026):

- A Parent phone-code sign-in can open only Parent profiles. Staff profiles need a password, so a phone code can't reach a staff workspace.
- Each custom role is its own profile: a teacher given "Exam coordinator" sees two profiles rather than one combined set.
- With the API on, a signed-in person who opens another role's workspace address is taken to their own workspace instead of the browser demo.

Open items:

- ✅ **Unlinked parents:** decided 1 Dec 2026 and built in 3b.

### 3b: People tools, consent and privacy ✅ (1 Dec 2026, checkpoint on `phase-3-academic`)

Additive migration `20261201090000_activation_privacy`: `User.phoneVerifiedAt`, `MembershipRole.invitedAt`, and the `ConsentRecord` and `DataRequest` tables. Both tables are school-scoped and audited, with database checks for status values, one open consent per student, one pending request per child and kind, and a reason on every rejection.

- ✅ **Account activation** (`/school/accounts`, People pages):
  - Each person on the Teachers, Students and Parents pages shows their status: Invited, Code issued, Pending activation, No email address, No mobile number or No linked children. Active people show no pill.
  - Teachers added with the form get an email invite to set a password. Custom staff get one when a staff role is given to them on the Roles page, which can also resend it.
  - Parents get a text once a child is linked to them. They sign in with their mobile number and are active once it is verified. Guardians now have an optional **Mobile number** field, in client schools only, normalised and unique within the school.
  - Students: the school issues activation codes, one at a time or to everyone pending. Codes are shown once with a CSV download and never stored in plain text. The student enters their student number and code on "Set up your account" and chooses a password.
  - Existing accounts are linked and told by email. A setup code never replaces a password someone already chose.
  - A school can't change the name, email or mobile number of an account another school also uses.
- ✅ **Unlinked parents:** the last unlinked child closes only the Parent profile and ends its sessions. The guardian stays listed, the records are kept, and a new link reopens the profile. The "Teacher + Parent/Guardian" tag shows only while a child is linked. The migration closed existing childless Parent profiles in client schools.
- ✅ **Bulk import** (`POST /school/academics/import`, needs Bulk import permission and module): the same LMS planning and rules run in the browser preview and again on the server, and the rows are saved together or refused with the reason. Duplicates are refused by the LMS rules. Existing people are linked by email, and imported people wait as pending activation. Templates gained an optional "Guardian mobile" column.
- ✅ **Consent and privacy** (`/school/privacy`): the LMS privacy pages are unchanged. Each change is turned back into its LMS command (request consent, respond, withdraw, request data, resolve) and run on the server with the server's date and the signed-in person. Administrators see all requests, a parent sees only their children's, and others see none. Completing a deletion erases the student on the server in the same transaction: identity, sign-in, guardian links and enrolments; anonymised records are kept.
- ✅ **Child switcher** offers the children the server links to the Parent profile (`/me/children`). The Children page now works for client schools.
- ✅ **Client-school settings:** the school's real profile, sign-in page, status, active year, how people sign in, and its modules. There is no plan usage and no demo reset.
- ✅ **Pages filtered by permission for custom roles:** navigation, search and the page guard hide pages the role's permissions don't open ("Your role doesn't include…"). Built-in roles are unchanged, and the API enforces the same permissions.
- ✅ Browser audit log: a client school's activity is never written to the browser (the server audits it).
- ✅ **Verified:** 10 new API tests (dependencies, activation for each role, unlinked parents, import, existing accounts, consent, data requests, settings), affected suites rerun, 2 new web tests (81/81), 13 new checks in Edge, and the 3a browser regression (15 checks) still passes.

Safeguards added on approval (1 Dec 2026, additive migration `20261201150000_profile_confirmation_timezone`):

- **Activation codes:** single-use, stored only as a keyed hash, 5 tries per code, sign-in routes rate-limited, cancelled when reissued and refused after expiry. Tests cover each case.
- **Time zone:** `School.timeZone` (default Asia/Kolkata) sets calendar dates; timestamps are stored in UTC.
- **Linking existing accounts:** a matching email alone never adds a profile. An account from another school must be verified (activated), and the new profile stays closed ("Awaiting their acceptance") until the owner signs in with their own credentials and accepts it under Invitations in the profile menu. Within one school, the person is already known to that school.
- **Student deletion:** each erasure is audited (`privacy.student_erased`) and marked on the membership (`erasedAt`). Anonymised enrolments, consent history and requests are kept. A shared account (the person also uses LessonBox elsewhere or in another role) keeps its identity and sign-in; only that school’s student record is anonymised and its student profile closed.
- **Privacy exports** grow as each module moves to the server (attendance and leave in 3c).

Choices made in 3b (approved 1 Dec 2026):

- People added with a form are invited straight away: teachers when added, parents when their first child is linked. Students get codes only when the school issues them, since the school hands them over.
- Student activation codes are the same 6-digit codes as invites, and expire after 72 hours. A new code replaces the old one.
- Dates on consent and data requests use India time (Asia/Kolkata) until schools have their own time zone.
- A data export covers the records already on the server. Attendance, assignments, tests and fees join it as those modules move in 3c to 3f and Phase 4.

### 3c: Attendance and leave ✅ (2 Dec 2026)

Additive migrations `20261202090000_attendance_leave` and `20261202093000_teacher_leave_approval`. The new tables are `AttendanceMark` (unique per school, section, date and student), `LeaveRequest` and `LeaveNotification` (unique absence-alert key). All three are school-scoped, with database checks on statuses, types, durations, dates and the student/teacher shape; marks and requests are audited by triggers and the API.

- ✅ **Same rules as the LMS:** `attendance-model.ts` and `leave-model.ts` run unchanged on the server. `scripts/sync-lms-models.js` copies them (only the imports differ), and a test fails if the copies drift.
- ✅ **Attendance** (`POST /school/attendance`, Attendance module, `attendance.mark`): only the teacher of an assigned section marks, within the academic year and up to today in the school's time zone, for the whole roster. Re-saving updates the marks and never duplicates them. The academic records carry each profile's marks only: a teacher's classes, a student's own, a parent's linked children.
- ✅ **Absence alerts:** one per absence and guardian, resolved when the mark is corrected, reactivated if it is set back to Absent. Generated when Leave management is on.
- ✅ **Leave** (`/school/leave`, Leave module): drafts, submission, class teacher approve/reject/forward, School Admin decisions, cancellation, substitute cover, notices and reading. Each change is turned back into its LMS command and run for the signed-in profile with the school's clock. Overlaps and status order are enforced by the LMS rules under a per-school lock.
- ✅ **Who sees what:** the School Admin sees submitted requests and admin notices. A teacher sees their own leave, student leave in the classes they coordinate or teach, and cover assigned to them. A student sees their own; a parent sees their linked children's; drafts stay with their author. A teacher who is also a parent sees only their children's leave in Parent mode and can't decide there.
- ✅ **Fix (matches the LMS):** the built-in Teacher role now holds `leave.approve`, because class teachers review their students' leave. The rules still limit it to their own classes.
- ✅ **Privacy:** data exports include the student's leave requests (attendance was already included). A deletion keeps the anonymised attendance marks and leave requests.
- ✅ **Web:** the attendance and leave pages work for client schools, and their records never touch browser storage. Demo schools are unchanged.
- ✅ **Verified:** 9 new API tests (parity, marking rules and duplicates, per-profile views, absence alerts, the student leave chain, drafts, teacher leave and dual role, tenant isolation and module switch, reason privacy, retention), all 66 API tests pass, web 81/81, and 7 checks in Edge.

Decisions (approved 2 Dec 2026) and their safeguards:

- ✅ **Absence alerts** stay part of Leave management, as in the LMS (they live in its notices). Attendance works on its own; with Leave management off, saving no longer says parents were alerted.
- ✅ **Leave privacy for teachers:** a teacher sees student leave in their classes, but the reason, contact note, attachment and reviewer notes only when they review it (the LMS `teacherInbox` rule: the reviewer, or a teacher who acted on it). Others see the dates, type and status, with "Visible to the reviewer only." as the reason. A cover teacher sees a colleague's leave the same way. The School Admin, the student and linked parents see it in full.
- ✅ **Erasure:** a student's leave keeps its dates, type, status and decisions; the reason, contact note, attachment, reviewer notes and the alert messages naming the student are removed. Migration `20261202120000_leave_text_privacy` makes the audit trail record that leave text changed, never the text itself, and masks the leave events already recorded. No retention rule currently requires keeping that text.

### 3d: Homework, assignments, submissions and grading ✅ (3 Dec 2026)

Additive migration `20261203090000_assignments`. `Assignment` belongs to a teaching allocation; `Submission` is unique per assignment and student, so work is never duplicated. Both are school-scoped, with database checks (positive maximum, known statuses, marks exactly when graded and never negative) and audit triggers.

- ✅ **Same rules as the LMS:** `assignment-model.ts` runs unchanged on the server, copied by `scripts/sync-lms-models.js` and covered by the parity test.
- ✅ **Endpoint** `POST /school/assignments/changes` (Assignments module): each changed assignment or submission is turned back into its LMS command (save an assignment, save or submit work, grade, ask for a revision) and run for the signed-in profile with the school's date. Teachers need `assignments.manage` and set or grade work only for their own allocations; students need `assignments.submit` and act only as themselves; parents can only view.
- ✅ **Kept LMS behaviour:** submission deadlines, one submission per student, no resubmitting once sent (except after a revision request), marks between zero and the maximum, and the class, maximum and publication locked once students have started.
- ✅ **Who sees what** (read with `GET /school/academics`): the School Admin sees all; a teacher sees published work in their classes, their own unpublished work, and submitted work of their students (so a class's teachers see its graded work in a student's overview, as in the LMS); a student sees published work for their class and their own submissions, drafts included; a parent sees their linked children's submitted work. Nothing is returned while the module is off. A teacher who is also a parent can't grade in Parent mode.
- ✅ **Privacy:** exports include the student's submissions. A deletion erases the work's text ("[Erased]", as in the LMS) and the teacher's written feedback (approved 3 Dec 2026), and keeps status and marks as anonymised records. The audit trail records that a submission's text or feedback changed, never the text itself.
- ✅ **Web:** the Assignments and Homework pages work for client schools without storing anything in the browser. Demo schools are unchanged.
- ✅ **Verified:** 5 new API tests (own allocations and unpublished work, submit once and no duplicates, deadline, grading and revision, dual role, tenant isolation and module switch, retention), the full API suite passes (71), web 81/81, and 8 checks in Edge.

- ✅ **Test fix:** an activation test failed now and then because the test helper took the first six digits in an email as the code, and the test school's random suffix is all digits about 6% of the time. `codeIn` now reads the code from the API's own phrasing; the assertions are unchanged.

### 3d+: Courses, online tests, quizzes, exams and results ✅ (4 Dec 2026)

Additive migration `20261204090000_learning_results`: `Chapter`, `Topic`, `Material`, `Question`, `OnlineTest`, `TestAttempt` (one per test and student), `Exam` and `ExamMark` (one per exam, student and subject; null = absent). All school-scoped, with database checks and audit triggers. Course content came along because every question belongs to a course topic.

- ✅ **Same rules as the LMS:** `learning-model.ts` and `results-model.ts` run unchanged on the server (sync script and parity test; their demo seed is empty on the server, so client schools never get demo records).
- ✅ **Endpoints** `GET /school/learning` and `POST /school/learning/changes`: each changed record is turned back into its LMS command (save or remove content and questions, save or close a test, start, answer and submit an attempt, save or publish an exam, save a mark sheet). Each part follows its module: Courses (content), Online tests (questions, tests, attempts), Results (exams, marks); course content needs `courses.manage`, questions and tests `assessments.manage`, attempts `assessments.attempt`, exams and marks `results.publish` (exams stay School Admin only, as in the LMS).
- ✅ **Server-side timing and scoring:** start, answer and submission times come from the server's clock; answers after the time limit or the closing time are refused; one attempt per student; no changes after submitting. Test times are the school's local time (School.timeZone) whatever the server's time zone. Scores come from the answers saved on the server and the answer key.
- ✅ **Who sees what:** the School Admin sees all. A teacher sees content and tests in their classes with answer keys, their own draft tests and their students' attempts; unpublished marks only for their own class and subject. Students and parents see published tests for the learner's class and their own attempts; a question's answer key only once every test using it has closed; exam marks only once published. A teacher who is also a parent can't enter marks or take tests in Parent mode.
- ✅ **Privacy:** exports include attempts and exam marks from the server records (a parent's export shows published marks only). A deletion keeps attempts and marks as anonymised academic records; they hold no free text.
- ✅ **Web:** Courses, Assessments and Quizzes, Daily quiz, Results, Progress and Performance pages work for client schools and store nothing in the browser. The daily quiz and weak-topic report use only questions whose answer key the learner holds. Demo schools are unchanged.
- ✅ **Verified:** 6 new API tests (content and question bank, answer-key hiding, server-timed attempts and no duplicates, exams, marks and publication, isolation and module switches, retention); the API suite, web 81/81, and 9 checks in Edge.

Decisions (approved 4 Dec 2026):

- ✅ **Answer-key protection:** no answer to a question in a draft, upcoming or open test ever reaches students or parents; such questions stay out of the daily quiz until every test using them closes.
- ✅ **Class teachers** read unpublished marks of every subject in the class they coordinate. Entering marks still needs the subject's allocation; publishing stays with the School Admin.
- ✅ **`courses.manage`** (migration `20261204120000_courses_manage`) now guards course content. The built-in Teacher and School Admin roles hold it; custom roles get it only when a school grants it.

### 3e: Calendar, PTM, messaging and notifications ✅ (5 Dec 2026)

Additive migration `20261205090000_communication_doubts`: `CalendarEvent`, `PtmSlot`, `PtmBooking` (a partial unique index allows one active booking per slot), `Conversation`, `Message` and `InAppNotification`, keyed by school and the web app's IDs, with checks and audit triggers. The audit trail records that message text, conversation subject lines and a teacher's private meeting notes changed, never the text.

- ✅ **Same rules as the LMS:** `calendar-model.ts`, `messaging-model.ts`, `notification-model.ts` and `communication-model.ts` run unchanged on the server. `sync-lms-models.js` now copies every model (and the demo records their seeds read, kept in memory only) from one list, and the parity test checks all of them. One web fix: `adminId()` falls back to `<school>-admin` for client schools instead of failing.
- ✅ **Endpoints** `GET /school/communication` and `POST /school/communication/changes`: event saves, publishing, approvals, declines, cancellations and deletions; slot blocking; booking, rescheduling, cancelling and meeting notes; starting conversations, sending, reading and resolving; reading notifications. Each runs as its LMS command for the active profile; times follow the school's time zone.
- ✅ **Who sees what:** events by the LMS visibility rules (a parent: for any linked child); others' PTM bookings only as taken slots; meeting notes only for that meeting's teacher; conversations only for their parent and teacher. As the LMS states, the School Admin gets conversation figures, never subject lines or message text. Students get no conversations.
- ✅ **Notifications** are created only by the server's rules (never posted by the browser) and live in `InAppNotification`. The School Admin's notifications share one inbox. Exam and PTM reminders are generated when the records load, through `CommunicationService.syncReminders`, which a Phase 5 scheduler can call directly. No email, SMS or push is sent: Phase 5 adds delivery by reading this table.
- ✅ **Modules:** Calendar (events, PTM, their notifications) and Messages (conversations, message notifications), checked per record; `calendar.manage` for the School Admin's events, `messages.send` for messaging.
- ✅ **Privacy:** exports list the student's PTM meetings and conversations (topic, teacher, dates, status, message count; no message text). A deletion keeps them as anonymised records but replaces subject lines and message text, clears meeting notes and blanks related notification text.
- ✅ **Web:** Calendar and Messages work for client schools without browser storage; their "saved in this browser only" notices now show only in demo schools.

### 3f: Doubt board; courses and progress ✅ (5 Dec 2026)

- ✅ **Doubt board** (`GET /school/doubts`, `POST /school/doubts/changes`, Doubt board module, `doubts.post` / `doubts.answer`): `doubt-model.ts` runs unchanged. Doubts stay anonymous on the server too: nobody receives another student's authorship or votes (votes reach others as anonymous placeholders), the audit trail has no row trigger on doubts, and posts and votes are audited without the student. A deletion keeps anonymous doubts.
- ✅ **Courses and progress** were completed in 3d+ (course content, Progress and Performance pages); nothing further was needed.

### Phase 3 consolidated verification (5 Dec 2026)

- ✅ API: 82/82 tests (unit, security, academics and roles, profiles, activation and privacy, attendance and leave, assignments, learning and results, communication and doubts), lint and typecheck clean.
- ✅ Web: 81/81 tests, lint and typecheck clean.
- ✅ Edge, every Phase 3 browser suite against the final code: 3a 15/15, one person and several roles 12/12, 3b 13/13, 3c 7/7, 3d 8/8, 3d+ 9/9, 3e/3f 8/8 (72 checks). The profile suite was updated for the approved 3b rule that the "Teacher + Parent/Guardian" tag appears once a child is linked.
- Still showing "being connected" for client schools: the insights previews (marketing, leads, recruitment) and AI tools, which are demo previews. Fees and the School Admin's audit-log page were connected at the Phase 3–4 integration.

## Phase 4: Financial backend ✅ (30 Nov 2026; integrated with Phase 3 on `integration/phase-3-4`, 3 Dec 2026; not merged into `main`)

Additive migrations `20261210090000_fees_payments` and `20261210100000_fee_refund_reconciliation`. New tables: `FeeSettings`, `FeeItem`, `FeeInvoice`, `FeePayment`, `FeeReminder`, `PaymentOrder`, `PaymentWebhookEvent`. All are school-scoped with composite foreign keys and database checks.

Student school fees are the school's own money, settled to the school's own Razorpay account. They are separate from LessonBox software pricing; no plans or subscriptions were added.

- ✅ **Same rules as the LMS:** `fee-model.ts` runs unchanged on the server. `scripts/sync-lms-models.js` copies it to `modules/fees/lms` with the other LMS models, and the shared parity test fails if the copy drifts. The demo seed moved to `fee-seed.ts`.
- ✅ **Fee structure and student fee allocation** (`/school/fees`, Fees module, `fees.manage`): fees per class and year, invoices generated for every eligible student. A student is billed once per fee and installment; the database also refuses duplicates.
- ✅ **Installment plans:** 2 to 12 named, dated parts that add up to the fee. Each part is its own invoice. A plan is locked once invoiced.
- ✅ **Concessions:** per invoice, with a reason, at most the unpaid part. An invoice fully covered by a concession with nothing paid shows **Waived**. Reports and receipts keep money collected apart from amounts waived: charged = waived + collected + outstanding, and billed = charged − waived. Collected counts only payments applied to invoices, never waived amounts or a refundable excess.
- ✅ **Payments, dues and receipts:** front-office payments (cash, cheque, transfer, UPI) with receipts numbered `RCPT-<school code>-0001`. Outstanding, overdue and payment history follow the LMS. Reminders are recorded as in the LMS; sending them waits for the Phase 5 notification pipeline.
- ✅ **Online payments (Razorpay):**
  - Each school's own Key ID, key secret and webhook secret, saved under Payment gateway.
  - Secrets are encrypted with AES-256-GCM (`PAYMENT_CREDENTIALS_KEY`), never returned, and never written to the audit log.
  - The server opens the order for the invoice balance; the browser never sets the amount.
  - The checkout signature is verified, the payment is fetched from Razorpay, and only a captured payment for the order's exact amount is recorded.
  - Webhooks (`POST /payments/razorpay/webhook/:schoolId`, raw body) are verified with the school's webhook secret and de-duplicated by event ID.
  - Each Razorpay payment is recorded once: in the model, by a unique index, and under a per-school lock.
- ✅ **Overpayment and refunds:** an excess is flagged "Refund due" and shown in reports.
  - The school refunds it in Razorpay, then records the refund. That needs `fees.manage`, the full refund due and the transaction reference (e.g. `rfnd_…`).
  - Each refund is audited as `fees.refund_recorded`, with the receipt, Razorpay payment ID, amount, reference and who recorded it.
  - A recorded refund can't be changed: the model, a database check and a trigger enforce this.
- ✅ **Reports:** an overview "Download report" and `GET /school/fees/report` (JSON, or `?format=csv`). Both use the same `feeReport` and `feeReportCsv`, so the numbers match.
  - The report covers each fee and installment: charged, waived (concessions), billed, collected, outstanding and overdue.
  - It also shows collections by method, invoices fully waived, refunds due and refunds made.
  - Cells are quoted, and spreadsheet formulas are defused.
- ✅ **Who sees what:** the School Admin (or support session) sees everything; the gateway secret status and webhook URL need `fees.manage`. A parent sees only their linked children's invoices, payments and reminders, with no signatures or gateway details. Everyone else sees nothing.
- ✅ **Audit:** database triggers on `FeeItem`, `FeeInvoice` and `FeePayment`. API events: `fees.changed` (receipts, concessions), `fees.refund_recorded`, `fees.gateway_saved` (records which secrets changed, never the values), `fees.checkout_started` and `fees.payment_captured`.
- ✅ **Retention:** database triggers refuse to delete invoices or payments, and to change a payment's money facts or an invoice's amount, number or student. Student erasure keeps fee records, anonymised. Data exports include invoices, installments, concessions, payments and refunds due.
- ✅ **Web:** the fee pages for client schools read and write the server (`server-fees.ts`). Parents pay through Razorpay Checkout. Demo schools are unchanged and still simulate payments.
- ✅ **Verified:**
  - **API:** 10 fee tests using a local Razorpay stand-in; all 76 API tests pass. The tests cover:
    - concurrent payments: three parallel payments against one balance, and only one succeeds
    - concurrent captures: checkout and three webhook deliveries at once record one payment and two events
    - signature forgery, cross-school webhooks, refund rules, the waived ledger equations
    - erasure: totals and records are unchanged and the student is anonymised
  - **Web:** 5 new model tests; all 86 web tests pass.
  - **Browser:** 19 checks in Edge on the isolated ports 3010/3011, with no console errors.
  - **Fresh database:** all 14 migrations applied to a new, empty database (since dropped), with no drift against `schema.prisma`. The fee, security and attendance suites (25 tests) passed on it.
- ⏳ **Real Razorpay sandbox:** pending until test credentials are provided. Still to confirm with real `rzp_test_` keys:
  - an order opens and Checkout completes a payment
  - the captured payment's signature verifies
  - a dashboard webhook (`payment.captured` / `order.paid`) is delivered and verified
  - a dashboard refund can then be recorded

  The automated tests use a local stand-in for Razorpay's REST API and sign requests exactly as Razorpay does.

- ⏳ **Reminder delivery:** deferred to the Phase 5 notification pipeline.

Notes:

- A new Key ID must be saved together with its key secret.
- Only the payer's own checkout is verified from the browser. Other captures arrive by webhook.
- In the isolated development database `school_lms_finance_db`, the first migration's recorded checksum was edited by hand on 30 Nov, after a trigger fix. The fresh-database check above confirms the committed migrations apply cleanly. No other database was changed, and no checksum will be edited again.

### Phase 3–4 integration ✅ (3 Dec 2026, branch `integration/phase-3-4`; not merged into `main`, not pushed)

`phase-3-academic` (`eedf430`) merged with `phase-4-finance` (`9e568bc`) in the worktree `../School_LMS-integration`, with its own database `school_lms_integration_db`, the web app on port 3020 and the API on 3021. Both source branches, their databases and `origin/main` are unchanged.

Checklist, as done:

1. **Merge order:** the finance migrations (`20261210…`) sort after the last academic one (`20261205090000`); no folder was renamed.
2. **Conflicts** were the predicted additive ones (`schema.prisma`, `tenant-scope.ts`, `app.module.ts`, `remove-verification-data.js`, `roadmap.md`, `setup.md`); both sides kept. `app.setup.ts`, `school-modules.ts`, `privacy-model.ts` and `.env.example` merged cleanly.
3. **Audit function:** finance never redefines `acadmaxis_audit_row()`. `FeeSettings` (the encrypted gateway secrets) has no audit trigger; fee rows hold no free text that the Phase 3 masks cover.
4. **One parity script:** `sync-fee-model.js` was folded into `sync-lms-models.js` (a file can name its own folder: `fees/lms`). One script and one parity test now cover all 13 copied files; the regenerated `fee-model.ts` differs only in its header.
5. **Cleanup:** only the fees module writes fee rows, so the Phase 3 suites' cleanup is unaffected; `remove-verification-data.js` removes academic rows, then fee rows (triggers off for that transaction), then memberships.
6. **Privacy:** erasure keeps fee records, anonymised through the erased membership (as approved). Exports read fees through `useFeeState()`, which shows the server records for client schools.
7. **Notifications:** ✅ done on `product-types` (3 Dec 2026): an in-app fee reminder reaches each linked parent's bell (kind `fee`, shown while Fees is on). Receipts stay on the Fees page; email, SMS and WhatsApp reminders wait for Phase 5.
8. **Conventions:** fee dates use `schoolClock(School.timeZone)`; the actor is the membership ID.
9. **Verified** (below).

Fixes made during integration:

- **Concurrent sign-out:** reproduced against the API (two refreshes with one cookie: one 200, one 401 "Your session has ended"; the session stays valid). Each refresh token works once, so a tab that lost the race to another tab was signed out. `refresh()` now retries once on 401; the browser then sends the cookie the other tab received. A session that really ended is still refused. Server rules are unchanged. Unit tests (`tests/api-client.test.mjs`) fail without the fix. A reload that aborts a refresh in flight can still lose the new cookie; only a server-side grace period would cover that (a security decision, not taken).
- **School Admin audit log:** the API (`GET /audit-events`) already worked and was school-scoped, but the page sat behind the "being connected" notice for client schools. `audit` is now in `serverReadySections`; client schools see the server trail only (they never write a browser log); demo schools are unchanged.
- **Net collections after refunds** (requested for this integration): the refund test now checks that money received = collected + refund due + refunded, before and after a refund; that a refund leaves gross collections and outstanding balances unchanged; and that net collections after refunds (received − refunded) equal collected.

Verification on `school_lms_integration_db`:

- Migrations: all 18 applied to the new, empty database; `prisma migrate diff` against `schema.prisma` reports no difference.
- API: 91/91 tests (the fee parity test now runs inside the shared parity test). Web: 90/90 (4 new refresh tests). Lint and typecheck clean.
- Edge, every Phase 1–4 browser suite against the integrated code: Phase 1–2 12/12, 3a 14/15, one person and several roles 12/12, 3b 13/13, 3c 7/7, 3d 8/8, 3d+ 9/9, 3e/3f 8/8, fees 19/19, integration checks 5/5. The one 3a failure is the old expectation that Fees shows "being connected"; Fees is now connected, and a page still off the server (marketing) shows the notice. Two failures seen first (a branding save that overlapped a typecheck, and 3c's teacher sign-in) passed when rerun alone.
- Local setting: leave `API_PUBLIC_URL` unset in development (the webhook URL then follows the request). When set, it must end in `/api`.

Still open: the real Razorpay sandbox check (needs `rzp_test_` keys) and email, SMS and WhatsApp reminder delivery (Phase 5).

## Product types: School, Preschool and Custom LMS ✅ (3 Dec 2026, branch `product-types` from `integration/phase-3-4`; not merged into `main`, not pushed)

Before any preschool module is built, the platform supports several independently sold products on one shared architecture (see `docs/architecture.md`, Product types). Additive migration `20261211090000_product_types`.

- ✅ **`School.productType`** (`school`, `preschool`, `custom`) and **`School.experience`** (the school's own sign-in roles and dashboard). Existing schools became `school` with no stored choices, so their modules, sign-in and dashboards are unchanged.
- ✅ **Product catalogue** (`modules/platform/products.ts`): default modules, sign-in roles and dashboard per product. The Preschool LMS switches off assignments, exams and results, online tests, courses, the doubt board, insights and AI tools, and children don't sign in. Every page the Oak and Ivy preschool hides belongs to one of those modules, so no page-level setting is needed.
- ✅ **Module defaults follow the product;** stored switches are the differences from them (`defaultOn`, `productModules`, `switchesFor(…, product)`).
- ✅ **Super Admin:**
  - Add school: choose the product first; its defaults fill in the form.
  - Manage: change the product, modules, who signs in and the dashboard. Changing the product keeps the school's setup; "Replace … with the product's defaults" (`applyDefaults`) adopts them.
  - Every change is audited (`productType`, `experience` in `platform.school_*`). The schools list shows each school's product.
- ✅ **Enforcement:**
  - Modules: the API (`@RequireModule`, per-record checks), navigation, the page guard and now every dashboard (cards, rows, alerts, quick actions and timetable links to a closed page are left out). This closes the Phase 1 open item on dashboard widgets.
  - Sign-in roles: a role that doesn't sign in at the school is never offered at sign-in or switching, its open sessions stop at the next request, and invites or student activation codes for it are refused with the reason.
  - The browser applies every refreshed profile (modules, permissions, product), whichever request triggered the refresh. Before, a client school's page that loaded records first kept the module list from sign-in until the next sign-in; the server always refused the module.
- ✅ **Fee reminders in the bell:** an in-app reminder creates a `fee` notification for each linked parent, shown while the Fees module is on. Email, SMS and WhatsApp reminders are recorded and wait for Phase 5. A student's erasure blanks the reminder text.
- ✅ **Strict refresh tokens:** single use is unchanged and now also tested under a race (three concurrent refreshes: one succeeds, the token stays used). No server-side grace period.
- ✅ **Verified** on `school_lms_integration_db`:
  - Migrations: applied, no drift against `schema.prisma`.
  - API: 99/99. New: product rules (the School LMS reproduces the previous defaults exactly), existing schools unchanged, onboarding per product, module refusal, sign-in roles (offered, sessions ended, invites refused), product change and `applyDefaults`, platform-only permissions and school isolation, the fee bell (parent only, other channels not shown, follows the Fees switch, blanked on erasure), and the refresh race.
  - Web: 90/90; lint and typecheck clean.
  - Edge, every suite against this branch: Phase 1–2 12/12, 3a 16/16 (the outdated check now uses a page still off the server, and Fees opens), one person and several roles 12/12, 3b 13/13, 3c 7/7, 3d 8/8, 3d+ 9/9, 3e/3f 8/8, fees 19/19, integration checks 5/5, product types 6/6 (preschool onboarding defaults, preschool menus and dashboard, direct URL refused, a module switched off later disappears, product change keeps the setup, fee reminder in the parent's bell).
- ✅ **Preschool frontend:** integrated in Phase 4B.1 below.
- ⏳ **Preschool modules on the server** (daily diary, pickup and gate, health, emergency, transport): next, on this architecture (Phase 4B.2).

## Phase 4B.1: Preschool frontend integration ✅ (4 Dec 2026, branch `preschool-integration` from `product-types` 7b41723; not merged into `main`, not pushed)

The Oak and Ivy preschool frontend (origin/main 34d4b0b and 3b429e4) is merged onto the product-type architecture. It is one product (Preschool LMS) of the same platform, and no school is a preschool by name.

**Scope.** Only the Oak and Ivy commits were merged. origin/main has moved on since: the admin-view redesign (PR #1, 4092883 to 159fef4) and the Greenwood Hills UI update (d7a8875) restyle the School LMS. They are not in this branch and need their own merge and review.

- ✅ **No hard-coded preschool:** `isPreschool(slug)`, the hidden-roles and hidden-pages lists and the `westfield` checks are gone.
  - Each workspace has a _product view_ (`features/preschool/config.ts`): its product, modules, sign-in roles and dashboard. For a school on the server, the view comes from its session, as set by the Super Admin. For a browser demo school, it comes from its product's defaults.
  - Menus (`features/demo/section-modules.ts`), the page guard, dashboards, quick actions, search, the preschool page names (Children, Learning Areas, Classes & Groups, My Classes) and the profile picker all follow that view.
  - The calendar leaves out assignment deadlines and exam dates when the school has Assignments or Exams and results switched off (`actor.modulesOff`). This replaces the calendar model's import of web config, and also fixes the same gap for any School LMS with those modules switched off.
- ✅ **One product catalogue:** `services/product-model.ts` (web) is copied to the API (`modules/platform/lms/product-model.ts`) by `sync-lms-models.js`, and the parity test guards the copy. `demoSchoolProducts` gives each demo school its product, used by both the browser demo and the seed.
- ✅ **Care modules:** `daily-diary`, `pickup`, `health`, `transport` and `emergency` are registered in `moduleCatalog` as independent custom modules.
  - The Preschool LMS switches them on by default. Any school can have one, e.g. a School LMS with bus tracking only.
  - They are marked `pending`, and the Super Admin sees "(demo only: server backend pending)".
  - In the Preschool LMS, the care pages sit below the dashboard. Elsewhere they come last.
- ✅ **Demo schools aligned** between the frontend and the backend. The internal slugs are unchanged.

  | Slug         | Demo school             | Code  | Product       | Sign-in prefix |
  | ------------ | ----------------------- | ----- | ------------- | -------------- |
  | `westfield`  | Preschool Demo          | PRE26 | Preschool LMS | `preschool.`   |
  | `harborview` | Greenwood Public School | GPS26 | School LMS    | `greenwood.`   |
  | `cedar`      | Cedar Grove College     | CGC26 | School LMS    | unchanged      |

  Renamed on 10 Dec 2026: `westfield` is now **Oak & Ivy Demo** (Oak & Ivy look, code and sign-ins unchanged); `harborview` is now **Senior School Demo** (code SSD26, sign-in prefix `senior.`). The seed moves old `greenwood.*` accounts to `senior.*`.
  - The seed also stores each demo school's product, and resets that school's module and experience choices to the product's defaults.
  - Older `westfield.*` and `harborview.*` demo accounts are renamed to the new prefixes, not duplicated. Only accounts that belong to that demo school are renamed, and never onto an address already in use.
  - Client schools are not touched. Verified on `school_lms_integration_db`: 3 demo schools updated, 10 accounts renamed, the client schools unchanged.

- ✅ **Shared models merged without losing functionality:**
  - Fees: the Phase 4 model and its separate seed are kept, with Oak and Ivy's invoice codes (PD, GP).
  - Academic store: the server records view and the demo reset are both kept, with the full preschool rosters.
  - Communication: the preschool events follow the demo school's product, not its slug.
  - Sign-in, the role shell, the section page and navigation: the API session, support banner, sync notice, module and permission checks, and client "being connected" notices are kept, and the preschool pages are added.
- ✅ **Safeguards added during the merge:**
  - The one-time browser reset of old demo data no longer clears the sign-in keys (`school-lms-auth`, `school-lms-client-school`), so a client school's session survives it.
  - The platform sign-in page and a client school's branding before it loads now start from neutral branding. Before, they started from the first demo school's, which is now the preschool's green and its PRE26 code.
- ✅ **Enforcement, both ends:**
  - The server enforces modules (`@RequireModule`), sign-in roles and school isolation, as before.
  - The web app hides and refuses switched-off pages.
  - Demo sign-in pages don't offer a role that the demo school's product doesn't sign in. Children are refused at PRE26, at the server as well.

### Preschool features that still need a backend (browser-only, not production-ready)

_Superseded by Phase 4B.2–4B.7 below: all five care modules and the preschool dashboard are now on the server for client schools. The table records the state at 4B.1._

These run only for the browser demo schools, from `services/preschool-model.ts` and `preschool-store.ts` (localStorage). A client school never sees their demo records:

| Feature                                                                       | Module                | Client school today                                          |
| ----------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------ |
| Daily diary (meals, nap, mood, toilet, teacher's note)                        | `daily-diary`         | "being connected"                                            |
| Check-in, pickup passes, OTP and QR verification, gate log                    | `pickup`              | "being connected"                                            |
| Allergies, medicines, vaccinations, incidents                                 | `health`              | "being connected"                                            |
| Routes, drivers, live bus map and alerts (`transport-sim.ts` is a simulation) | `transport`           | "being connected"                                            |
| Emergency contacts, urgent broadcasts and their banner                        | `emergency`           | "being connected"; no banner                                 |
| Preschool dashboards (parent, teacher, School Admin)                          | dashboard `preschool` | standard dashboard (`dashboards.preschool.available: false`) |
| Preschool theme (forest green, serif headings)                                | presentation          | not applied; the school's own brand                          |

Everything else a preschool uses is already on the server and reused unchanged: sign-in and profiles, people and classes, attendance and leave, fees and Razorpay, the calendar and PTM, messages and notifications, privacy and audit.

### Verified

- API: 101/101, including:
  - care modules per product and sold independently
  - only the care modules flagged `pending`
  - demo schools seeded with their products
  - preschool demo sign-in: children refused, parent gets the care modules
  - K-12 demo unchanged

  Lint and typecheck are clean, and the migrations are up to date (no new migration).

- Web: 108/108. The menu tests now build each demo school's menu from its product's modules, and new tests check that a server session decides the preschool view (Custom LMS with the preschool dashboard, care modules switched individually).
- Edge, Phase 4B suite 8/8, no console errors:
  - Preschool Demo: sign-in by code, no student sign-in
  - parent, teacher and School Admin menus, preschool dashboard, theme and page names
  - K-12 pages refused
  - Greenwood: full K-12, no care pages, student sign-in
  - client Preschool LMS: server modules, care pages "being connected", standard dashboard, own branding, no demo records
  - client Custom LMS: K-12 defaults; transport switched on appears as "being connected"
  - Super Admin: the pending flags
- Edge regression, every Phase 1–4 suite: Phase 1–2 12/12, 3a 16/16, one person and several roles 12/12, 3b 13/13, 3c 7/7, 3d 8/8, 3d+ 9/9, 3e/3f 8/8, fees 19/19, integration checks 5/5, product types 6/6. The older suites' demo-school checks now use Greenwood (K-12 pages) and the renamed Preschool Demo (branding, support session).

## Phase 4B.2–4B.7: Preschool care modules on the server ✅ (4 Dec 2026, merged on `preschool-integration`; not merged into `main`, not pushed)

The five care modules were built in parallel worktrees (`preschool-diary`, `preschool-health`, `preschool-operations`) under one contract, then merged in contract order (Diary, Health, Operations) and integrated as 4B.7. Client schools read and write them on the server; demo schools keep their records in the browser as before. Module detail, the user's business decisions and their limitations are in `docs/phase-4b/`:

| Phase | Module                               | Server module       | Details                                             |
| ----- | ------------------------------------ | ------------------- | --------------------------------------------------- |
| 4B.2  | Daily diary                          | `modules/diary`     | [daily-diary.md](phase-4b/daily-diary.md)           |
| 4B.3  | Health and medical records           | `modules/health`    | [health-emergency.md](phase-4b/health-emergency.md) |
| 4B.4  | Check-in, pickup passes and gate log | `modules/pickup`    | [pickup.md](phase-4b/pickup.md)                     |
| 4B.5  | Emergency contacts and alerts        | `modules/emergency` | [health-emergency.md](phase-4b/health-emergency.md) |
| 4B.6  | Transport (GPS-ready, no live GPS)   | `modules/transport` | [transport.md](phase-4b/transport.md)               |

**Migrations** (26 in all: the 19 of Phase 4B.1 plus 7, all additive):

- `20261212090000_preschool_daily_diary` (also redefines `acadmaxis_audit_row()` to mask diary content and replies; any later redefinition must keep those lines)
- `20261212100000_preschool_diary_permissions` (grants the diary codes to existing schools' built-in roles)
- `20261212110000_preschool_care_notification_kinds` (the only change to `InAppNotification_check`: all eleven kinds and both protections)
- `20261213090000_preschool_health` (incident and correction guards; `acadmaxis_audit_care_row()` masks medical text)
- `20261213100000_preschool_emergency`
- `20261214090000_preschool_pickup` (pass secrets and photos stay out of the audit trail; the gate log can't be edited or deleted)
- `20261214100000_preschool_transport`

**4B.7 integration work**

- ✅ **Merges:** shared files kept every side. The notification bell now maps each kind to its module in one table (`notificationModules`), so health and emergency notifications follow their own module switch instead of the calendar's. One privacy export, `services/care/privacy-care-export.ts`, adds health, emergency, pickup and transport after the diary section. The test-only `dev-care-notification-kinds.js` was deleted.
- ✅ **Section coordinators:** `AccessPolicyService` gives a teacher the sections they teach _or coordinate_ (class teacher), as the browser rules always did. This applies to every module that uses the access policy.
- ✅ **Guardian erasure:** when a completed deletion request leaves a guardian with no linked child in the school, their own care records are erased: diary receipts and replies, urgent-alert acknowledgements and alert notifications, their transport alert choice, and their name and note on incident acknowledgements (`academics/guardian-care-erasure.ts`). Records and notifications about the child follow each module's child erasure. The guardian's account itself stays; the platform has no guardian-account deletion flow.
- ✅ **Diary and Health:** a client school's diary roster shows each child's allergies from the Health module, while Health is on and the profile may read it.
- ✅ **Server-backed preschool dashboard:** `dashboards.preschool.available` is now true. The parent, teacher and School Admin preschool dashboards read the server's care records for a client school (`features/preschool/care-school.ts`); a switched-off module contributes nothing. Client vehicles show their tracking status ("Live tracking not configured") instead of the demo's simulated map. A client school keeps its own branding; the Oak and Ivy theme stays with the demo preschool.

### Still not production-ready

- Email, SMS and WhatsApp delivery of care notifications, and diary photos (Phase 5). Care notifications are in-app only.
- Live GPS: tracker mapping and a provider adapter interface exist, but no vendor is connected, so there are no live positions, approach alerts or arrival times.
- No camera QR scanner at the gate (the code is typed in); no medicine administration log; scheduled retention runs are not automated (dry-run services exist).
- The transport attendant role's permission is reserved but unused.

### Verified (`lms_care_integration_db`, a disposable verification database; no other database touched)

- Migrations, fresh: 26 applied to an empty database; `migrate status` up to date; `migrate diff` against the schema shows no drift.
- Migrations, upgrade: the 19 Phase 4B.1 migrations applied and seeded, the care permissions removed to match a pre-4B.2 database, then the 7 new migrations applied. No drift, and existing schools' built-in roles received the same care permissions as a fresh install. The notification check allows all eleven kinds, and the diary masking is in the shared audit function.
- API: 120/120 (including the new coordinator-scope and guardian-erasure checks). Web: 116/116. Lint, typecheck and the model sync check are clean.
- Edge browser regression, every suite run one at a time against the integration servers:
  - Phase 1–2 12/12, 3a 16/16, profiles 12/12, 3b 13/13, 3c 7/7, 3d 8/8, 3d+ 9/9, 3e/3f 8/8, fees 19/19, integration checks 5/5, product types 6/6 (the fee-bell check now runs after the fees suite, as `run-all.sh` orders it).
  - Phase 4B: preschool 8/8 (client Preschool LMS gets the server-backed preschool dashboard, all five care pages open with no demo records, a Custom LMS's transport opens from the server, nothing flagged pending), diary 4/4, health 3/3, pickup 2/2, transport 2/2.
  - The integration checks first failed 3/5 on the two-tab session refresh while the freshly restarted dev server was still compiling; run on their own they passed 5/5.

## Phase 4C: Alumni and community ✅ (5 Dec 2026, on `preschool-integration` after 76f1328; not merged into `main`, not pushed)

Former students and staff keep a server-backed alumni profile on the same account. Module `alumni`: on by default for the School LMS, off for the Preschool and Custom LMS, and switchable per institution. Demo schools show a fixed read-only sample.

**Business decisions (approved 5 Dec 2026)**

| # | Decision |
| --- | --- |
| 1 | Alumni come only from explicit **Graduate class** and **Record exit** actions (Withdrawn, Resigned, Retired, Exited), never from ordinary Withdrawn or Inactive status changes. |
| 2 | 18 is the adulthood threshold. An unknown age means guardian-managed until the school verifies adulthood; a minor can never be activated. |
| 3 | Product defaults: School on, Preschool off, Custom off. Preschool alumni stay guardian-managed while minors. |
| 4 | Adults may opt in to a fellow-alumni list; the default visibility is school-only. Private contact details are never shown to other alumni. |
| 5 | The school creates events, announcements and requests for help; alumni respond and set their contribution preferences. |
| 6 | Rejoining reopens the same profile; dual roles never duplicate profiles or combine permissions. |
| 7 | Parent–child links, history and outstanding-fee access are kept; an adult alumnus's own profile is not visible to the guardian. |
| 8 | Photos reuse the existing validated private photo storage. |

**What was built**

- ✅ **Lifecycle** (`/school/lifecycle`, People > Exits & Graduation, gated by `people.manage` and not by the alumni module):
  - Graduation is limited to classes marked final-year and an open academic year. It is confirmed per student, runs in one transaction under a school lock, and is idempotent.
  - Exits close only the exited capacity's profiles and end their sessions at once; other roles stay. Your own exit, future dates and closing the last active School Admin are refused.
  - Rejoin reverses an exit without duplicating anything. The enrolment status `Graduated` is set only by graduation; its consumers (rosters, attendance, fees, dashboards) treat it as not enrolled, and former students stay listed for fees and parent links.
- ✅ **Data:** `MemberExit` (with a partial unique index on open exits), `AlumniProfile`, `AlumniPhoto`, `AlumniPost` (+ responses), `AlumniOpportunity` (+ responses). The built-in `Alumni` role holds `alumni.self`; the School Admin holds `alumni.read`, `alumni.manage` and `alumni.export`. Two additive migrations; the bell gains the `alumni` kind.
- ✅ **Access:** an Alumni profile opens only with an open exit, a verified adult and no suspension, deactivation or erasure. Student-number sign-in also offers the Alumni profile. The permissions guard keeps Alumni sessions to the alumni, communication, branding and profile routes, and sessions end when the module is switched off.
- ✅ **School office:** a directory with search, filters and pagination; statistics (industry, employer, country, employment, batch, contributions); profile detail with self-reported labels and last-updated dates. Also: verify adulthood, invitations (email link, or an activation code for the student number), suspend and restore, in-app update reminders, an audited CSV export (contact details only where allowed and verified; injection-safe cells), events, announcements and reunions, and requests for help with responses.
- ✅ **CSV import of historical alumni:** a preview, row checks, duplicate detection in the file and the school, all-or-nothing explicit confirmation, tenant isolation, and no automatic access (an account from elsewhere needs its owner's acceptance).
- ✅ **Alumni portal:** dashboard, profile (education, career, achievements, links, contribution offers, photo, completeness), events with RSVP, opportunities, the opt-in fellow-alumni list (no contact details), privacy and long-term sign-in. Personal email and phone are confirmed by one-time code, and a confirmed personal email can become the sign-in (existing account recovery then applies). Alumni can also give or withdraw consent, download their data, switch off their access and erase their profile; the exit record stays.
- ✅ **Guardians** manage limited fields of a minor's profile (consent, photo, erase); once adulthood is verified the profile is the alumnus's alone.

### Still not production-ready

- No email, SMS or WhatsApp delivery for alumni (Phase 5); everything is in-app. Contact-verification codes print to the dev API log.
- Alumni events have their own list and do not appear in the school calendar.
- No alumni payments or donations, no external storage, and no public directory, by design at this stage.

### Verified (`lms_care_integration_db`; backup before migrating; no drift after)

- API 129/129, including 9 alumni tests: rules, graduation, staff exit, guardian-managed minors, the portal, events and opportunities in the bell, CSV import with tenant isolation, withdrawal, rejoin and module switches, and erasure. Web 116/116; typecheck, lint, the model sync and the production build are clean.
- Edge browser regression, each suite checked individually against its expected count: Phase 1–2 12/12, 3a 16/16, profiles 12/12, 3b 13/13, 3c 7/7, 3d 8/8, 3d+ 9/9, 3e 8/8, fees 19/19, integration 5/5, products 6/6, preschool 8/8, diary 4/4, health 3/3, pickup 2/2, transport 2/2, and the new alumni suite 4/4. A first run was invalid: its helper scripts fell back to `.env.local` (`school_lms_integration_db`) and the API logged elsewhere. A read-only check found nothing created or updated in that database. The browser runner now has a preflight (database target, API database and log) and per-suite verdicts; the UAT API is started by `LMS_Worktrees/.tools/start-uat-api.sh`.
- Manual UAT data: `LMS_Worktrees/.tools/uat-alumni-seed.mjs` (additive; refuses to run twice) adds an adult former student, a retired teacher, a dual-role parent and former teacher, and a guardian-managed minor at Maplewood. Checklist section 10 covers the rest.

## Phase 5: Infrastructure ⏳

- ⏳ Notification pipeline:
  - templates
  - in-app feed
  - email (kept)
  - WhatsApp Cloud API router
  - push
- ⏳ SMS provider: none chosen. Parent OTP needs one in production.
- ⏳ S3 storage and uploads (logos, documents)
- ⏳ BullMQ queue with an in-memory fallback; scheduled jobs (reminders, dues)
- ⏳ AI usage controls: consent and a monthly cap per school

## Phase 6: Production ⏳

- ⏳ Dockerfile with migrations at start-up, docker-compose for production, nginx
- ⏳ CI: lint, type-check, build, API tests against PostgreSQL
- ⏳ Encrypted backups and a tested restore
- ⏳ Monitoring: Sentry, health and readiness checks, uptime alerts
- ⏳ PostgreSQL row-level security as defence in depth (see Phase 2)
- ⏳ Rate limits for schools behind one network address: review the per-IP limits (public school lookup 30 a minute, overall 1,200 a minute) with real traffic
