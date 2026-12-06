# Plan — choose mic / camera on or off in the Ready check, before joining

Status: APPROVED 2026-12-06 (operator: "Approve, build it"). Branch `feature/join-ready-check` (worktree
`starlabs-angular-readycheck`).

## Today
- **The Ready check** (`src/app/LiveKit/ready-check`) checks camera, mic and speaker, then "Join Call" turns on.
- **Joining always turns both on:** `joinCall()` does `setCameraEnabled(true)` and `setMicrophoneEnabled(true)`.
  Someone who wants to join muted or with video off can only change it after they're already in the call.

## What changes
- **Two buttons on the preview** (bottom, like Google Meet): 🎤 and 📷.
  - **When they show:** once the camera and mic checks have passed.
  - **Default:** both on.
- **Tap 🎤 off:** the button turns red, the mic level bar greys out, and the line under the preview says "You'll join muted".
- **Tap 📷 off:** the preview shows "Camera off — you'll join with video off".
  - Your camera stays tested and ready; it just isn't shown.
- **On Join:**
  - **Mic off:** the mic is set up as usual (noise filter included), then muted, the same way the automatic rejoin
    restores a muted mic. Unmuting in the call works as normal.
  - **Camera off:** the camera is **not started at all**, so nobody sees even a second of video. Turning it on in
    the call works as normal.
- **Unchanged:**
  - the checks themselves, and "Join Call" still needs camera, mic and speaker to pass;
  - the specialist's "Not joined yet" panel;
  - hosts and participants get the same buttons.

## Changes
| # | File | What |
|---|---|---|
| 1 | `ready-check.component.html` / `.css` | Mic and camera buttons on the preview (shown once both checks pass). Muted / camera-off look. Hooks `rck-join-mic-toggle`, `rck-join-cam-toggle`. |
| 2 | `ready-check.component.ts` | `joinMicOn` / `joinCamOn` (default true), plus a new output `joinPrefsChange: {mic, cam}`. |
| 3 | `join-livekit-call.component.html` | `(joinPrefsChange)="joinPrefs = $event"` on `<app-ready-check>` |
| 4 | `join-livekit-call.component.ts` `joinCall()` | Camera off → skip `setCameraEnabled(true)`. Make sure the local tile and the in-call camera button still work when it is turned on later. Mic off → publish, then `mute()`. Only on the first join; the automatic rejoin keeps restoring whatever state the person had. |
| 5 | Journal | Section + revert guide in `specs/journals/2026-11-27-join-ready-check.md` |
| 6 | e2e hub (uncommitted, you merge at release) | Register the 2 hooks in the queue suite. |

## Verification
- `ng build --configuration development` passes; the existing ready-check unit specs pass.
- In the app on starlabs-test: join with the mic off, then the camera off, then both off. The others see you muted
  or with no video, and turning each back on in the call works.
