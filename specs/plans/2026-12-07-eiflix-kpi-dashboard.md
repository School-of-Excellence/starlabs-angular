# Plan — EiFlix KPI dashboard for marketing (2026-12-07)

Status: APPROVED by the operator 2026-12-07 (the mockup `specs/journals/2026-12-07-eiflix-kpi-dashboard/mockup.html`, with
two changes: workshop videos count, and the split is Website | Android | iPhone | TV).
Data spec: `/Users/nanda/Documents/Development/workshop/docs/eiflix-kpi-dashboard-data-spec.md`.

## Screen
- **Location:** `/eiflixkpidashboard`, `src/app/New-Workshop/eiflix-kpi-dashboard/`. It is separate from the EiFlix
  operations dashboard and shows totals only, no names, emails or phones.
- **Guard:** `authGuard`. The route needs a route-config entry for marketing's role before release.
- **Filter:** Today / Last 7 days / Last 30 days (calendar days in India time; Today = since midnight IST).
- **Cards:** every card shows the total plus Website | Android | iPhone | TV, and each card loads on its own.
  - 2 Sign-ups;
  - 3 First video within 24 h;
  - 4 Avg watch time per active user (active = watched at least one video in the period);
  - 5 Video completion (≥ 90% of the video);
  - 6 Top videos (by watch time / by completion);
  - 8 Day-7 retention;
  - 1 Installs and 7 Top cities: "Coming soon" cards;
  - 9 Paid: left out.

## Data (production read-only; REST runQuery with a field mask, the user's own ID token, so the normal rules apply)
- **`new_user_data`:** created in the last 37 days (the 30-day window plus the retention cohort's extra 7 days). Fields
  read: `created`, `platform_name`.
- **`content analytics`:** `logdate` in the last 30 days.
  - EiFlix rows only: `platform_name` website / app / TV, matched case-insensitively.
  - Workshop videos count.
  - Fields read: `profileid`, `videoid`, `videoname`, `totaltimespend`, `lastwatchedtime`, `totalruntime`,
    `platform_name`, `logdate`.
- **`loginlog`:** the last 30 days, filtered to the EiFlix app in memory, because there is no (app, date) index.
  `device_os` tells Android from iPhone for app watchers. App sessions record "eiflixapp" for both phones, the same
  limitation the ops dashboard has. An app watcher with no app login in the window counts under "device not known".
- **Where the split comes from:** sign-ups split by where the account was created (exact). Watching splits by where
  the video was played.
- **Pure engine `eiflix-kpi.engine.ts`:** all KPI math, unit-tested. The component only reads and renders.

## Definitions
- **First video within 24 h:** a sign-up in the period with a watch session (`totaltimespend` > 0) within 24 h of
  `created`.
- **Completion:** parsed playhead (`lastwatchedtime`, a Dart Duration string) ÷ `totalruntime` ≥ 0.9, per play. The
  stored `status` isn't trusted.
- **Day-7 retention:** cohort = sign-ups 7 days before the period; retained = watched on days 7–13 after signing up.
- **Top videos:** ranked by watch time, or by completion with a minimum of 5 plays. Top 10.

## Tests
- Unit specs for the engine.
- A hub spec (workshops suite, which owns `src/app/New-Workshop/**`) on a seeded emulator world, with negative
  controls: non-EiFlix rows, out-of-window rows, rows without a platform, and the "device not known" bucket.

## Order
1. Engine + unit specs.
2. Data reads.
3. Component + route.
4. Hub spec + targeted run + readiness gate.
5. Journal.
6. The operator commits and pushes.
