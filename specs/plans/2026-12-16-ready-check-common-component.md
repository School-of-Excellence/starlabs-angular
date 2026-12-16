# Plan — Ready check as a plug-and-play component

Status: APPROVED 2026-12-16 ("Build, don't commit") for phases 1, 1b, 1c and 1d. Phase 2 is NOT approved yet. Repo starlabs-angular, branch `feature/join-ready-check`.

## Today
- `app-ready-check` is already its own component: no room, server or Firestore in it. Only `/joinroom` uses it.
- What stops reuse: camera + mic + speaker are always required; the wording says "join this call"; the caller reads
  5 internal fields and must remember to call `release()`; the card, hint line and buttons live in the call page.

## Phase 1 — make it reusable (call page looks and behaves the same)
| # | File | What |
|---|---|---|
| 1 | `LiveKit/ready-check/ready-check.config.ts` (new) | `ReadyCheckConfig { need: camera/mic/speaker each 'required' | 'optional' | 'off'; showSystem; joinToggles; purpose: 'call' | 'recording' | 'test' }`, the presets `CALL` (today's rules), `MIC_ONLY`, `DEVICE_TEST`, and the pure rules `isReady()`, `missingHint()`, `mediaConstraints()`. |
| 2 | `ready-check.component.ts/.html` | `@Input() config = CALL`. Ask the browser only for devices that aren't 'off'; hide their rows; count "x of N" from the required ones; an optional device that fails only warns. Wording from `purpose`. |
| 3 | same | `handoff(): ReadyCheckResult { mic: {on, id}, camera: {on, id}, speakerId }` returns the choices and frees the devices in one call. |
| 4 | `device-help.ts` | Two call-only texts ("to join this call", "meeting link") depend on `purpose`. |
| 5 | `LiveKit/ready-check/ready-check-dialog.component.ts` + `ready-check.service.ts` (new) | One-line use from any screen: `const r = await readyCheck.open({ config: MIC_ONLY, title, action })`; null when closed. Dialog owns card, hint, Check again and the action button. Hooks `rcd-*`. |
| 6 | `join-livekit-call.component.ts/.html` | Uses `handoff()` and `missingHint()`. Server wait, Join button and all `lkj-*` / `joinroom-*` / `rck-*` hooks unchanged. |

## Phase 1b - lighting check (operator 2026-12-16)
| # | File | What |
|---|---|---|
| 7 | `LiveKit/ready-check/lighting.ts` (new, pure) | `lightingOf(pixels, w, h)` -> `good / covered / dark / backlit / too-bright`, from average brightness, the middle of the picture against its edges, and the share of washed-out pixels. Starting limits are constants, tuned on real webcams. |
| 8 | `ready-check.component.ts` | While the preview runs, draw one small frame (64x48) to an off-screen canvas every second. Skip the first 2 s (camera is still adjusting); change the result only after 3 equal readings, so it doesn't flicker. Stops when the camera is off, switched or released. Nothing is saved or sent; only the result code is kept. |
| 9 | `ready-check.component.html`, `device-help.ts` | "Lighting" line under Camera (`rck-row-light`) with the fix, plus a short note on the preview (`rck-light-note`). |
| 10 | `precheck-recorder.ts` | New check key `light`, so the specialist's "not joined yet" record shows it too. |

| Result | Text | Fix shown |
|---|---|---|
| good | Good lighting | - |
| covered | Your camera looks covered | Open the camera shutter or wipe the lens. |
| dark | It's too dark to see you clearly | Turn on a light in front of you, or face a window. |
| backlit | The light is behind you | Turn so the window or lamp is in front of you, or close the curtain. |
| too-bright | The picture is too bright | Move away from direct light, or dim the lamp. |

Rule: a warning only, never blocks Join, and it is a separate check so the camera tick stays green. Config `lighting: true`
when the camera is used; off for MIC_ONLY. Since phase 1d it judges the face that was found; without one, the spot where a face usually sits.

## Phase 1c - internet speed check (operator 2026-12-16)
Need per person, from the app's own limits (`adaptive-quality.service.ts`, livekit-client layer bitrates; about 0.1 Mbps
for audio included). Upper limits: LiveKit sends less when a layer isn't watched or the line is slow.

| Quality level (picked from the computer) | Upload |
|---|---|
| minimal 240p | 0.3 Mbps |
| low 360p | 0.7 Mbps |
| medium 540p | 1.5 Mbps |
| high 720p | 2.2 Mbps |
| ultra 720p | 3.5 Mbps |
Screen share adds up to 2.5 Mbps. Download: up to 0.8-2.5 Mbps for one large video; 0.16-0.45 Mbps per small tile.

