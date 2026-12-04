# Phase 4B.3 Health and 4B.5 Emergency: server modules

Branch `preschool-health`. Client Preschool schools (and Custom LMS schools with the
modules switched on) now keep health and emergency records on the server. Demo
schools keep their browser records, which work as before.

## What was built

Shared rules live in `apps/web/src/services/care/health-model.ts` and
`emergency-model.ts`. `sync-lms-models.js` copies them to the API, so the browser
and the server apply the same checks.

| Module | API (`/api/school/...`) | Tables (migration) |
| --- | --- | --- |
| Health | `health` (view), `health/cards/:student`, `health/export/:student`, `PUT health/profiles/:student`, `POST .../medicines/:id/authorise`, `POST health/incidents`, `.../:id/acknowledge`, `.../:id/corrections` | `HealthProfile`, `HealthAllergy`, `HealthMedicine`, `HealthVaccination`, `HealthIncident`, `HealthIncidentCorrection` (`20261213090000_preschool_health`) |
| Emergency | `emergency` (view), `PUT emergency/contacts`, `POST emergency/contacts/:id`, `POST emergency/broadcasts`, `.../:id/acknowledge`, `.../:id/close`, `PUT emergency/settings`, `emergency/export/:student` | `EmergencyContact`, `EmergencyBroadcast`, `EmergencyBroadcastRecipient`, `EmergencySettings` (`20261213100000_preschool_emergency`) |

**Permissions.** New codes: `health.read`, `health.manage`, `incidents.report`,
`emergency.read`, `emergency.broadcast` and `emergency.contacts`.

- Teachers get `health.read`, `incidents.report`, `emergency.read` and
  `emergency.broadcast`.
- Parents get `health.read`, `health.manage`, `emergency.read` and
  `emergency.contacts`.
- The School Admin gets every code.

Every request also passes four checks: the module switch, the school's tenant
scope, the access policy (a parent sees linked children; a teacher sees the
children of assigned sections) and a demo-school refusal (409).

## Decisions applied

- **Who sees what.**
  - Teachers see allergies, conditions, medicines, blood group and the doctor,
    for assigned children only.
  - Vaccinations are shown only to the office and linked parents.
  - The list view leaves out conditions and the doctor. A teacher sees these
    only by opening a child's card, and each card opened is audited
    (`health.card.viewed`) without its content.
- **Support sessions** see counts only. They can't open or change records, and
  emergency contacts are hidden from them.
- **Medicine consent.**
  - A medicine can be given only after the linked parent authorises it
    explicitly. Authorisation is recorded with the time and the parent.
  - Entering a medicine is not consent. Any change to a medicine clears its
    authorisation.
  - Staff see "Not authorised: don't give". Essential care information is
    never hidden because consent is missing.
- **Incidents** can't be changed or deleted, which database triggers enforce.
  Fixes are added as dated correction notes, written by staff, and audited.
- **Audit.**
  - The new `acadmaxis_audit_care_row()` trigger masks medical text and contact
    details before they reach the audit log.
  - The shared `acadmaxis_audit_row()` is unchanged.
  - Medical text never appears in notifications or in the application logs.
- **Notifications.**
  - In-app only, with generic text (for example "A health update for Avery").
  - Deduplicated by a unique id for each transition and recipient, using
    `skipDuplicates`.
  - Written after the commit. A failed notification never undoes the record.
- **Broadcasts.**
  - The families are fixed when the alert is sent
    (`EmergencyBroadcastRecipient`). Acknowledgements are counted only from
    those families, and only while the family can still see the child.
  - Teachers can broadcast only to their assigned sections. The School Admin's
    inbox is told about every alert a teacher sends.
  - Alerts expire after 24 hours by default. The School Admin can choose
    2–72 hours in `EmergencySettings`.
  - Expiry is calculated when the alert is read, so no background worker is
    needed. Staff can close an alert early, and expired alerts stay in history.
