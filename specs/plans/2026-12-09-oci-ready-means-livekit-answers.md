# Plan — "server ready" means the video service actually answers (OCI)

Status: APPROVED 2026-12-09 (operator: "build the ready plan now").
- Functions: starlabs-cloud-function, `feature/oci-ready-livekit` off `origin/development` (worktree `starlabs-cloud-function-ociready`).
- App: starlabs-angular `feature/join-ready-check`.

## Today
- **What the call page waits on:** `OCI_System/instance_status`, specifically `master.state == running` and `media.instanceStates.ready > 0`.
- **How `ready` is decided** (in `collectOciStatus`): a media node counts as ready 8 minutes after Oracle created it, by time alone. Nothing asks LiveKit on the master whether it is up.
- **Result** (room "Recording Test", 7 Dec 01:15 IST):
  - the page showed Join Call;
  - `createOpenViduToken` couldn't reach LiveKit ("fetch failed") and answered 503 "Media node not ready";
  - the page fell back to "Getting a video server ready…".
- **Slow to notice:** the status is only re-read every 5 minutes by `CheckOciNodeStatus`, or on an Oracle VM event. LiveKit coming up is not an Oracle event.

## Changes
| # | Where | What |
|---|---|---|
| 1 | functions `OCI_endpoint.js` `collectOciStatus` | When the master is running, ask LiveKit `listRooms()` with a 4-second limit. Write `master.service: 'up' \| 'down'` and `master.serviceCheckedAt`. If the service is down, write `media.instanceStates.ready = 0`, whatever the 8-minute timer says. |
| 2 | functions: the LiveKit secrets | Add `LIVEKIT_URL_OCI` / `_API_KEY_OCI` / `_API_SECRET_OCI` to every function that writes the status: `ociEventWebhook`, `startOciMasterHTTP`, `stopOciMasterHTTP`, `scaleOciMediaNodes`. The scheduled job already has them. |
| 3 | functions: new `ociStatusCheck` (HTTP, signed-in users only) | Re-collects and writes the status. Skips the work if it was checked less than 20 seconds ago (`serviceCheckedAt`), so many waiting pages cost one check. Lets a waiting page flip within about 30 seconds of LiveKit coming up, instead of waiting for the next 5-minute run. |
| 4 | app `join-livekit-call` `checkServer()` | While the master is running but nothing is ready (or `service == 'down'`), call `ociStatusCheck` every 30 seconds. Join Call then appears only once a join can work. Older status docs without `service` behave as today. |
| 5 | app: waiting text | When the VM is up but the service is down: "The video server is starting up…" (the timer keeps counting). The 20-minute limit stays. |
| 6 | Journals | Functions and app journals, with revert guides. |
| 7 | e2e hub (uncommitted, you merge at release) | Only if the waiting text gets a new hook. |

## Not in this plan
- **Why the master's LiveKit was down for over 15 minutes after a start.** That's an OCI / VM issue: someone with SSH access checks the services on the master.
- **The idle-room cleanup closing rooms whose host is waiting** (you said "not now").

## Verification
- Unit test: a down LiveKit gives `ready = 0` / `service: 'down'`; an up one gives the timer result.
- **On starlabs-test:** stop the master, open a room, and watch the following:
  - Join Call appears only after LiveKit answers;
  - Join Call appears within about 30 seconds of that;
  - the first join works.
- **Deploy order:** functions first, then the app. The app treats a missing `service` field as today.
