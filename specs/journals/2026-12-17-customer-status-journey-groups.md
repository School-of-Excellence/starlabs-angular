# Customer Status by journey group — 2026-12-17

Operator: show the Segment Board's groups in the Customer Status card, the journey name when a journey is in no group; in the participant
list, journey counts above the list for a group, and clicking one shows its participants.

## What and why
- `JOURNEY_GROUPS` in `journeycoach.engine.ts` copies the Segment Board list (`segment-board.engine.ts`, `journeyGroups`). That file is a
  `@ts-nocheck` prototype script and its board does not apply the list to real people, so it is not imported. Two places to edit for now.
- **Names are matched without case, spaces or punctuation** (`!` = `i`). The recorded `journey` names differ from the list ('FTM with SLD CI',
  'CPM upgrade'). Added by hand: 'Launch Your Legacy' / 'Launch Your Legacy L2' (= LYL, see `validated/01-journey-and-products.md`), 'EI Solutions'.
- **Grouping is the last step**, after the Ecosystem / DFU and ASV / GSV filters, so totals are unchanged. A group whose journeys differ in type has no tag
  and shows on both type tabs with only that type's journeys.
- The popup's breakdown comes from the group row itself, so its counts always add up to the number clicked. Export follows the journey picked.

## Checked
Unit 101/101 (4 new). Real component and template with the loading step replaced by invented people: card, all filters, journey chips, ungrouped
journey, no-status list, dark, phone width. Not checked: real data, the exported file. No e2e yet (`jcd-sg-journeys`, `jcd-sg-all`, `jcd-sg-journey`).

## Noticed, not changed
The popup header keeps a light background in dark mode (`.dlg-hd` has fixed colours), so its title is unreadable. Older than this change.

