# 2026-12-06 — Names on call recordings

Plan: `specs/plans/2026-12-06-recording-names.md`.
App branch: `feature/join-ready-check`. Functions side: starlabs-cloud-function `feature/recording-names` (`docs/journals/2026-12-06-recording-names.md`).

## Why
- **What recordings looked like before.** They used LiveKit's default room-composite layout: plain tiles and no
  names. Checked on the prod Rekha–Tinuja recording (4 Dec) and a starlabs-test one.
- **The operator wanted the person's name on each tile.**
- **No call-side change was needed.** The recorder already knows every name, because `createOpenViduToken` puts
  `name: participantName` on each call token.

## Decisions
| Decision | Why |
|---|---|
| Our own recording page (LiveKit "custom template", `customBaseUrl`) | The default layouts can't be told to draw names. A template is LiveKit's supported way. The recorder opens it with `?url=&token=&layout=`, starts on `START_RECORDING` and finalises on `END_RECORDING`. |
| Plain HTML/JS in `src/assets/recording/`, not an Angular route | It needs no login. A route would load the whole app, auth guard and service worker inside the recorder. `src/assets/**` is neutral for the readiness gate. |
| `livekit-client` copied in as `livekit-client-2.19.1.umd.js` | The page must not depend on a CDN while recording. An `angular.json` asset glob is cross-cutting for the gate, so a copy is used instead. Version pinned to the app's (`package.json` 2.19.1); update the copy with the package. |
| Names only (operator) | Roles and a title were dropped from the plan, so no `hosts` query parameter is needed. |
| Camera off → name card; screen share → large with people beside it | A black tile with a name is less useful than a card, and the default layout also gives a share the most space. |
| Recorder, `EG_…` and `… - Ghost` hidden | They aren't people in the call (ghost = the app's background/duplicate identity). |
| Join retries 3×; if all fail, `START_RECORDING` then `END_RECORDING` straight away | LiveKit doesn't document what happens when a page never signals. Ending cleanly is better than a recorder stuck open. A failed attempt also fires `Disconnected`, so `END_RECORDING` is only logged after a real start. |
| On by default, with an off switch in Firestore (`openvidu server/recording.namesOnVideo: false`) | Operator 2026-12-06: "let it work by default" (the first version needed the switch turned on). If the page misbehaves inside the recorder, the off switch returns to the default layout without a redeploy. Hosting with this page must be live before the functions are deployed to a project. |

## Verification (2026-12-06)
- **Demo mode at 1280×720** in the browser pane, with no console errors:
  - 2 tiles side by side;
  - 5 tiles in a 3×2 grid;
  - 3 people plus a screen share (large share, people column);
  - name labels 17 px, readable.
- **Unreachable server:** 3 attempts, then `START_RECORDING`, `END_RECORDING`, in that order.
- **Functions:** the real `livekit-server-sdk` sends `customBaseUrl` when the switch is on, and nothing (default layout) when it is off.
- **Functions deployed to starlabs-test 2026-12-06** (on by default). The live test site doesn't serve this page yet, so `openvidu server/recording.pageUrl` on test points the recorder at the branch preview site (expires 2026-12-13); delete it once the live test site has the page. **NOT yet checked in a real recording.**

## Revert guide
- **Instant:** set `openvidu server/recording.namesOnVideo` to false. Recordings use the default layout again.
- **Code, app:** delete `src/assets/recording/`.
- **Code, functions:** drop the third argument from both `startRoomCompositeEgress` calls and delete `components/recordingTemplate.js` (see its journal).
