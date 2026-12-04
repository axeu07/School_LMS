# Phase 4B.2: Daily diary on the server ✅ (4 Dec 2026, branch `preschool-diary` from `preschool-integration` 86554f0; not merged, not pushed)

The daily diary (module `daily-diary`) is now server-backed for client schools. Demo schools keep their diaries in the browser, as before. The module is no longer `pending`, and `daily-diary` is in `serverReadySections`.

## Business decisions (agreed with the school owner)

| Topic                  | Decision                                                                                                                                                                                                                                                                                                               |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Permissions            | `diary.read`: Teacher, Parent, School Admin. `diary.write`: Teacher, School Admin. A parent's read receipt and reply come under `diary.read`. Custom roles get nothing new.                                                                                                                                            |
| Teachers               | Every teacher assigned to the class (`AccessPolicyService`). A teacher sees children currently enrolled in their classes, and only diaries written while the child was in one of those classes. A move doesn't carry history to the new teacher.                                                                       |
| School Admin           | Sees and edits every diary in the school, drafts included.                                                                                                                                                                                                                                                             |
| Dates                  | No future days. Teachers may write up to 7 days back. The School Admin may write back to the start of the active academic year.                                                                                                                                                                                        |
| Attendance             | A child marked absent is flagged on the roster but not blocked.                                                                                                                                                                                                                                                        |
| Send and resend        | Sending needs a note of at least 5 characters. Any change to a sent diary is a new version: it notifies the parents again, clears every guardian's read receipt and keeps their replies. Sending the same content again (a retry) changes nothing and notifies nobody.                                                 |
| Delete                 | Drafts only. Sent diaries stay.                                                                                                                                                                                                                                                                                        |
| Deadline and time zone | Per school. The deadline is `School.settings.dailyDiary.deadline`, default 14:30, set by the School Admin, and is shown but not enforced. The time zone is the existing `School.timeZone` (default Asia/Kolkata).                                                                                                      |
| Activities             | The fixed list of 10.                                                                                                                                                                                                                                                                                                  |
| Guardians              | Each linked guardian has their own read receipt and one reply, which can't be edited. A guardian sees only their own reply.                                                                                                                                                                                            |
| Notifications          | In-app, kind `diary`: to every linked guardian on publish and on each new version, and to the author on each reply (the office inbox when the School Admin wrote it). Notification IDs name the version, so retries never duplicate. Reply text never goes into the notification. Email and WhatsApp wait for Phase 5. |
| Export                 | A parent's copy has sent diaries and their own reply. The School Admin's copy (a legal request) also has drafts and every guardian's reply.                                                                                                                                                                            |
| Erasure and retention  | Kept until the child is erased. Erasure deletes the diaries, receipts, replies and diary notifications. The row audit keeps only masked metadata.                                                                                                                                                                      |
| Staff identity         | The author's name isn't copied into the diary; it's read from the membership, so it follows any staff anonymisation. The School Admin and support sessions show as "School office".                                                                                                                                    |
| Scope                  | Photos, attachments and extra fields are deferred to Phase 5. No new pages.                                                                                                                                                                                                                                            |

## What was built

