# 2026-12-08 — Workshop dashboard: who watched a zoom call's recording

## Ask (operator)
In `/workshop_dashboard/:id` → Challenge Progress Overview, a zoom call row: once a recording is attached
(`zoomvideoref`), show the people who watched it (`zoomvideowatch`) as a **Completed** chip, and open them in the side
panel on click, like the other rows.

## What landed
- **Count:** `zoomRecordingWatchers()` in `workshop-dashboard.engine.ts` — the people whose OWN zoom set in
  `participant workshop`.challenges has `zoomvideowatch === 'completed'`. The EiFlix app (web V2 + mobile, built the
  same day, workshop repo `docs/workshop-data-structure.md` `challenges[i].zoomvideowatch`) writes that value once the
  person plays the recording to its end − 10 min.
- **Gate:** only when the WORKSHOP's zoom set has `zoomvideoref` (`calculateZoomCallStats`, which used to be empty).
  No recording → the row is exactly as before: no chips, "Zoom call · no per-person status" (WDC-13 unchanged).
- **UI:** collapsed row → one Completed chip (`wdash-zoom-watched-chip`, same style as the other rows' chips);
  opened row → eyebrow "Recording watched" + a Completed button (`wdash-zoom-watched-btn`) → side panel with
  `status: 'completed'`, subtitle "<call> - Recording watched" (`onZoomRecordingClick`).

## Why these choices
- **Found by `challengeid` + type 'zoomcall', not by position.** That is how the app finds the set when it writes the
  mark. A curriculum insert can shift a person's copy (see the workshop repo's retro-insert notes), and position would
  then count the wrong set. A workshop set without a challengeid (very old data) falls back to the same position.
- **Only the string `'completed'` counts** — the only value the app writes.
- **Nothing else reads it:** `challengeStatistics` is read only by the overview, so totals, exports and the At a glance
  cards are unchanged.

## Known limits
- The mark is self-reported by the person's app and can be wiped by a whole-array write from an older copy (config
  trigger during a curriculum save, the dashboard's own "Move to next", another device). See the workshop repo's
  data-structure doc, "Stale-write caveat".
- Past viewers (~63, before the app wrote the mark) are not counted until the operator runs the backfill (scripts in
  `~/Documents/Development/script/zoomvideowatch-backfill/`, only after the web + mobile release).

## Tests
- Unit: `workshop-dashboard.engine.unit.spec.ts` — "zoomRecordingWatchers" (value, challengeid vs position, fallback,
  missing data).
- Hub: `workshops/workshop-dashboard-communication.spec.ts` WDC-17 (seed `setupZoomRecordingWatch` in
  `workshops/support/wshop.ts`): 1 Completed, panel lists p0 only; p1's mark sits on another call at the same position
  (negative control).
