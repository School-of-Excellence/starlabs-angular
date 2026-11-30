# PROGRESS

## Current state
- **starlabs-angular `feature/scope-enhancement-atc-map`** (from `origin/development`): new screen
  `/scope-enhancement-atc-map` (`src/app/ATC-Ops/scope-enhancement-map/`). Commits `46c3ac0e`, `a0780e9f`, `6ffa6b57`.
  Dev build exit 0 (use `NODE_OPTIONS=--max-old-space-size=8192`). Not pushed, not deployed, not yet opened on real data.
- Reference project `map-scope-enhancement-to-required-atc` (not git): `scripts/export_episodes.js` added; the operator
  extended it (`PRODUCTS`, `ANY_AUTHOR`, `GROUP_DATE`, `OUT`) and has 5 export files in `data/`.
- Earlier, unrelated work (signedURL-media branch, `/participantvideoask` productref, e2e PA-47..50) is described in
  `specs/journals/2026-11-24-participant-videoask-productref.md`, and its pending commit is still open there.

## Last session changes (2026-11-26 → 11-30) — journal `specs/journals/2026-11-26-scope-enhancement-atc-map.md`
- Built the screen: episodes of required-author ATCs (60 d nearest-gap) matched to the form-group 0–60 d before,
  classified first / second / standalone; table + filters + tiles; view-forms dialog; paste/replace transcript;
  required authors from `classify/requiredatcauthors` with a one-time in-app setup.
- Reworked to **precomputed + one collection**: the browser pipeline was too heavy for past data. Now the export runs
  once offline, the screen imports it into `firestore-atc/atc_se_transcript/{anchorAtcId}` (metadata + transcript in
  the same doc); load = 1 classify read + 1 query; re-import never overwrites a transcript.
- Verified on the emulator with synthetic data (Playwright screenshots); real login needs OTP, so the emulator run
  injects an auth session.
- Found: `authGuard` needs a `dashboard` route-config entry for the new route.
- Base real export = **96 / 126 / 92 (314)** vs reference **96 / 134 / 95 (325)** — unexplained so far.

## Pending
1. Explain 314 vs 325; pick the export file to import.
2. Operator: route-config entry → open screen → set up authors → import → paste one transcript (checks prod rules).
3. Decide: drop `skipped[]` from the export; make the rules strip reflect the imported variant (LFL / any-author /
   group date).
4. Testing suite last (unit spec for the pure module; emulator e2e needs approval as a 4th ATC screen).
5. `graphify` python module is missing on this machine, so the graph was not rebuilt.
