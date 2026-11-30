# PROGRESS

## Current state
- **starlabs-angular `feature/scope-enhancement-atc-map`** (from `origin/development`): screen `/scope-enhancement-atc-map`
  (`src/app/ATC-Ops/scope-enhancement-map/`) is code-complete. 7 local commits, latest `815bdd0b`. **Not pushed, not deployed,
  not yet opened on real data.**
- Data: two final exports in `map-scope-enhancement-to-required-atc/data/`: `episodes_export_latest_before_rx.json`
  (Core, 378) and `episodes_export_lfl_latest_before_rx.json` (LFL, 21). Both import into `firestore-atc/atc_se_transcript`.
- Build: `NODE_OPTIONS=--max-old-space-size=8192 ng build --configuration development` exit 0.

## Last session changes (2026-11-30) — journal `specs/journals/2026-11-26-scope-enhancement-atc-map.md` (§12 section)
- Field audit: both exports carry every display field and don't overlap, so one collection works.
- Plan §12: import copies the export `meta` onto each doc as `source` (set core|lfl, products, anyauthor, groupdate, …).
  Added a per-set rules strip, a Set filter and set chips. Older exports without products/groupDate are rejected.
- Dropped `classify/requiredatcauthors` (LFL's 12 authors aren't in it). The specialist filter now comes from the rows,
  and load = 1 query. Transcript field `source` → `transcriptsource`. Dates are shown as IST days (14 rows were a day early).
- Tests: unit spec 24/24 (caught a title-cased-id fallback bug); emulator walkthrough 21/21 (`/tmp/sem-emu/shots3.js`).

## Pending
1. Route config is done (operator). Load the collection with `map-scope-enhancement-to-required-atc/scripts/import_episodes.js`
   (dry run by default; `--commit=<project_id>` writes). It was proven on the emulator: 399 docs = core 113/173/92 + lfl 21,
   and a re-import keeps the transcript. It needs a service account that can **write** to `firestore-atc`; the `atc-finetunning`
   one is read-only. Then paste one transcript and spot-check View forms.
2. Hub `atc` e2e for this screen: needs approval as the 4th ATC screen, and the e2e repo isn't on this machine.
   It blocks the push (CLAUDE.md e2e rule).
3. Push + PR into `development`.
4. `graphify` python module is missing on this machine, so the graph was not rebuilt.
