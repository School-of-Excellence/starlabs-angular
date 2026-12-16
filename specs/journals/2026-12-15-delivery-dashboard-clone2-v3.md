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
