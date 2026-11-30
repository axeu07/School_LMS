# Backend roadmap

ACADMAXIS is moving from a browser demo to a real multi-school backend:

- **StudioDeck** is the reference for architecture, infrastructure and security.
- **The existing LMS** is the reference for every feature, workflow, role and rule.

Nothing in the LMS changes behaviour without the product owner's approval.

Status: ✅ done · 🔄 in progress · ⏳ pending · ⛔ blocked (needs a decision) · 💤 deferred (future commercial decision)

## Business model (confirmed 28 Nov 2026)

ACADMAXIS follows StudioDeck's custom client model:

- There's no fixed pricing, no subscription packages and no plan-based feature allocation.
- The team meets each school, scopes its needs, quotes and delivers a tailored LMS.

| Requirement                                                                   | How the platform meets it                                                                                                                            |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Super Admin onboards schools by hand                                          | `POST /platform/schools` and the Super Admin **Schools** page                                                                                        |
| Each school's modules, branding, UI and configuration fit its needs           | Per-school **module switches**, branding and a configuration object (`School.settings`)                                                              |
| Super Admin enables or disables modules per school, with no plan restrictions | Module switches are **always enforced**: in the API (`@RequireModule`) and in the UI (hidden from navigation and search, blocked if opened directly) |
| Custom functionality for one school without affecting others                  | Catalogue entries marked `custom` are off for every school until switched on for one; per-school `settings`                                          |
| Every school reaches its portal through the common ACADMAXIS landing page     | `/login`, then find your school by code, or sign in with email and pick a school                                                                     |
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

| Date        | Topic                        | Decision                                                                                                                                                                                                                                                                                                                                            |
| ----------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 28 Nov 2026 | Plan gating                  | Store plans; don't enforce. ⇒ Superseded by the custom client model above.                                                                                                                                                                                                                                                                          |
| 28 Nov 2026 | First School Admin           | Invite email with a 72-hour setup code; the admin chooses their own password.                                                                                                                                                                                                                                                                       |
| 28 Nov 2026 | Super Admin "Open workspace" | Audited support session as School Admin, at most 60 minutes, reason required.                                                                                                                                                                                                                                                                       |
| 28 Nov 2026 | Centralised login            | School-code sign-in **and** email sign-in with a school chooser and in-app switching.                                                                                                                                                                                                                                                               |
| 28 Nov 2026 | Super Admin provisioning     | Only the **Platform Owner** may add or remove Super Admins, after re-entering their password; every change is audited.                                                                                                                                                                                                                              |
| 30 Nov 2026 | Mandatory modules            | Academics, People, Privacy and Audit are always on; every other module is configurable per school, with dependency validation.                                                                                                                                                                                                                      |
| 30 Nov 2026 | Role administration          | Built-in roles keep their defaults; School Admins create school-specific custom roles under delegation and anti-escalation rules; platform roles stay separate.                                                                                                                                                                                     |
| 30 Nov 2026 | One person, several roles    | One account per person; each role in a school is a separate profile with its own status; sessions and tokens are bound to one profile; permissions are never combined.                                                                                                                                                                              |
| 1 Dec 2026  | Multi-role choices approved  | A phone-code sign-in opens only Parent profiles; each custom role is its own profile; with the API on, another role's workspace address opens your own.                                                                                                                                                                                             |
| 1 Dec 2026  | Module dependencies          | Validated against the LMS workflows and enforced in the API and the UI: a change that breaks one is refused with the reason; dependent modules are never switched off silently.                                                                                                                                                                     |
| 1 Dec 2026  | Account activation           | Teachers and custom staff: email invite with password setup. Parents: verified mobile code. Students: student number plus a school-issued activation code, then a password they choose. Existing accounts are linked with no password reset. Bulk imports wait as pending activation with individual and bulk invites. No shared default passwords. |
| 1 Dec 2026  | Unlinked parents             | The last unlinked child closes only the Parent profile and ends its sessions; records are kept; a new link reopens it.                                                                                                                                                                                                                              |
| 30 Nov 2026 | Fee installments             | A fee may have an installment plan: 2 to 12 dated parts adding up to the amount, each billed as its own invoice.                                                                                                                                                                                                                                    |
| 30 Nov 2026 | Discounts and concessions    | Per-invoice concession: a fixed rupee amount with a reason, at most the unpaid part of the invoice. No concession rules or percentages.                                                                                                                                                                                                             |
| 30 Nov 2026 | Financial record retention   | Invoices, payments and receipts are kept, anonymised with the student, on erasure. No automatic purge.                                                                                                                                                                                                                                              |
| 30 Nov 2026 | Online overpayment           | A captured Razorpay payment is always recorded, once; any excess over the balance is flagged "Refund due" and refunded by hand. No automatic refunds.                                                                                                                                                                                               |
| 30 Nov 2026 | Waived invoices              | An invoice fully covered by a concession, with no payment, shows "Waived". Invoices settled by payments and a concession together show "Paid"; receipts and reports show collected and waived amounts separately.                                                                                                                                   |
| 30 Nov 2026 | Online payment secrets       | Both the Razorpay key secret and the webhook secret are required before online payments can be switched on.                                                                                                                                                                                                                                         |
| 30 Nov 2026 | Fee reminder delivery        | Deferred to the Phase 5 central notification pipeline. Phase 4 records reminders only, as the LMS does.                                                                                                                                                                                                                                             |
| 30 Nov 2026 | Refund records               | Recording a refund needs `fees.manage`, the full refund due and a transaction reference. It is audited and can't be changed afterwards.                                                                                                                                                                                                             |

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
- ⏳ **Dashboard widgets:** they still summarise every module, including switched-off ones. Pages and navigation already respect the switches. Fix this as each module moves in Phase 3.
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