- **Shared rules:** `apps/web/src/services/care/diary-model.ts`. It holds the types and pure rules (dates, content checks, send outcome, receipts, reply, deadline, export). `preschool-model.ts` re-exports it, so existing imports keep working. `sync-lms-models.js` copies it to `apps/api/src/modules/diary/lms/diary-model.ts`, and the parity test guards the copy. The demo commands (`saveDiary`, `markDiaryRead`, `replyToDiary`, the new `deleteDiaryDraft`) follow the same rules, including per-guardian receipts.
- **Database:**
  - `20261212090000_preschool_daily_diary` creates `DiaryEntry` (one per child per day, with the child's class at writing time) and `DiaryReceipt` (one per guardian). It adds composite `(schoolId, …)` foreign keys, CHECKs for every rule the database can hold, and row audit through `acadmaxis_audit_row()`, which is redefined only to mask the care content and replies.
  - `20261212100000_preschool_diary_permissions` grants the codes to existing schools' built-in roles.
  - `20261212110000_preschool_care_notification_kinds` (user-approved) widens `InAppNotification_check` to the five reserved care kinds, keeping everything else.
- **API (`modules/diary`):** under `school/diary`, behind `@RequireModule('daily-diary')` and permissions. Demo schools are refused (409), and every query goes through `forRequest()`.
  - `GET /` — a staff day (with absences and the earliest writable day) or a parent's list
  - `PUT /` — save or send
  - `POST /send` — send ready drafts
  - `DELETE /:id` — drafts only
  - `POST /:id/read`, `POST /:id/reply`
  - `PUT /settings` — deadline; School Admin with `school.settings.manage`
  - `GET /export/:student`

  Writes run under a per-school advisory lock. Audit events (`diary.draft_saved`, `diary.sent`, `diary.resent`, `diary.draft_deleted`, `diary.replied`, `diary.settings_changed`) carry IDs and dates only. `eraseStudentDiaries` (`diary.erasure.ts`) is called once from `eraseStudent`.

- **Web:** `services/server-diary.ts` loads and saves for client schools, and never stores records in the browser. `features/preschool/daily-diary.tsx` keeps its UI and chooses the demo or server source. It also adds:
  - an "Absent" flag
  - the per-school deadline
  - a School Admin deadline field (client schools)
  - "Delete draft"
  - every guardian's reply on the roster

  The privacy export appends `dailyDiary`. The bell shows `diary` notifications while the module is on.

## Verification (`lms_diary_db`)

- Migrations applied; `prisma migrate status` up to date; `migrate diff` against `schema.prisma`: no difference.
- **API: 108/108** (101 existing + 7 new in `test/daily-diary.test.mjs`):
  - date windows and content rules
  - send, retry and resend, with no duplicate notifications
  - per-guardian receipts and one reply each
  - current-class access and a class move
  - absences and the deadline setting
  - school isolation, the module switch and demo refusal
  - masked audit trail and both export copies
  - erasure
- **Web: 109/109**, including the new diary-rules test. Lint and typecheck are clean in both apps; the sync parity test passes.
- **Edge**, private suite under `.logs/preschool-diary/browser`:
  - `verify-diary.js` 4/4: the teacher's draft and send persist on the server with nothing in localStorage; the parent reads and replies once by OTP; the teacher sees Read, the reply and the School Admin's deadline; the Preschool Demo diary still runs in the browser with no API calls.
  - `verify-preschool.js` and `verify-products.js`: see the handover. The private copy of `verify-preschool.js` now expects the client diary page to open and the other four care pages to stay "being connected".

## Still browser-only or open

- The preschool dashboards (parent, teacher, School Admin) read diaries from the browser model. Client schools get the standard dashboard until `dashboards.preschool.available` flips at integration.
- On the client diary roster, allergies are left out until Health (4B.3) is server-backed.
- The platform has no staff-erasure flow. Authors are linked by membership, so a future one will apply to diaries automatically.
- Photos, attachments and extra fields (Phase 5). Email and WhatsApp delivery of diary notifications (Phase 5).

## Handover for Phase 4B.7 integration

The full record is in `PARALLEL_CONTRACT.md` section 6.

- **Pending fee verification:** `verify-products.js` passed 5/6 here. Its last check, the in-app fee reminder in the parent's bell, needs an invoice that the fees browser suite (`fees-setup.mjs`, then `fees-browser.mjs`) creates first, and that suite wasn't run in this worktree. The same behaviour passes in the API suite. Re-run it in the full regression, in `run-all.sh` order.
- **Shared audit masking:** `20261212090000_preschool_daily_diary` redefines `acadmaxis_audit_row()` from its latest version (`20261205090000_communication_doubts`). The only change is the `DiaryEntry` and `DiaryReceipt` `private_keys` lines. Any later redefinition must keep them. Health uses its own `acadmaxis_audit_care_row`.
- **Notification migration ownership:** this branch owns `20261212110000_preschool_care_notification_kinds`. It is the only migration that changes `InAppNotification_check`, and it allows all five care kinds (diary, health, emergency, pickup, transport) on top of the existing ones. Merge it once. Health and Operations add no constraint migration of their own.
- **Temporary database changes:**
  - In `lms_diary_db`, with the user's consent, two empty Diary* tables and one misnamed `_prisma_migrations` row were dropped, then the migration was reapplied under its allocated name.
  - `lms_health_db` and `lms_operations_db` each carry a test-only widened notification check (each session's own script, not a migration). Fresh integration databases don't need it.
  - Verification records start with `verify-diary-`.
- **Integration dependencies:**
  - Merge order: `preschool-diary` first.
  - Then run `node apps/api/scripts/sync-lms-models.js`, which copies `care/diary-model.ts` and the `NotificationKind` union.
  - Keep every side of the appended shared files, and expect a conflict on the reformatted `NotificationKind` line.
  - `dashboards.preschool.available` flips only once all five care modules are server-backed.
