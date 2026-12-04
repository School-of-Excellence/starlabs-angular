# 2026-12-04 — Scope Enhancement map: queue ↔ event mapping → SE video match

Screen: `/scope-enhancement-atc-map` (`src/app/ATC-Ops/scope-enhancement-map/`).
Builds on the read-only **Mapped videos** column (`16ec0504`).

## Problem
`/participant_videos_mapping` saves each video against an **event** (`participant videos.eventref` →
`event collection`), never a queue. The SE screen knows the episode's **queue** (the forms' queue). No link
between the two can be trusted: one queue spans 2–3 months, and **one SE event serves several queues**,
sometimes dated at or just after a queue's end.

## Operator decisions (2026-12-04)
- Mapping is **many-to-many**, set by hand in a dialog on this screen.
- Saved in the **`classify`** collection (default DB) as one document: `classify/sequeueeventmap`.
- Margin after queue end: **60 days**.

## Diagram
```
 atc_se_transcript (399 eps) ─► rows ─► 4 distinct queueIds ─► queue generation (4 docs: window, liveeventid)
                                                                         │
 event collection (all, 1 query, on dialog open) ────────────────────────┤
                                                                         ▼
                      DIALOG event × queue grid
                       • events listed: earliest queue start … latest queue end + 60 d (or "show all")
                       • a cell is enabled only if event start ∈ [queue start, queue end + 60 d]
                         (⚑ = after queue end); "show all" lifts it
                       • no saved doc yet → pre-ticked from liveeventid / mappedqueue[]
                       • live "participants matched N / M"
                                                                         │ Save
                                                                         ▼
                      classify/sequeueeventmap { queues: {queueId: [eventId]}, margindays: 60,
                                                 updatedat, updatedby }   (never writes queue/event docs)
                                                                         │
 participant videos (profileid in, delete==false) ───────────────────────┤
                                                                         ▼
                      MATCH per row: video.eventId ∈ map[row.queueId]
                        0 → "no SE video" · 1 → ★ · >1 → ★ nearest to Rx + "N matches"
                        before/after-Rx badge stays informational
                                                                         ▼
                      "Mapped videos" cell: ★ match on top, other videos below
                      Filter "SE video": matched / not matched
```

## Code
- Pure module (`scope-enhancement-map.ts`): `SE_EVENT_MAP_DOC`, `EVENT_MARGIN_DAYS = 60`, `QueueWindow`,
  `SeEvent`, `eventFitsQueue`, `eventAfterQueueEnd`, `eventsInRange`, `readQueueEventMap`,
  `prefillQueueEventMap`, `matchSeVideos`, `RowFilter.sevideo`, `EpisodeRow.seVideoMatches`.
- Dialog `se-event-map.dialog.ts` (test ids `sem-em-*`, literal).
- Component: load map doc + 4 queue docs with the videos; recompute matches on save.

## Verification
Unit spec for every pure function; `ng build`; operator run on real data; e2e in hub `atc` suite before push.

## Revision 2026-12-04 (operator-approved): save the matched link on the episode

- **Auto:** when the row's queue has mapped events and the participant has a video on one of them, save that link on
  `atc_se_transcript/{episode}`: `video_url` / `video_url_shared` / `video_filename` (as a paste would), plus
  `video_source` ('auto' | 'manual'), `video_pvid`, `video_eventid`, `video_linkok`, `video_setat` / `video_setby`.
  Several matches → the most recently **recorded** one. **No prescription-date check anywhere** (operator).
- **Runs on:** Save mapping, and the "out of date" banner's Apply. Opening the screen writes nothing.
- **Manual = protected:** a link pasted in the transcript dialog, **Use this**, **Mark no video / Clear link**. Each asks
  for confirmation first. A remap that would change a manual row opens a per-participant approval dialog
  (Keep manual / Use new; Cancel = keep all). **Back to auto** (confirmed) drops the manual choice.
- Legacy links saved before `video_source` existed count as manual.
- A non-Dropbox link is saved as is with `video_linkok: false` and flagged ⚠ in the cell (default, not contested).
- **Filter "Video link":** Auto · Manual · Missing · Out of date (stale or conflicting). It replaces the earlier
  "SE video" matched filter. The before/after-Rx badges are removed.

## Revision 2026-12-04 (operator-approved, choice a): several links per episode
- All distinct files on the queue's mapped events are saved (`video_links: [{pvid, url, shared, filename, eventid, linkok}]`).
  The same Dropbox file twice (link without its query string) counts once.
- `video_url` / `_shared` / `_filename` / `video_pvid` mirror the **first** link (choice a). Removing it moves the next one up.
- Cell: one line per saved link with ✕ remove; other videos get "+ add". Both confirm first and make the row manual.
  Clear all / Mark no video / Back to auto as before. Filter adds **⧉ Multiple links**.
- `video_matchkey` = the sorted participant-video ids of the match a decision was taken against. A manual row is only
  re-asked when the match changes, and "Keep manual" in the approval dialog stores the new key, so it isn't asked again.
