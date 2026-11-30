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

| Date        | Topic                        | Decision                                                                                                                                                               |
| ----------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 28 Nov 2026 | Plan gating                  | Store plans; don't enforce. ⇒ Superseded by the custom client model above.                                                                                             |
| 28 Nov 2026 | First School Admin           | Invite email with a 72-hour setup code; the admin chooses their own password.                                                                                          |
| 28 Nov 2026 | Super Admin "Open workspace" | Audited support session as School Admin, at most 60 minutes, reason required.                                                                                          |
| 28 Nov 2026 | Centralised login            | School-code sign-in **and** email sign-in with a school chooser and in-app switching.                                                                                  |
| 28 Nov 2026 | Super Admin provisioning     | Only the **Platform Owner** may add or remove Super Admins, after re-entering their password; every change is audited.                                                 |
| 30 Nov 2026 | Mandatory modules            | Academics, People, Privacy and Audit are always on; every other module is configurable per school, with dependency validation.                                         |
| 30 Nov 2026 | Role administration          | Built-in roles keep their defaults; School Admins create school-specific custom roles under delegation and anti-escalation rules; platform roles stay separate.        |
| 30 Nov 2026 | One person, several roles    | One account per person; each role in a school is a separate profile with its own status; sessions and tokens are bound to one profile; permissions are never combined. |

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
- ⛔ **Module dependency validation** (requested 30 Nov 2026): the LMS modules depend on each other only loosely, so the dependency map needs confirming before it's enforced. Proposed: Leave management needs Attendance (absence alerts); Performance insights needs Attendance and Exams and results; AI homework tools needs Assignments and homework. Also decide: refuse a change that breaks a dependency, or switch the dependent modules off with it.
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

- ⛔ **Passwords for new people:** new teachers, students and guardians have no password yet. They can use "Forgot password?" with the school code, but students have no email. Decide whether to send setup invites automatically when people are added, and how students get their first password.
- ⏳ **Custom roles:** pages are hidden only by module, not by permission. A page the role can't use loads but can't save, and the server refuses the change. Filtering pages by permission is planned with 3b.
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

Decisions made while building this (say if any should change):

- A Parent phone-code sign-in can open only Parent profiles. Staff profiles need a password, so a phone code can't reach a staff workspace.
- Each custom role is its own profile: a teacher given "Exam coordinator" sees two profiles rather than one combined set.
- With the API on, a signed-in person who opens another role's workspace address is taken to their own workspace instead of the browser demo.

Open items:

- ⛔ **Guardians have no status in the LMS:** a parent whose children are all unlinked keeps an empty Parent profile. Should that profile close when no children are linked?

### 3b: People tools, consent and privacy ⏳

- Bulk import
- Consent requests, responses and withdrawal; data export and deletion (`privacy-model.ts`)
- Parent child switcher from `/me/children`
- Settings page for client schools
- Pages filtered by permission for custom roles

### 3c: Attendance, leave ⏳

### 3d: Assignments, online tests, exams and results ⏳

### 3e: Messaging, calendar ⏳

### 3f: Courses, doubt board, progress ⏳

## Phase 4: Financial backend ⏳

- ⏳ Fee structures, invoices, discounts, receipts and payments, following `fee-model.ts`
- ⏳ Razorpay with each school's own keys, encrypted at rest; verified webhooks (StudioDeck pattern)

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
