# 2026-12-19 — Opportunities Dashboard (live build)

## What was done
- Built `src/app/Journey Onboarding/opportunities-dashboard/` (types, engine, data service, component) from the Opportunities artifact. The artifact itself is gone ("Page not found"), so the UI was rebuilt from screenshots saved in an earlier session.
- No existing component, route or database data was changed. Operator adds the route.

## Why it is shaped this way
- **Pure engine + thin service.** Every rule lives in `opportunities.engine.ts` with no Firestore/Angular import, so numbers can be re-derived and tested off-line and the Excel analysis (18 Dec) can be reproduced from the same rules.
- **Same-dates comparison for the upgrade pattern.** Comparing upgraders' pre-upgrade window to others' *last* 90 days made WhatsApp/notification noise look like a pattern; comparing over the same dates (weighted per upgrade day) removes that.
- **15% share instead of the agreed 50%.** With 50% the pattern was empty (upgraders look like everyone else; 110 of 137 upgrades were the 1–2 Oct FTO → EI Solutions batch). 15% / 1.2× is a named constant and is spelled out in the screen's footnote.
- **Downgrade from tickets, not behaviour.** Only 3 downgrades in 90 days — too few for a behaviour pattern. Finance & Accounts tickets are ~2.1× as common before a downgrade, so ticket category + wording is the signal.
- **MyOperator counted as JP.** Caller ids (e.g. `68cd2bda107e5518`) match no `profile_data` field, so sales vs. non-sales cannot be separated; the screen says so.
- **Writes.** Only the New log dialog's Save writes, to `healthtracker_activity` (same shape as Journey Coach Health, plus `source: 'opportunities-dashboard'`).

## Gotchas found
- `tsconfig.app.json` only type-checks what `main.ts` reaches — an un-routed component is silently skipped by `tsc --noEmit`. Checked it with a scratch tsconfig + `ngc` (strictTemplates on): clean.
- Field names: event requests use `doccreateddate` (no `eventdate`), health activity `timestamp` (not `created`), video ask `uploaded`.
- `/opportunities` route is already the journeycoach-opportunities screen.

## Browser check on live data (read-only)
Temporary local route (no `authGuard`, removed afterwards; `app.routes.ts` restored from git). Loads in ~25 s.
First numbers: 95 expected upgrades (pattern from 136 upgraders: Video Log, Event attended, Phone call, Workshop, uP! Live, Ticket),
109 expected downgrades (44 Strong), 561 going quiet (25 d), 646 no engagement planned, 4 live now / 73 in 12 h. Save in New log never pressed.

Fixed during the check:
- **Missed touchpoints counted as done in the pattern** (391 missed events counted as "Event attended"; missed appointments put "Appointment" in the pattern). `tpsIn` now drops `missed` as well as `planned`.
- **Bootstrap class collisions**: `.card` (forces body text colour → dark text on dark cards), `.badge`, `.mark`, `.btn-primary`. Renamed to `opd-*`. Headings scoped under `.opd` (global `h1` colour/font).
- **"−2 days from joining to upgrade"**: `purchasedate` is overwritten by the upgrade sale, so it is not a join date. Flow time is now measured from the flow's first step; the About row is labelled "Current plan since".
- Best next step needs ≥ 10 people (`MIN_STEP_PEOPLE`); map titles no longer repeat the type; New log pre-fills the signed-in name via `guard.username(uid)`.

Why 109 ≠ the Excel's 36: the Excel looped only over the ~190 people in the operator's Google Sheet; the screen uses the whole base with the same rule.

## Pending
- **Access entry:** the route's `authGuard` reads the `dashboard` collection; without an entry for `/opportunities-dashboard` it shows "No roles or profiles configured". Operator adds it (not done here — no DB writes).
- Route line (operator): `{path: 'opportunities-dashboard', loadComponent: () => import('./Journey Onboarding/opportunities-dashboard/opportunities-dashboard.component').then(m => m.OpportunitiesDashboardComponent), canActivate:[authGuard]},`
- e2e coverage (`opd-` hooks are in place) before any push.

