# 2026-12-02 — Pull from sashong-development: uP! count, schedule times, VideoAsk preview

Operator: "pull from the sashong-development" → "pull 1 2 3". All three come from Sashong `86f656ef` (30 Nov), taken with
`git cherry-pick -n` so ONLY that commit's hunks land. A whole-file take of `journeycoach-dashboard.component.ts` would
have removed 42 charan-release lines; the cherry-pick applied cleanly with the commit's exact stat (+39 / −20), nothing
of ours removed.

| # | Screen | Change |
|---|---|---|
| 1 | JC Health participant side panel (`participant-slideover.component.ts`) | "uP! count" in the profile block (`jcso-up-count`): how many of the participant's `opportunitiesConsumed` (the dashboard already fills it from `consumedproducts`) are in `UP_LIVE_PRODUCT_IDS` — three hardcoded product ids. Read only. |
| 2 | Journey Coach dashboard (`journeycoach-dashboard.component.{ts,html}`) | Onboarding / coaching schedule buttons show date + time (`MMM d h:mma`, upper-case) instead of date only. New column "Scheduled For" (`coachscheduledfor`): the host(s) of the booked coaching call, only while it is neither attended nor cancelled. Read only. |
| 3 | VideoAsk input (`content/arena-video-ask-input`) | Video previews use `<video [src]>` with `bypassSecurityTrustResourceUrl` (was a `<source>` child with a plain trusted URL, which Angular blocks as an unsafe resource URL, so the video never loaded). Whitespace tidy. |

Build green. Gate (temp commit, base origin/development): 1 new hook `jcso-up-count` needs a spec in the `journey` suite
before push.

## Revert guide (per screen)
- Before commit: `git restore --staged --worktree` the file(s) of that screen — each row above is independent.
- After commit: `git revert <sha>`, or revert one screen by hand: #1 = `UP_LIVE_PRODUCT_IDS`, `upCount`, the uP! `<div>`,
  `opportunitiesConsumed?` on `SlideoverRow`; #2 = the `coachscheduledfor` column entry + its `<span>` block, the two
  `date:'MMM d h:mma' | uppercase` pipes back to `mediumDate`, `'coachscheduledfor'` out of the default-cell exclusion list;
  #3 = the two `<video>` tags + `sanitize()`.
