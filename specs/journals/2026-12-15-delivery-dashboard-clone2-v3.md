# Delivery dashboard clone2: v3 design, person panel, DD2 e2e

**Done.** `/delivery-dashboard-clone2` follows the "Delivery Dashboard v3" design: tables, fonts, person panel on
stage cards, Utilisation this week, hours as used of given + %, weekly colours. Hook prefix is `dd2` (`ddc` stays
with `/delivery-dashboard`). Suite: `journey/delivery-dashboard-v3.spec.ts` in starlabs-e2e-tests.

**Why it is built this way**
- Open lists are snapshots (`v3Inline`, `v3L`), so `v3RefreshLists()` rebuilds them when appointments arrive.
  Without it a list opened early kept saying "Not assigned".
- Popups and the panel start at `v3Top`, the bottom of the app toolbar. The toolbar paints above page content
  whatever z-index the page uses.
- "Hours given" = this week's `availability` blocks; "h a day" = given / 5.
- The DD2 seed has its own priority-mode product, because stuck now needs ongoing + priority mode + more than 7 days.

**Surprises**
- A new route needs an access record per environment: `authGuard` denies routes without one, admins included.
- `delivery-dashboard-stuck.spec.ts` (DDC-STK, DDC-FLT) also fails without these changes: its seed predates that rule.

**Pending**
- Assign specialist, multiselect and "+ Assign": deferred by the operator.
- The panel's stage-card click needs a check on real data; the emulator has none of the four stage-board products.

## 2026-12-16 — five reported data mismatches (clone2 only)

- **Stages blank from Request on:** a Critical Support ticket's `status` is an object (`{ status, date }`); the Request card called
  `.toLowerCase()` on it, the template threw and Angular stopped drawing every later column. Reproduced on the emulator.
  `stageCardStatus()` now reads both shapes.
- **Stages placement** only knew this calendar month's sessions. It now uses all sessions of the ongoing enrolments
  (`ensureStageSessions`). Forms load in separate chunks (`ensureStageForms`), so one failure no longer loses all of them.
- **In delivery missing people:** built from the latest record per person and product, so a newer open cycle hid the ongoing one.
  Now every ongoing enrolment. Ongoing people with customer status blank / none / late are kept; discontinued / banned are not.
- **Pre-process** was "went ongoing in the period". Now status `started` only (no enrolment has it, so 0). `funnel.started` is
  unchanged because the Init→start average reads it.
- **Ongoing date:** booking from Stages sets `ongoing` without `statusdate.ongoing`; falls back to started, then first attended session.
- **Specialist:** host of the most recent non-cancelled session, not every host ever.
- **Stuck:** Initiated date, Subscription end date and Notes added to the flag list and the Participants tab (shared `v3StuckCells`).
- Tests: DD2 emulator suite 11/11 (DD2-11 new). Not checked against live data on screen.
- Open: the ⚠ in the pipeline compares Eligible (not started only) with all stages, so it shows on almost every product.

## 2026-12-17 — EI sequences, default products, eligibility reasons (clone2 only)

- **EI Solution stages** are built from `productToDeliverySequence` (forms, VideoAsks, appointments per delivery option), not from
  fixed column names: a sequence changed in Product Delivery changes the board. People follow `participantsproduct.deliverytype`;
  empty or unknown goes to the first option of their product. No sequence set up = the old fixed columns. The VideoAsk loader is
  shared with CTD (`fetchVideoAskSteps`).
- **Default filter** = the screen's own `products` list (six DFU products). Change that list to change what opens.
- **Why not eligible**: `eligibilityChecks()` decides Eligible / Not eligible AND gives the reasons, so they cannot drift apart.
- **Surprise:** product cards can carry the short name ("Critical Support"), the full one ("WiSH Diagnostics And Implementation") or a
  group ("EI Custom Solutions"). Compare through `matchesConfigured()`; a plain equality hid the Critical Support stage button.
- Weekly Report moves to a product in the filter when its own one leaves it.
- Tests: DD2 emulator suite 14/14 (DD2-12, 13, 14 new). The real EI sequences have not been seen on screen yet.

## 2026-12-18 — delivery phases, Snooze mode, How fast, EI versions (clone2 only)

