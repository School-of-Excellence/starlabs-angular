# PROGRESS

## Current state
- **Production:** `/scope-enhancement-atc-map` v1 (transcripts, Dropbox video link, video-only save, Remove) — via
  PR #444/#446 + releases. Prod write checked by the operator (test transcript removed). 399 episodes in `atc_se_transcript`.
- **`feature/scope-enhancement-atc-map` (pushed 2026-12-04, not yet in development):** Mapped videos column, queue ↔ event
  map (`classify/sequeueeventmap`), matched SE video links saved on the episode (auto/manual, multi-link, approval).
- Hub `starlabs-e2e-tests` `test/sem-video-map`: SEM-13..19 + SEM-06/07/12 fixed — PR into `main` open, not merged.

## Last session changes (2026-12-04) — journal `specs/journals/2026-12-04-se-map-videos-and-event-map.md`
- e2e for the new batch (65 hooks). The new confirm dialog would have broken merged SEM-06/07/12 — fixed in the same hub commit.
- Feature branch merged with `origin/development`; build exit 0; unit 70/70; e2e 19/19 twice locally, gate MATCHED.
- "Remove" re-filling from the mapping on the next Apply: accepted as is (operator).

## Pending
1. Merge the hub PR into `main`, then re-run the app branch check:
   `gh workflow run branch-channels.yml -R School-of-Excellence/starlabs-angular --ref feature/scope-enhancement-atc-map -f ref=feature/scope-enhancement-atc-map`
2. Console (cicdconsole.web.app): deploy preview → tester OK → Create PR → dev → merge → release to production.
3. On prod, first time: open **Map SE events**, check the pre-ticks, Save → Apply. Expect ~283/399 matched, 4 two-link rows
   (2 same-file dupes collapse to 1), 2 blank-link rows flagged. Mapping dates are mostly empty (923/960 videos undated).
4. `graphify` python module missing on this machine — graph not rebuilt.
