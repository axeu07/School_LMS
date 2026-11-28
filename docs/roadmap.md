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

| Date        | Topic                        | Decision                                                                                                               |
| ----------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 28 Nov 2026 | Plan gating                  | Store plans; don't enforce. ⇒ Superseded by the custom client model above.                                             |
| 28 Nov 2026 | First School Admin           | Invite email with a 72-hour setup code; the admin chooses their own password.                                          |
| 28 Nov 2026 | Super Admin "Open workspace" | Audited support session as School Admin, at most 60 minutes, reason required.                                          |
| 28 Nov 2026 | Centralised login            | School-code sign-in **and** email sign-in with a school chooser and in-app switching.                                  |
| 28 Nov 2026 | Super Admin provisioning     | Only the **Platform Owner** may add or remove Super Admins, after re-entering their password; every change is audited. |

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
- ⏳ **Foundation modules** (academics, people, privacy, audit) can't be switched off, because other modules and every role workspace depend on them. Say if a school should ever run without one.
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
- ⛔ **Role administration** (custom roles, editing permissions with the delegation and anti-escalation rules in `architecture.md`): the LMS has no screen for it today. It needs product approval before it's built.
- ⏳ **Parent child switcher:** it still lists children from the browser demo records. It moves to `GET /me/children` with People in Phase 3.
- ⏳ **Error tracking:** Sentry moves to Phase 6, monitoring.

## Phase 3: Academic backend ⏳

Each module follows its current web workflow (`apps/web/src/services/*-model.ts`), uses `forRequest()`, `AccessPolicyService` and `@RequireModule`, and connects its screens as it lands.

- ⏳ Academic years, classes and sections, subjects, allocations, timetable
- ⏳ People: students, teachers, parents and guardians; then the parent child switcher
- ⏳ Consent and privacy: consent requests and responses, withdrawal, data export and deletion requests
- ⏳ Bulk import
- ⏳ Attendance, then leave
- ⏳ Assignments and homework, then online tests and quizzes, then exams and results
- ⏳ Announcements, messaging, calendar
- ⏳ Courses and lessons, doubt board, progress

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
