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
