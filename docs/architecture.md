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
- **Module switches (custom client model).** `School.moduleSwitches` holds the Super Admin's per-school choices. `modules/platform/modules.ts` turns them into each session's `modules`:
  - Foundation modules (academics, people, privacy, audit) are always on.
  - Standard modules are on unless switched off.
  - `custom` modules are off unless switched on.

  The switches are enforced by `@RequireModule` and by the web app's navigation and page guard (`features/demo/school-modules.ts`). `School.settings` holds per-school configuration for custom functionality.

- **Plans (future commercial use).** `School.plan` and `School.featureOverrides` with `features.ts` give a session its `features`. A plan narrows `modules` only when `ENTITLEMENTS_ENFORCED=true`; it never widens them.
- **Platform Owner.** `PlatformRole.PLATFORM_OWNER` is a Super Admin who alone may add or remove Super Admins (`/platform/admins`). Each change asks for the owner's password again (failures count towards lockout) and is audited. Removing a Super Admin ends their platform sessions.
- **School scoping.** `prisma.forSchool(schoolId)` (`common/tenant/tenant-scope.ts`) adds `schoolId` to every read, write, count and delete on school-owned models, including unique lookups. It also stamps creates, and it throws on an explicit other `schoolId`. School-scoped services must use it (`prisma.forRequest(auth)`). A test fails if a service outside sign-in, the platform console and the seed queries a school-owned table directly. Name a scoped client anything but `db`.
- **Suspension.** `School.isActive = false` blocks sign-in and public lookup, ends the school's open sessions, and blocks support sessions into it.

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
