# School admin portal: UI and UX plan

Look and layout only. Data, routes, rules and saved records stay as they are.
Open `admin-mockup.html` in a browser for the clickable mockup (it sits next to this file,
with `mockup.css` and `mockup.js`). This plan matches mockup version 2.
The words, theme and rules are in [design-system.md](design-system.md).

## Scope

- Portal: school admin, Greenwood (K-12). Other roles reuse the same parts later.
- One LMS shared by many schools. Each school only changes its theme.
- Scanned 3 Dec 2026: 16 admin pages at 1440, 820 and 390 px, plus the code behind them.
- Theme used in the mockup: Greenwood Hills School, main `#07592f`, accent `#ffeb00`,
  logo `greenwood-hills-logo.png` (from greenwoodhillsschool.com).

## Findings

| Area | What is wrong today | Where |
| --- | --- | --- |
| Colour | 657 different colours in the styles; status colour used unevenly | `src/styles/*.css` |
| Repeats | Page title shown 3–4 times; school name 3 times; user twice | `page-header.tsx`, `dashboard-navigation.tsx` |
| Repeats | Dashboard draws fee collection 3 times and attendance 3 times | `school-admin-dashboard.tsx` |
| Text | A sentence under every title and card; Settings lists 54 modules | all pages |
| Tables | 40 hand-built tables, no shared one; no sort, pages or export | `pages/*.tsx` |
| Tables | Two columns stretched full width; actions are the words "View Edit" | `academic-workspace.tsx` |
| Filters | 57 dropdowns placed differently per page; no pane, no chips | `pages/*.tsx` |
| Search | Top search finds page names only | `dashboard-navigation.tsx` |
| Buttons | Main action sits in a different place on each page; "Save" looks secondary | `form-dialog.tsx` |
| Forms | One flat dialog; 23 browser confirm pop-ups; new student needs 3 forms | `form-dialog.tsx` |
| Charts | Mostly decoration: empty bars, same fact twice, no target or comparison | `dashboard/charts.tsx` |
| Responsive | 11 window breakpoints, no container queries; phone dashboard is 3,400 px tall | `src/styles/*.css` |
| Overlap | Floating helper and its bubble cover amounts and buttons | `chat-assistant.tsx` |
| Emoji | Found in 6 files | `chat-assistant.tsx`, `page-header.tsx`, others |
| Brand | School shows as initials "GP"; logo and accent colour unused | `branding-model.ts` |

Good news: no page scrolls sideways at any of the three widths.

## Owner notes applied in version 2

| Note | What changed |
| --- | --- |
| "Too simple" | Branded home banner, richer cards, 8 screens, dark mode, live search, toasts |
| Button sizes differ | Buttons in a list share one width |
| Add student too basic | Two-pane step form: steps on the left, live ID card, seat cards, review |
| Show important filters | Class, Section and Fees sit on the bar; saved views above; rest under More |
| Number beside the title | Removed. Counts stay on the tabs |
| Action buttons on home | Six quick actions in the home banner |
| Selection bar looked out of place | Tinted bar that takes the table bar's place |
| Profile and sign-out | Moved to the bottom of the sidebar; term chip in the top bar |
| Calendar too small | Full width, span bars, next-up strip, Month and Agenda views |
| Own icon set | 63 icons drawn for this product; they take each school's colour |

## Rules

1. One title per page. Tabs and cards never repeat it. Trail is group, then page.
2. School sets logo, main colour, accent and sidebar style. Layout, greys and status colours are fixed.
3. Five status states: good, waiting, problem, info, inactive. Icon + word + colour.
4. Main action top right of the page, filled. One filled button per page or dialog.
   Buttons in a list share one width.
5. Table bar: saved views on top; then search, the 2–3 most used filters, More;
   one Export menu at the right end. No Columns button.
6. Less used filters open in a side pane (bottom sheet on phone). A filter in use is highlighted.
7. No help sentence under headings. Use an info hint when needed.
8. Each chart has a headline number, a target or comparison, and hover detail. No fact twice.
9. View opens a centred, tabbed record modal. Create and edit open a modal.
   Long forms go step by step with review.
10. Card rows are 4, 2+2 or 1 wide, never 3+1. Cards in a row share a height.
11. Layout follows the content width (container queries), not the window.
12. Our own icon set, one icon per meaning, no emoji.
13. Page head is one line, "Group / Title". No count beside it; counts sit on tabs and saved views.
14. Light and dark mode use the same parts and the same school colour.

## Page types

| Type | Mocked screens | Admin pages that reuse it |
| --- | --- | --- |
| Overview | Dashboard | Dashboard, Performance Analytics, Marketing Insights |
| Records list | Students | Academic Years, Classes, Subjects, Allocations, Teachers, Students, Parents, Announcements, Audit Log, Leads, Recruitment |
| Workspace with tabs | Fees, Attendance, Leave, Exams, Calendar | Fees, Leave, Exams and Results, Attendance, Timetable, Calendar, Communication, Assignments, Data and Privacy |
| Step form and settings | Add student, Branding | All add and edit forms, Bulk Import, School Branding, School Settings |

The mockup also has a Plan tab and a Kit tab (theme, status colours, buttons, all 63 icons).

## Build order

1. **Foundation.** Tokens, school theme, light and dark, our icon set, shared parts: page header,
   table bar, table, filter pane, status chip, modal, drawer, stepper, toast, chart parts.
2. **Shell.** Sidebar with logo, top bar with real search, helper in the top bar, phone bottom bar.
3. **Dashboard.**
4. **Records lists.** Nine pages share `AcademicPage`, so one change restyles all nine.
5. **Workspaces.** Fees, then Leave, Results, Attendance, Calendar, Communication.
6. **Forms and admin pages.** Step forms, Bulk Import, Branding, Settings.
7. **Check.** Every page at phone, tablet, desktop and 200% zoom. Then teacher, parent, student.

## Does not change

- Stores, models and seeds in `src/services/`, routes, and the tests in `apps/web/tests/`.
- The step form saves the same three records as today: student, enrolment, guardian link.
- The Students list only shows data that already exists (class, guardian, attendance, fees).

## Open decisions

| Topic | Question |
| --- | --- |
| Sidebar | School colour (default in the mockup) or white; the mockup lets each school pick |
| Theme values | Accent colour and sidebar style need two new saved values per school; the only non-visual change |
| Students columns | Keep the richer row, or name and number only |
| Phone (parked) | Owner: phone users get the mobile app, so the web phone layout is low priority. Later, if needed: no sideways scroll (Leave, Students, Exams), tables as cards, tab strips scroll |
| Student age (parked) | Needs an optional date-of-birth field; owner: later |
