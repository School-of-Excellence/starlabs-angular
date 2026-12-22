# Plan — show the specialist which STARLABS version each participant is on

Status: APPROVED 2026-12-02 (operator: "yes build it"; version = actual version number `1.0.145`, automatic).
Worktree `starlabs-angular-readycheck`, branch `feature/join-ready-check`. Nothing committed.

## Today
There is no real web version. `authguard.getAppVersion()` returns a hard-coded "1.0.0".

## Changes
| # | File | What |
|---|---|---|
| 1 | `src/app/build-info.ts` + `src/assets/build-info.json` (new) | `WEB_BUILD` / `WEB_VERSION` = 0 / "dev" locally. |
| 2 | `.github/workflows/deploy_19.yml` | "Stamp version" step before `ng build`: version = `MAJOR_MINOR` set in the step ("1.0") + `github.run_number` (e.g. `1.0.145`) into both files. `/assets/build-info.json` is not cached by the service worker. |
| 3 | ~~`package.json` 0.0.0 → 1.0.0~~ | Dropped: the readiness gate treats a package.json change as touching every suite. major.minor lives in the deploy step instead. |
| 4 | `join-livekit-call` | The participant's call page writes `releases.<profileId>` = `"1.0.145"` on the room doc once (the Ready-check and waiting entries are deleted on join, so they can't carry it). Hosts not recorded. |
| 5 | `join-livekit-call` (specialist only) | Read `/assets/build-info.json` once = latest. Flag anyone waiting, not joined, or in the call whose build part is lower, or who has no version (= app from before this change): "Old version (1.0.143, latest is 1.0.145) — ask them to reload STARLABS". Quiet when everyone is up to date. |
| 6 | `authguard.getAppVersion()` | Return the version (`1.0.145`, `dev` locally) instead of "1.0.0" → `FCM_token.current_version` becomes real. |
| 7 | Journal | Section + revert guide in `specs/journals/2026-11-27-join-ready-check.md`. |

## Notes
- This release: every participant shows "old version" until they reload, because their current app never sends one.
- Only the build part is compared, so a major.minor bump changes nothing for the check.
- Studio screens (before the call) are not in scope. They could come later from `FCM_token.current_version`.

## Verification
`ng build --configuration development`; unit `web-release.unit.spec.ts`; CI stamp simulated. Live two-person call
on starlabs-test after the test deploy.
