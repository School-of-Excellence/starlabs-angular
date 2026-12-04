# 2026-07-07 — ATC Generation Ops: notes column + resizable detail

Follow-on to the same-day multi-select journal. Same screen
(`AtcGenerationOpsComponent`, `src/app/ATC-Ops/atc-generation-ops/`).

## What was done
Row click now opens **two** right-hand columns instead of one:
1. **Detail column** (existing metadata + Sources/Prompt/System/Output tabs) —
   now **resizable**.
2. **Notes column** (new) — an **append-only** operator note log.

## Notes — data model & WHY
- Stored as `opsNotes?: OpsNote[]` on the `queue_atc_generation` doc
  (`atc-ops.types.ts`). `OpsNote = { text, author?, authorUid?, at? }`.
- Written with `arrayUnion({ text, author, authorUid, at: Timestamp.now() })`
  in `AtcGenDataService.addNote()`. **WHY these choices:**
  - **Append-only via `arrayUnion`, not a subcollection.** Operator chose an
    append-only log (hand-off history, no overwrite). A field on the doc reuses
    the exact write surface `savePrompt()` already uses (same named DB
    `firestore-atc`, same collection) — no new Firestore rules/index and no new
    collection. Deliberately did NOT use a subcollection or the forbidden
    `atc_notes` collection (CLAUDE.md off-limits list).
  - **`Timestamp.now()`, not `serverTimestamp()`.** Firestore forbids sentinel
    values (serverTimestamp) inside array elements — it throws. Client time is
    acceptable for an ops annotation.
  - **Attribution from `AuthguardService.email`/`.uid`.** Those public fields are
    set from the auth-user subscription; no extra lookup needed.
  - Notes render realtime through the existing `listenDoc` single-doc listener —
    no second listener. `get notes()` sorts a copy newest-first.
- Trade-off noted: `arrayUnion` dedups on exact object equality, so two
  byte-identical notes in the same second (same author/text/timestamp) would
  collapse to one. Acceptable; realistically distinct timestamps/text.

## Resizable detail column — WHY
- Width lives in `detailWidth` (px), bound via `[style.width.px]`. The **table**
  is `flex:1 1 auto` and absorbs the slack; the **notes** column is fixed-width;
  only the detail column is user-resizable — matches the request ("first column
  expandable").
- Drag handle sits on the detail column's **left edge** (the table|detail
  boundary) with a `drag_indicator` grip icon. Resize uses **pointer events**
  (mouse + touch + pen) via `@HostListener('document:pointermove'/'pointerup')`
  with a `resizing` guard; `dx = startX - clientX` so dragging left widens.
  Clamped to `DETAIL_MIN 340 / DETAIL_MAX 820`.
- **Double-click** the handle snaps between min and max. Width **persisted in
  localStorage** (`atcOps.detailWidth`), SSR-guarded with
  `typeof localStorage === 'undefined'` (this is an SSR app).
- Layout: `.workspace` = table | .resize-handle | .detail | .notes. Under
  1080px it stacks vertically; the handle is hidden and `.detail { width:auto
  !important }` overrides the inline px width (inline style otherwise wins).

## Constraint note
No ATC data read/written by tooling; `addNote` is a runtime operator write to the
same doc `savePrompt` already writes — consistent with existing behavior, not a
CI/test seed. Verified via production AOT build (template + TS type-check) — green.
End-to-end drive not run (needs off-limits `firestore-atc` + live ops login).

## Pending / follow-ups
- No note edit/delete (append-only by design). Add soft-delete if operators ask.
- `author` displays the raw email; could resolve to a display name later.
- Notes column is fixed width; only the detail column resizes (as requested). If
  operators want the notes column resizable too, generalize the handle logic.
