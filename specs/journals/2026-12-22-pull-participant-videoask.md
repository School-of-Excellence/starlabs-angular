# 2026-12-22 — Pull from feature/participant-videoask (items 1–4)

Source: `feature/participant-videoask` at `7c43a48a` (worktree `starlabs-angular-videoask`), 5 commits 19–22 Dec. Operator
picked all four components. The build history and every design decision are in
`2026-12-19-participant-videoask-usability-plan.md` (pulled with this) and the three plans of 19 and 21 Dec.

## What came in (whole files)
Our copies were unchanged since the branch point (`fe912eff`), so each file equals the branch.
| # | Component | Files |
|---|---|---|
| 1 | Participant VideoAsk screen | `src/app/participant-videoask/**` (component rewritten; new `va-model.ts`, `va-review-player/`, `va-notes/`, `va-tag-log/`, `va-participant-panel/`) |
| 2 | VideoAsk templates | `src/app/content/arena-video-ask-input/arena-video-ask-input.component.{ts,html,css}` |
| 3 | Index `participantvideoask` · `tags` CONTAINS + `uploaded` ASC | `firestore.indexes.json` (the journal says it was created in production on 19 Dec) |
| 4 | Fonts Figtree + Bricolage Grotesque | `src/index.html` |
Not pulled: the worktree's uncommitted `angular.json` `starlabs-test` configuration.

## Data access
- **Update:** team notes are added to the answer (`participantvideoask/{id}.notes`, `arrayUnion`); tags as before; templates are
  archived or restored and edited (`arenavideoask`).
- **Create:** tag log entries now carry `videoaskdocid`.
- **Read:** live `onSnapshot` listeners (first 200, +200 per page) and `getCountFromServer` counts.
- **Delete:** templates are no longer deleted (Archive instead).

## Before a push
- `src/index.html` is cross-cutting: every suite runs.
- e2e (gate: TEST SUITES NEED UPDATE): 9 removed `pva-*` hooks still used by `profiles/participant-videoask-controls-addressable.spec.ts`;
  `ava-btn-010` still used by `content/interactive-controls/dashboards.spec.ts`; the new `pva-*`, `pvr-*`, `pvn-*`, `pvp-*`, `pvl-*`
  and `ava-*` hooks have no spec; 19 new controls have no `data-testid`.
- Write paths (tagging, archive/restore, edit save, notes, export) were only checked read-only on production per the
  branch journal.

## Revert guide (per screen)
- **1 VideoAsk screen:** `git checkout <commit before this pull> -- src/app/participant-videoask` and delete the four new
  `va-*` folders and `va-model.ts`.
- **2 Templates:** `git checkout <commit before this pull> -- src/app/content/arena-video-ask-input`. This brings back Delete
  (and its storage-then-throw bug noted in the branch journal).
- **3 Index:** remove the block from `firestore.indexes.json`; the production index can stay (unused).
- **4 Fonts:** remove the Figtree / Bricolage Grotesque `<link>` from `src/index.html`; only the new VideoAsk design uses them.
