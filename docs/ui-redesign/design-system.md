# ACADMAXIS design system

The look, words and rules for the school admin view. Other roles (teacher, parent, student)
use the same system later. The clickable reference is `admin-mockup.html` (Kit tab), with
`mockup.css` holding every token named here.

## Principles

1. **One LMS, many schools.** A school changes its theme only. Layout, parts, greys and status
   colours are the same for every school.
2. **Show less, link more.** No help sentence under titles or cards. One number per fact, shown once.
3. **Status is colour + icon + word**, never colour alone.
4. **Look in a modal, act in a modal.** No browser pop-ups (`confirm`, `alert`). No new page for a record.
5. **Layout follows the space it has** (container queries), not the window.
6. **No emoji.** Our own icon set only.

## Words we use

| Term | What it is |
| --- | --- |
| Shell | Sidebar + top bar + page. Same on every screen |
| Sidebar | Left bar in the school colour (or white). School block on top, nav, profile block at the bottom |
| School block | School logo, name (serif) and city. Same height as the top bar |
| Nav group | A sidebar heading that opens its pages (Academics, People, Operations, Finance, Insights, Administration) |
| Count badge | Accent pill on a nav item for things waiting (3 leave requests) |
| Profile block | Avatar, name, role and a sign-out button, at the bottom of the sidebar |
| Top bar | Command search, term chip, academic year, dark mode, notifications |
| Term chip | "Term 2 · Week 9 of 14" with a small progress bar |
| Command search | ⌘K search for students, pages and actions |
| Page head | One line: **Group / Title** on the left (group in grey), page actions on the right |
| Page actions | Main action filled, at the top right. At most one filled button per page |
| Tabs | Parts of one page (Directory, Enrolments). Counts sit on tabs, never beside the title |
| Hero banner | Home only: date, greeting, today's summary chips and quick actions |
| Quick actions | The six most used actions as tiles in the hero banner |
| KPI card | Label with icon, one big number, a short footnote, optional trend line or bar |
| Card | White box with a title row and a body. Cards in a row share a height |
| Needs-attention list | Rows of signal icon, text and one same-width button |
| Saved views | Pills above a table with a count each (All, Fee overdue, Low attendance, Withdrawn) |
| Table bar | Search, the 2–3 most used filters as filter pills, More, then Export at the right end |
| Filter pill | Our own dropdown: label + value + chevron. Highlighted in brand when set |
| More pane | Right side pane with the less used filters. Bottom sheet on phone |
| Selection bar | Tinted bar that takes the table bar's place when rows are ticked. Count, Select all, bulk actions, clear |
| Record table | Sortable, paged table. On phone each row becomes a card |
| Row actions | View, Edit and More as quiet icon buttons at the row end |
| Record modal | Centred, tabbed view of one record (student: Overview, Attendance, Fees, Results, Family, Activity), with Previous and Next |
| Step form | Two-pane modal: steps and a live preview on the left, one step on the right, a review step at the end |
| Confirm modal | Small modal that names what will happen. Replaces browser pop-ups |
| Status chip | Small pill with icon and word in one of five states |
| Toast | Short message at the bottom after an action, with an icon |
| Next-up strip | Calendar: the next four events as small cards above the calendar |
| Span bar | Calendar: one bar across all days of a multi-day event (exams, breaks) |
| Agenda | Calendar list view grouped by week |

## Theme

A school sets only these values. Everything else is fixed.

| Token | Greenwood Hills | Use |
| --- | --- | --- |
| `--brand` | `#07592f` | Sidebar, main buttons, links, active tab, charts |
| `--brand-strong` | `#043f23` | Gradients, hover |
| `--accent` | `#ffeb00` | Active nav marker, count badges, quick-action icons, avatar in profile block |
| `--accent-ink` | `#1c2a06` | Text on accent |
| Logo | school logo file | School block, hero watermark, sign-in |
| Sidebar style | School colour or White | Saved per school |

The Branding screen checks that white text on the main colour has a contrast of at least 4.5:1.
`--brand-soft` (10%) and `--brand-tint` (5%) are mixed from the brand colour, never chosen by hand.

### Fixed colours

| Group | Light |
| --- | --- |
| Page, card, card-2 | `#f2f5f0`, `#ffffff`, `#f7f9f6` |
| Text, soft text, faint | `#14201a`, `#59675e`, `#8a968e` |
| Lines | `#e1e7e1`, strong `#cad4cb` |
| Good | `#17703f` on `#e1f3e7` |
| Waiting | `#8f5600` on `#fdf0d3` |
| Problem | `#b3261e` on `#fbe6e4` |
| Info | `#1d5ea6` on `#e3eefb` |
| Inactive | `#56625b` on `#ecefeb` |
| Chart categories | `#0b7542`, `#2f6fb5`, `#c77700`, `#7a4fc0`, always in this order |

