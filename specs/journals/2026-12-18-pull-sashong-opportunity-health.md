# 2026-12-18 — Pull from sashong-development: Opportunity health state (items 5, 6, 7)

Source: `origin/sashong-development` at `4f02afd4`; the work is Sashong's commit `4b8af77f` (17 Dec). Operator picked 5, 6 and 7
of ten components. Not pulled: Ev. Prep board, Evolution prep pipeline / variation, form template, journey pipeline,
queue event health Reinitiate, Content Analytics V2 route.

## What came in
| # | Screen | Files | How |
|---|---|---|---|
| 5 | JC Health dashboard | `journey-coach-health-dashboard/` (component ts/html/css, `coach-health.types.ts`, `participant-slideover.component.ts`, `set-health-state-dialog.component.ts`) | Whole files |
| 6 | JC dashboard (Journey Experience) | `journeycoach-dashboard.component.ts/.html` | Only the Opportunity lines (patch of `b0ddc1c5..4b8af77f`) |
| 7 | Participants analytics | `participants-analytics.engine.ts` | Nothing left: its only change was the id below, removed |

- **Opportunity** is a sixth coach-set health state (blue). It shows in the set-health dialog, the health bars and drills of
  JC Health, and the Participant Health strip of the JC dashboard.
- **JC Health Participant health tab:** Status, Journey and Financial status filters. The subtitle changed from "Active
  participants on Ecosystem products" to "Ecosystem participants".
- **uP! Live products:** the branch added `BKqbQ5slQtuYhljMOkKk` to `UP_LIVE_PRODUCT_IDS` (analytics engine and JC Health
  slide-over). Operator: not required, so it was removed again and both files equal ours. It is the starlabs-test uP!
  product (the Events dashboards map it that way for test only); those Events files were not touched.

## Why whole files for 5 and 7 but not 6
Our copies of 5 and 7 were unchanged since the branch point (`3ec40251`, 10 Dec), so those files carry only Sashong's edits. The
JC dashboard copy on that branch also carried an older version of the file: taken whole it would have removed the indexed appointment
and open-ticket reads and brought back the `getAtcAlpha()` reads that were removed (ATC collections are off-limits).
That branch's `app.routes.ts` would likewise have dropped live routes; it was not touched.

## Not done yet
- e2e: the new hooks `jchd-hq-opportunity`, `jchd-hc-opportunity`, `jchd-ov-health-opportunity`,
  `jchd-ov-health-filters`, `jchd-ov-health-f-status`, `jchd-ov-health-f-journey`, `jchd-ov-health-f-finance`,
  `jcd-ph-opportunity`, and the Reset button (hook `jchd-ov-health-reset`, added here) are registered in the tests repo
  (JCH-ADDR4, JCD-ADDR2); none is driven by a case yet.
- Existing journey cases may need updating: the overview total no longer filters to active participants by itself, and
  JCH-20 lists the uP! ids by hand (unchanged now that the id is gone).
- Type check passes. Not opened in a browser, no suites run.

## Revert guide (per screen)
- **JC Health (5):** `git checkout <commit before this pull> -- "src/app/Journey Onboarding/journey-coach-health-dashboard"`.
- **JC dashboard (6):** remove the `opportunity` key from `coachSetHealth` and `ch`, the `OPPORTUNITY` branch in the
  health count, and the Opportunity bar segment and legend item (`jcd-ph-opportunity`) in the html.
- 6 needs 5's `OPPORTUNITY` state to mean anything; reverting 5 alone leaves the JC dashboard count at 0.

## Data access (CRUD) in the pulled code
- **Create:** no new write paths. Setting a participant's health to Opportunity uses the existing `writeHealth`, which adds a
  doc to `healthtracker_healthstate` and one to `healthtracker_activity`; only the value `OPPORTUNITY` is new.
- **Read:** one new read. After each health change the JC Health dashboard re-queries `healthtracker_activity` for the
  Health logs window (`loadHqLogs`). The new filters and counts use data already loaded.
- **Update / Delete:** none.

