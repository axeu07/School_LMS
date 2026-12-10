# Architecture

- `apps/web` contains the Next.js App Router, a reusable responsive layout, shadcn/ui configuration, and Tailwind CSS theme tokens. The default institution name lives in `src/lib/institution.ts`. Future institution branding can supply the name, logo, theme tokens, and configuration through that boundary.
- `apps/api` contains the NestJS application, environment configuration, the `/api/health` REST route, and the Prisma configuration and PostgreSQL schema. The database module creates one pooled Prisma client on first use and disconnects on shutdown. `/api/health` checks HTTP availability and `/api/health/database` checks database connectivity.
- `packages/shared` reserves a workspace for types, constants, and validation schemas shared by the web and API apps## Tenancy and deployment

One PostgreSQL database can host multiple schools. Each school has a unique slug, display name, optional logo and theme, and school settings. The same schema supports a dedicated app and database for a single school. School, user, membership, and role records have an active flag for deactivation. Disabling a school, identity, or membership must take effect in authorization checks.

`User` is a global identity. `SchoolMembership` connects a user to a school, with one membership per user per school. Academic records reference memberships, so the same identity can have different roles and academic relationships in different schools. Normalize email and slug before storage and lookup in Phase 4.

## Roles and permissions

- `User.platformRole` is a separate, nullable platform role with a single initial value, `SUPER_ADMIN`. Platform-only management uses separate guards (`@PlatformOnly`) and audited operations. A platform role does not implicitly authorize a school API request; see "Support sessions" below. Provisioning new Super Admins still has no protected flow; only the seed creates one.
- `Role` belongs to one school, with a unique code within that school. PostgreSQL reserves the `SUPER_ADMIN` code for the platform. Provision `SCHOOL_ADMIN`, `TEACHER`, `STUDENT`, and `PARENT` as school-specific role records in the future school provisioning flow. Additional school roles use the same model.
- `Permission` is a platform-managed catalog of action codes. `RolePermission` grants actions to a role, and `MembershipRole` assigns roles to a school membership. Explicit join records support multiple roles and permissions, with uniqueness preventing duplicate assignments.
- Phase 4 must reserve the built-in school codes and protect built-in role definitions. Require a grant-specific permission for role administration. Check every role grant and role-permission edit against a server-defined delegation policy and the actor's effective grantable permissions. Deny self-escalation and protected grants by default. Validate and write within a transaction with appropriate locking or serializable retries so concurrent changes cannot bypass checks. Audit role and platform privilege changes.

## Academic relationships

- A school owns academic years, class levels, and subjects. A section ties a class level to one academic year. Class levels and subjects can be reused across years.
- An enrollment connects a student membership to one section per school and academic year. Its composite foreign key also checks the section's year. Moving a student between years creates a new enrollment. A transfer within a year updates the current enrollment. In-year transfer history would require a separate history model.
- A teacher assignment connects a teacher membership, subject, and section. A section determines its academic year. Multiple teachers can share a subject and section.
- A parent-student relationship links two distinct memberships in one school. Memberships can participate in multiple links in either supported capacity. Application authorization must validate participant roles, guardian linking authority, and the active state of relevant records.
- Composite foreign keys include `schoolId` for tenant-owned references. They reject cross-school references in academics and school role assignments. PostgreSQL also checks the order of academic year dates and prevents self-links in parent-student relationships. Essential references restrict deletion. Pure RBAC join records cascade when their owning role or membership is deleted.

## Phase 4 authorization

1. Authenticate the user and resolve a school selector such as a slug from the route or validated hostname. Treat the selector as untrusted. Resolve an active school and a matching active membership for the authenticated active user.
2. Build a server-side tenant context from the resolved membership containing the school ID, membership ID, and effective permissions from active school roles. Reject missing or inactive membership, and deny actions without a matching permission. Never accept tenant ownership from a request body.
3. Require that context in school-scoped services and repositories. Scope reads and writes by its school ID, including nested references, bulk updates, and deletes. Check resource-level access as well. For example, teachers can be limited to assigned sections and parents to linked children. Use compound selectors or conditional writes to prevent ID-only access.
4. Composite keys protect relationship integrity. API guards and scoped queries protect access to rows. Consider PostgreSQL Row-Level Security as defense in depth using a non-owner application role and transaction-local tenant context on the same connection. RLS requires a dedicated design for pooled connections, privileged operations, and background jobs.