## 2026-12-20 — Expected upgrades jumped 95 → 160 overnight

Same code (no engine change since 4882faf5). The upgrade pattern is rebuilt from data each load:
yesterday 136 upgraders gave 6 types (incl. Ticket) → need 5 of 6; today 134 upgraders, Ticket fell
under the share/lift cut-off → 5 types → need 4 of 5, so 65 more matched. Other tiles stable
(108 / 565 / 640 / 5). Proposed fix (drop Ticket from the upgrade pattern for stability) — operator
chose to keep the rule as is.

## 2026-12-21 — Caller and team on calls

Journey-map calls now show "Called by <name> · <team>". MyOperator calls resolve `calledby` through
`profile_data.myoperatorid` (as the Calls Record screen does); logged coach calls resolve `actorUid`
through `profile_data.user_ref`. Team = the member list holding the caller's profile id, `sales_teams`
first, then the ticket system's `teams`; neither → "No team set". Resolved at load, so it is the
caller's team today, not at the time of the call. Appointments (JC / onboarding) are not covered.
Strict ngc compile clean. **Not yet checked on live data** (browser signed out): confirm the name field
on `teams` docs (code tries team / name / teamname / title) and how many callers have a team.

## 2026-12-21 — Faster first load

Operator: the page works but takes too long to load. Causes: reads ran in three waves, nothing showed until
all of it was done, every visit started from zero, and `expectedUpgrades` blocked the page for ~1.4 s.

- All reads start at once; each 180-day read is six 30-day slices side by side (`docsSince`). Same documents,
  same order, same read cost: the old and new loaders gave identical LoadedData on 3,528 generated
  participants / ~51k docs.
- The participant list shows as soon as `participant metadata` is in; tiles show "…" until the rest arrives.
- `opportunities.cache.ts`: last complete load kept in IndexedDB (`opd-snapshot`), keyed project|uid, one user
  at a time, 24 h, never the live plays. Shown at once, then replaced by fresh data. Not saved when a read
  failed. It is personal data on the device and is NOT cleared at sign-out (another user cannot open it).
- `expectedUpgrades` counts each touchpoint once as a range of upgrade days: ~0.1–0.2 s, identical results.

UI states checked in the browser with mocked data. **Real load time not measured** (browser signed out).
The web SDK always downloads whole documents, so the first visit is still bounded by data size. If that is
still too slow: a scheduled function that writes a small daily summary for this page to read.

### 2026-12-21, later — reads only the fields it needs

Operator: still too slow (the preview was still building the change above at that point). An earlier signed-in
load on localhost spent ~20 s on participants alone: the SDK downloads whole documents and `participant
metadata` docs are large. `opportunities-light-read.ts` now reads through REST `runQuery` with a field mask,
as participant-directory-light.ts does; each read falls back to the SDK if it fails. **When a rule needs a new
field, add it to that read's field list, or it is silently missing.**
Checked on a local emulator (demo project): light and whole-document loads gave identical LoadedData, 49 light
reads, 0 fallbacks. Each load prints seconds per read in the browser console. Real time not yet measured.

## 2026-12-21 — Pattern rows open their people

In every box, tapping a pattern row (e.g. "uP! Live › Video Log › Workshop · 18") lists exactly the people it
counts, contacted or not, above "not contacted yet". Tapping again closes it. The row carries its own pids, so
the list cannot disagree with the number. New hooks: `opd-path-row`, `opd-path-people`. Checked in the browser
with generated people: every row's list matched its count.

## 2026-12-21 — Status pills filter the participant list

