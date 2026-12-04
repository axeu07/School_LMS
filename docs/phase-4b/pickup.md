# Phase 4B.4: Check-in, pickup and gate (`pickup` module)

Server backend for the Preschool Pickup and Gate pages. A client school reads and writes the server; demo schools keep the browser demo unchanged. The module can be switched on for any product type.

## What was built

- **API** (`apps/api/src/modules/pickup/`): controller `school/pickup`, guarded by `@RequireModule("pickup")`, permissions, `AccessPolicyService` (a teacher sees their own sections, a parent their linked children) and `forRequest()` scoping. Demo schools get 409.
  - `GET /` returns the view; `?from=YYYY-MM-DD` returns the parent's full retained history.
  - People:
    - `POST people` (with an optional photo)
    - `POST people/:id/approve`
    - `DELETE people/:id`
  - Passes:
    - `POST passes`
    - `POST passes/:id/cancel`
    - `POST passes/:id/reissue`
    - `POST passes/:id/unlock` (needs a reason)
  - Gate:
    - `POST gate/check-in`
    - `POST gate/check-out`
    - `POST gate/verify` (throttled)
    - `POST gate/:id/correct`
  - Settings and records:
    - `PUT settings` sets the pass window.
    - `POST retention` takes `apply:false` for a dry run.
    - `GET export/:student` returns one child's records for a privacy export.
- **Pass secrets** (`pass-secrets.ts`):
  - **What is issued:** a cryptographically random 6-digit OTP, a neutral fallback code `PK-XXXX-XXXX`, and a signed, expiring QR token `AMXP1.<pass>.<version>.<closes>.<sig>`.
  - **At rest:** only HMAC-SHA256 hashes are stored, keyed by an HKDF key derived from `AUTH_SECRET`. All three secrets share one secret row and one single-use state.
  - **Shown once:** the secrets are returned only by create and reissue. They are never stored in plaintext and never readable again.
- **Redemption:** atomic, under a per-school advisory lock. In one transaction, the secret row is deleted by version, the pass moves from `Active` to `Used`, and the gate record is inserted. A second redemption fails.
- **Web:**
  - `services/server-pickup.ts` and `services/care/server-store.ts`.
  - `features/preschool/pickup.tsx` uses the server for client schools. Admin tools: pass window, unlock, and gate correction. Parents get "Show full history" and "New OTP and QR".
  - The rules are in `services/care/pickup-rules.ts`, synced to the API.
- **Migration:** `20261214090000_preschool_pickup` (additive). It adds:
  - tables: settings, people, photos, passes, secrets and gate events
  - CHECK constraints
  - one live pass per child per day
  - an append-only trigger on the gate log
  - audit triggers (none on photos or secrets)
  - permissions and grants

## Permissions

| Code | School Admin | Teacher | Parent |
|---|---|---|---|
| `pickup.read` | ✓ | ✓ | ✓ (linked children) |
| `pickup.verify` (gate) | ✓ | ✓ (own sections) | — |
| `pickup.manage` (approve, unlock, correct, settings, retention) | ✓ | — | — |

## The user's decisions

1. **OTP:** a 6-digit OTP from a CSPRNG, verified with a keyed hash. It is never stored in plaintext.
2. **Lost secrets:** the OTP and QR are shown only when generated. If they are lost, the pass is cancelled or securely reissued.
3. **Sharing:** parents share passes manually on WhatsApp. Automated SMS and WhatsApp come in Phase 5.
4. **QR and code:** a signed, expiring QR plus a neutral fallback code, with no school branding. They share one single-use state with the OTP.
5. **Booking and validity:**
   - A pass can be booked up to 7 days ahead.
   - It is valid on its date only, within ±2 h of the pickup time.
   - The window is configurable per school: 30 to 240 minutes.
6. **Lockout:** a pass locks after 5 wrong codes, and the verify route is also rate-limited.
   - Guardians are notified and the lock is audited.
   - The office unlocks with a reason.
7. **Who issues passes:** linked parents and the School Admin create and cancel passes. Office-issued passes are audited and notify guardians.
8. **ID check:** staff must confirm a photo-ID check (`idChecked`) before any handover. A code alone never hands over a child.
9. **Gate log retention:** the gate log is kept for the academic year plus 1 year.
10. **Secrets and pass metadata:** secrets are deleted on use, cancellation or expiry. Pass metadata is kept for 30 days.
11. **Photos:** private DB rows of at most 200 KB, checked by magic bytes. They are returned only in the authenticated view, never under a public URL, and are deleted when the person is removed.
12. **Parent history:** parents see the last 7 days by default, with access to the full retained history.
13. **Erasure:**
    - People, photos and passes are deleted.
    - Gate records are anonymised (`[Erased]`).
    - Notifications are blanked.
14. **Retention service:** an authorised service with a dry run. Nothing is purged at startup, and scheduling is deferred to Phase 5.
15. **Gate corrections:** made by the office, with a mandatory reason, as new rows that reference the original.
    - Originals stay intact and are append-only, enforced by a DB trigger.
    - Times come from the server, in the school's time zone.

## Notifications

Parents get in-app notifications of kind `pickup`, deduplicated as `pickup:<event>:<parent>`, for:

- gate arrival and departure
- passes issued, locked or used

The bell shows them while the `pickup` module is on (see `communication.service.ts`).

## Verification

- **API:** `apps/api/test/pickup-transport.test.mjs`, 6/6. Covers rules, permissions, isolation, the module switch, demo refusal, export and erasure.
  - Also run: `product-types`, `security-phase2`, `attendance-leave` (sync parity) and `activation-privacy`.
- **Web:** `tests/preschool.test.mjs`, 14/14.
- **Checks:** typecheck and lint are clean in both apps.
- **Browser** (`.logs/preschool-operations/browser`), all passing:
  - `verify-pickup.js` 2/2
  - `verify-transport.js` 2/2
  - `verify-preschool.js` 8/8
  - `verify-products.js` 6/6
  - fees 19/19

## Limitations

- No automated SMS or WhatsApp (Phase 5).
- No scheduled retention: the service exists but nothing triggers it.
- QR scanning relies on the gate scanner typing into the code field. There is no camera scanner.
- The browser demo keeps its own simplified passes, which store their secrets in the demo state.

## Integration requirements (4B.4 and 4B.6)

- **Notification kinds:** the Diary session's notification-kind constraint migration must allow `pickup` and `transport`.
  - Test-only state in `lms_operations_db`: an earlier draft of `20261214090000` widened `InAppNotification_check` to the kinds `event, approval, ptm, message, reminder, fee, diary, health, emergency, pickup, transport`.
  - That draft is not in the committed migration. `migrate status` is clean.
- **Shared files (appends only):**
  - `tenant-scope.ts`: 12 models.
  - `permissions.ts`: 6 codes plus grants.
  - `app.module.ts`
  - `platform/modules.ts`: `pending` removed for pickup and transport.
  - `academics.service.ts`: erasure calls.
  - `communication.service.ts`: the bell filter gets `pickup` and `transport` branches.
  - `sync-lms-models.js`: 2 entries.
  - Web `school-modules.ts`: `serverReadySections` and `sectionPermissions`.
  - Web `notification-model.ts`: the two kinds.
  - `product-types.test.mjs`: pickup and transport are backed.
- **`buildExport`:** the new last optional parameter is `care`, after the Diary session's `dailyDiary`. On merge, keep both and pass both at the two `onboarding-pages.tsx` call sites.
- **Browser suite:** the integration copy of `verify-preschool.js` must expect client Pickup and Transport to be **open**, and the Custom LMS transport page to be open.
