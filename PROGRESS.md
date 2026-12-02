# PROGRESS

## Current state
- **starlabs-angular `feature/scope-enhancement-atc-map`**: screen `/scope-enhancement-atc-map`
  (`src/app/ATC-Ops/scope-enhancement-map/`) is feature-complete on the branch. **Not pushed, not deployed.** Route config is done.
- **Prod data loaded 2026-11-30:** `fir-sample-aae4a` `firestore-atc/atc_se_transcript` has 399 docs (uP!/LYL 378 = 113/173/92,
  LFL 21), loaded via `map-scope-enhancement-to-required-atc/scripts/import_episodes.js` (dry run by default, `--commit=<project>`).
- Build: `NODE_OPTIONS=--max-old-space-size=8192 ng build --configuration development` exit 0. Unit spec 41/41.

## Last session changes (2026-11-30) — journal `specs/journals/2026-11-26-scope-enhancement-atc-map.md`
- Two exports in one collection: each doc carries `source` (export rules). Product filter (uP!/LYL/B!G/LFL); "Core" is never shown.
- classify dropped. Specialist names missing from the export (12 LFL authors stored the id) are looked up in `profile_data`, for those ids only.
- Dropbox video link in the transcript dialog with a format check (file link, rlkey, video extension) → direct-download URL.
- No document ids in the UI or console (`safeErrorMessage` redacts paths/ids). Product chip next to the participant. Dates in IST.
- Remove button clears a wrongly saved transcript + video link (episode kept, removedby recorded).
- Bugs found by specs: title-cased id fallback; queue id stored as queue name when the name was missing (prod unaffected).
- Emulator walkthroughs (synthetic, `/tmp/sem-emu/shots3..7.js`) all green.

## Pending
1. e2e DONE (operator-approved): hub `starlabs-e2e-tests` branch `test/scope-enhancement-atc-map` (`e76c2c0`), SEM-01..11
   green locally; readiness gate = ✅ TEST SUITES MATCHED. Push the hub branch + open its PR alongside the app branch.
2. Push the app branch (`git push -u origin HEAD`) + preview/PR into `development`, deploy. Then on prod: paste one transcript (proves the app's Firestore rules allow the write).
3. `graphify` python module is missing on this machine, so the graph was not rebuilt.