Tapping Active / Not active / Locked / Defaulted / Discontinued shows those people in the participant list
(same button again, Total, or "Show everyone" clears it). Focus = Active. Works with the journey filter. Hooks:
`opd-status-pill`, `opd-status-focus`, `opd-status-total`, `opd-status-clear`. Checked with generated people.
Open point raised with the operator: EiFlix / Solar Voice plays do not count as "their own activity", so
someone who is live now can also be in Going quiet.

## 2026-12-21 — Route now checks roles

Operator reported others could not open the page. Cause: the page is only on `manoja-development`; the menu
entry lives in the shared live database, so the live site lists a page it does not have yet ("Invalid URL").
Separately, the route had no guard, so its roles were ignored. Added `canActivate: [authGuard]`, same as the
other screens. Checked: signed out goes to login with returnUrl. Not checked with real accounts per role.
Still open: getting the page to `development` / `production` (whole-branch merge conflicts with both).

## 2026-12-21 — Live now: "Not in a box" reworded

The operator found the label unclear. A live person in none of the four boxes now shows "Nothing urgent" when
Active, otherwise their status (Going quiet and No engagement planned only cover Active people, so "not in a
box" said little about the rest). The filter chip is "Everyone else". Wording only; counts unchanged.
Compiled; not seen in the browser (the page now needs a sign-in).

## 2026-12-21 — "Video Log" is now "Video submitted", with what it was for

The old name was mistaken for the queue's "Post Video Log" stage. It is any `participantvideoask` upload. The
journey map now reads "Video submitted · <queue / event / workshop / product name>". The link comes from
arenaevent, queueref, workshopref or productref, looked up by id in every list because `arenaevent` does not
always point at an event. Legacy `eiflix workshop` links show "workshop (name not found)". Two small reads added
(`queue generation`, `products`). Counts and rules unchanged; saved-copy VERSION is 2. Checked on the local
emulator with every kind of link; not yet on live data.

## 2026-12-21 (later): twelve operator requests

- **Communication hold** = `profile_data.deliveryonhold === true` (the flag every send path already honours). Tag in the tables, live rows and detail.
- **Live now chips are built from the tags on the rows** (`liveTags()`), as live / last 12 hours, so chips and rows cannot disagree.
- **Video → queue stage**: a queue stage lists its video questions in `stageproperty[stage].actionresource` (`arenavideoask` refs), matched on `participantvideoask.videoaskid`. `stageproperty` is large, so only queues with a submitted video are read. Videos with no link use their question's `eventref`.
- **Event names**: `event participation request.eventref` can point at a queue or a workshop, so the id is looked up in every list (also the legacy `eiflix workshop`). Touchpoint `type` is unchanged, so patterns are too.
- **Planned chip** only on future items. Missed is red (dot, title, text); Problem took maroon.
- **Pitch 2-year bonus**: active, `pp_totalpaid >= pp_totalpurchasevalue`, `subscriptionend` 2-12 months away. No field says "bulk payment"; paid in full with months left is the closest fact on record.
- **Add-on requests**: unapproved sale with `addons`, or a ticket naming an add-on, not bought since. No participant-side request collection was found in the code.
- **Successfully revived**: after a downgrade only an upgrade counts, because a downgrade can write a `new` sale for the smaller journey. Pattern = touchpoints between going down and coming back.
- **Add-on and new sales are kept out of touchpoints** (`otherSales`), otherwise they would join the upgrade pattern.
- **Fix: downgrades are now dated by `salesleads.date`**, as monthly-movement and the journey coach dashboard do. `purchasedate` is the original purchase, so recent downgrades were missed and those people could stay in Expected downgrades.
- **Income** = `pp_totalpaid`. The operator has not confirmed this reading.
- Checked: ngc; emulator (light = whole reads); rule tests on made-up people; screen with made-up people. Not checked on live data. e2e coverage for the `opd-` hooks is still missing.

## 2026-12-22 — tiles folded into chips; add-on, bulk and income from their real sources

**Asked:** no extra top boxes (2-year bonus and add-on requests inside Expected upgrades; Successfully revived a chip
inside Expected downgrades); Live now / last-12-hours counts open their list; Events chip on the journey map; add-on
requests from the StarLabs request screen; bulk = only people who made a bulk payment; income = the participant's own
income, wherever it exists (cloud functions checked too); no All participants list by default; revived "not showing".

**Done / why:**
- Tiles: `upAll` (pattern + bonus + add-on + new "Upgrade requests") and `downAll` (from tickets + revived). The tile
  counts each person once; chips pick one group. Group keys stay as before, so suggested actions and live tags still work.
- Revived "not showing": root cause was `boxPaths` keeping only the top 5 patterns — 19 of 27 revived people were
  reachable, 8 were in no row. All patterns now, behind "Show all N patterns".
- Add-on / upgrade requests: the screen is Event Participation Confirmations. Its `participantBucket` rule is copied
  (not imported: it lives inside that component) over `event participation request.status == 'requested'`, arena
  events' `eligibility`, product owners (`participantsproduct.status == null`), `big cohorts`. Requests for events that
  ended over 30 days ago are dropped: 107 of the first 271 add-on asks were for a July event.
- Bulk: Watson `ParticipantPayments.p_type == 'bulkpayment'` (the field Sales CRM's Bulk Payments Tracker uses),
  joined via `salesleads.watsonparticipantid` (88 of 89 Watson payers matched; 83 on the dashboard). Pitch 2-year bonus
  = bulk payer + active + ends in 2–12 months (7 today). "Paid in full" is no longer the rule.
- Income: no salary field anywhere in StarLabs, Watson or the cloud functions (salescrm-cloudfunction `basesalary` is
  staff pay). Sources found: Sales CRM `person.annualincome` (has `profileid`; 610 of 3,531 participants) and 10
  StarLabs forms with an income question (2,016 participants). Form submissions average 144 KB, so forms are read per
  person when their journey opens; the lists show "In a form". The old "Income" column is now "Paid so far".
- Watson and Sales CRM are read without a sign-in token, as `watson-purchases.ts` already does through the SDK.

**Surprise:** `ng serve` (development config) points Watson and Sales CRM at their TEST projects while StarLabs stays on
production, so locally bulk and income are empty. Production / preview builds use production. Checked on screen by
loading production Watson + Sales CRM into the local tab from the console (no code change).

**Checks:** ngc strict clean; rule tests pass (bulk-only bonus, event add-on asks, upgrade requests); live data on
localhost: tiles 222 / 134, chips 50 / 7 / 166 / 25 and 111 / 27, revived rows cover all 27, live 12h list 26 rows,
Events chip filters the map, form answers shown with form and date.

**Pending:** e2e for the new `opd-` hooks; commits not pushed; PROGRESS.md rewrite.

### 2026-12-22 (later) — Upgrade flows removed, status strip on top
User asked to remove the Upgrade flows section and place the Total / status strip at the top. The flows computation
(`upgradeFlows`) is no longer called from the component; the engine function stays. The user said the strip's look
also changed in their design, but the design link (artifact RtfBs1wmKwky4VKy44Q1QK) shows "Page not found" even in
their signed-in Chrome, so only the position changed; screenshots asked for.

### 2026-12-22 (later) — status strip as a whole-dashboard filter; Going quiet taken apart
From the user's screenshots of the design: the strip is customer status (Active / Not active / Discontinued) ×
finance status (Clear / Locked / Defaulted), multi-pick, and the pick narrows EVERY tile, list and live row
("Whole dashboard showing: … (N participants)", Clear filter). Starts on Active · Clear + Locked, as in the design.
- `Person` gained `cust` / `fin` (cache VERSION 4). `PersonStatus` stays for the Status column.
- Going quiet, No engagement planned and Pitch 2-year bonus now take `cust === 'Active'` (locked / defaulted too):
  before, "Active" meant active AND clear, so the design's "Active · Locked" quiet chip could never be non-zero.
- Going quiet panel: how long (25–34 / 35–44 / 45–59 / 60+ days since their last own activity; none in 180 days →
  60+), why (missed something booked after that vs no plan), last thing they did with average days quiet. Every
  count opens its list. The "Quiet for" picker is gone (fixed 25 days; the bands show the rest).
- Bug found by the new test: `lastOwn` counted a MISSED event as the last thing they did, while Going quiet's own check
  ignores missed ones. Fixed to ignore missed.
Live (localhost, default pick): 1,211 shown; quiet 732 = 577 clear + 155 locked; bands 147/38/31/516; no plan 607,
missed 125. All rule tests pass; ngc clean.
- Status mapping confirmed by the user: Active / Not active = `customerstatus`; Locked / Defaulted = `financialstatus`;
  Clear = financial status neither locked nor defaulted. Checked the real values: customerstatus also has banned (26),
  none (5), late (2), blank (1) — these used to fall into Not active; now a separate "Other" group (34), shown only when
  non-empty. `customerstatus 'non active'` is the literal value for Not active. Cache VERSION 5.
- Going quiet → "Last thing they did" lists now have a "What they did" column (the event / workshop / video name, its
  date and days ago, from `lastOwn`), and every participant table has an S.No column.
- No engagement planned panel: rule re-checked (active, nothing booked from today on, no monthly plan this month) and
  given a breakdown like Going quiet: when something was last set up for them (≤30 / 31–60 / 61–90 / 90+ days),
  whether they still do things themselves in the last 25 days, and the last thing set up for them with average days.
  "Set up for them" = bucket 'planned' or an appointment (attended, missed or cancelled). Lists get a "Last set up for
  them" column with Attended / Did not attend / Cancelled. Live: 797 → 658 had nothing set up in 90+ days (371 nothing
  in 180), 636 are quiet as well.
- Status strip: ticking or unticking a filter opens the matching participant list directly under the strip (moved up
  from below the panels); Show list / Hide list beside Clear filter.
- Expected upgrades re-checked: rules sound; Pitch 2-year bonus is 0 on localhost only because dev reads Watson TEST
  (prod gives 7). Panel gained: what they asked to join (event × upgrade/add-on, people; one person can be under
  several), "no event request" (pattern / bonus / sale / ticket), when their journey ends (≤3 / 3–6 / 6–12 / 12+ months,
  no end date), journey they are on now. Pattern rows stay for Everyone / Pattern match / Bonus only (they explain
  nothing for request-based groups). Live: 199 → 159 asked to join an event, 40 not; 9 end within 3 months.
- Expected downgrades re-checked: rule sound (Finance & Accounts or cancellation-category ticket in the last 90 days,
  no downgrade since; Strong = cancel/refund/pause/afford words or a cancellation category). Panel gained: what they
  are asking for (theme of their strongest ticket: cancel/exit/refund, pause or stop EMI, can't afford, EMI or payment
  question, other), when they raised it (30-day bands — first cut used 91–180 which can never fill: the rule only looks
  back 90), has the team reached them (14 days), ticket category (only when more than one). Lists get a Ticket column
  (#, category, date, text). Successfully revived: how they came back (cancelled/downgraded × bought again/upgraded)
  and how long they were away. Live: 99 from tickets → 24 cancel/refund, 18 pause EMI, 42 payment questions, 15 other;
  48 not reached; revived 25 → 12 cancelled then bought again, 8 cancelled then upgraded, 5 downgraded then upgraded.
- User: the page opens on Active · Clear (not Clear + Locked) with that participant list already open (1,027).
- Live now re-checked. Bug: "live" (a heartbeat in the last 45 s) was decided once at page load and never again, so
  after a minute the tile and list were wrong both ways. Now only the play logs (`content analytics`, last 12 h, field
  mask) are re-read every 60 s (skipped while the tab is hidden or a full load runs), plus a "Check now" button and
  "last at hh:mm". ~7 s per check on localhost. Also: rows with no box were labelled by the old combined status; now
  "Nothing urgent" for any active person, else "<customer> · <finance>".
- Participant list moved from under the status strip to under the tiles (below an open tile's panel, if any).

## 2026-12-23 — new filter layout and coach filter

- User sent a mock of the filters. Status strip (combined status × finance chips, several at once) replaced by separate
  rows, one pick each: All / Active / Non-active / Discontinued; Finance All / Clear / Locked / Defaulted; All / Eco /
  DFU in the header (replaces the uP! / CPM / LYL / BIG drop-down); "Viewing <coach>" on the right; Show list, Clear
  filter, "x of total". Theme is one icon button. Still opens on Active · Clear with the list open (22 Dec request).
- Every number = people that option would show with the other filters as they are.
- Eco / DFU = `journey.type`, same rule as Journey Coach Health `classifyJourneyType` (FTO and other types only in All).
- Coach list = `users_roles` with `journeycoach == true`, same as Journey Coach Health. No coach = `coachedby` empty.
  Somebody whose coach no longer has the role is under neither (same as that screen). Details show "No coach".
- Pattern match "50% → 70%": it was already 70% (`MATCH_THRESHOLD = 0.7` since the first commit). Nothing changed;
  checked with a boundary test (6 of 10 out, 7 of 10 in).
- Browser snapshot VERSION 6. Checked with ngc, the rule tests, and the component rendered with made-up people (light,
  dark, 390 px). NOT yet checked against live data: localhost was signed out.
- Expected upgrades: "What they asked to join" is folded until its heading is clicked (heading shows how many events); folding it closes a list opened from it.
- Live check after sign-in (3,532 people): Eco 1,628, DFU 379, other or no journey type 1,525 (none of them active); 22 coaches; 2,105 with no coach (38 active); 26 whose only coach has no journey coach role. No end date: 2,276, none active; no active person is past their end date.

## 2026-12-24 — Installation Event in the top filter

- User's new mock shows "Installations" and "Event" at the top; they said it is one group. Added one option, Installation
  Event = journey in the existing "Installation Arena" group (DEEE, Winning Heart, CTD Live Event; `journeyGroupOf` in
  journeycoach.engine). These people leave DFU. Not used: participant mode "Installation Event Mode" (what they are doing
  now, not what they bought). Snapshot VERSION 7. Live count not checked: localhost was signed out.
- The same mock has more that is NOT built (not asked for in words yet): Calendar requests tile, journey-group row and
  start/end date range inside Expected upgrades, "Why we expect an upgrade".

## 24 Dec 2026 (later): the rest of the new mock, and the `manoja-release` branch

- **Calendar requests** tile: people with an open event request who are also in Add-on requests or Upgrade requests. It is a view of those two groups, so the same people stay in Expected upgrades. A row names every event the person asked for.
- **Journey group** (All, uP!, CPM, FTM, B!G, Other) narrows the open Expected upgrades panel only; the tile keeps its total. FTM includes LYL, as on the Segment Board.
- **Start date – End date** lists whose journey ends between two days, both included, inside the chosen journey group.
- Panel order now follows the mock: live band, journey group and end dates, "What they did, in order", then "Why we expect an upgrade".
- "successfully revived" left the downgrades tile (the mock has only "from tickets"); Revived is still a group inside that panel.
- **WHY the Installation Event names are listed in this folder:** they came from `journeycoach.engine.ts`, which only has them on `manoja-development`. Importing it would drag the Journey Coach dashboard onto the release branch. If the Segment Board list of "Installation Arena" journeys changes, change `INSTALLATION_EVENTS` too.
- E2E: hub repo branch `test/opportunities-dashboard` (OPD-01..15, all passing on the emulator against `manoja-release`). Not covered: 2-year bonus and Sales CRM income, which the emulator build does not have.
