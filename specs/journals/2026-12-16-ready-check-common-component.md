# 2026-12-16 — Ready check: common component, lighting, internet speed, face

Plan: `specs/plans/2026-12-16-ready-check-common-component.md`. Branch `feature/join-ready-check`. Functions and hub have their own journals of the same date.

## Why
| Decision | Why |
|---|---|
| Config object + presets (`CALL`, `MIC_ONLY`, `DEVICE_TEST`); `CALL` is the default | A screen says what it needs; the call page can't change by accident. |
| `handoff()` returns the choices and frees the devices | Callers used to read 5 internal fields and had to remember `release()`. |
| Files stay in `LiveKit/ready-check` | The queue suite owns the folder; `src/app/shared/**` triggers every suite. |
| Lighting and slow internet only warn | Operator. The texts never suggest turning the camera off. |
| No face = no Join | Operator. If the detector can't run, it does not block, so a broken download can't lock people out of a call. |
| Face detector loads after the speed test, and not on slow internet | ~9 MB would make the line look slow, and would keep people on slow lines waiting. Consequence: on slow internet the face rule is not enforced. |
| Detector on CPU, engine files shared with background blur | No second engine to ship; no fight over the GPU. |
| `@mediapipe/tasks-vision` pinned at 0.10.14 | Must match `assets/mediapipe/wasm`. Upgrading one means upgrading both. |
| Speed function in asia-south1, with warm-up calls | A far region or a cold start reads as slow internet. |
| Download test uses `ngsw-bypass` | The service worker would answer from cache and report a huge speed. |

## Surprises
- Lighting by AVERAGE brightness called a backlit silhouette "good" (background around the head counted). It uses the median of the face area now.
- Upload progress events overstate slow lines (they count buffered bytes), so pieces count only once answered.
- Local `node_modules` had tasks-vision 0.10.35 while the lockfile and shipped engine are 0.10.14. Both ran with the shipped engine.
- A laptop screen tilted down shows only the chest. The first real test said "can't see your face" and was right, so the help text now says to tilt the screen.
- **A striped shirt passed as a face.** With the head out of the picture it scored up to 0.69 (pass mark was 0.5), always cut off by the top edge. Now `isWholeFace()` needs score 0.8+, the whole face inside the picture and eyes above the mouth. After the fix: red for 2+ minutes with no face (best score 0.49); the real face scored 0.93–0.98 and turned green in about 3 s.
- **The video server's certificate had expired.** The test OCI master uses a 6-day Let's Encrypt certificate for its IP address. It can't renew while the server is off, so after a few days off every join fails ("could not establish signal connection") until it renews. On 16 Dec that was roughly 10 minutes after the start (expired 13 Dec, renewed between 12:14 and 12:15). The page had already offered Join Call. This may also be part of the slow starts of 6 and 9 Dec; not confirmed. The 2026-12-09 check (`probeLivekit`) does NOT catch this: the functions run with certificate checks off (`NODE_TLS_REJECT_UNAUTHORIZED = '0'` in openVidu.js and AWS_endpoint.js), so LiveKit looks "up" while browsers refuse it. Fix = also read the certificate's expiry date. Operator 2026-12-16: not now.

## Verification
- Unit: `src/app/LiveKit/**` all pass after the face fix; tsc and the development build are clean.
- Real camera and mic in Chrome: camera, mic and lighting read correctly. The face check's early passes were false; with the new rule it was red without a face and green with one.
- Instant meeting on starlabs-test: room created, pre-check shown while the server started, Join held back with no face.
- Pretend devices: dark / covered / backlit / too bright, throttled 0.4–10 Mbps, mic-only pop-up.
- **Not done:** being in a call (one join failed on the expired certificate; the operator then said to leave it), real internet speed (`speedProbe` is not deployed), real camera in the dark or backlit, the e2e suite.

## Deploy order
Functions (`speedProbe`) first. Without it the Network tile says "upload not tested" and nothing else breaks.

## Revert guide
- **Face only:** set `face: false` in `CALL` and `DEVICE_TEST`.
- **Lighting only:** set `lighting: false` in the presets.
- **Speed only:** in `checkNetwork()` replace the `netSpeed.measure` result with `{ down: null, up: null }`.
- **Call page:** restore `join-livekit-call.component.ts/.html`; the same files also carry the 2026-12-09 OCI-ready change, so revert by hunk.
- **All of it:** delete the new files in `LiveKit/ready-check`, the `.tflite` model and the package.json line.