## Phase 3: Academic backend 🔄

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
- **Student deletion:** each erasure is audited (`privacy.student_erased`) and marked on the membership (`erasedAt`). Anonymised enrolments, consent history and requests are kept. A shared account (the person also uses ACADMAXIS elsewhere or in another role) keeps its identity and sign-in; only that school’s student record is anonymised and its student profile closed.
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

### 3d: Assignments, online tests, exams and results ⏳

### 3e: Messaging, calendar ⏳

### 3f: Courses, doubt board, progress ⏳

## Phase 4: Financial backend ✅ (30 Nov 2026, branch `phase-4-finance`, not merged)

Additive migrations `20261210090000_fees_payments` and `20261210100000_fee_refund_reconciliation`. New tables: `FeeSettings`, `FeeItem`, `FeeInvoice`, `FeePayment`, `FeeReminder`, `PaymentOrder`, `PaymentWebhookEvent`. All are school-scoped with composite foreign keys and database checks.

Student school fees are the school's own money, settled to the school's own Razorpay account. They are separate from ACADMAXIS software pricing; no plans or subscriptions were added.

- ✅ **Same rules as the LMS:** `fee-model.ts` runs unchanged on the server. `scripts/sync-fee-model.js` copies it, and a test fails if the copy drifts. The demo seed moved to `fee-seed.ts`.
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

Merge notes (shared files, kept to small additions):

- `schema.prisma`: back-relations on `School`, `SchoolMembership` and `AcademicYear`; new models appended at the end.
- `tenant-scope.ts`, `app.module.ts`, `app.setup.ts` (a raw body parser for the webhook path, placed before the JSON parser).
- `school-modules.ts` (`"fees"` in `serverReadySections`), `privacy-model.ts` (three export fields).
- `remove-verification-data.js`, `.env.example` (the global `RAZORPAY_*` variables are replaced by `PAYMENT_CREDENTIALS_KEY` and `API_PUBLIC_URL`).
- The migration timestamps `20261210…` sort after the academic branch's `20261203…`.
- `sync-fee-model.js` reuses `sync-lms-models.js`'s `body()`, so a rename there would break it.

Integration checklist (when merging `phase-4-finance`):

1. Merge after the academic branch, or rebase onto it. Resolve `schema.prisma`: keep both sides' back-relations and models.
2. Resolve the one-line additions: `tenant-scope.ts`, `app.module.ts`, `school-modules.ts`, `privacy-model.ts`, `remove-verification-data.js` and `.env.example`.
3. Make sure the Phase 4 migration timestamps still sort after every academic migration. Rename the two folders only if they don't, and only before any shared database has applied them.
4. Run `prisma validate`, then `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma` on a fresh database (expect empty), then `node apps/api/scripts/sync-fee-model.js` (no change expected).
5. Run the API tests, the web tests, lint and typecheck.
6. Set `PAYMENT_CREDENTIALS_KEY` (at least 32 random characters, never rotated once secrets are saved) in each environment. Set `API_PUBLIC_URL` in deployed environments.
7. Do the Razorpay sandbox check above with real test keys before any school goes live.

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
