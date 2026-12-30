# CRM (phase 1)

The CRM is the back office of a school's public website: newsletter
signups, enquiries (leads) and the emails that follow. It is a School Admin
menu group with four pages: **CRM Overview**, **Leads**, **Newsletter** and
**Website Settings**.

- Module key `crm`. It is off for every product until the Super Admin
  switches it on for a school. Switching it off closes both the menu and the
  API (staff routes answer 403, the website API answers 403).
- Permissions: `crm.read` (see the pages), `crm.manage` (work leads and
  subscribers), `crm.settings` (Website Settings and keys). School Admins
  hold all three; custom roles can be given any of them.
- With the CRM on, the Insights **Leads & Deals** preview is hidden: the
  school has one Leads page, in the CRM. Schools without the CRM keep the
  preview unchanged.
- Demo schools show read-only sample records. The Oak & Ivy Demo (PRE26)
  shows the CRM (`demoSchoolModulesOn` in `services/product-model.ts`).

Code: `apps/api/src/modules/crm/` (rules, website API, staff API, email
queue), `apps/web/src/features/crm/`, `apps/web/src/services/server-crm.ts`.
Tables: migration `20261225100000_crm` (additive only).

## Rules

- **A newsletter signup is a subscriber, not a lead.** Leads are enquiries
  (visit, call back, question, phone call, walk-in). Signing up never creates
  a lead, and an enquiry never subscribes anyone.
- **Contacts are matched on normalised email** (lower case, trimmed) **or
  phone** (digits with country code; a 10-digit number is taken as Indian).
  When the email and the phone point to two different people, the lead goes
  on the email's contact and the contact is flagged **Check contact** for
  staff. Contacts are never merged automatically.
- **Lead stages:** New, Assigned, Contacted, Qualified, Visit requested,
  Visit confirmed, Attended, Registration started, Paid, School decision,
  Closed, Waitlisted. Every change of stage or owner, note and call goes on
  the contact's timeline, which can be added to but not edited.
- **Privacy:** a contact's data can be exported (JSON) and erased (contact,
  enquiries, timeline, consent, subscription and emails). The audit log
  records that an erasure happened without naming the person.

## Release stage and secrecy

Website Settings has a release stage: **Soft launch**, **Revealed** or
**Registration open**. It is enforced on the server.

During the soft launch, nothing that leaves the LMS may name the school type
or the software: no sender name, reply-to, subject, email text, footer, link
or website reply may contain words such as preschool, nursery, kindergarten,
early years, playschool, day care, school, campus, admission, programme, fee,
registration, enrol, intake, LessonBox, LMS or ACADMAXIS (the full list is
`revealingWord` in `crm-rules.ts`).

- An email that would break this is **held**, not sent, and the Newsletter
  page shows "Wording mentions the school before the reveal". Website
  Settings lists the problems.
