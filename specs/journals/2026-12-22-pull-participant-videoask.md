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

## Fonts moved out of index.html (follow-up, same day, uncommitted)
`src/index.html` is cross-cutting for the readiness gate, so the pull's one-line font link made CI run all 15 suites. The
Figtree / Bricolage Grotesque link is now an `@import` at the top of `participant-videoask.component.css` and
`arena-video-ask-input.component.css` (the va-* parts render inside the VideoAsk screen, so its import covers them).
`arenastudioactivity` (queue) imports Bricolage itself and is unaffected. Development build passes.
Note: this follow-up removes the line from `index.html`, so its own push still runs every suite once.
Revert: put the `<link>` back in `src/index.html` and delete the two `@import` lines.

## 2026-12-23 — second pull: `fe327b4e` + `fba8d7ae`
Source `origin/feature/participant-videoask` at `fba8d7ae` (base of this pull: `7c43a48a`, the first pull).
| File | How | Change |
|---|---|---|
| `participant-videoask.component.ts`, `va-review-player.component.{ts,css}`, usability plan | whole file (ours = `7c43a48a`) | phone player taps, loading state, Open question, Previous/Next; Group by on the main bar, then after the filters |
| `participant-videoask.component.{html,css}`, `va-review-player.component.html` | 3-way merge from `7c43a48a`, no conflicts | our 19 hooks and the font `@import` (moved out of `src/index.html`) kept |
New hooks `pvr-loading`, `pvr-seekflash`, `pvr-vaname` registered in hub PVA-ADDR1; no unhooked controls.
Revert: restore the six files from `33a65a2d` (the first pull) and re-apply the font `@import` lines.
