# 2026-12-16 — My Forms screen (`/my-forms`) and its settings (`/my-forms-config`)

## What was asked
A screen that lists every form the logged-in profile has filled, newest first, in a table. View opens the dialog the
View Participants Form screen uses. Follow-ups: load by page, not everything at once; work on phones; no Queue and Workshop columns; a search
and a date range filter.

## What was built
- `src/app/Participants Profile Management/my-forms/` (ts, html, css) and the `my-forms` route in `app.routes.ts`.
- Reads `formsByClient` (database `firestore-forms`) where `profileid` = the logged-in profile, `date` descending.
- View uses the shared `app-form-overlay-view`, unchanged.
- `app.component.css`: at 480px and below the top bar shows the photo without the name (every screen).

## Why it is built this way
- **One page per read** (`limit` + `startAfter`), only when the page is opened. Pages already read are kept, so Previous
  costs nothing. Changing the page size starts again at page 1. The total is a Firestore count, not a full read.
- **Sorted by Firestore, so a form without a `date` would not be listed.** Checked read-only: all 25,774 production forms
  and all 612 test forms have one.
- **Index:** `profileid` asc + `date` desc is already live on production and starlabs-test. Nothing to deploy.
- **`getDocsFromServer`:** offline, plain `getDocs` answers with an empty page instead of an error.
- **Date range is a Firestore filter** on the same index. The end date counts in full (up to the next midnight).
- **Search matches the form name in the browser.** Firestore has no "contains", and searching only the open page would miss
  the rest, so the first search reads this person's forms in the date range once and keeps them. Production today: half of
  2,892 people have 4 forms or fewer, 99% have 50 or fewer, the most is 128. Without a search, still one page per read.
- **Queue and workshop names** are read on View, for that form only: just the dialog prints them.
- **Phones (640px and below):** each form is a card, name with the date under it and View on the right. The calendar opens
  as a centred dialog.
- **Why the top bar changed:** with the name it was 431px wide on a 375px phone. That pushed the settings button off the
  edge and stretched the page, so the View dialog sat to the right.

## Admin settings (`/my-forms-config`)
Plan: `specs/plans/2026-12-16-my-forms-config.md`. An admin picks All forms or Specific forms (a switch per template), one
setting for all participants. My Forms reads it first and lists, counts and searches only what is allowed.
- **Stored in `classify/myforms config`, default database** (operator's choice). `classify` already holds app settings, and
  its rules on production and test let signed-in users read and write it. A new collection would have been refused: those
  rules name each collection they allow. Any signed-in user could therefore write it; the route's roles limit the screen.
- **My Forms listens to the setting** (operator ask: change at once). A new setting reloads from page 1 and keeps the search
  and dates. Only the setting is live; the forms are still read a page at a time.
- **An offline "missing" document is not "no forms allowed":** the screen shows the error until the server answers.
- **No setting saved = no forms shown.** Safer than showing everything before an admin has chosen.
- **Ticks are kept while All forms is on**, so switching back restores them.
- **Deleted templates are not listed** (operator ask). One that was ticked before it was deleted stays visible to participants
  until the next save, which drops it.
- **More than 30 ticked:** Firestore takes 30 ids in one `in`, so there is one query per 30, merged by date then id. That is
  Firestore's own order, so the last document of a page is the right starting point for the next page in every query.
- **Index:** `formid` + `profileid` + `date` desc. Production had it; created on starlabs-test on 2026-12-16.
- **Shared form dialog** (`form-overlay-view`, also used by View Participants Form, the delivery dashboard and View
  Prescribed ATC): it opened blank when the template was gone (209 old production forms) or a read failed. It now says so.

## Needed before anyone can open them
`authGuard` looks routes up in the `dashboard` collection. In Route Configuration, on each project, add `/my-forms-config`
with admin roles and `/my-forms` with participant roles. Save the settings before opening My Forms to participants.

## Checked (local emulator, made-up data)
25 forms over three pages in date order, another profile's newer form not listed, View dialog, Previous, page size 25,
empty list. Search finds a form from the last page and pages its own results; range 1 to 15 Dec includes a form filled on the
15th at 6:30 PM; both together; Clear. List, pager, calendar and dialog at 360px, list on desktop. A refused read then Try
again was checked before the filters were added, not after. Not checked against real data or on a real phone. e2e:
hub `profiles/my-forms.spec.ts` (MFS-01..03, MFC-01), first run in CI.

Settings: nothing saved shows no forms; 3 ticked shows those 3; 44 ticked (two queries, forms with identical times across
them) gives 5 pages in exact order with none missing or repeated; search across both; All forms; ticks kept; old form
message, then a normal form opens; refused save keeps the changes; 360px.
Live, with both screens open: a save shows in My Forms within 0.2 s, for more and for fewer forms; on page 3 it returns to
page 1; during a search it keeps the search; setting refused, then Try again.

## Noticed, not changed
The `firestore-forms` rules on production and test let any signed-in user read every form. The screen filters by profile,
but the database does not enforce it.

**Revert:** delete the `my-forms/` and `my-forms-config/` folders and their two lines in `app.routes.ts`. The dialog
message is `overlayMessage` in `form-overlay-view`. The top bar is separate: the last
`@media (max-width: 480px)` block in `app.component.css`.
