# PROGRESS

## Current state (2026-12-17)
- **`manoja-development`**: local commits not pushed. Nothing deployed from this branch.
- Journey Coach Health has the customer-status ASV/GSV badge and tabs, the "Upgraded from" filter, the Subscription End columns and
  filters, and the new **Monthly Movement** panel on the Onboarding tab.

## Last session changes (2026-12-17)
- **Monthly Movement panel** (`src/app/Journey Onboarding/monthly-movement/`, hooks `mmv-*`): month table, Ecosystem / DFU tabs, two-range
  comparison, participant popup; then prototype v3: Referral row, date columns, default comparison weeks. Why: journal `2026-12-17-monthly-movement-panel.md`.
- **Customer Status by journey group** (uP!, CPM, FTM / LYL, B!G, D&I DFU, Installation Arena; others by name), with journey counts in the
  participant list. Why: journal `2026-12-17-customer-status-journey-groups.md`.
- **Failures found and fixed:** one `or()` query returned 0 sales (Firestore skips documents missing either range field); the popup was
  trapped inside the card by its finished animation (now a native dialog).
- **Verified:** unit 16/16, development build, panel alone on the emulator with invented people. Not on real data.

## Pending
1. **e2e coverage before any push:** `mmv-*`, `jcd-monthly-movement`, `jcd-sv-*`, `jcd-sel-journey-multi`, `jcd-sel-upgrade-from`, `jcd-inp-sub-*`, `jcd-sg-*`.
2. **Operator:** rule for New / Old on Upgrades; compare one month with known figures.
3. **Operator:** the CURA popup's Referrals count includes sales marked 'No' (also in the CURA total and Love Factor). Not fixed.

**Carried over from the 2026-12-16 note (`nanda-development`), unchanged:**

1. **Operator:** commit + push the app files. The hub is already pushed; until these land, CI skips the KPI and the video popup
   spec files (hub-ahead guard).
2. **Video popup:** deploy `claimWorkshopCallPopup` (repo `cloud-function`, `c11b40d`, merged to `development` as `ab94646`; by hand, the GitHub deploy has no service account) first;
   then the web and mobile apps, which the operator changes (call it with `activityChallengeId` = the video).
3. **KPI dashboard in production:** the route has `authGuard` again (`a3042d03`), but whether its access entry exists there
   is unverified (gcloud login expired); without the entry the guard blocks everyone.
4. **Zoom attendance:** confirm production Storage rules let the Clear-list people write AND delete
   `workshop/zoomattendance/**` and Firestore lets them update `workshopsettings/{id}`; confirm the two refined matching
   rules (plan addendum 2026-12-15). The other workshop-dashboard spec files were not re-run after that change.
5. **Carried over (unchanged):** Daily Question console rules (`ciquestions` responses + `_streaks`), keep "Show in app"
   off; enrolment-email cloud function not deployed (choose a template per workshop first); EDQ/WEE specs never run on
   the emulator; access entry for `/eiflixoperationsdashboard`; WATI template list behind a cloud function; KPI Top
   cities card later (no city is stored yet); `graphify` not installed here; never deploy functions while main is
   `index.emulator.js`.
