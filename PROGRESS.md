# PROGRESS

## Current state
- **starlabs-angular `feature/scope-enhancement-atc-map`** (from `origin/development`): screen `/scope-enhancement-atc-map`
  (`src/app/ATC-Ops/scope-enhancement-map/`) is code-complete. 7 local commits, latest `815bdd0b`. **Not pushed, not deployed,
  collection loaded in prod (399); screen not yet opened on it.**
- Data: two final exports in `map-scope-enhancement-to-required-atc/data/`: `episodes_export_latest_before_rx.json`
  (Core, 378) and `episodes_export_lfl_latest_before_rx.json` (LFL, 21). Both import into `firestore-atc/atc_se_transcript`.
- Build: `NODE_OPTIONS=--max-old-space-size=8192 ng build --configuration development` exit 0.

## Last session changes (2026-11-30) — journal `specs/journals/2026-11-26-scope-enhancement-atc-map.md` (§12 section)
- Field audit: both exports carry every display field and don't overlap, so one collection works.
- Plan §12: import copies the export `meta` onto each doc as `source` (set core|lfl, products, anyauthor, groupdate, …).
  Added a per-set rules strip, a Set filter and set chips. Older exports without products/groupDate are rejected.
- Dropped `classify/requiredatcauthors` (LFL's 12 authors aren't in it). The specialist filter now comes from the rows,
  and load = 1 query. Transcript field `source` → `transcriptsource`. Dates are shown as IST days (14 rows were a day early).
- Transcript dialog: optional Dropbox **video link** with a format check (file link, not folder; rlkey; video
  extension) → `video_url` (direct download) / `video_url_shared` / `video_filename`. Table badge + Video filter.
- Tests: unit spec 33/33 (24 earlier + 9 video; caught a title-cased-id fallback bug); emulator walkthroughs 21/21 (`shots3.js`) + 12/12 video (`shots4.js`).

## Pending
1. **Collection loaded in production 2026-11-30** (`fir-sample-aae4a`, `firestore-atc/atc_se_transcript`) via
   `scripts/import_episodes.js`: 399 docs = core 113/173/92 + lfl 21, 0 transcripts. Route config done. Next: open the
   screen, check the tiles, paste one transcript (proves the app's write rules), spot-check View forms.
2. Hub `atc` e2e for this screen: needs approval as the 4th ATC screen, and the e2e repo isn't on this machine.
   It blocks the push (CLAUDE.md e2e rule).
3. Push + PR into `development`.
4. `graphify` python module is missing on this machine, so the graph was not rebuilt.
