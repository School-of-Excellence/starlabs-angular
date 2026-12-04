# 2026-12-03 — Participant VideoAsk: "Video Ask Question" column

`/participant-videoask` (`src/app/participant-videoask/`) gets a **Video Ask Question** column after Event: the question
the participant answered, read from that row's `arenavideoask` template (`questiontype`, `questionurl`) — the template docs
were already loaded for the title column, now kept whole in `templateDoc`.

| Question type | Shown as |
|---|---|
| image | 170×300 thumbnail (`pva-question-image`); click opens it large in an overlay (`pva-question-overlay`), click anywhere or Esc closes |
| video | Play placeholder (`pva-playquestion`) until clicked, then the video (`pva-question-video`) — nothing downloads until asked, same as the answer column; keyed `q:<docid>` so it never toggles the answer video |
| no `questionurl` | "—" |

Event column capped at 220px and wraps, so long event names stop pushing the table wide. Read only — no writes.

## Revert guide
- Before commit: `git restore "src/app/participant-videoask/"`.
- After commit: `git revert <sha>`, or by hand: drop `'questiontext'` from `displayedColumns`, the `questiontext`
  column + overlay in the HTML, `templateDoc` / `question` / `isQuestionPlaying` / `playQuestion` / `expandedQuestion` /
  `closeQuestion`, and the `.mat-column-event`, `.questionmedia`, `.zoomable`, `.question*` CSS.