- The LMS's default sender names the LMS, so in a soft launch a school must
  set its own sender email; until then emails wait ("Waiting for a sender
  address").
- The Day 7 email ("Seven questions to take on a campus visit") is sent only
  after the reveal. If it is held more than 14 days past its day it is
  dropped rather than sent late.

## Emails

| Email | When | Default subject |
| --- | --- | --- |
| Confirm subscription | on signup | Confirm your {brand} subscription |
| Welcome | on confirming | You're on the {brand} list |
| Day 3 | 3 days after confirming | What helps us feel safe enough to be curious? |
| Day 7 | 7 days after confirming, only after the reveal | Seven questions to take on a campus visit |

- Wording is edited per school in Website Settings. Placeholders: `{brand}`
  (Name in emails, else the school's name), `{firstName}`, `{link}` (the
  confirm link). The footer and the unsubscribe link are added by the LMS.
- Starting wording is a **draft**. In production (`NODE_ENV=production`)
  draft wording is never sent; the email waits ("Waiting for approved
  wording") until someone ticks "The wording is approved to send". In
  development drafts are printed to the API console like other email.
- **Queue:** every email is a `CrmJob` row with a unique key, so it is never
  queued twice and survives a restart. The API checks the queue every 30
  seconds (`CRM_JOB_INTERVAL_MS`; `0` turns the timer off). Jobs are claimed
  with a lock; one found still "sending" after a restart becomes **Check
  needed**, and staff choose Retry, It arrived, or Cancel. It is never resent
  on its own.
- Just before sending, the LMS checks again that the person is still
  subscribed with consent, so unsubscribing stops every later email,
  including ones already scheduled.
- Temporary failures are retried after 1, 5, 30 and 120 minutes, then marked
  **Failed**. A permanent refusal (SMTP 5xx) marks the address **Bounced**
  and stops its emails. Staff can also mark an address as bounced.
  Automatic bounce tracking (reports that arrive later) is **not
  configured**: it needs an email provider, which hasn't been chosen.
- Every newsletter email (not the confirmation) carries
  `List-Unsubscribe: <https://WEBSITE/newsletter/unsubscribe?token=…>` and
  `List-Unsubscribe-Post: List-Unsubscribe=One-Click`.
- Sender: Website Settings' sender name and email, else `CRM_MAIL_FROM`,
  else `MAIL_FROM`. SMTP settings are the API's usual `SMTP_*` variables.

## Links in emails

Links point at the **school's website**, never at the LMS:

- confirm: `{websiteUrl}/newsletter/confirm?token=…`
- unsubscribe: `{websiteUrl}/newsletter/unsubscribe?token=…`

Opening a link must not change anything. The website's page shows a button
or runs a script that **POSTs** the token to the LMS (below).

- The confirmation token is single use and lasts 48 hours. A new
  confirmation email (repeat signup or resend) makes earlier links invalid.
  Only its hash is stored.
- The unsubscribe token is signed with a per-school key that never leaves
  the LMS. It works from every email, any number of times, and is separate
  from the confirmation token.

## Website API

Base: `https://<lms-api>/api/public/crm`. Called by the **website's
server**, never from the browser: the key must stay secret.

Headers on every request:

| Header | |
| --- | --- |
| `X-Site-Key` | The website key. It decides the school; a school ID in the body is refused (400). |
| `X-Visitor-IP` | Optional: the visitor's IP address as the website saw it, for rate limits. Trusted only with a valid key. |
| `Idempotency-Key` | Optional on signup and resend: a repeated request with the same key (within a day) gets the first reply and does nothing more. |
| `Content-Type` | `application/json` |

Common replies: `401 {"status":"unauthorized"}` for a missing, wrong or
revoked key; `403 {"status":"unavailable"}` when the CRM is off for the
school; `429 {"status":"rate-limited"}` when a limit is reached; `400` for a
malformed body (unknown fields included).

Limits (per API process): 600 requests per key per 10 minutes; 10 per visitor
per 10 minutes; 5 per email address per hour; at most 3 confirmation emails
per address per day, at least 2 minutes apart.

### POST /subscribers

The newsletter form, exactly as the website sends it:

```http
POST /api/public/crm/subscribers
X-Site-Key: <key>
X-Visitor-IP: 203.0.113.7
Idempotency-Key: 6f1c0d3e-signup-1
Content-Type: application/json

{ "email": "asha@example.com", "firstName": "Asha", "consent": "newsletter-v1", "source": "welcome-page", "website": "" }
```

- `202 {"status":"accepted"}` for every valid address, whether it is new,
  waiting, subscribed or unsubscribed: the reply never reveals which. A new
  or returning address becomes a pending subscriber and gets one
  confirmation email; a repeat signup makes no duplicate.
- `website` is a hidden field: people leave it empty. When it is filled the
  reply is the same `202` and nothing is stored.
- `422 {"status":"invalid-email"}` for an address that isn't one.
- `consent` is stored as the version of the wording the visitor saw.

### POST /subscribers/resend

```json
{ "email": "asha@example.com" }
```

`202 {"status":"accepted"}` always (422 for a bad address). Sends a new
confirmation email only to a pending address, within the limits above.

### POST /subscribers/confirm

```json
{ "token": "<token from the confirm link>" }
```

| Status | Body `status` | Meaning |
| --- | --- | --- |
| 200 | `confirmed` | Subscribed. The welcome email goes out and the series is scheduled. |
| 409 | `already-used` | The link was used before. |
| 410 | `expired` | Older than 48 hours: sign up again for a new link. |
| 400 | `invalid` | Not a link from this school, or replaced by a newer one. |

Each reply also has a `message` the website can show.

### POST /subscribers/unsubscribe

```json
{ "token": "<token from the unsubscribe link>", "method": "link" }
```

`method` is `link` (the page's button, the default) or `one-click` (a mail
app's unsubscribe button, below). `200 {"status":"unsubscribed"}`, also when
the address was already unsubscribed; `400 {"status":"invalid"}` for a token
that isn't valid for this school.

### One-click unsubscribe (mail apps)

Mail apps such as Gmail show an unsubscribe button from the
`List-Unsubscribe` headers. They send

```http
POST https://WEBSITE/newsletter/unsubscribe?token=<token>
Content-Type: application/x-www-form-urlencoded

List-Unsubscribe=One-Click
```

to the **website**, without any key. The website's server must accept this
POST on its `/newsletter/unsubscribe` page and forward it to the LMS with
its key:

```http
POST /api/public/crm/subscribers/unsubscribe
X-Site-Key: <key>
Content-Type: application/json

{ "token": "<token from the query string>", "method": "one-click" }
```

and answer the mail app with `200`. A GET of the same page (a person opening
the link) must only show the page with its button.

## Website keys

Create a key in the LMS: **CRM > Website Settings > Website keys > Create
key**. The key is shown once; store it in the website server's settings
(an environment variable), never in the page's code or in a repository. The
LMS keeps only its hash and shows its first characters. To change a key,
create a new one, update the website, then revoke the old one. A school can
have five active keys.

## Staff API

Under `/api/school/crm`, signed in, module `crm`:

| Method and path | Permission | |
| --- | --- | --- |
| GET `overview` | crm.read | Counts for the Overview page |
| GET `leads`, GET `leads/:id`, GET `contacts/:id` | crm.read | Leads, one lead with its contact and timeline |
| POST `leads` | crm.manage | Add a lead (name, email or phone, intent, source, …) |
| PATCH `leads/:id` | crm.manage | Stage, owner, next step and due date, programme, age band, note |
| POST `leads/:id/activities` | crm.manage | `{kind: "note" \| "call", body}` |
| POST `contacts/:id/reviewed` | crm.manage | Clear the Check contact flag |
| GET `contacts/:id/export`, DELETE `contacts/:id` | crm.manage | Export, erase |
| GET `newsletter` | crm.read | Subscribers, queue, wording status |
| POST `subscribers/:id/bounced`, POST `subscribers/:id/unsubscribe` | crm.manage | |
| POST `jobs/:id` | crm.manage | `{action: "retry" \| "sent" \| "cancel"}` |
| GET, PUT `settings`; PUT `settings/emails/:key` | crm.settings | |
| POST `keys`, POST `keys/:id/revoke` | crm.settings | |

Demo schools refuse changes (409); support sessions can look but not change
(403).

## Running it locally with its own database

The CRM was built in the worktree `LMS_Worktrees/oak-ivy-lms` (branch
`oak&ivy_lms`) against the database `school_lms_crm_db`; its `.env.local`
files point the API at port 3041 and the web app at 3040.

```bash
npm run build -w @school-lms/api
# once: switch the CRM on for OAKIVY (soft launch) and the Oak & Ivy Demo
node apps/api/scripts/crm-local-setup.mjs --database=school_lms_crm_db --website=http://localhost:4321
npm run dev:api                              # API on 3041
npm run dev -w @school-lms/web -- --port 3040   # web app on 3040
```

Sign in at `http://127.0.0.1:3040` with school code OAKIVY,
`admin@oakivy.test` / `OakIvy@2026`, then open CRM. Without SMTP settings,
emails are printed in the API console (links included).

## Tests

`apps/api/test/crm.test.mjs` covers the module switch, keys, signup,
honeypot, limits, idempotency, confirm (once, used, expired, invalid),
the email series, restart safety, Day 7 in soft launch, unsubscribing
(scheduled emails included), the secrecy check on every email and reply,
draft wording in production, bounces and retries, leads with their timeline,
matching, export and erasure, and isolation between schools.
`apps/web/tests/navigation.test.mjs` covers the menu.
