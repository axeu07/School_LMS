# Working offline

Client schools' people can keep working without internet. Demo schools already
keep their records in the browser.

**Sent later:** student attendance, exam marks, homework, lessons, submissions
and grading, diary, incident reports, bus boarding and drop, gate check-in,
messages, doubts, task updates, leave, PTM bookings, staff check-in, notices
and events, vendor orders, cash or cheque payments.

**Read only:** whatever the profile last loaded.

**Needs internet:** signing in, online payments, pickup codes and gate
check-out, emergency alerts, online tests, live tracking, AI, and
administration.

## How it works

| Part | File |
| --- | --- |
| What may wait, replacing and conflicts (pure rules) | `apps/web/src/services/offline-rules.ts` |
| Waiting changes and sending | `apps/web/src/services/offline-outbox.ts` |
| Encrypted storage on the device | `apps/web/src/services/offline-vault.ts` |
| When to use them | `api()` in `apps/web/src/services/api-client.ts` |
| The bar and the list | `apps/web/src/features/demo/offline-status.tsx` |
| Pages that open without internet | `apps/web/public/sw.js` |
| Saving each change once | `apps/api/src/common/offline/` |

- Every savable request has an `x-change-id`; the server saves each ID once
  (`OfflineChange`). Late changes also carry `x-made-at`, which the rules use
  as "now".
- `QueuedChange` from `api()` means "saved on this device", not a failure.
- Attendance, marks, grading and diaries ask when someone else changed the
  same record. Elsewhere the latest change wins.
- Offline use ends 7 days after the server last confirmed the person. Changes
  older than 14 days are refused.
- Signing out deletes everything on the device, after a warning if something
  is unsent.

To let another change wait, add its route to both `offline-rules.ts` and
`offline-routes.ts`. `offline-sync.test.mjs` fails when they differ.

## Limits

- `sw.js` runs in production builds only. With `next dev` a page that is
  already open keeps working, but a reload needs the dev server.
- Changes are sent while LessonBox is open, not in the background.
- The Android app holds the demo only. Real accounts there need a live HTTPS
  server first.
- The `20261221150000_offline_changes` migration must be applied before the
  API with this code starts taking changes.