| Result | Download / upload | Shown |
|---|---|---|
| good | 3+ / 2+ Mbps | Good - 24 Mbps down, 8 Mbps up |
| okay | 1+ / 1+ | Okay - video may be less clear at times (still a tick) |
| slow | either under 1 | Warning: "Your internet is slow - video may freeze." Move closer to the Wi-Fi router, and stop downloads and other videos. |
| very slow | either under 0.5 | Warning: "Your internet is too slow for a clear call." Switch to another Wi-Fi or a phone hotspot, then click "Check again". |

| # | File | What |
|---|---|---|
| 11 | `LiveKit/ready-check/net-speed.ts` (new) | Download: time `assets/ah-black-logo-only.png` (393 KB, no-store, `ngsw-bypass`). Upload: POST 400 KB to #13. 5 s cap each; a timeout counts as the speed reached so far. Pure `speedResult(down, up)`. Limits are constants. |
| 12 | `ready-check.component.ts/.html` | Network tile shows the speeds. Runs on open, on Check again and when back online; replaces the browser's own guess (Chrome only, capped at 10 Mbps). Delay and offline checks stay. If the upload test can't run, it judges on download alone and says so. |
| 13 | functions: `speedProbe` (new, asia-south1) | Signed-in POST, 1 MB limit, throws the body away, answers 204. A small first call wakes it so a cold start isn't counted as slow internet. Needs a functions deploy before the app. |

Wording rule (operator 2026-12-16): slow-internet and lighting messages never suggest turning the camera off. The existing
mic / camera buttons on the preview stay as they are.

Warning only, like lighting. It measures the line to Google, not to the OCI video server; testing that server needs a join.
Not included: starting the call at a quality level chosen from the measured speed (changes call behaviour; separate decision).

## Phase 1d - face detection (operator 2026-12-16: "face needs to be detected"; no face = block Join)
| # | File | What |
|---|---|---|
| 14 | `LiveKit/ready-check/face-finder.ts` (new) | MediaPipe `FaceDetector`, loaded on demand after the speed test, on the engine already shipped for background blur. One picture a second. Seen after 2 hits, gone after 5 misses. |
| 15 | `assets/mediapipe/blaze_face_short_range.tflite` (new, 230 KB) | Google's model, download approved by the operator. `@mediapipe/tasks-vision` 0.10.14 becomes a direct dependency (the version the blur package already pins). |
| 16 | `ready-check.config.ts`, component | `face: boolean` (on for CALL and DEVICE_TEST). Join needs a face when the camera is required. Hooks `rck-row-face`, `rck-face-note`. |
| 17 | `lighting.ts` | Judges brightness on the face box. |

Never blocks when the detector can't run: files blocked, old browser, not loaded in 20 s, or internet measured as slow (the
detector is a ~9 MB download, so it is skipped there). Switching the camera off is possible only after a face was seen.

Stays in the call page: server waiting, the version check, and the "not joined yet" record (`PrecheckRecorder` is tied to
`openviduroom`).

## Phase 2 — plug it in, one screen at a time
| Order | Screen | Use |
|---|---|---|
| 1 | Group chat voice note | Only when the mic fails: `MIC_ONLY` dialog in place of "Microphone unavailable: permission denied". |
| 2 | "Test my camera and mic" | `DEVICE_TEST` dialog from a button, so people can check before the call. Placement: operator. |
| 3 | Zoom `/openmeeting` | Check before Zoom starts. Device choices can't be confirmed as passable to Zoom, and Zoom may show its own preview; a short trial comes first. Its template must not be restructured (Safari gallery layout). |

Not included: ATC recording screens (outside the test pipeline), the LiveKit Cloud room (nothing links to it), the old AWS call
page (not routed), the mobile app (Flutter needs its own).

## Decisions
- Files stay in `LiveKit/ready-check`: the queue suite owns that folder, while `src/app/shared/**` triggers every suite.
- Inline component AND dialog: the call page needs it inline (checks run while the server starts); others need one line.
- Defaults equal today's call rules, so the call page can't change by accident.

## Verification
- Speed: unit tests for the limits and timeouts; browser check with throttled network (0.4, 0.8, 2 and 10 Mbps).
- Lighting: unit tests with made-up frames (dark, covered, backlit, bright, normal, darker skin tone in good light must be
  'good'); then a real webcam check by the operator to tune the limits.
- Unit: rules per preset; `CALL` gives exactly today's ready rule and hint; handoff stops all tracks.
- Browser with fake devices: `/joinroom` before/after; dialog with mic only never asks for the camera.
- e2e: existing queue cases unchanged; new dialog case + `rcd-*` hooks; run the queue suite once before push.
- Journal with a per-screen revert guide. Commit, push and deploy only on approval.

## Order
The uncommitted OCI-ready change touches the same call page files; commit it first so the two stay separate.
