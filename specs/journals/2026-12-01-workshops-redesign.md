# Journal — /workshops redesign (2026-12-01)

Operator: "completely redesign this workshop screen … some cards … more usable … recent active … visible more",
signed off on the mockup (`specs/journals/2026-12-01-workshops-redesign/workshops-redesign.html`) with "keep the
numbers, cards by default, build it".

## What landed (`src/app/New-Workshop/workshops/`)
- `workshops.rules.ts` (pure, unit 20/20 with the filters spec): the list rules moved here and are re-exported from
  the component, plus running / starting soon (14 days) / ended-not-completed / live-in-test-mode, the overview
  counts, Live now ordering, where a workshop is in its run ("Day 3 of 8", "Starts in 5 days", "Ended 2 days ago")
  and date-range labels (fixed month names, so every browser prints the same).
- The screen, in the workshop dashboard's Heritage Ledger theme (`wsx-` classes, tokens on `.wsx-root`):
  header with **Create workshop** and a **More** menu (the five other actions) · five at-a-glance cards that are
  filters · **Needs attention** (only when something needs it) · **Live now** cards (dates and progress) ·
  **All workshops** = the previous table (same columns, Completed switch and action icons) under search, status
  (with counts), type and sort.
- The ⋯ menu on every card: Open dashboard, Live feed, Edit, Duplicate, Mark completed / not completed (same
  confirm and write as the old switch — `markCompleted()` is shared by both views).

## Why
- **List is the previous table, same columns and hooks, restyled.** Every hub spec finds rows through
  `table.workshops-table` and drives the Completed switch there; keeping it means the existing suites keep their
  meaning, and the shared `showAllWorkshops` helper (All, then List when it exists) moves them onto it.
- **Focus, not more statuses.** Running today, Starting soon and the two Needs attention pills are views that cut
  across live / off, so they replace the status (shown as "Showing …  Clear") instead of joining the status row.
- **Evergreen workshops never "end"** and are not counted as running or starting; they read "Always open".
- **Create gets its own button; WS-67 moved.** The old WS-67 asserted one header button holding New Workshop; that
  assertion now lives, rewritten, in the redesign's own hub file (WLR-06) so the hub-ahead guard skips it on branches
  that still have the old header instead of failing them.

## Follow-ups the same day (operator)
- **Started removed from Live now** ("from workshop participant enrolled i dont want to show the started"): the
  number, its count query and its hook (`wor-spot-started`) are gone; the card shows Enrolled and Joined this week.
- **The whole-collection `new_user_data` read on page load removed.** It fed only `openNewUserDialog` (an old New
  Users dialog no button opens any more — the More menu's New Users opens `/newusersprofile`) and a commented-out
  count. The page now reads `workshopconfiguration` (live), the signed-in person's role (`profile_data` +
  `users_roles`) and `static meta data/Workshop Admin` for the access rules.

- **No enrolment numbers at all, then** ("i dont want to read workshop participant enrolled … each workshop has
  almost 1500 doc … 100 workshops"): Enrolled (a count query, ~1 read per 1,000 matches, ≤ 6 live cards) and Joined
  this week (a read of every enrolment of the last 7 days — 1,500 in a launch week, on every visit) were both removed
  with their reads and hooks (`wor-spot-enrolled`, `wor-spot-week`). The page reads no `workshop participant
  enrolled` at all: only `workshopconfiguration` (live), the signed-in person's role and the Workshop Admin lists.
  If the numbers are wanted later, the cheap way is a counter kept on the workshop document by a Cloud Function,
  not reads from this screen.

- **All workshops back to the table** ("like the table we had"): the card grid and the Cards / List switch are gone
  (with their `wor-card-*` / `wor-view-*` hooks). The "Ended … — not marked completed" and "Live, but only test viewers
  see it" notes moved under the title in the table (`wor-row-ended`, `wor-row-livetest`), so the Needs attention
  focus still says why each row is there. Mark completed stays in the table's switch and the Live now ⋯ menu.

- **Order changed** ("bring this above the table and Live now in the top"): header → **Live now** → at-a-glance
  cards + Needs attention → All workshops (table). The glance cards now sit right above the table they filter.

- **Test workshops left out of Needs attention** ("in the Needs attention dont include the test workshop"):
  `needsCloseout()` = ended, not completed and NOT in test mode drives the count, the focus list and the note under
  the title. "Live but still in test mode" went with it (every workshop it listed was a test workshop), with its
  hooks `wor-attention-livetest` / `wor-row-livetest`. Judged by the Test mode switch, not by "Testing" in a title —
  the three "Testing …" workshops on production are the three in test mode.

## Hub
- `workshops/workshops-list-redesign.spec.ts` WLR-01..08 (default view, Test mode, at a glance vs an oracle that
  re-derives every number from Firestore, Needs attention, Live now order / progress / numbers / menu, header,
  Mark completed write, search). World: `seedTestModeWorkshops` (5 workshops with dates relative to now + 4
  enrolments). `showAllWorkshops` now also clicks List when it exists. WS-67 removed from `workshops-list.spec.ts`.
- Gate: all selectors present (the four ⋯ menu hooks had to be literal `getByTestId` calls, not a loop).

## Pending
- Operator commits the app files; hub push on the operator's word.
- The app header overflows at 390px (pre-existing, every screen).
