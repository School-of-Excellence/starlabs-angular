# 2026-12-09 — Scope Enhancement recordings → Participant Videos

**Plan (approved):** `specs/plans/2026-12-09-se-recording-to-participant-videos.md`
**Repos:** zoom-dropbox-migration (branch `feature/se-participant-videos`) + starlabs-angular (`charan-release`). Server: committed + pushed (`ffd42df` on origin/main), **not deployed** (latest Cloud Run revision `zoom-to-dropbox-server-00039` is from 2026-06-20). Angular: shipped via charan-release.

## What landed
- **Server** (after a backup ends `completed`, Scope Enhancement stage only): gallery-view share link (public, viewer, download allowed) → `seVideoUrl`; queue Live Event set → participant video (title = Live Event name, type Event, uploadedby = "A&H Team." `pWjGYPtZGtgQ5LvjA2aG`), `liveEventMapped: true`; else `false` (waiting). Every queue recording also gets `queueId` + `stageName`.
- **Screen** `/participant_videos_mapping` (`evolution-mapping-new`): "Waiting for Live Event" card → panel per queue (ready / waiting for Live Event / upload not complete / no video link) → **Update unmapped videos** (confirm first).

## Why each constraint
- **Event = queue's Live Event only** (`liveeventid`, "Map Live Event to Queue"). Prod 2026-12-08: it matched 47/52 of the team's videos on the current queue; queue "Events" (`eventid[]`) was wrong on 2 of 5 queues (incl. current: "Online opportunities Marathon 11" = 0). `classify/sequeueeventmap` excluded (operator).
- **Live Event optional** (operator): it is often created after the queue → wait + button instead of guessing.
- **Only after a FULL upload** (operator): status `completed` = every file verified in Dropbox. Partial/failed set nothing; a later completed retry maps it.
- **gallery_view** = what ops use (prod links end `_gallery_view.MP4`).
- **Download allowed on the link**: our player streams Dropbox via `raw=1`, which only plays when download is allowed (operator). Same link format as the team: `www.dropbox.com/scl/fi/…?rlkey=…&dl=0` (348/355 of their links).
- **uploadedby = a profile id** (operator): screens look it up as a profile; plain text errors.
- **Video id `se_<backupId>`**, server uses `create()`, screen uses a transaction → never two videos for one recording.
- **Only "Scope Enhancement"** stage is mapped; "Scope Enhancement Changework" and other stages only get `queueId`/`stageName`.
- **New recordings only** (operator): old SE recordings untouched.

## Found / surprised
- The 17 Nov "deleted" originals (Pamela, Huma, Alok) were the team's manual MOVES into Participant Videos (move → video within 2–4 min). Pamela's backup record still says verified while its folder is empty — manual moves break backup records; the automation removes the need to move.
- Only the current queue (Evolution Prep — Dec 2026) has a Live Event today.

## Verification
Server: `test:routing` 40/40 (11 new), `test:e2e` ✅, `test:reliability` ✅ (JAVA_HOME=openjdk@21). Screen: `se-waiting.unit.spec.ts` 6/6; `ng build --configuration production` (see below). Hub e2e: `evomap/se-waiting.spec.ts` EMN-SE-01..03 drives all 7 new hooks (per-queue split with 3 negative controls, cancel writes nothing, confirm writes the video in the server's shape and leaves an existing one alone). Emulator lane: EMN-SE 3/3, full evomap 22/22. Readiness gate: MATCHED (evomap).

## Revert guide (per screen)
- **/participant_videos_mapping:** delete `se-waiting.ts` + `se-waiting.unit.spec.ts`; in `evolution-mapping-new.component.ts` remove the `runTransaction` import, the `./se-waiting` import, the `se*` fields, `this.loadSeWaiting()` in ngOnInit, and the "SCOPE ENHANCEMENT — WAITING FOR A LIVE EVENT" methods block; in the `.html` remove the `emn-se-waiting-card-90` button and the panel block at the end; in the `.css` remove the "Scope Enhancement videos waiting" block.
- **Server:** revert branch `feature/se-participant-videos` (seVideoService.js, getFileShareLink, ownerFields additions, the two `mapSeVideo` calls). Data written stays valid (participant videos are ordinary rows; delete those with `backupDocId` to undo).

## Pending
Operator approval → commit both; hub e2e for the screen; deploy server (code-only `gcloud run deploy --source .`); push Angular via the normal release flow.
