# Oak & Ivy demo school

Oak & Ivy Early Years (Dehradun) is a real client school on the server (`School.isDemo = false`, product `preschool`), filled with demo data for showing the client. It wears the school website's look (`branding.preset = "oak-ivy"`, `apps/web/src/styles/oak-ivy.css`).

## Sign-ins

Sign-in page: `/login/oakandivy` (school code `OAKIVY`). Password for all five: `OakIvy@2026`.

| Role         | Name                       | Email                 |
| ------------ | -------------------------- | --------------------- |
| School Admin | Ritika Negi                | `admin@oakivy.test`   |
| Teacher      | Neha Rawat                 | `teacher@oakivy.test` |
| Parent       | Ankit Sharma (child Anaya) | `parent@oakivy.test`  |
| Staff        | Ramesh Bisht (guard)       | `staff@oakivy.test`   |
| Vendor       | Rakesh Sharma (books)      | `vendor@oakivy.test`  |

The sign-in page lists these accounts only while `NEXT_PUBLIC_SHOWCASE=oakandivy` is set for the web app (`apps/web/src/features/auth/showcase.ts`).

## Demo data

`apps/api/scripts/oak-ivy-demo.mjs` creates the school through the API: one Nursery class (Seedlings) with 12 children, attendance, daily diaries, health, pickup, a van and route, fees, calendar events, messages, a leave request, support staff, and three vendors with orders and a chat. Dates follow today, so run it again to refresh them. Email and SMS are captured, never sent.

```bash
npm run build -w @school-lms/api
node apps/api/scripts/oak-ivy-demo.mjs            # (re)create the school with demo data
node apps/api/scripts/oak-ivy-demo.mjs --remove   # delete the school, its data and its demo accounts
```

Both refuse to run with `NODE_ENV=production`.

## Moving to real data

1. Run the script with `--remove`, and unset `NEXT_PUBLIC_SHOWCASE`.
2. Onboard the school from the Super Admin **Schools** page (product Preschool LMS, code `OAKIVY`, subdomain `oakandivy`), with the real School Admin's email.
3. Set the look: `School.theme.preset = "oak-ivy"` and the logo `apps/api/scripts/oak-ivy-mark.svg` (School Branding).

## The look

| Role                  | Feel                                                         |
| --------------------- | ------------------------------------------------------------ |
| School Admin, Teacher | White cards on a pale wash, cobalt and sun accents           |
| Parent                | The website's morning sky, clouds and hills; bigger, rounder |

Colours: cobalt `#2447D8`, sun `#FFC53D`, coral `#FF6B4A`, grass `#3FAE6B`, ink `#101A3D`. Fonts: Fredoka (headings), Nunito Sans (text), DM Mono (small labels).