## 2026-12-18 follow-up
Monthly Movement panel moved below the Subscription End / Customer Status / Delivery Modes row (operator's request); still loads only when scrolled to. Checked the card order in the made-up-data preview.

## 2026-12-18 — top date filter shown on the cards it changes
Traced which loaders read the toolbar window (`startDate`/`endDate`, `getUniversalDateWindow`): sales leads → Gross Sales, Assured Sales;
`onboardedtime` → Onboarding's "Onboarded this month" only; `subscriptionend` query → Subscription End's journey × month table only (its
This/Next/Prev/Total boxes use today's month); Ask AH / Love Letter → Ecosystem Health. Not filtered: AR Health, Participant Overview, Journey
Engagement, Customer Status, Delivery Modes, Participant Health; Monthly Movement has its own range. The Love pill in the toolbar also uses the range.
Each filtered card shows `topDateLabel` (engine `dateRangeLabel`: 'Dec 2026', '3 Nov – 17 Dec 2026', 'Last 7 days · …'); hooks `jcd-drange-*`.
Unit 102/102. Checked month, next/previous month, days and range in the preview (no database).

## 2026-12-18: Monthly Movement title and S.No

- Title is now just "Monthly Movement"; the "Ecosystem vs DFU" suffix was dropped at the user's request (the tabs already say Ecosystem / DFU).
- The metrics table has an S.No column (hook `mmv-sno`). S.No is pinned at left 0 and 44px wide, and the Metric column now sticks at left 44px, so the two stay side by side on horizontal scroll instead of overlapping.

## 2026-12-19: Monthly Movement and Customer Status agree

Trigger: Kalpana Sivakumar (active, journey uP! Continuity) was in Customer Status's uP! group but missing when the
Monthly Movement Journey filter was set to uP!, and the two tables' status counts disagreed.

Causes found:
- Monthly Movement's Journey filter had no groups, so "uP!" left out uP! Continuity and uP! Lite.
- Customer Status read `customerstatus` case-sensitively ('Active' fell out of every row) and counted only
  'discontinued'; Monthly Movement lowercased it and counted banned / late as Discontinued.
- Monthly Movement worked status out from subscription dates even for a period ending today, so someone saved
  as active with a past end date was Active in one table and Non Active in the other; people with no dates
  were left out of Monthly Movement only.

Changes (user picked all three):
1. Journey filter options are the Customer Status groups plus ungrouped journeys (`journeyGroupOptions`);
   a group pick expands to all its journey ids (`expandJourneyPicks`).
2. One status rule in `journeycoach.engine.ts`: `customerStatusOf` (trim + lowercase; banned / late =
   discontinued) and `statusJourneyIdOf` (status → its journey field). Customer Status uses both.
3. A Monthly Movement period ending today counts people by today's status and the journey that status is
   counted under (`mmStatusToday`, `MmRow.liveJourneyId`), dropping a journey missing from the journey list,
   exactly as Customer Status does. Earlier periods still use subscription dates, because the app does not
   record when a status changed.

Not changed: other cards (Participant Overview's Ecosystem / DFU active split) still compare `customerstatus`
case-sensitively. Checked by unit tests (3099/3099) and a dev build; not checked on real data or in a preview.

## 2026-12-19 (later): Monthly Movement status rows follow Customer Status in every column

User asked that the comparison table's status fields follow the Customer Status calculation. Active /
Non Active / Discontinued now use `mmStatusToday` (saved `customerstatus` via `customerStatusOf`, under
`statusJourneyIdOf`'s journey, journey must exist) in EVERY column, not only one ending today. The
subscription-date rule (`mmStatusOn`) is no longer used for counting; it stays exported and tested.

Consequence, told to the user: there is no status history, so past columns show today's status. The only
date used is `since` (earliest of subscriptionstart / lastsubscriptionstart): a period ending before it
leaves the person out, so a column does not count people who had not joined yet. A period ending today
ignores `since`, so it matches Customer Status exactly. Status rows' month-to-month arrows therefore only
show people joining, not people changing status. Unit tests 3100/3100, dev build OK; not checked on real data.

## 2026-12-20: Comparison matches Customer Status exactly

User asked that the Comparison tab follow the Customer Status logic and picked "today's status, both ranges".
`ac2768b9` (another session, 2026-12-19) had already made every column use the saved status under its status
journey, but it still left out of a past range anyone whose first subscription started after that range ended.
Comparison now sets `MmFilter.statusToday`, which drops that start-date check, so both ranges count exactly the
Customer Status rows (and Change is 0 on the three status rows). Month columns keep the start-date check.

Gotcha: my working copy still held the pre-`ac2768b9` versions of these files, so my first edit would have
undone that commit's drill-list and test changes. Restored the files to HEAD and re-applied only this change.
Checked by unit tests (3101/3101) and a dev build; not on real data.

## 2026-12-22: Journey filter follows the category; Subscription Extended in Comparison

- Journey filter only offers journeys of the category in force (Ecosystem / DFU tab, or Comparison's Category
  filter). Picks that the new category does not offer are dropped, so a hidden pick cannot keep filtering.
- Subscription Extended (Comparison only) reads `subscription extend log`. Each entry is a copy of the
  `participantjourneyproduct` doc BEFORE it was extended, plus `extendreason`, and nothing said WHEN.
  User chose: older entries count on the end date they replaced; from now on both Extend Subscription buttons
  (Participant Intelligence, Participant Analytics) also save `extendedat` and `extendedto`, and those count on
  `extendedat`. The list shows "Not recorded" for Extended On on older entries and reads their new end date from
  the purchase when it opens. A purchase extended twice counts twice (two extensions).
- Rules: Firestore rules are one catch-all match, so the client can read the log.
Checked by unit tests (3104/3104) and a dev build; not on real data or in a preview.

## 2026-12-22 (later): status on a day, for Customer Status's date filter and every Monthly Movement column

User: Customer Status should follow the top date filter, and Comparison showed the same status numbers for
every range (by design since `ac2768b9` / `478176de`: today's status everywhere). User picked "status on the
range's last day" for both.

Rule (`statusOn` in journeycoach.engine.ts, the one source for both):
- last day today or later: exactly today's saved status under its status journey (so the default "this month"
  view of Customer Status is unchanged);
- earlier day: the subscription they were on by then (current if it had started, else last). Active if it
  still ran that day, else Non Active, under that subscription's journey;
- saved discontinued / banned / late: Discontinued on every day since they started (no date is recorded);
- not started by then, or no dates: not counted.
Customer Status shows "Status · Today" or "Status · On <day>" (`jcd-drange-status`); ASV/GSV tab counts use the
same dated rows. The No status list stays today's. Monthly Movement's `statusToday` flag and the `since` check
are gone; every column (months and Comparison A / B) uses its own last day, and journeys missing from the
journey list are left out as on Customer Status.
Checked by unit tests (3110/3110) and a dev build; not on real data or in a preview.

## 2026-12-24: screen check with invented data (local emulator, project demo-mm)

Ran the unmodified dashboard against a local Firestore emulator with 65 invented participants. Counts matched the
hand-worked figures: Customer Status today, on 30 Nov and on 17 Dec; Comparison A / B; Category -> Journey; both
Subscription Extended lists. Fixed two leftovers of the dated status rule:
- the Customer Status popup (and export) for a past day showed today's saved status, so an "Active" list held
  "non active" people. It now shows that day's status, and the title carries the date;
- the ASV / GSV badge looked the status up case-sensitively; it now uses `statusJourneyIdOf`.
Found, not changed:
- Comparison: a range ending today reads the saved status, an earlier one reads dates, so Change is partly method.
  In the test data the real Active change was -1 (4 joined, 5 ended) and the screen showed +2. Waiting on the
  user's choice of end-date rule (272 discontinued / banned people in the 15 Dec export have a future end date).
- Gross / Assured Sales use one or() over purchasedate and date: Firestore skips a sale lacking either field
  (reproduced). In the June schema sample `date` was on 100% and `purchasedate` on 99% of sales.
- The popup title is unreadable in dark mode (`.dlg-hd` background is a fixed light colour).