Authentication, permission guards and role provisioning are in place (see below). RLS is not.

## Platform core (SaaS Phase 1)

StudioDeck's platform layer is the architectural reference: tenant context, automatic school scoping, guard decorators, feature entitlements and a Super Admin console. LMS workflows, roles and rules are unchanged.

- **Guards.** `AccessTokenGuard` signs in every route. `PermissionsGuard` reads the decorators in `modules/auth/decorators.ts`:
  - `@RequirePermissions` acts in the signed-in school.
  - `@SchoolSession` accepts any school session.
  - `@PlatformOnly` accepts Super Admin platform sessions.
  - `@AllowPlatform` opens a permission route to the platform as well (only the audit log uses it).
  - `@RequireModule` requires the module to be switched on for the school (always), and in its plan only when `ENTITLEMENTS_ENFORCED=true`.
  - `@PlatformOwnerOnly` is for the Platform Owner (adding or removing Super Admins).

  A platform role holds no school permissions.

- **Support sessions.** A Super Admin enters a school only through `POST /platform/support`. The request needs a reason. It works for up to 60 minutes with that school's School Admin permissions, and it is stored on the platform session (`AuthSession.support*`). The start, the end and each action are written to the school's audit log, and actions carry `supportSessionId`. A database CHECK keeps support fields on platform sessions only.
- **Onboarding.** `POST /platform/schools` creates the school, its four built-in roles with their default permissions, and the first School Admin membership in one transaction. The admin receives a 72-hour `ACCOUNT_SETUP` code to set a password. An existing account is simply added to the school.
- **Centralised sign-in.** One `User` can belong to many schools. School-code sign-in is unchanged. Email sign-in without a code opens the user's only school or platform console, or returns a 5-minute selection token and a list of choices (`POST /auth/select`). `POST /auth/switch` moves a signed-in user to another of their schools. It ends the old session and opens a new one.
- **Branding.** The rules in `modules/institutions/branding.rules.ts` copy the web editor's `saveBranding()`. Codes and subdomains are unique, and a subdomain may not equal another school's slug. `GET /schools/lookup/:key` serves public branding.
- **Module switches (custom client model).** `School.moduleSwitches` holds the Super Admin's per-school choices, stored as differences from the school's product defaults (see Product types). `modules/platform/modules.ts` turns them into each session's `modules`:
  - Foundation modules (academics, people, privacy, audit) are always on.
  - Any other module follows the product's default unless the school has a switch for it.

  The switches are enforced by `@RequireModule`, by the web app's navigation and page guard, and by the dashboards, which leave out anything that links to a switched-off module (`features/demo/school-modules.ts`, `dashboard/kit.tsx`). `School.settings` holds per-school configuration for custom functionality.

- **Product types:** see the next section.

- **Plans (future commercial use).** `School.plan` and `School.featureOverrides` with `features.ts` give a session its `features`. A plan narrows `modules` only when `ENTITLEMENTS_ENFORCED=true`; it never widens them.
- **Platform Owner.** `PlatformRole.PLATFORM_OWNER` is a Super Admin who alone may add or remove Super Admins (`/platform/admins`). Each change asks for the owner's password again (failures count towards lockout) and is audited. Removing a Super Admin ends their platform sessions.
- **School scoping.** `prisma.forSchool(schoolId)` (`common/tenant/tenant-scope.ts`) adds `schoolId` to every read, write, count and delete on school-owned models, including unique lookups. It also stamps creates, and it throws on an explicit other `schoolId`. School-scoped services must use it (`prisma.forRequest(auth)`). A test fails if a service outside sign-in, the platform console and the seed queries a school-owned table directly. Name a scoped client anything but `db`.
- **Suspension.** `School.isActive = false` blocks sign-in and public lookup, ends the school's open sessions, and blocks support sessions into it.

## Product types (one platform, several products)

LessonBox sells several products from one SaaS. They share one API, one database and one web app, and the same authentication, academic, attendance, finance, communication, privacy, audit and infrastructure services. A product type is a set of **defaults**, not a plan, a price or a hard restriction.

