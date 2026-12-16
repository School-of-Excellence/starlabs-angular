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

## Addendum 2026-12-16: five additions from marketing's page (APPROVED by the operator: "go ahead with those five, skip paid users for now")
Source: marketing's mock page `index.html` ("EiFlix Growth Dashboard"), compared with this screen.
1. **Installs, share that signed up:** Android + iPhone accounts made on the installs window's own days ÷ those installs.
   Website sign-ups (about 93%) have no install, so they are left out.
2. **Installs, change:** against the same number of days just before; only when both stores reported every one of them.
3. **Top videos:** each video's length.
4. **Video completion:** the average watched, next to the 90% share and the median.
5. **Day-7 retention:** "n/a" for Today.

**Not built:** paid users, paid per day, free to paid, paywall bounce (skipped by the operator); Top cities and buyers per
city (no city is stored anywhere); store page views, uninstalls, video tags (marketing's own "later" list).

## Addendum 2026-12-16 (later): Free → Paid conversion and Master Class purchases (operator's request)
Operator: "for paid … there is a eiflixoperationsdashboard in that we have new users to paid so that is the Free → Paid
Conversion and … we have Master Class Purchase also .. so include this also as a separate card". Two cards in their own row,
between the ring cards and Top videos:
1. **Free → Paid conversion** = the operations dashboard's New Users to Paid in the period ÷ the sign-ups of the same period
   (marketing's own formula: 61 ÷ 1,789 = 3.4%), with the count, the sign-ups and where the paid users had signed up.
2. **Master Class purchases** = the operations dashboard's captured payments: how many, the ₹ total, the different buyers.

**Not carried over from the operations cards:** names and lists (this screen is totals only), the Watson total amount of New
Users to Paid, and the "N new users" count of Master Class Purchase. Still not built: paid per day, paywall bounce, cities.