- **Phases** (`v3Phase`), for initiated / started / ongoing enrolments, first match wins: Snooze mode (`participantsproduct.mode`
  Snooze Mode) → D&I (any non-cancelled, non-welcome appointment booked or attended; an untyped one counts) → Pre-process (their
  delivery sequence has forms / VideoAsks before Diagnostics; status started always) → Initiated (under Yet to start).
  Pipeline columns, their lists, the Participants tab and the In delivery split all use it, so they agree.
  The sequence of each product comes from `productToDeliverySequence` (read once), picked by `deliverytype`, else the first option.
- **Paused → Snooze mode** column (`dd2-v3-pipe-snooze`).
- **How fast**: initiated → first appointment booked (`appointments.created`, earliest) → completed. Operator chose the booking
  time, not the appointment time. Backward spans are dropped.
- **EI**: version buttons come from the EI Solution product only ("Version 1", "Version 2 (VideoAsk)"); other EI Custom Solutions
  products follow Version 1. Columns follow the version exactly: no Celebration Call is added to Version 2.
- Open: the In delivery number itself is still status Ongoing, so it is not Pre-process + D&I (snoozed and initiated people differ).
- Tests: DD2 emulator suite 15/15 (DD2-13 rewritten, DD2-15 new). Not seen against live data.

## 2026-12-21 — Loading speed

Operator: slow to load "for some systems". Measured on the local emulator with 3,000 made-up people (4,000+ enrolments),
old build against new. Not yet measured on live data.

| Until the first numbers | Before | After |
|---|---|---|
| Normal connection and computer | 19.5 s | 4.1 s |
| Slow (8 Mbit, 200 ms delay, processor 4x slower) | 92 s | 16.5 s |

Causes and fixes, clone only:
- Nine reads ran one after another. They now go together; upcoming events no longer hold the page.
- Participants were downloaded as whole documents. Now only `PARTICIPANT_FIELDS` (`participant-light-read.ts`).
  **A participant field newly used on the page must be added to that list**, or it reads as empty.
- The Specialist Appointment Slots section downloaded all participants again on opening. It now loads when scrolled to
  (`@defer`); that component itself is unchanged and is still slow once reached.
- Setting up the Firestore live feed of enrolments costs a slow computer many seconds (the SDK sorts every row into its
  cache). First numbers now come from one plain REST read; the live feed starts 4 s later and keeps the page current.
- Sessions were read 30 enrolments at a time, twice (Stuck and v3 figures). Now all batches together, shared.
- "In delivery" says "Loading sessions…" instead of "0 D&I" until sessions are in.

Every plain read falls back to the SDK if refused. Tests: DD2-16 (light read, slots on scroll), DD2-17 (still live),
DD2-18 (same numbers through the fallback). DD2-03 and DD2-04 failed once in a full run while the test machine stalled, then passed 4 times out of 4. On the emulator, session lookups take about 0.45 s per batch because it does
not index them, so "sessions in" times there (88 s before, 21 s after) say little about live.

The three enhancements asked for again the same day (EI Solutions' two sequences, default DFU products, Not eligible
reasons) were already in: b676454c and 7720fa99, tests DD2-12 to DD2-14.

## 2026-12-22 — "Why not here?" follows the v3 sections

- The checker was still the old screen's (identical code): Funnel Init / Started / Ongoing, nothing for the v3 columns.
  Its "Started" meant "went ongoing in the period", which no v3 column means, so it could contradict the screen.
- Now 18 sections, named as on the screen: Product pipeline (Total … Yet to start, Pre-process, D&I, Snooze mode,
  Completed), Funnel (Awaiting, Ready, In delivery), Needs attention (Stuck, Not consuming, No status, Care Queue).
- Pre-process / D&I / Snooze reuse `v3Phase` (first match wins), so the reason names the column the person is in
  instead ("counted in D&I", with the session that put them there). "Sessions are still loading" while
  `v3ApptDone` lacks the enrolment, so an unloaded person is not reported as "no session".
- In delivery now explains the every-ongoing-enrolment rule instead of "latest record is …".
- Checked on real data (read-only) with a D&I, a Pre-process, an Initiated, a No status and a Care Queue person.

## 2026-12-22 — EI Solution versions come from EI Custom Solutions

- The board took its version buttons only from the product named "EI Solution". On live data that product has one
  option (Version 1, last changed 30 Oct), so the buttons had disappeared. The variations were added on 11 Dec to
  **EI Custom Solutions** (Version 1, "version 2(video ask)") — and to EI Starter Pack (Versions 1, 2, 3), whose board
  still has fixed columns.
