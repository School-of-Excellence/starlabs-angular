# Plan — "Update to start the call" (OpenVidu joins only)

Status: APPROVED 2026-12-01 (operator: "Yes, build it"). Built + tested; not committed (operator: "dont comit code"). Worktree `starlabs-angular-readycheck`, branch
`feature/join-ready-check` (where the call-tab code lives). Nothing committed.

## Rule
On an OpenVidu join click, check for a newer STARLABS web version first. If there is one: no call tab, no room
work — a popup "A new update is available. Update to start the call." → **Update now** reloads the page on the new
version; the person taps the join button again (a browser only opens a new tab from a fresh tap). No update, or the
check can't finish within 3 s (offline, no service worker, dev build) → the join goes ahead as today.

## Changes
| # | File | What |
|---|---|---|
| 1 | `LiveKit/ready-check/update-gate.service.ts` (new) | `blocked()`: true if a new version is already known (the app's 5-min / tab-focus checks) or `swUpdate.checkForUpdate()` finds one within 3 s. Remembers VERSION_READY. |
| 2 | `LiveKit/ready-check/update-required-dialog.component.ts` (new) | The popup: title, one line, **Update now** (activate + reload) and **Not now** (closes; no call). Hooks `upd-dialog`, `upd-update`, `upd-later`. |
| 3 | `OpenVidu/list-openvidu-room` (participant studio) | **Join Meeting Now** — appointment (`joinRoom_Appointment`) and queue (`joinRoom_Queue`, OpenVidu studios only): blank tab opens in the click as now → `await gate.blocked()` → if blocked: close the tab, show the popup, stop. Queue join moves to `callTab.open()/go()` so it can wait for the check. |
| 4 | `Scheduling/appointment-studio` (specialist, appointments) | Same gate in `joinRoom_Appointment` before the room work. |
| 5 | `queue system/dynamic-studio-v2` (specialist, **Start Meeting**) | Same gate in `joinOpenViduRoom()` before the room work. |
| 6 | Journal `specs/journals/2026-11-27-join-ready-check.md` | Add the update-gate section + revert guide. |

Zoom joins are untouched.

## Verification
- `ng build --configuration development`.
- Service worker only runs in a production build: serve `ng build` output locally, deploy-free test by building twice (change a string), leave tab 1 open on build A, swap in build B, tap Join → popup → Update now → page shows B → Join opens the call.
- No-update path: Join opens the call as before. Offline: joins after the 3 s cap.
- e2e: skipped for now (operator, earlier: "for now no e2e needed") — hooks added for later.
