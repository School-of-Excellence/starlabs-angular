# 2026-12-04 — Scope Enhancement map: Mapped videos column + queue ↔ event map

Screen `/scope-enhancement-atc-map`. Plan: `specs/plans/2026-12-04-se-map-queue-event-mapping.md`.
Commits `16ec0504` (Mapped videos column), `f94db760` (queue ↔ event map). Not pushed.

## What was found
- The SE screen and `/participant_videos_mapping` were not linked. The mapping screen writes `participant videos`
  (`profileid`, `eventref` → `event collection`, `recordeddate`, `type` ∈ Event/Interview/Testimonial, `videourl`,
  `delete` soft flag). There is no queue field and no "Scope Enhancement" type.
- All 399 episodes come from **4 form queues** (224 / 86 / 70 / 19), each 2–3 months long.
- The episode "queue" is the **forms'** queue. In the uP!/LYL export it differs from the ATC docs' `queueid` in 209 of 378
  episodes (84 match, 85 have no ATC queue id). LFL ATCs carry no queue id.
- Queue creation (`queue-creation-v3`) already links queue → event: `queue generation.liveeventid` and
  `event collection.mappedqueue[]`.

## Why each constraint landed
- **Read-only video column first.** The operator asked for recorded date, event, title and type for every video of the
  participant, to check by eye. The before/after-Rx badge (IST day, same day = before) is information only.
- **Many-to-many, set by hand.** Operator: a queue can't have one event, one event serves many queues, and events can
  fall at or after the queue's end. So the dialog is an event × queue grid.
- **60-day margin after queue end** (operator). It sets which events are listed by default. **Revised the same day:** the uP! live event (2025) that one queue needed was outside every window, so search now looks through all events (name or date, e.g. "2025") and any cell can be ticked, with ⚠ when outside the window. Original rule: a cell is enabled only inside [queue start, queue end + 60 d], so a
  Feb-2025 event can't be ticked for a Nov-2025 queue by accident; "show all" lifts this.
- **Stored in `classify/sequeueeventmap`** (operator), default DB, alongside other app-written classify docs. It is
  never written into `queue generation` / `event collection`, because queue creation manages `mappedqueue` and
  `liveeventid` (arrayUnion/arrayRemove) and other screens read them.
- **Pre-fill from queue creation's links until the first save**, so the operator only adds the missing events.
- **Match decides by event, not by date.** Because events can follow the queue's end, some real SE videos are after Rx.

## Not verified
- Real data: how many of the 4 queues already have links, and how many videos have no `eventref`. The read-only check
  script (scratchpad `qe/check.js`) needs `pass`, and `pass` was locked in this session (gpg timeout).
- The Firestore index for `participant videos` where `profileid in` + `delete ==`. `/evolution-prep-participants` runs
  the same query, so it probably exists.

## Pending
1. Operator: open the screen, map the 4 queues' events, save, spot-check matches.
2. e2e in the hub `atc` suite: seed `participant videos`, `event collection`, `queue generation` and
   `classify/sequeueeventmap`. The `sem-row-pv-*`, `sem-row-se-*`, `sem-em-*`, `sem-filter-sevideo` and
   `sem-open-event-map` hooks are not covered yet, so the gate blocks the push.
3. graphify rebuild failed: the `graphify` module isn't installed for system python3.

## Later the same day — the matched link is saved; manual links are protected
Commit: see `git log` (feat "save matched SE video link"). Plan revision in the plan file.
- **Why save on the episode doc:** the SE transcript doc is what downstream reads (`video_url` direct download). The
  operator asked that a match by queue + mapped event be saved there, not only shown.
- **Why `video_source`:** the remap must tell what it may overwrite. Auto rows follow the mapping. Manual rows (pasted,
  Use this, Mark no video) are only changed after per-row approval, and every manual change is confirmed first.