- Now: the first of EI Custom Solutions / EI Solution whose Product Delivery has 2+ versions gives the buttons; the
  rest of the card follows Version 1 (operator 2026-12-18 rule kept). DD2-13's seed (both versions on "EI Solution")
  still resolves the same way.
- Enrolments write the delivery type loosely ("version 2" for the option "version 2(video ask)"), so options now also
  match on the version number, on the board and in the Pre-process phase check.
- Live check (read-only): buttons Version 1 / Version 2 (VideoAsk); Version 2 board holds the one "version 2" person
  (Implementation 3); 49 others stay on Version 1.
- Follow-up the same day (operator): EI Solution ALWAYS takes its versions from EI Custom Solutions, and every
  option there is a button, sub-versions included. Button text keeps the option's own version ("Version 2.1",
  "Version 2 (Couple)", "version 2(video ask)" → "Version 2 (VideoAsk)"); options with no version in the name
  (the e2e seed's "DD2 Couple" / "DD2 Standard") are still numbered by position, so DD2-13 reads the same.
  EI Solution people now follow those options by delivery-type name too; a bare "version 2" falls to the first
  "2.x" sub-version when there is no plain 2. EI Solution's own Product Delivery is used only when EI Custom
  Solutions has none.

## 2026-12-22 — Operator list: initiated, parallel, event, DFU config, rename, undated completions

- **Initiated only under Pre-process.** `v3Phase` no longer returns `'yet'`: initiated / started / ongoing with
  nothing from Diagnostics on is Pre-process, whatever the delivery sequence holds. Yet to start = no status only.
  The In delivery card's "pre-process · D&I" split now counts only ongoing people, so it still adds up to
  In delivery (checked live: 21 + 95 = 116).
- **Parallel product.** Not-started people with another product running (`ongoingParallelFor`) leave Not eligible
  for their own bucket `groupedParallel`, shown as Ongoing · Parallel product. Total = Eligible + Not eligible +
  Parallel (checked on all six DFU rows). It is NOT part of the stages-vs-Eligible ⚠ check: they aren't eligible.
- **Event filter back.** The Event picker sits in the pipeline head; "Event confirmed" = approved requests for the
  event whose holder has the product active, de-duplicated per card (the old screen passed a card id where a
  product id was expected). `upConfirmedMap` joined `v3Deps` so the memo refreshes on event change.
  Surprise: on real data every request for all 17 upcoming events is still `requested`, so it reads 0 everywhere.
- **DFU products configurable, for everyone.** `delivery dashboard config/dfu products` { products: card names }.
  Read once before the first filter is set; empty/missing = standard list. Save writes from the browser — the
  production rules for this new collection were not checked; a denied save shows an error and changes nothing.
  Not saved during the check (production).
- **Rename** Awaiting initiation → Yet to start (card, list, Why sections, tooltip, export tab name).
- **Undated completions** count only under All time (was: the latest cycle counted under every period). Live:
  Last 30 days 36 delivered, 0 undated; All time 2,223 with 275 undated.
- Item 5 (Implementation specialist from ATC) held by the operator.

## 2026-12-24 — Initiated is always Pre-process; unmatched people under No status; EI Solution family filter

- **Initiated people were missing from Pre-process.** Pre-process read `funnel.initiated`, which holds only those
  initiated inside the chosen period (30 days by default), so anyone initiated earlier was in no stage. It now reads
  `initiatedNow` (every initiated enrolment, like In delivery). `initiated` stays period-bound for the speed averages.
- **Initiated people showed under Yet to start** when they also held a second, unstarted enrolment on the same card:
  `ongoingParallelFor` only looked for "ongoing". Initiated / started now count too, so the unstarted one is Parallel
  product. Side effect: such enrolments leave Eligible. `recordsByProfile` is now built before the funnel loop.
- **Stages cards stamped "Initiated" on an empty status** (`status || 'Initiated'`). Now: phase, else "No status".
- **No status** also takes enrolments whose status the screen doesn't know (e.g. "paused"); the row names the status.
  Every "Initiated" / "Yet to start" fallback became "No status". The Initiated chip (always 0) is gone.
- **Regression from 2026-12-22 fixed:** Parallel product people had vanished from the Participants tab. They have
  their own status and chip there now.
- **EI Solution (all variations)** in the Participants product filter: the EI card plus any "EI (Custom) Solution(s) …"
  product, each also selectable alone. It can only show products the top product filter lets through.
- Checked by running the served class on made-up records (the browser session had expired); not on real data, and
  the DD2 e2e specs were not run.
