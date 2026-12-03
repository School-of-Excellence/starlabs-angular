# 2026-12-03 — Pull from feature/join-ready-check (all)

Operator: "pull from feature/join-ready-check" → "pull all". 14 commits (27 Nov – 2 Dec, `2efa871b` … `e3c3a53d`),
36 files, taken as the branch's files whole. Safe: every file is either new on the branch or unchanged on
`charan-release` since the merge base `83dbf429` (checked blob by blob). The branch's own journals and plans came with
it and carry the WHY: `2026-11-27-join-ready-check.md`, `2026-11-27-openvidu-call-resilience.md`, plans
`2026-11-27-join-ready-check`, `2026-11-27-openvidu-call-resilience`, `2026-12-01-call-update-gate`,
`2026-12-02-participant-web-release`.

| Piece | Files |
|---|---|
| Ready check (embedded in the LiveKit call screen; opens in a tab Safari allows) | `src/app/LiveKit/ready-check/*` (new) |
| Call resilience, waiting room + alerts, offline drop, old-version flag | `LiveKit/join-livekit-call/*` |
| Deep Filter voice leveller + echo fade (`dfnEnabled` still starts `false`) | `LiveKit/dfn/vendor/deepfilternet3-noise-filter/*` |
| Update gate before OpenVidu joins; real web version | `ready-check/update-gate.service.ts`, `update-required-dialog`, `web-release.ts`, `build-info.ts`, `assets/build-info.json`, `app.component.ts`, `authguard.service.ts` |
| Call entry points | `list-openvidu-room`, `appointment-studio`, `dynamic-studio-v2` (gate); `dynamic-studio` (reopen clears waiting room); `monitor-liveassignment` (ID token on the token request) |
| CI | `.github/workflows/deploy_19.yml`: stamps `1.0.<run number>` into `build-info.ts` / `build-info.json` at deploy |

Build green (`ng build --configuration development`).

## Revert guide
- Before commit: `git restore --staged --worktree` the files above (new files: `git rm --cached` + delete).
- After commit: `git revert <sha>` — the pieces import each other (call screen and entry points use `ready-check/*`),
  so revert them together; reverting only the CI step leaves the version at the checked-in `build-info.ts` value.
