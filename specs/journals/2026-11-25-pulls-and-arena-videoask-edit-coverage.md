# Journal — pulls from development and dharshan-working; Arena VideoAsk Edit coverage (2026-11-25)

## What happened
- **Enroll dialog search (built, then dropped).** A search box (name or email) in the workshop dashboard's Enroll
  dropdown was built with `ngx-mat-select-search`, then removed at the operator's request before it was committed.
  Nothing of it remains in either repo.
- **Pulled `development`** into `nanda-development`: a fast-forward, with Vignesh's VideoAsk signed-URL change
  (`videoAskHlsUrl`, `/videoask-display` retired) and Charan's delivery dashboard fixes. The dev build is clean.
- **Pulled `dharshan-working`** at the operator's request: a clean merge. The only new code was the Edit option in
  `content/arena-video-ask-input` (pencil per row → dialog with title and description → `updateDoc`). Build clean.

## Why the hub test was needed
- The readiness gate blocked the branch after the second pull: Dharshan's five new hooks (`ava-btn-011`,
  `ava-inp-013`, `ava-txt-014`, `ava-btn-015`, `ava-btn-016`) had no hub spec. It blocks any branch carrying them.
- Hub `content/arena-video-ask.spec.ts` now has CN-47 (the dialog is pre-filled from the clicked row; Cancel writes
  nothing) and CN-48 (Update saves title and description on that row only; the other fields and VA4 are untouched;
  the table shows the change). `resetVideoAskTexts()` restores the seeded text before every case, because CN-44
  finds VA3 by its seeded title.
- Verified: the gate now matches (703 selectors present). The spec file passed 4/4 on the emulator. The first run
  failed one case at the login button, before the case's own steps; the rerun passed.

## Surprise
- In the Enroll e2e attempt, a click on a `mat-select` landed on its floating label (the notched outline catches
  the pointer). The content suite's `openSelect` / `_shared/mat-select.ts` already handles this: use it for any
  mat-select in a spec.

## Hub push
- Hub commit `d82b723` (CN-47/48) was pushed to hub `main` on 2026-11-25, before `nanda-development` was pushed.

## 2026-11-26 — CI console: "approval superseded"
- The rollout approval covered `25a28df`. The 08:30 push `2699f6d9` (a one-line comment change) reached GitHub, and
  its suites ran and passed, but the console kept `25a28df` as the head. Its push webhook evidently never landed.
  Approval sha ≠ the passing run's sha → "The approval is no longer backed by a passing run."
- Fix used: push a new commit (this journal), so the push webhook moves the head, resets the approval and re-runs
  the suites; then the tester approves again. The faster alternative needs a GitHub admin: redeliver the missed
  push webhook.
- Separate: the dev preview channel fails with HTTP 429, the Hosting storage quota on `starlabs-test`
  (site `breakthroughs-test`). Someone with access must lower the releases kept per channel or upgrade the plan.
  It does not block the approval.

## 2026-11-26 — re-approval, Hosting storage, release
- Re-approving failed: `approveRollout` creates a PR first, and PR #435 (from the superseded approval) was still
  open, so GitHub refused a second one and nothing was recorded. Closing #435 (not merging) let approval open #436.
  A console fix would reuse the open PR.
- The dev preview 429 persisted on Blaze: Hosting enforced a 10 GB project limit. `breakthroughs-test` kept every
  live release (1,166, 26.4 GB, since June 2025). Retention 100 left 13.7 GB (the newest releases are ~78 MB, and
  four other sites hold ~2.2 GB); retention 10 brought the project to 6.9 GB and the dev preview deployed.
- Released: #436 → development (12:11 IST) and #437 → production (12:15 IST); both deploys succeeded.
