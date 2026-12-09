# PROGRESS

## Current state (2026-12-09)
- **`nanda-development` @ `0f3e82ae`** is pushed and in sync with origin and level with `development`.
  - **In `development`** via PR #468, `27adf01e`:
    - the dashboard access rework;
    - the workshop editor's HTML page section;
    - marketing's EiFlix KPI dashboard `/eiflixkpidashboard`, **route unguarded for testing**;
    - the EiFlix Web handoff: zoom popup / offer send message, Daily Question home option, Move next keeps
      `claimed`, and the zoom recording "Completed" chip.
  - **Not yet in `development`:** `a3042d03`, the **Daily Question screen** `/eiflixdailyquestion` (journal
    `2026-12-08-eiflix-daily-question-config`).
  - Production release (console): not confirmed in this session.
- **Hub `starlabs-e2e-tests` `main` @ `cd5af59`:** in sync. It holds EKD-01..07, WCP-01..06, WS-78..79, WMC-01..02,
  WDC-17 and EDQ-01..10. The last batches were written, not run, here; the operator runs CI.
- **The other developer's:** the ATC scope-enhancement map is in production, the video-map work is merged (PR #470),
  and SE recordings → Participant Videos (journal `2026-12-09-se-recording-to-participant-videos`).

## Last session changes (2026-12-08 → 09)
- **e2e specs for the EiFlix Web handoff:**
  - WCP-01..06 (zoom popup / offer send message; WATI stubbed, fake `classify/eventwati`);
  - WS-78..79 (Daily Question in the home config);
  - WMC-01..02 (Move next keeps `claimed`).
  - The keep-`claimed` merge moved into `completedSubChallengeFrom` (engine), with 6 unit tests.
  - Written by three parallel agents and checked statically (`--list`, readiness, build), not run (operator's choice).
- **Merging `development` (26 commits) hit a `PROGRESS.md` conflict.** Resolved, keeping both teams' state. Merged
  build OK; readiness MATCHED (9,864).
- **Hub pushed twice:**
  - `6f49dde`: KPI + handoff specs, plus the EiFlix Web session's EKD-06/07 and WDC-17, reviewed first;
  - `cd5af59`: the operator's EDQ-01..10, checked first (no secrets, ids unique, readiness MATCHED, 9,929).
- **Findings logged, not fixed** (journal `2026-12-08-handoff-e2e-specs`):
  - the WATI key is read in the browser;
  - a converted Zoom set keeps its popup;
  - WATI loads on every editor open;
  - "Popup at" takes decimals;
  - `{{name}}` must be typed by hand;
  - Move next race.

## Pending
1. **Get `a3042d03` (Daily Question screen) into `development`.** Before production, by hand: its Firestore rules and
   `dashboard` route doc. Keep "Show in app" OFF until the apps ship.
2. **Security, decide:** move the WATI template list behind a cloud function so the production key leaves the browser.
3. **Before production:** route-config entry + `authGuard` for `/eiflixkpidashboard` and `/eiflixoperationsdashboard`.
4. **CI note:** WS-78/79 and WMC-01 have no new hooks, so they fail on any branch cut before PR #468.
5. **Other developer:** deploy the SE → Participant Videos server (Cloud Run) per their journal.
6. **EiFlix KPI dashboard redesign + custom range (3 months back):** mockup
   `specs/journals/2026-12-09-eiflix-kpi-redesign/mockup.html` is awaiting the operator's sign-off.
   **Reminder: Top cities card hidden; build it later** (needs city capture first).
7. **Carried over:**
   - the console `approveRollout` should reuse an open PR;
   - Hosting storage headroom;
   - the verify-in-production list (2026-11-20);
   - ⚠️ never deploy functions while `functions/package.json` main is `index.emulator.js`;
   - `starlabs-test` Storage is publicly listable;
   - `graphify` is not installed here.
8. **(2026-12-09) EiFlix KPI redesign + custom range BUILT, uncommitted** (journal
   `2026-12-07-eiflix-kpi-dashboard` Round 8; supersedes item 6's mockup): unit 57/57, dev build OK. Hub e2e
   updated (EKD-01..13, uncommitted in `starlabs-e2e-tests`): 13/13 green on the emulator, readiness MATCHED.
   The operator commits both repos.