Dark mode has its own values for every token (see `.frame[data-mode=dark]` in `mockup.css`).
It is chosen, not flipped: the brand colour is lightened for text, surfaces are deep green-grey.

## Status

| State | Icon | Used for |
| --- | --- | --- |
| Good | check circle | Paid, Present, Approved, Enrolled, Published, Entered |
| Waiting | clock | Pending, Due soon, Half day, Below target, Late, Waiting for approval |
| Problem | alert | Overdue, Absent, Rejected, No leave filed, Above limit |
| Info | info | Draft, Today, On leave, Grade |
| Inactive | minus circle | Withdrawn, Not marked, None taken, Done |

Status colours are never used for anything else (not for a chart series, not for decoration).

## Type, size and shape

- Font: Manrope for everything. DM Serif Display only for the school name and the home greeting.
- Sizes: page title 25 px (21 on phone), card title 15, body 14, small 12.5, table head 11.5 capitals.
- Numbers use tabular figures. Big numbers: KPI 28 px, tile 22, headline 23.
- Radius: cards 18, modals 22, inputs and buttons 11–12, chips and pills full.
- Heights: button 40, small button 32, input 44, filter pill 38, top bar 62.
- Shadows: three levels only (`--shadow-1` cards, `-2` hover and menus, `-3` overlays).

## Layout

- Card rows are 4, 2+2 or 1 wide, never 3+1. Breakpoints on the app width: 1180, 1080, 900, 640 px.
- At 900 px the sidebar shrinks to icons. At 640 px it is replaced by a bottom bar (Home, Students,
  Fees, Attendance, More) and modals become bottom sheets.
- The sidebar's school block and the top bar share one height. The first nav item lines up with the page title.
- Page padding 20–24 px, 12 px on phone. Card gap 14 px.

## Parts and when to use them

| Need | Use |
| --- | --- |
| Look at one record | Record modal, tabbed |
| Create or edit with 4+ fields | Step form |
| Create or edit with 1–3 fields | Modal with one step |
| Approve, reject, record a payment | Modal with the facts needed to decide, then the buttons |
| Delete or undo-proof action | Confirm modal, red button with the exact word (Remove, Withdraw) |
| Less used filters | More pane |
| Done message | Toast |

- Buttons say what happens: "Add student", "Record payment", not "Submit" or "Add record".
- Buttons in one list share one width.
- Dropdowns are always our filter pill or themed select, never the browser's own list.
- No Columns button: tables show the columns that matter, and phone turns rows into cards.

## Tabs

- **Folder tabs** (chosen style B in `tab-designs.html`): the open tab joins the card below it,
  with a brand line on top and a filled count. Closed tabs sit in a soft tint.
- If a page needs a long scroll, split it into tabs. People do not scroll far.
- Tabs scroll sideways on phone; they never wrap into rows.

## List pages

Every list page has the same four layers, top to bottom:

1. **Folder tabs** (only when the page has more than one list).
2. **Filter pane**: its own card. Search, filter pills, the main button on the right.
3. **Summary tiles**: 3–4 numbers that matter for this list, each with a status chip
   (for example "Not timetabled 2", "No parent linked 1").
4. **Content panel**: its own card. A view switch when there is a visual view
   (Week grid or Coverage grid), then the table.

Workspace pages that keep their own list inside a card (Assignments, Leave, Invoices, Audit)
put their filters in a tinted tray at the top of that card, with the same filter pills.
Long events (a term-long online test) show once, under "Ongoing", never on every day.

## Tables

- Head: capitals, 11.5 px, grey. Click a header to sort (up, down, off); "Reset sort" in the footer.
- Show the columns that answer the next question: a student row shows class, attendance bar,
  primary contact and graded work, not just a name and number.
- Cells are never bare ids: people get an avatar, classes show "Class 10 · A" with the year
  under it, subjects get their colour dot, counts get a small bar against their maximum.
- First column: avatar + name + number. Money right-aligned. Status as chips.
- Footer: "Showing 1–10 of 1,240", Previous, page, Next.
- Ticking rows swaps the table bar for the selection bar in place, with a short fade.
  "Select all 1,240" appears when only a page is ticked.