| Product (`School.productType`) | For                                                                     | Default modules                                                                                                                               | Sign-in roles                                          | Dashboard   |
| ------------------------------ | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ----------- |
| `school`: School LMS           | K-12 schools                                                            | Every standard module                                                                                                                         | School Admin, teacher, student, parent                 | `standard`  |
| `preschool`: Preschool LMS     | Kindergartens and day care                                              | Standard modules except assignments, exams and results, online tests, courses, doubt board, insights and AI tools; plus the five care modules | School Admin, teacher, parent (children don't sign in) | `preschool` |
| `custom`: Custom LMS           | Hybrid schools (for example Nursery to Class 12) and one-off agreements | Same as School LMS; the Super Admin tailors it                                                                                                | All four                                               | `standard`  |

- **Defaults, then per-school choices.** The catalogue is one file, `apps/web/src/services/product-model.ts`, which `scripts/sync-lms-models.js` copies to `modules/platform/lms/product-model.ts`; `modules/platform/products.ts` checks it against the API's module keys. The browser demo and the server therefore use the same defaults. `demoSchoolProducts` in the same file gives each demo school its product (the seed stores it). A school's own choices are stored on the school: `moduleSwitches` for modules, and `experience` for sign-in roles and the dashboard. Anything a school hasn't chosen follows its product. Existing schools are `school` with no choices stored, so they behave exactly as before.
- **The Super Admin customises each school independently:** product, modules, branding, sign-in roles and dashboard (`PATCH /platform/schools/:id`, `PUT /platform/schools/:id/branding`). Custom roles stay with each School Admin (Roles & Permissions).
- **Changing a school's product never changes what its users have.** The current modules and experience are kept as explicit choices. `applyDefaults: true` replaces them with the new product's defaults; the result is checked for module dependencies and audited like any other change.
- **Enforcement:**

  | Setting       | Server                                                                                                                                      | Web app                                                                                                                                                          |
  | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Modules       | `@RequireModule` and per-record checks refuse a switched-off module                                                                         | Navigation, page guard and dashboards leave it out                                                                                                               |
  | Sign-in roles | A profile whose role doesn't sign in at the school is never offered, and its open sessions stop at the next request (`sessions.service.ts`) | Profile pickers show only what the server offers; demo sign-in pages follow the demo school's product                                                            |
  | Dashboard     | Returned in `auth/me` (`experience.dashboard`)                                                                                              | Chooses the dashboard. `preschool` shows the care dashboards for demo schools only; a client school gets `standard` until the care modules have a server backend |

- **Why modules, not hidden pages:** every page the Preschool LMS hides belongs to a module that no preschool role uses, so module defaults reproduce its menus exactly, and the server enforces them.
- **The web app never names a preschool.** `features/preschool/config.ts` builds a workspace's _product view_ (product, modules, sign-in roles, dashboard) from the server session, or for a browser demo school from its product's defaults. Menus (`features/demo/section-modules.ts`), the page guard, dashboards, quick actions, the calendar (`actor.modulesOff`) and the preschool page names follow that view. The preschool theme (`data-theme="oak-ivy"`) replaces the brand colour, so only the browser demo's preschool uses it; client schools keep their own branding.
- **Product-specific functionality is built as modules,** registered in `moduleCatalog` with a product default. The care modules (`daily-diary`, `pickup`, `health`, `transport`, `emergency`) are custom modules, on by default for the Preschool LMS and available to any school. Since Phase 4B.7 all five are server modules (`modules/diary`, `health`, `emergency`, `pickup`, `transport`) built on the shared services: academic records, `AccessPolicyService` (a teacher's sections are the ones they teach or coordinate), `forRequest()`, `@RequireModule`, the audit trail (`acadmaxis_audit_row` and, for medical data, `acadmaxis_audit_care_row`), notifications, privacy exports and erasure (including a guardian's own care records when they have no linked child left). Their shared rules live in `services/care/*` and are copied to the API by `sync-lms-models.js`. Demo schools keep their care records in the browser (`services/preschool-model.ts`). The preschool dashboards read the server's care records for a client school (`features/preschool/care-school.ts`). There is no separate backend and no copy of a shared service, and no school is identified by a hard-coded slug.
- **Plans stay separate.** `School.plan` and `featureOverrides` are kept for future commercial use and narrow modules only when `ENTITLEMENTS_ENFORCED=true`.

## Security layer (SaaS Phase 2)

- **Record-level access.** `common/access/access-policy.service.ts` decides which students and sections an actor may see:
  - School Admin or support session: the whole school.
  - Teacher: assigned sections and the students enrolled in them.
  - Parent: linked children and their sections.
  - Student: themselves.

  Roles combine. Out-of-scope IDs return 404. Phase 3 modules call `students()`, `sections()`, `assertStudent()` and `assertSection()`.

- **Database audit trail.** The trigger `acadmaxis_audit_row()` writes `data.<Table>.<insert|update|delete>` AuditEvents with before/after snapshots for School, User, memberships, roles, role permissions, role assignments, parent links, enrolments and teacher assignments:
  - Secrets (password, refresh-token and code hashes) and logo data are removed.
  - Bookkeeping-only updates are skipped.
  - User changes are platform-level (Super Admins only).
  - The acting user comes from the API's own audit events.
- **Rate limits.** The "default" throttler counts per signed-in user, or per IP and named account for sign-in attempts. The "ip" throttler caps each address. A school behind one network address is not throttled as one person.
- **Request IDs.** Every response carries `x-request-id`. Unexpected errors are logged with it, and clients see only a generic message.
- **Row-level security** is deferred to production hardening (Phase 6). It needs transaction-local school context on pooled connections and a non-owner database role.

## Academic backend (SaaS Phase 3)

- **Demo and client data.** `School.isDemo` marks the seeded demo schools. Their records stay in the browser demo, and the academic API refuses them. A client school's records live only on the server.
- **Client schools in the web app:**
  - `setClientSchool()` (`services/local-store.ts`) makes every browser store give the school an empty in-memory slot and never save it.
  - `services/server-academics.ts` loads the records and saves each change as a diff to `POST /school/academics/changes`.
  - `ClientSchoolGate` waits for the browser session and the records before rendering.
- **Academic records.**
  - `GET /school/academics` returns the web app's records shape, filtered by `AccessPolicyService`.
  - Writes run the ported `saveAcademicRecord` rules on the loaded records inside a transaction holding `pg_advisory_xact_lock(school)`, then write only the rows that changed, in dependency order.
  - Each kind of record needs a permission:
    - `classes.manage`: years, sections, subjects, allocations, timetable
    - `people.manage`: teachers, students, guardians, links, enrolments
    - `announcements.manage`, plus the announcements module
  - Temporary IDs from the web app are replaced by UUIDs.
- **People.** A teacher, student or guardian is a `SchoolMembership` holding that built-in role. Teacher status maps to `isActive`, and student number to `studentNumber`. Name and email live on the shared `User`; they can be changed only while the account belongs to this school alone.
- **Profiles: one person, several roles.**
  - One `User` (credentials) and one `SchoolMembership` per school; each `MembershipRole` is a separate profile with its own `isActive`.
  - A school session stores its profile (`AuthSession.membershipRoleId`), and the access token carries `sch`, `rol` and `prf`.
  - `SessionsService.resolve` rejects a token whose school, role or profile differs from the session. `context()` loads that one role's permissions, checks that the role, membership and school are active, and never merges roles.
  - Switching (`POST auth/switch`) moves the session in place: same absolute end, new refresh token.
  - Phone-code sessions can only open Parent profiles.
  - In the web app, `api-client` keeps a profile epoch: responses to requests started before a switch are dropped (`StaleResponseError`) and never replayed, and `server-academics` keys its records by that epoch.
- **Account activation** (`modules/academics/accounts.service.ts`): no shared or default passwords. Staff get an emailed `ACCOUNT_SETUP` code; students get a school-issued `ACCOUNT_SETUP` code used with their student number; parents are active once a texted sign-in code verifies `User.phoneVerifiedAt`. `MembershipRole.invitedAt` records each profile’s invite, and form saves invite newly opened profiles once.
- **Privacy** (`modules/academics/privacy.service.ts`): the web app sends the consent and request records it changed; the server maps each one back to its LMS command and runs it with its own date and the signed-in person.
- **Module dependencies** (`modules/platform/modules.ts` `requires`): checked by `dependencyProblems()` in the API and by `moduleDependencyProblems()` in the web app.
- **Custom roles.** `Role.baseRole` names the workspace a custom role opens; sessions treat it as that role. The rules in `modules/academics/roles.service.ts`:
  - grant only permissions you hold (plus learner actions for student- or parent-based roles);
  - built-in roles can't be edited;
  - you can't edit a role you hold or change your own roles;
  - teacher, student and parent roles come from people records;
  - at least one active School Admin always remains;
  - changes run under a per-school lock and are audited.
