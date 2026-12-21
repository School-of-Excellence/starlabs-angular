# PLAN (approved 2026-12-09) — Scope Enhancement recording → Participant Videos

## Today (prod, verified 2026-11-18 / 12-08)
Manual per SE recording: ops MOVE the `…_gallery_view.MP4` out of the backup folder, share it, add it on
**Participant Video Mapping** (`/participant_videos_mapping`, `participant videos`: participant, title = the
uP! Live Event name, type Event, eventref, URL), then pick it in **Evolution Mapping** (`evolutionmappingvideo`)
and make it **Live** (`liveevolutionmapping`). Participants watch on `/participantevolution` (web only).

## Event for the video = queue creation screen only
- **Map Live Event to Queue** → `queue generation.liveeventid`. Used. (Current queue: uP! Live Event April 2027 = 47/52 of ops' videos.)
- **Map Events to Queue** (`eventid[]`) — not used (wrong on 2 of 5 queues). `classify/sequeueeventmap` — not used (operator).
- Live Event stays **optional**: it is often created after the queue (operator 2026-12-09).

## Flow
```
SE-stage recording uploaded — final status `completed` only (server)
  ├─ backup doc: queueId, stage, seVideoUrl (share link of the gallery_view MP4)
  ├─ queue has Live Event? ── yes ─► create participant video ─► liveEventMapped = true, participantVideoId
  └─ no ─► liveEventMapped = false  (waiting)
Participant Video Mapping screen
  ├─ "N videos waiting for a Live Event" — per queue: count + Live Event set / not set
  ├─ ops set the Live Event on the queue creation screen
  └─ button "Update unmapped videos" ─► creates the participant videos for queues that now have a Live Event
                                        ─► liveEventMapped = true, participantVideoId
```

## Backup record = Firestore `zoom recordings backup/{doc}` (one per recording, written by the server)
| Field | For | Value |
|---|---|---|
| `queueId` | every queue (studio) recording | live assignment.queueid |
| `stageName` | every queue recording | live assignment.stagename |
| `seVideoUrl`, `seVideoFile` | Scope Enhancement stage only | Dropbox share link (public, viewer, download allowed) + file name |
| `liveEventMapped` | Scope Enhancement stage only | **boolean**: false = waiting, true = participant video created |
| `participantVideoId`, `liveEventId`, `liveEventMappedAt`, `liveEventMappedBy` | when mapped | ids / time / 'server' or the user |
Only **"Scope Enhancement"** stage recordings get `liveEventMapped` and a participant video. Other stages (incl. "Scope Enhancement Changework") only get `queueId` + `stageName`.

## Participant video written (same shape ops use)
`profileid`, `title` = Live Event name, `type` = 'Event', `eventref` = that event, `videourl` = `seVideoUrl`,
`recordeddate` = session date, `uploadedon`, `uploadedby` = a **profile id** (screens look it up as a profile — plain text would error):
server → **A&H Team.** profile `pWjGYPtZGtgQ5LvjA2aG` (prod, to confirm); "Update unmapped videos" button → the logged-in user's profile id. `delete` = false, `remarks` = [],
`backupDocId` (so it is never created twice).

## Changes
| # | Repo / file | Change |
|---|---|---|
| S1 | zoom-dropbox-migration `recordingOwnerService.js` / `server.js` | save `queueId`, `stageName` on queue recordings |
| S2 | `dropboxService.js` + `server.js` | SE stage: share link for the **gallery_view** MP4 → `seVideoUrl`. Link settings: public, viewer, **download allowed** (our player streams Dropbox via the `raw=1` link, which only works when download is allowed). Existing link → reuse; if its download is off → turn it on. **Same format as the team's links** (prod, 348 of 355 since Oct): a FILE link `https://www.dropbox.com/scl/fi/<id>/<file>_gallery_view.MP4?rlkey=…&dl=0`, public, download allowed — saved exactly as Dropbox returns it |
| S3 | `server.js` | SE stage: queue Live Event set → create participant video + `liveEventMapped: true`; else `false` |
| A1 | starlabs-angular `evolution-mapping-new` (Participant Video Mapping) | "Waiting for Live Event" panel: per queue — name, count, Live Event (set / not set). Query: backup where `liveEventMapped == false` (equality only, no new index) |
| A2 | same | **Update unmapped videos** button: for queues that now have a Live Event → create participant videos, set `liveEventMapped: true`; skip ones already created (`backupDocId`); confirm dialog with counts first |
| A3 | e2e (CLAUDE.md rule) | `data-testid` hooks + spec in the hub before push |
No nightly catch-up / Slack for this (replaced by A1+A2). The nightly folder-rename job stays as is.

## Decisions (operator 2026-12-09)
1. Automate **only up to Participant Videos**. Evolution Mapping pick + Live stay manual (no change to those screens).
2. File: **gallery_view**. No gallery_view → no video (backup still fine); listed in the waiting panel as "no gallery view".
3. Download: no player/checkbox change. The Dropbox link must have **download allowed** — that is what lets it play in our player.
4. Server and the Participant Video Mapping screen may write `participant videos` + the backup fields in **prod**.
5. **New recordings only.** Old SE recordings untouched.
7. **Map only after the upload FULLY succeeded** (operator 2026-12-09): the backup's final status is `completed` (every file verified in Dropbox at Zoom's size), checked at the end of the run — never at the start, never on `partial_success` / `failed`. The share link (S2) and the participant video (S3) are made only then. A run that ends partial/failed sets nothing; when a retry/repair later completes it, the mapping happens then. The **Update unmapped videos** button (A2) also only maps backups whose status is `completed`; the panel shows not-yet-complete ones separately ("upload not complete").
6. Only the **"Scope Enhancement"** stage is mapped to a video; every other stage only gets `queueId` + `stageName`.
