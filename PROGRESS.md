# PROGRESS

## Current state (2026-12-19)
- **`manoja-development`**: local commits not pushed. Nothing deployed from this branch.
- Journey Coach Health has the customer-status badge and tabs, the "Upgraded from" filter, the Subscription End columns and filters, and the **Monthly Movement** panel (journey groups now match Customer Status, `a2dc86c8`).
- **Opportunities Dashboard** (`/opportunities-dashboard`, hooks `opd-*`) is routed. 2026-12-24: filters, Installation Event, Calendar requests, journey groups and end-date range. Branch **`manoja-release`** = `origin/development` + this dashboard only (local, not pushed). E2E: hub branch `test/opportunities-dashboard`, OPD-01..15 green on the emulator.

## Last session changes (2026-12-19)
- **Opportunities Dashboard** built from the Opportunities artifact (rebuilt from screenshots; the artifact page is gone). Tiles: Expected upgrades / downgrades, Going quiet, No engagement planned, Live now; drill-downs with "not contacted yet"; journey map; Patterns, Upgrade flows, Touchpoints; New log dialog (writes `healthtracker_activity` only on Save). Rules and why: plan `specs/plans/2026-12-19-opportunities-dashboard.md`, journal `specs/journals/2026-12-19-opportunities-dashboard.md`.
- **Verified** on live data, read-only, through a temporary local route (removed; `app.routes.ts` untouched): 95 / 109 / 561 / 646 / 4 live. Strict template compile clean.
- **Failures found and fixed:** missed touchpoints were counted as done in the upgrade pattern; Bootstrap `.card`/`.badge`/`.mark`/`.btn-primary` clashed (dark text on dark cards); `purchasedate` is the latest sale, not the join date (gave "−2 days to upgrade").

## Pending
1. **Opportunities Dashboard:** push `manoja-release`, then the e2e branch (app hooks land first); check the live Installation Event count once signed in.
2. **e2e coverage before any push:** `mmv-*`, `jcd-monthly-movement`, `jcd-sv-*`, `jcd-sel-journey-multi`, `jcd-sel-upgrade-from`, `jcd-inp-sub-*`, `jcd-sg-*`.
3. **Operator:** rule for New / Old on Upgrades (Monthly Movement); the CURA popup's Referrals count includes sales marked 'No'.
4. **Carried over (unchanged, see 2026-12-16 journals):** app files + push for the video popup / KPI specs; deploy `claimWorkshopCallPopup`; KPI dashboard access entry in production; Zoom attendance Storage/Firestore rules; Daily Question rules; enrolment-email function; `/eiflixoperationsdashboard` access entry; never deploy functions while main is `index.emulator.js`.
