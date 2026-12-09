# Journal — e2e specs for the EiFlix Web session's handoff (2026-12-08)

The EiFlix Web session handed over three uncommitted app changes that needed tests (items 3–5). Items 1–2, the KPI
page EKD-01..07 and the zoom "N Completed" chip WDC-17, were already covered by that session. The operator chose
"write, and I'll run in CI/CD", so **the specs were written and statically checked, not run**.

## What was written (hub `starlabs-e2e-tests`, local commit `a1e722f`, not pushed)
Three agents wrote them in parallel (workflow); none ran a test or an emulator.
- **`workshops/workshop-config-call-popup.spec.ts`, WCP-01..06:** the workshop editor's Zoom call popup and the
  offer's "Enable send message".
  - Exact `popup` / `offermessage` maps.
  - Stale-variable remove.
  - Clear.
  - Type change empties the offer message.
  - WATI 503 → Retry.
  - Reload round trips.
  - Negative controls: popup off saves no keys; non-offer activities have no toggle.
  - WATI is stubbed with `page.route`; `classify/eventwati` is a fake emulator doc, snapshotted and restored, never
    logged.
  - Gated on the new `wc1-popup-*` / `wc1-offer-*` hooks.
- **`workshops/eiflix-home-config.spec.ts`, WS-78..79** (added to the existing file):
  - Daily Question in the library;
  - add → drag to position 2 → the exact entry and index, then reload;
  - a seeded `dailyquestion` survives an unrelated save; seriesref/adref refs unchanged.
- **`workshops/workshop-dashboard-move-next-claimed.spec.ts`, WMC-01..02:** Move next keeps `claimed: true` (v1), and
  as a negative control a step without `claimed` gets none.
  - v2 (`workshop-dashboardv2`) is not routed or imported anywhere, so it gets unit coverage only.

## App change (uncommitted, operator commits)
- The keep-`claimed` merge was moved into `completedSubChallengeFrom(workshopSub, personSub, now)` in
  `workshop-dashboard.engine.ts` and used by both v1 (`moveParticipantToNext`) and v2. Behaviour is unchanged.
- Six unit tests were added in `workshop-dashboard.engine.unit.spec.ts`.
- Dev build OK. The unit tests were not run; per the operator, CI runs them.

## Checks done (no browser, no emulator)
- `playwright test --list`: 17 tests in 3 files, no error. IDs are unique across the hub.
- Readiness: every new app hook is referenced. The only finding is the 65 `atc/scope-enhancement-map` hooks, because
  this branch is 16 commits behind `origin/development`. Pull `development` before pushing.

## Landing order (important)
- WS-78/79 and WMC-01 add no new hooks, so the hub-ahead guard (`landed-specs.cjs`) cannot skip them on app branches
  without these changes. Push the hub after the app change reaches `development`, or in the same rollout.
- WCP is gated by its new hooks.

## Findings the agents reported (not fixed; for the operator)
- **Security:** the editor's WATI picker reads `classify/eventwati.apikey` into the browser and calls WATI with it.
  Anyone who can open the editor can see the production WATI key in network traffic. A callable function that returns
  the template list would keep the key server-side.
- **A converted set keeps its popup:** a Zoom call set switched to Activity keeps saving
  showpopup/showpopupat/popup, because the save check only looks at zoomcall sets.
- **WATI is called on every editor open** where a stored popup or offer has a template, up to 25 pages, even if no
  picker is opened.
- **"Popup at"** accepts decimals (95.5).
- **The `{{name}}` email variable** must be typed by hand; there is no "person's name" choice as in the Mail template
  settings.
- **Move next race:** it rewrites `challenges` with a plain `updateDoc`, not a transaction. A claim made between the
  last snapshot and the write can still be overwritten (a small window).
- **The sender:** the agent said `claimWorkshopCallPopup` doesn't exist. It searched `starlabs-cloud-function`; the
  function is in `cloud-function/functions` (index.js, components/workshop.js).
- **Home editor:** it doesn't show which home-series row is the Pick of the Week, so admins can't see the position
  the Daily Question is meant to follow.

## Not mine, left as is
- The hub working tree also holds the EiFlix Web session's uncommitted edits: `eiflix-kpi-dashboard.spec.ts`
  (EKD-06/07), `support/wshop.ts`, `workshop-dashboard-communication.spec.ts` (WDC-17). They must be committed
  before CI can see them.

## Follow-up (2026-12-08 → 09): merge, pushes
- **Merging `development` into `nanda-development`** (26 commits) stopped on a `PROGRESS.md` conflict.
  - Auto-merge had taken `development`'s rewritten Current state / Pending (the other developer's ATC map) over ours.
  - The resolved file keeps both teams' state, last changes and pending items.
  - Merged code: dev build OK; readiness MATCHED, 9,864 selectors. The 65 `atc/scope-enhancement-map` hooks were
    present after the pull.
- **The operator pushed it.** `27adf01e` "release ci questions" is in `development` via PR #468.
- **Hub pushes:**
  - `6f49dde`: EKD-01..05 + "opens on Last 7 days"; WCP-01..06, WS-78..79, WMC-01..02; and the EiFlix Web session's
    EKD-06..07 (Installs) and WDC-17 (zoom "Completed" chip), reviewed first (`--list` OK, no keys).
  - `cd5af59` (2026-12-09): the operator's `eiflix-daily-question.spec.ts` EDQ-01..10, its `support/wshop.ts`
    helpers and the `/eiflixdailyquestion` route grant.
    - Checked before the push: no secrets, no production targets; EDQ ids unique; `--list` 10 tests; the app screen is
      in `a3042d03`; readiness MATCHED, 9,929 selectors.
  - None of these were run by me; the operator runs CI.
- **Still true:** WS-78/79 and WMC-01 have no new hooks, so they fail on branches without this app change. It is now
  in `development`, so new branches from it have it.
