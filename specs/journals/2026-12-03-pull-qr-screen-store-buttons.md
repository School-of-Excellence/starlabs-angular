# 2026-12-03 — pull: feature/qr-screen-store-buttons (exceptionalrouting)

**Operator:** "pull from feature/qr-screen-store-buttons" → pick 1 (the only component).

## What came in
Whole files from `origin/feature/qr-screen-store-buttons` @ `c0185595`, 3 commits:
- `5aecaf1b`: the app-download QR screen gets tappable store buttons.
- `bb402d62`: phones get one store button for their OS, with no QR codes.
- `c0185595`: tablets (Android and iPad, including iPadOS reporting as Mac, detected via touch points) get their
  store button instead of the desktop QR view. Desktops keep the QR codes. A narrow screen with an unknown OS
  gets both buttons.

## Why whole files were safe
`charan-release`'s copies of all three files were byte-identical to the merge base (`65e3cf8c`), so taking
the branch's version drops nothing of ours.

## e2e (before push)
The suite is `authroles` (glob `src/app/exceptionalrouting/**`). The new store-button and QR links
(`.store-btn.android`, `.store-btn.ios`, `.qr-box`) carry no `data-testid` yet. They need hooks plus
registration in the authroles spec before this is pushed.

## Revert guide (per screen)
- Before commit: `git restore --staged --worktree src/app/exceptionalrouting/`.
- After commit: `git revert <sha>`. The three files revert together, and nothing else depends on them.
