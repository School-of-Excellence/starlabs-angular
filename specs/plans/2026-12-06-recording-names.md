# Plan — names on call recordings

Status: APPROVED 2026-12-06 (operator: "just mention name in tiles, and build it").
Two repos:
- **starlabs-angular:** `feature/join-ready-check` (operator 2026-12-06: Angular work goes on the ready-check branch)
- **starlabs-cloud-function:** `feature/recording-names` (off `origin/development`)

## What
Recordings use our own recording page instead of LiveKit's default layout. The page shows one tile per person
with the person's **name** (from the call token). Nothing else is added (no role, no title).

## Changes
| # | Repo / file | What |
|---|---|---|
| 1 | angular `src/assets/recording/index.html`, `recording.js`, `recording.css` | The page: joins as the hidden recorder, draws a tile per person with their name, plays all audio, logs `START_RECORDING` / `END_RECORDING`. Camera off → name card. Screen share → large, people beside it. Hidden: the recorder, `EG_…`, `… - Ghost`. `?demo=N` draws fake tiles without a server. |
| 2 | angular `src/assets/recording/livekit-client-2.19.1.umd.js` | A copy of the app's `livekit-client` 2.19.1 browser build, so the page loads it from our own site. A copy, not an `angular.json` glob, because `angular.json` is cross-cutting for the readiness gate and would make every suite mandatory. |
| 3 | functions `components/recordingTemplate.js` (new) | `recordingLayoutOptions()` returns `{ customBaseUrl: <site>/assets/recording/index.html }` when `openvidu server/recording.namesOnVideo == true`, otherwise `{}` (today's default layout). The site is `https://breakthroughs.app` in prod and `https://breakthroughs-test.web.app` otherwise. |
| 4 | functions `components/openVidu.js` (`openViduStartRecording`), `components/livekitCloud.js` | Pass `await recordingLayoutOptions()` as the third argument of `startRoomCompositeEgress`. |

## Rollout
1. Deploy hosting and functions to starlabs-test.
2. Set `openvidu server/recording` `{ namesOnVideo: true }` on starlabs-test.
3. Record a 2-person call: camera on and off, and a screen share.
4. Check frames from the mp4.
5. Production: deploy, then the operator sets the switch.