- **Phone numbers** are stored in E.164 format, with India as the default country
  (`normalizePhone`).
- **Erasure and export.**
  - A child's erasure (`eraseCareRecords`, called from
    `academics.service.ts`) deletes the health profile, its lists and the
    emergency contacts.
  - Incidents are anonymised: the child, reporter and acknowledgement links
    are removed, the text is removed, the time becomes "00:00" and
    `anonymisedAt` is set. Corrections are deleted.
  - The privacy export includes health and emergency records. Staff appear as
    "School staff", and contact numbers are masked to their last four digits.
- **School time zone.** Dates and times use `schoolClock`.

## Integration requirements

1. **Notification kinds.** `InAppNotification_check` still rejects the kinds
   `health` and `emergency`.
   - The Diary session owns the shared constraint migration for all five care
     modules. Until it is merged, health and emergency notifications are
     refused and logged; the records themselves save normally.
   - For local testing only, `apps/api/scripts/dev-care-notification-kinds.js`
     widens the constraint on `lms_health_db`, and `--revert` restores it.
   - **Delete this script at 4B.7**, once Diary's migration is in.
2. **Shared files.** These were changed by appending under `4B.3/4B.5` comments:
   - `app.module.ts`, `tenant-scope.ts` (10 models), `permissions.ts`,
     `modules.ts` (`pending` removed for health and emergency),
     `sync-lms-models.js`, `academics.service.ts` (the erasure hook),
     `schema.prisma` (new models and back-relations).
   - On the web side: `notification-model.ts` (kinds), `privacy-model.ts` (a
     trailing `care` export parameter), `school-modules.ts`, `role-shell.tsx`
     and `onboarding-pages.tsx` (the export is now async).
   - In the tests: `product-types.test.mjs` (a `serverBacked` set).
3. **The browser suite** `verify-preschool.js` expected the client Preschool
   Health and Emergency pages to say "being connected". They now open. The
   integration copy of the suite needs the same one-line change.

## Verification

| Check | Result |
| --- | --- |
| API suite | 106/106. The new `test/preschool-health.test.mjs` checks tenant isolation, scope, medicine consent, incident immutability, recipient snapshots, expiry, support refusal, erasure and export. |
| Web suite | 114/114. The new `tests/care.test.mjs` has 6 model tests. Lint is clean. |
| Typecheck | Clean for both apps. |
| Migrations | `migrate status` is up to date, with no drift. |
| Browser | `verify-health.js` passes 3/3: demo parent and teacher, and a client Preschool admin sending an in-app alert with expiry. `verify-preschool.js` and `verify-products.js` results are in the handover. |

The baseline log `baseline-api-tests.log`, taken before this work, showed 26
failures: 401 errors and timeouts while setting up the tests, caused by the
environment.

## Limitations and follow-ups

- **Medicine administration log** (when a dose was given, and by whom): deferred.
- **Retention automation:** incidents follow the existing retention design.
  Automating a configurable retention period is a follow-up.
- **SMS, WhatsApp and email delivery:** Phase 5. Client schools show
  "not connected yet", and no external delivery is simulated.
- **Coordinator-only teachers.** The server's access policy builds a teacher's
  scope from subject allocations only, so a teacher who only coordinates a
  section sees no children there. This is intentional, for consistency with the
  rest of the platform.
- **Guardian erasure.** Erasure starts from the child. A parent's own
  acknowledgement and recipient rows are not separately erased, so this should
  be reviewed at Phase 4B.7.

### Local database incidents (`lms_health_db` only)

- An unintended auto-named migration, `20261204112836`, was applied. With the
  user's approval, its 10 empty tables and its history row were removed, and
  the allocated migrations were applied instead.
- An empty migration, `20261204112844`, was applied by mistake. Its folder and
  history row were removed, again with approval.
- Both are recorded in `PARALLEL_CONTRACT.md` section 6.
