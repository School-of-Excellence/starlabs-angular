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

## 2026-12-07 — second pull: specialist call feedback + Ready-check mic/camera toggles

**Operator:** "from feature/join-ready-check, pull the feedback feature", then "get this also — mic and camera on/off
toggles in the Ready check".

Taken with `cherry-pick -n` (commit hunks only, not the branch tip):

| Commit | What |
|---|---|
| `386a31bc` | Specialist feedback after every OpenVidu call: new `src/app/LiveKit/call-feedback/`, hooks in `join-livekit-call`, plan + journal `2026-12-05-specialist-call-feedback.md`. |
| `6e2c85eb` | Ready check: choose mic / camera on or off before joining. |
| `9f71bb26` | Mic / camera off really switch off; camera picker. |

Left out: `c9b02acf` (names on the recording page, `src/assets/recording/`).

**Why it was clean:** `join-livekit-call` and `ready-check` on `charan-release` were byte-identical to each commit's
parent, so after the three picks both match the branch tip exactly.

**Checked:** `tsc` clean; LiveKit unit specs 41/41 (call-feedback CFB-01..05 included).

## Revert guide (per screen)
- **Before commit:** `git restore --staged --worktree src/app/LiveKit/join-livekit-call/ src/app/LiveKit/ready-check/ specs/journals/2026-11-27-join-ready-check.md`,
  then delete `src/app/LiveKit/call-feedback/` and the two new plans and the new journal.
- **After commit:** `git revert <sha>`.
- **Feedback only:** follow the revert guide in `2026-12-05-specialist-call-feedback.md`.
- **Toggles only:** revert `6e2c85eb` and `9f71bb26`'s hunks in `ready-check` and `join-livekit-call`.