- Clicking a row opens the record modal. Empty result shows a line and "Clear filters".

## Charts

- Every chart has a headline number and a comparison or target (dashed line).
- One colour for one series; status colours only to flag (below target in amber, late in red).
- Bars 24 px wide at most, rounded 4 px ends, 2 px gaps. Hover shows the exact values.
- Two or more series get a legend. Never two y-axes.
- Scales that do not start at zero say so under the chart.

## Icons

- Our own set (63 icons, Kit tab): 24 px grid, 1.7 stroke, round ends, soft fill at 16% of the line colour.
- One icon per meaning across the product (rupee = money, wallet = fees, attend = attendance).
- Icons take the current text colour, so they follow each school's theme.

## Words on screen

- Plain words, sentence case. "Fee overdue", not "Overdue Fee Records".
- Dates as "3 Dec", "Thu, 3 Dec", money as "₹14.2 L" and "₹1.63 Cr" in summaries, "₹18,000" in rows.
- Say how long: "84 days late", "In 2 days".
- The page title never repeats in tabs or cards. The school name shows once (sidebar).

## Motion

- 150–250 ms. Cards lift 2–3 px on hover. Numbers count up on first load only.
- Modals scale in, panes slide in, toasts rise. No motion on redraws after a filter change.

## Accessibility

- Text contrast 4.5:1 at least, in light and dark.
- Every icon button has a label. Focus rings use the brand colour.
- Esc closes overlays. ⌘K opens command search. Enter moves to the next step in step forms.

## Timetable and coverage

- Timetable is a week grid: time down the side, days across, breaks as a striped row.
  Each period card shows subject (its colour), class, teacher and room. Today's column is
  tinted; the current period has a brand ring. Clashes (teacher, class or room double-booked)
  turn the card red. Free slots show "Free" on hover and open the form with day and time filled.
- Teacher load and the subject legend sit beside the grid.
- Allocations open on a class × subject coverage grid: who teaches what, "Assign" in gaps,
  "Not timetabled" in amber.

## Forms

- Centred modal: header with icon tile, title and one line on what it is for, close button.
- Fields in two columns. More than four fields: steps with a step bar; "Next" checks the
  current step before moving on.
- Footer: Cancel or Back on the left of the main button; Save says what it saves.

## Calendar

- The grid gets the full width. Nothing sits beside it.
- A **Next up** strip above the grid shows the coming events as cards: date block in the
  category colour, title, time and class, and "On now", "Tomorrow" or "In 5 days".
- Multi-day events are one span bar across the days. Pending events are striped.
- Quick actions (Set holiday, Schedule exam, Schedule PTM) are outline pills under the toolbar.
- Category filters are pills; clicking one shows only that category.
- The selected day and approvals sit under the grid, side by side.
- Phone: day cells show dots, and tabs, pills and Next up scroll sideways instead of wrapping.

## In the app (admin view)

The real app follows this guide for the school admin only. Other roles keep the old look until
their turn.

| What | Where |
| --- | --- |
| All admin styles | `apps/web/src/styles/admin-ui.css`, loaded last |
| Scope | Every rule starts with `.app-shell[data-role="school-admin"]` |
| Icon set | `apps/web/src/components/icons/icon.tsx` (`<Icon name="students" />`) |
| Page and group icons | `apps/web/src/features/demo/admin-icons.ts` |
| Fonts | Manrope (text) and DM Serif Display (school name, greeting), in `app/layout.tsx` |
| Record lists and record modal | `academic-workspace.tsx` (`RecordView`) |
| Next up strip | `pages/calendar-pages.tsx` (`NextUp`) |

- Class names for new admin parts start with `ax-` (`ax-head`, `ax-tabs`, `ax-record`, `ax-chip`).
- The brand colour comes from the school's saved branding (`--primary`). Never write a green
  hex in admin CSS; use `--brand`, `--brand-strong`, `--brand-soft`, `--brand-text`.
- The accent (yellow) is fixed for now (`--ax-accent`). A saved accent per school comes later.
- The app uses a slide-in menu on phone instead of the mockup's bottom bar.
- On phone the top bar keeps one line: menu, search icon, school badge, bell.
- Markup changes are behind `role === "school-admin"`. Data, actions and routes do not change.

## Before a screen ships

1. Phone, tablet and desktop width, and 200% zoom: nothing runs off the side, no clipped text.
2. Light and dark mode.
3. A second school theme (Cedar Grove purple) to catch hard-coded green.
4. No emoji, no browser pop-ups, no count beside the title.