- **Why no Rx check:** operator. SE events can fall at or after a queue's end, so a date rule hid real videos. The
  tie-break is now the latest recording.
- **Unchanged links are not re-written by the transcript dialog.** Editing only the transcript keeps an auto link auto,
  and a non-Dropbox auto link no longer blocks the Save button.
- **Known gap:** "Remove" in the transcript dialog deletes the link and its source, so the next Apply may fill it again
  from the mapping. Use "Mark no video" to keep it empty.
- Verified: unit 66/66, `ng build` exit 0. Not yet run against real data; e2e hooks (`sem-vc-*`, `sem-va-*`,
  `sem-sync-*`, `sem-row-saved*`, `sem-row-pv-use`, …) are not yet in the hub. Not pushed (operator: no push).

## Real case: matched video with an empty link (Prasad Srinivasan)
Read-only production check: his queue (Evolution Prep - Feb 2025) has one mapped event (uP! Arena Apr-May 2025).
His `participant videos` doc on that event has a blank `videourl`, so Apply saved `video_source: auto` with no link,
and the row sat under Missing with no hint. **Fix:** a video without a link is no longer a match. It is counted as
`noLink` and the row shows "⚠ 1 video on a mapped event has no link". Rows already saved from such a video become
out of date, so the next Apply clears them. Also seen: every one of his 14 videos has `recordeddate` null, so the
"latest recorded" pick falls back to the doc id. Dates are often not filled in on the mapping screen.

## Several videos on the mapped event → save all, team trims
Read-only count (production): 283 / 399 episodes matched. 4 have two linked videos on the same mapped event: 2 are
the same file twice (Lavanya, Meghha) and 2 are different files (Sarika Kulkarni, Urmi Shah). 2 episodes have only a
blank link. 923 / 960 videos have no recorded date, so "latest recorded" can't really choose.
- **Why save all instead of picking one:** the operator wants to keep or trim them, not have the screen guess. Dates are
  almost never filled in, so any automatic pick would be arbitrary.
- **Why mirror the first link in `video_url`:** anything that reads one link keeps working (operator choice a).
- **Why `video_matchkey`:** after a manual trim (2 → 1), comparing the saved links with the match would flag a conflict
  forever. Storing the match the decision was taken against means a manual row is only asked about again when the
  mapping's match really changes.
- Effect on existing rows: auto rows with one match stay ok. Rows with two different files become out of date, and
  Apply adds the second link. Verified: unit 70/70, build exit 0. Not pushed.

## e2e coverage + ship prep (2026-12-04, later)
- Hub `starlabs-e2e-tests` branch `test/sem-video-map` (`a3e2fee`): SEM-13..19 cover the 65 new hooks (videos column,
  `sem-em-*`, `sem-vc-*`, `sem-va-*`, `sem-tx-video-unchanged`). Plan `specs/plans/2026-12-04-sem-video-map.md` (hub).
- **Found while writing them:** the transcript dialog now opens the confirm-video-change dialog whenever the link
  changes, so the already-merged SEM-06/07/12 would have hung on the next CI run. Updated in the same hub commit.
  The gate can't see this kind of break (it compares hook ids, not flows) — re-run the old cases after any flow change.
- **Why the video world is per case and not in seed-atc:** `classify/sequeueeventmap` is a single shared doc, and each
  case needs a different map (none / saved / a queue with no events). The seed only owns the teardown: `participant
  videos` + `event collection` (tagged) and the map doc (deleted outright — emulator only, written without a tag).
- Local emulator: SEM-01..19 green twice; with `emulator-wiring` + `prescribe-atc` 29/29. Gate ✅ MATCHED.
- App branch merged with `origin/development` (28 commits, no conflicts); build exit 0; unit 70/70.
- Operator: prod transcript-write check done (and the test transcript removed). The "Remove re-fills from the mapping
  on next Apply" gap is accepted as is ("Mark no video" is the way to keep a row empty).
