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
