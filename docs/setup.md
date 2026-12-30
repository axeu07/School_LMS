# Local setup

Use a supported Node.js 22, 24, or 26 release and npm 10 or newer. Run these commands from the workspace root. On Windows, use `npm.cmd` if PowerShell blocks `npm.ps1`.

```powershell
npm.cmd ci
```

## Configure PostgreSQL

If `apps/api/.env.local` is missing, copy `apps/api/.env.example` to that path and set `DATABASE_URL` to the connection string for your existing `school_lms_db` database. Percent-encode reserved characters in URL credentials. Keep the connection string in the API workspace.

NestJS and Prisma load the API's `.env.local` ahead of `.env`. Values supplied by the process environment take priority. The optional `apps/web/.env.local` is for frontend settings. Variables beginning with `NEXT_PUBLIC_` are visible in the browser.

```powershell
npm.cmd run db:validate
npm.cmd run db:generate
npm.cmd run typecheck
npm.cmd run db:check
```

The check builds the API and runs a read-only `SELECT 1` through the same Prisma service used by the HTTP endpoint. It exits with code 1 if connectivity cannot be verified. These commands do not run migrations.

## Sign-in (API)

`apps/api/.env.local` needs `AUTH_SECRET` (at least 32 random characters). Online fee payments also need `PAYMENT_CREDENTIALS_KEY` (at least 32 random characters; it encrypts each school's Razorpay secrets, so never change it once schools have saved them). Then seed the demo schools and accounts, the same ones the web demo uses (password `Demo@1234`):

```powershell
npm.cmd run db:seed -w @school-lms/api          # safe to re-run; keeps changed passwords
npm.cmd run db:seed:reset -w @school-lms/api    # restore Demo@1234 and clear lockouts
npm.cmd test -w @school-lms/api                 # unit + API tests against the local database
```

Demo schools (records stay in the browser demo; the API holds only their accounts, branding and product):

| Demo school (slug)                | Code    | Product       | Sign-ins                                                                                          |
| --------------------------------- | ------- | ------------- | ------------------------------------------------------------------------------------------------- |
| Oak & Ivy Demo (`westfield`)      | `PRE26` | Preschool LMS | `preschool.admin@`, `preschool.teacher@`, `preschool.family@example.test`; children don't sign in |
| Senior School Demo (`harborview`) | `SSD26` | School LMS    | `senior.admin@`, `senior.teacher@`, `senior.family@example.test`; students `ST-1` and `ST-3`      |
| Cedar Grove College (`cedar`)     | `CGC26` | School LMS    | `cedar.admin@`, `cedar.teacher@`, `cedar.family@example.test`                                     |

Re-seeding an older database renames its `westfield.*` and `harborview.*` demo accounts to the new addresses (only accounts that belong to that demo school, and never onto an address in use) and resets each demo school's modules and experience to its product's defaults. Client schools are not touched.

Apply migrations to a new or updated database with `npm.cmd exec -w @school-lms/api -- prisma migrate deploy` before seeding.

Endpoints, all under `/api`:

| Endpoint                                                                | Purpose                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET schools/by-code/:code`                                             | Public branding for a school's sign-in page                                                                                                                                                                                  |
| `GET schools/lookup/:key`                                               | Public branding found by code, subdomain or sign-in address                                                                                                                                                                  |
| `POST auth/login`                                                       | `{ schoolCode?, identifier, password, role? }`. Opens the user's only profile, or the profile for `role` if they hold it; otherwise returns `{ chooseSchool, selectionToken, options }` with one option per profile          |
| `POST auth/select`                                                      | `{ selectionToken, profile }` (or `school`: a school ID or `platform`, where the user has one profile there): step two when several profiles open                                                                            |
| `GET auth/profiles`, `POST auth/switch`                                 | Profiles (roles in each school, the platform) this session can switch to; switch with `{ profile }` or `{ school }` without signing in again. `auth/schools` returns the same list                                           |
| `POST auth/otp/request`, `auth/otp/verify`                              | Parent sign-in with a code sent to their phone                                                                                                                                                                               |
| `POST auth/password/forgot`, `auth/password/reset`                      | Emailed reset code                                                                                                                                                                                                           |
| `POST auth/account/setup`                                               | First password with a setup code: staff (`identifier` = email, code from the invite email) or students (`schoolCode`, `identifier` = student number, the school-issued activation code). Never replaces an existing password |
| `GET school/accounts`, `POST school/accounts/invite`                    | Activation state of each person (teacher, student, parent, staff). `{ kind, ids }` sends invites (email or text) or returns students’ activation codes once                                                                  |
| `POST school/academics/import`                                          | A bulk import: up to 4,000 changes checked with the LMS rules and saved together; people stay pending activation                                                                                                             |
| `GET school/privacy`, `POST school/privacy/changes`                     | Consent and data requests in the LMS shape; changes are run as the LMS commands (permission and child checks on the server)                                                                                                  |
| `GET school/communication`, `POST school/communication/changes`         | Calendar events, PTM slots and bookings, teacher–parent conversations and in-app notifications for this profile; changes run as the LMS commands (Calendar and Messages modules)                                             |
| `GET school/doubts`, `POST school/doubts/changes`                       | The anonymous doubt board for this profile's classes; authors and voters are never shown (Doubt board module)                                                                                                                |
| `GET school/learning`, `POST school/learning/changes`                   | Course content, question bank, online tests and attempts, exams and marks for this profile; changes run as the LMS learning and results commands (Courses, Online tests and Results modules)                                 |
| `POST school/assignments/changes`                                       | Assignment and submission changes, run as the LMS assignment commands: set, submit, grade, ask for a revision (Assignments module)                                                                                           |
| `POST school/attendance`                                                | `{ section, date, marks }`: the assigned teacher saves a section's attendance (Attendance module, `attendance.mark`)                                                                                                         |
| `GET school/leave`, `POST school/leave/changes`                         | Leave requests and notices for this profile; changes run as the LMS leave commands (Leave module)                                                                                                                            |
| `GET school/fees`, `POST school/fees/changes`                           | Fee records for this profile (admin: all; parent: linked children); changes run as the LMS fee commands (Fees module, `fees.manage`)                                                                                         |
| `GET school/fees/report`                                                | Collection report (`?format=csv` for a spreadsheet)                                                                                                                                                                          |
| `PUT school/fees/gateway`                                               | `{ enabled, mode, keyId, keySecret?, webhookSecret? }`: the school's own Razorpay keys, stored encrypted (`fees.manage`)                                                                                                     |
| `POST school/fees/checkout`, `POST school/fees/checkout/verify`         | A parent opens Razorpay Checkout for an invoice balance, then the server verifies and records the payment (`fees.pay`)                                                                                                       |
| `POST payments/razorpay/webhook/:schoolId`                              | Public; Razorpay webhook verified with that school's webhook secret, processed once per event                                                                                                                                |
| `GET auth/invitations`, `POST auth/invitations/:id/accept`              | Profiles other schools linked to this account; the owner accepts them                                                                                                                                                        |
| `GET school/profile`                                                    | The signed-in school’s details and modules (client settings page)                                                                                                                                                            |
| `POST auth/password/change`                                             | Signed in; keeps this device, signs out others                                                                                                                                                                               |
| `POST auth/refresh`, `auth/logout`                                      | Use the httpOnly refresh cookie                                                                                                                                                                                              |
| `GET auth/me`                                                           | Current user, school, role, permissions, plan, features and any support session                                                                                                                                              |
| `GET school/branding`, `PUT school/branding`                            | The signed-in school's branding (`school.settings.manage` to change)                                                                                                                                                         |
| `GET audit-events`                                                      | Needs `audit.read`; limited to the user's school (Super Admin: all)                                                                                                                                                          |
| `GET platform/catalog`, `GET/POST platform/schools`                     | Super Admin: products (School, Preschool, Custom LMS) and their defaults, modules, plans and features; list and onboard schools (`productType`; omitted modules, `signInRoles` and `dashboard` follow the product)           |
| `PATCH platform/schools/:id`                                            | Super Admin: status, city, suspend/reactivate, `productType` (keeps the school's setup unless `applyDefaults: true`), `modules` (switched-on list), `signInRoles`, `dashboard`, `settings`                                   |
| `PUT platform/schools/:id/branding`, `POST platform/schools/:id/invite` | Super Admin: branding; resend a School Admin invite                                                                                                                                                                          |
| `POST platform/support`, `POST auth/support/end`                        | Super Admin: start (reason required, 60 minutes at most) and end an audited support session as School Admin                                                                                                                  |

A Super Admin's platform session holds no school permissions. It reaches school routes only through a support session, which is recorded in that school's audit log.

Module switches (`auth/me` → `modules`) are always enforced; the web app hides switched-off pages. Plans are kept for future commercial use and only narrow modules when `ENTITLEMENTS_ENFORCED=true` (leave it `false`).

Academics and roles:

- `GET school/academics` and `POST school/academics/changes`: client schools only; demo schools get 409.
- `GET/POST school/roles`, `PATCH/DELETE school/roles/:id`, `GET school/members` and `PUT school/members/:id/roles`: need `roles.manage`.

To remove schools and accounts left by browser verification runs (`verify-*` on example.test), run `node apps/api/scripts/remove-verification-data.js`.

More endpoints: `GET platform/admins`, `POST platform/admins` and `POST platform/admins/:id/remove` (Platform Owner only, `currentPassword` required); `GET me/children` (a parent's linked children).

## Connect the web app to the API

Without `NEXT_PUBLIC_API_URL`, the web app runs the browser demo exactly as before. To sign in through the API, create `apps/web/.env.local`:

```
NEXT_PUBLIC_API_URL=http://127.0.0.1:3001/api
```

Open the web app at `http://127.0.0.1:3000` (not `localhost`), so the browser treats the web app and API as the same site and sends the refresh cookie. The workspaces still read the browser demo records until each module moves to the API (Phase 3). Schools onboarded through the API can already sign in. Their workspace shows a notice until then.

Send the access token as `Authorization: Bearer <token>`. It lasts 15 minutes, and a session ends after 15 idle minutes or 12 hours. Five wrong passwords lock an account for 5 minutes.

Until `SMTP_HOST` is set, emails print to the API console in development. In production, nothing is printed: messages that can't be sent are logged as errors.

Texted codes (parent sign-in, confirming a phone number) go through MSG91's OTP widget, as in HRintel: set `SMS_PROVIDER=msg91`, `MSG91_AUTHKEY` and `MSG91_WIDGET_ID`. MSG91 makes, texts and checks each code; LessonBox keeps MSG91's request id on its own code row, so its resend wait, tries and expiry still apply. If MSG91 fails, the API answers 503 and nobody signs in. Without `SMS_PROVIDER`, codes print to the console in development. Other texts (the parent invite) can't go through the widget: they need a DLT-registered template, so for now they are only logged.

## Run the apps

```powershell
npm.cmd run dev       # Both apps
npm.cmd run dev:web   # Next.js only
npm.cmd run dev:api   # NestJS only
```

- Frontend: http://127.0.0.1:3000
- API liveness: http://127.0.0.1:3001/api/health returns HTTP 200 while NestJS is serving.
- Database readiness: http://127.0.0.1:3001/api/health/database returns HTTP 200 if the database query succeeds and HTTP 503 otherwise.

The API allows local frontend origins on port 3000 by default. If the frontend port changes, set `WEB_ORIGINS` to the frontend origin.

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd run format:check
```

## Schema-first migrations

Run from the workspace root after editing the Prisma schema. Use a local development database and verify the target in your local configuration before applying changes.

```powershell
npm.cmd run db:validate
npm.cmd exec -w @school-lms/api -- prisma migrate dev --name describe_change --create-only
# Review the generated migration.sql before applying.
npm.cmd exec -w @school-lms/api -- prisma migrate dev
npm.cmd run db:generate
npm.cmd exec -w @school-lms/api -- prisma migrate status
npm.cmd run db:check
```

Stop if Prisma reports unexpected drift or requests a reset. Prisma Migrate needs a separate shadow database for development. Its default workflow creates and cleans up its own temporary database. For staging or production, apply reviewed, committed migrations with `npm.cmd exec -w @school-lms/api -- prisma migrate deploy` and check them with `prisma migrate status` through the same workspace.
