# 2026-11-27 — Join "Ready check" (plan `specs/plans/2026-11-27-join-ready-check.md`)

Branch `feature/join-ready-check` (worktree `starlabs-angular-readycheck`), one branch for all phases (operator).

## What changed
| Phase | Screen / file | Change |
|---|---|---|
| 1 | `LiveKit/ready-check/call-tab.service.ts` + `call-tab-blocked-dialog.component.ts` (new) | Join opens a blank tab **inside the click**, does the room work, then points the tab at `/joinroom/<id>`. Still blocked → dialog with **Open meeting** (fresh click) + "always allow pop-ups" steps for the detected browser. Room setup fails → blank tab closed |
| 1 | `appointment-studio`, `list-openvidu-room` (appointment join), `dynamic-studio-v2` (live-assignment join) | Use `CallTabService` (replaces the 2026-11-24 same-tab `router.navigate`); appointment handlers now have try/catch |
| 1 | `join-livekit-call.component.html` | Host "ended" text back to "Close and Join Meeting…" |
| 2–4 | `LiveKit/ready-check/ready-check.component.*` (new, hooks `rck-`) | Check panel: browser, camera, mic (+level meter), speaker (test sound + "did you hear it?"), network, computer. Each camera/mic error gets its own message + fix |
| 2 | `LiveKit/ready-check/device-help.ts`, `browser-info.ts` (new) | Help text per error × browser × OS; Mac/Windows privacy-settings deep links |
| 3 | `join-livekit-call.component.*` | One block from page open until Join; checks run during the server wait (was: only after the server was ready). Old `prepareParticipant()` getUserMedia + status row removed; "Enable Access" re-runs the checks |
| 4 | `LiveKit/ready-check/precheck-recorder.ts` (new), `join-livekit-call` | Participant entry on the room doc, field `precheck.<profileId>` (openviduroom/<room>), until connect; host "Not joined yet" panel (`lkj-notjoined`) on the call screen reads it from the room snapshot it already listens to |

## Why (the constraints)
- **A page cannot change browser or OS settings** — so: avoid the pop-up block (open in the click), detect + one-click fallback, and explain / deep-link the rest.
- **Camera / mic errors are distinguished by the browser's error**: `NotAllowedError` + Permissions API state → site block vs OS block vs dismissed ("denied by system" = OS); `NotReadableError` → busy, then each device tried alone to name the busy one; `NotFoundError` → enumerate devices for missing camera/mic.
- **Camera stays mandatory** (operator). Mic "can't hear you yet" and speaker problems only warn.
- **Checks run during the server wait** so the 10–15 min wait isn't wasted.
- **Records: participants only, only before the call** (operator): removed on connect, on End all (host deletes the room's `precheck` field) and when the room goes inactive; tab closed → `state:'left'` + `leftAt`; heartbeat every 60 s. Hosts (room `hosts`) never written. Join failing after checks → `state:'stuck', step:'connect'`.
- **Specialist sees it on the call screen only** (operator) — not in appointment studio.
- `joinroom-prejoin` still appears **only once the server is ready**, with Enable Access + Join inside — LKJ-01/02/03 and studio-session SS-11 rely on that.
- Mic picked on the Ready check is used in the call (else the built-in-mic default stays); a picked speaker too.

## Not done / deviations from the plan
- **Network test against the media server: not run before joining.** livekit-client 2.19.1 has `ConnectionCheck`, but it needs a call token (our token function can order media nodes) and it joins the room as the person (they'd appear to the host). Instead: online/offline + round-trip time to our own site + `navigator.connection` where available.
- Chrome's experimental in-page permission button: not used (experimental, Chrome-only).
- No history of problems (records are deleted on join, by design).
- **Stored on the room doc, not a sub-collection** (operator, 2026-11-27 "put in the main collection only"): the first version wrote `openviduroom/<room>/precheck/<id>`, which the DEPLOYED rules on starlabs-test AND production deny — they only cover `match/openviduroom/{doc}` (the repo's `firestore.rules` allow-all file is NOT what is deployed; the real rules live in the Firebase console). Now `updateDoc(room, {'precheck.<id>': …})` — per-participant field paths, so two participants never overwrite each other. Side effect: each check change / 60 s heartbeat rewrites the room doc every call page listens to (small, and it keeps the room "fresh" for wake-on-join).

## Revert guide (per screen)
| Screen | Revert |
|---|---|
| Studios' Join (3 handlers) | Replace `this.callTab.open()/go()/abort()` with `this.router.navigate(['/joinroom', id])` (same tab) or the original `window.open(url,'_blank')` after the awaits; drop the `CallTabService` import/inject |
| /joinroom pre-join | `git checkout charan-release -- src/app/LiveKit/join-livekit-call/` and delete `src/app/LiveKit/ready-check/` |
| Specialist panel only | Remove the `lkj-notjoined` block in the template + `watchNotJoined()` call after connect |
| Records only | Remove `startPrecheckRecord(...)` call in the room snapshot handler |

## Verification
- `tsc -p tsconfig.app.json --noEmit` clean; `ng build --configuration development` OK (CSS warnings are pre-existing, journey-coach-health-dashboard).
- **Not yet run in a browser / on starlabs-test.** To do: Safari Join (pop-ups default Block); block camera for the site; block Chrome in macOS Privacy; camera held by Zoom; participant stuck → host panel; participant joins → doc gone; host never written.

## Same day — Join needs mic + speaker ticked (operator)
Operator: Join was enabled before the mic and speaker showed a tick. Now Join needs ALL of camera ✓,
microphone ✓ (the level meter heard a voice) and speaker ✓ (test sound played and answered "Yes").
Picking another mic or speaker resets that tick. Under the disabled button `lkj-join-hint` says exactly
what is missing. The specialist's record now names the first un-ticked item.
**e2e impact:** hub `queue/join-livekit-server-wait.spec.ts` LKJ-03 clicks Enable Access → Join Call; Join
now stays disabled until the speaker test is answered, so LKJ-03 must click `rck-test-sound-btn` and
`rck-heard-yes-btn` first (and rely on Chrome's fake mic beep for the mic tick). Not updated yet.
Revert: `updateReady()` in `ready-check.component.ts` back to camera ok + mic not fail.

## Same day — Ready check redesign (operator: buttons went below the viewport)
| Change | Why |
|---|---|
| One card, `max-height: 100dvh − 32px` (full-bleed `100dvh` under 900 px): header · scrolling body · footer | The footer (server status while waiting, then Check again / Join Call) can never leave the screen; only the checks scroll |
| Server status moved into the footer (same `lkj-server-*` hooks) | Join appears in the same place the wait message was — no jump |
| Two columns ≥ 900 px: preview (mic level bar over the video, device pickers under it) · checks | Fits a laptop screen without scrolling; one column with a 30 vh preview below 900 px |
| Required checks as 3 rows + "N of 3 ready to join" bar; browser / network / computer as small tiles that widen only to explain a problem | Puts what blocks Join first; healthy system checks take one line |
Checked with a static harness of the real CSS at 1440×900, 1280×620, 768×1024 and 375×812 (ready + waiting footers): footer visible in all.
Revert: `git checkout 7665319a -- src/app/LiveKit/ready-check/ready-check.component.{html,css} src/app/LiveKit/join-livekit-call/join-livekit-call.component.{html,css}` (+ drop `requiredDone()`).

## Same day — pickers under their checks; computer check says why (operator)
- Camera / microphone / speaker pickers moved from under the preview to inside their own check row,
  all full width and the same height (operator: the mic and speaker dropdowns were different sizes).
  Measured in the harness: 397×40 each at 1440 px, 283×40 each at 375 px.
- Computer check: when it isn't a tick it now says what it found and what to do, e.g. "it has 2
  processor cores (video calls run best with 4 or more) and it has about 2 GB of memory (4 GB or more
  is recommended). Close other apps and browser tabs before joining…" (`rck-computer-help`).
  Note `navigator.deviceMemory` is Chrome/Edge only, rounded and capped at 8 GB.

## 2026-12-01 — "Update to start the call" (operator; plan `specs/plans/2026-12-01-call-update-gate.md`)
Operator: when a participant or specialist clicks to join an OpenVidu call and a newer STARLABS web version is out,
show "new update available, update to start the call". Gate on all four OpenVidu joins: participant studio
**Join Meeting Now** (appointment + queue), appointment studio join, queue studio **Start Meeting**. Zoom untouched.
| Decision | Why |
|---|---|
| Check runs AFTER `callTab.open()` and BEFORE any room work | The blank tab must open inside the click (Safari); no room is created/reactivated for a join that won't happen. Blocked → the blank tab is closed. |
| `UpdateGateService` is injected in `AppComponent` | Angular's `checkForUpdate()` resolves **false** for a version that is already downloaded (verified), so the gate remembers VERSION_READY from the app's 5-minute / tab-focus checks. |
| 3 s cap; no service worker / offline / error → join goes ahead | Never strand someone on the gate. A normal check takes ~15 ms; the first one right after the service worker installs took 3 s. |
| "Update now" = `activateUpdate()` + reload; then tap join again | A browser only opens a new tab from a fresh tap, so the join can't continue by itself after the reload. |
| Queue Join Meeting Now moved to `callTab.open()/go()` | It opened `/joinroom` synchronously; it now has to wait for the check. |
Tested in a scratch copy (production-style build with the service worker, pointed at starlabs-test; a test-only
`window.__updateGate` handle, NOT in the branch), served by a hosting-like local server: no update → join allowed
(~20 ms); new build served → popup, join blocked; Update now → page on the new build, join allowed; update already
found by the background check → still blocked; Not now → closes, next join shows it again. Not run against real
rooms / deployed hosting. Hooks `upd-dialog`, `upd-update`, `upd-later` — no e2e yet (operator: no e2e for now).
Revert: delete `ready-check/update-gate.service.ts` + `update-required-dialog.component.ts`, drop the
`allowJoin` lines in list-openvidu-room / appointment-studio / dynamic-studio-v2 and the inject in app.component;
restore `joinRoom_Queue`'s direct `window.open`.

## 2026-12-02 — Specialist sees who is on an old STARLABS version (operator; plan `specs/plans/2026-12-02-participant-web-release.md`)
Operator: the update popup only reaches people on this release, so specialists need to see which participant is
behind and ask them to update. Version format chosen by the operator (after "Release N", then "b145"): the
**actual version number, e.g. `1.0.145`**, automatic.
| Decision | Why |
|---|---|
| Version = `<MAJOR_MINOR>.<deploy run number>`, stamped by a CI step before `ng build`; `MAJOR_MINOR="1.0"` lives in that step | There was no real web version (`getAppVersion()` returned a fixed "1.0.0"). First draft read major.minor from package.json (0.0.0 → 1.0.0); the readiness gate treats any package.json change as cross-cutting and demanded all 15 suites, so it moved into the workflow and package.json went back to 0.0.0. The run number counts up by itself; major.minor is bumped by hand only for big releases. Test and live share the counter, so live numbers skip some. |
| Only the build part is compared | A major.minor bump never makes everyone look old (or new); the build number is always increasing. |
| Latest version read from `/assets/build-info.json` (`{"build": 145, "version": "1.0.145"}`, `cache: 'no-store'`), not the specialist's own build | Correct even when the specialist's own app is behind. JSON is outside every service-worker asset group, so it always comes from the site. |
| Stored as `openviduroom/<roomId>.releases.<profileId>` = `"1.0.145"` (own map), written once by the participant's call page | The Ready check (`precheck.<pid>`) and waiting (`waiting.<pid>`) entries are **deleted when the person joins**, so they can't carry it for people already in the call. Same room doc the page already writes; hosts are not recorded (like the Ready check). |
| Missing entry = old | Apps from before this change write nothing — exactly the people who need the nudge this time. Latest unknown (local "dev" deploy / fetch failed) → nobody flagged. |
| Shown in three places, specialist only | Waiting-room row (`lkj-wr-old-release`), not-joined row (`lkj-notjoined-old-release`), and an "Old STARLABS version" list for people already in the call (`lkj-old-release-row`): "Old version (1.0.143, latest is 1.0.145) — ask them to reload STARLABS". Clears by itself when the participant reloads. |
| `getAppVersion()` returns the version (`1.0.145`, `dev` locally) | `FCM_token.current_version` (Eiflix operations dashboard Version column) becomes real. |
Verified: `ng build --configuration development`; unit `web-release.unit.spec.ts` 6/6 (WRL-01…06); stamp step
simulated with run 145 → `WEB_VERSION = '1.0.145'` + valid JSON. **Not run in a live call** (needs two signed-in
people and a running video server) — first real check is a call on starlabs-test after the test deploy. No e2e spec
yet for the three hooks.
Revert: delete `src/app/build-info.ts`, `src/assets/build-info.json`, `ready-check/web-release.ts` (+ unit spec);
drop the "Stamp version" step in `deploy_19.yml`; in join-livekit-call
remove `recordMyRelease`, `askLatestRelease`, `oldRelease`, `oldReleaseText`, `oldInCall` and their calls/fields,
the three `*-old-release` blocks in the HTML and the `.nj-old/.wr-old/.nj-sub` CSS; `getAppVersion()` back to
`"1.0.0"`. (Versions already written to room docs / FCM_token stay; they are harmless strings.)

## 2026-12-06 — Choose mic / camera on or off in the Ready check (operator; plan `specs/plans/2026-12-06-precheck-mic-cam-toggles.md`)
Operator: after the mic and camera pass the check, let people choose to join muted or with video off, instead of
always joining with both on and fixing it inside the call.
| Decision | Why |
|---|---|
| Two round buttons on the preview (`rck-join-mic-toggle`, `rck-join-cam-toggle`), shown only once the camera AND mic checks are `ok` | Before that there's nothing to choose: the device may not even work. Default both on = same as before. |
| Mic off → still published (noise filter set up), then `mute()` after joining | Same path the automatic rejoin uses to restore a muted mic, so unmuting in the call works unchanged and the DFN pipeline is already built. |
| Camera off → `setCameraEnabled(true)` is skipped | Muting after publishing would show a frame of video first. Not starting it means nobody sees anything. `toggleCamera()` now fills `localParticipant` when the camera is first turned on in the call, because the join no longer did it. |
| Only the first join uses the choice | The automatic rejoin (`rejoin=true`) keeps restoring the state the person had in the call. |
| Camera-off preview = "Camera off — you'll join with video off"; muted = red button, grey level bar, "You'll join muted" | The person can see what they'll join with. The camera-off card got bottom padding so its text doesn't sit under the buttons (found in the preview). |
| Checks themselves unchanged | "Join Call" still needs camera, mic and speaker to pass, as before. |
Verified: `ng build --configuration development`; ready-check + call-feedback unit specs 11/11; the three states
(both on / mic off / both off) rendered from the real component CSS in a static harness. **Not run in a live call**:
first real check is joining on starlabs-test with mic off, camera off, both off, then turning each back on.
Hooks registered in the hub's `queue/livekit-controls-addressable.spec.ts` RCK-ADDR1 (fixme, needs media devices):
`rck-join-mic-toggle`, `rck-join-cam-toggle`, `rck-join-cam-off`, `rck-join-muted-note`.
Revert: in ready-check remove `joinPrefsChange`, `joinMicOn/joinCamOn`, `showJoinToggles`, `toggleJoinMic/Cam`, the
`.rck-join-toggles` block, the `rck-join-cam-off` card, the `!joinCamOn` part of the video's hidden class, the
`rck-muted` overlay class + note, and the `.rck-join-*` / `.rck-muted*` CSS; in join-livekit-call remove
`joinPrefs`, the `(joinPrefsChange)` binding, the `joinPrefs.cam` condition (camera always enabled again), the
`!joinPrefs.mic` mute after `startDfnBroadcast()`, and the `localParticipant` fill in `toggleCamera()`.

### 2026-12-06 (later) — toggles really switch the devices off; camera picker; call opens the picked camera
Operator, after trying it: "when i click the mic and video off it should be off in precheck also", and "for camera
also i need option to select which camera".
| Decision | Why |
|---|---|
| Camera off stops the preview camera track (light goes off); on opens it again (video only) | The first version only hid the preview, so the camera stayed on while the person believed it was off. |
| Mic off disables the audio track (silence, level bar 0) | Same reason; disabling instead of stopping keeps the mic check's result. |
| Camera picker shown once the camera check passes, even with one camera | So the person sees which camera they'll join with. Picking swaps only the camera (mic check kept) and switches the camera on. |
| Picking a mic, or any re-check, switches the mic back on | A re-checked mic must be heard; a muted one never could be, which would hide the toggles and leave Join blocked. |
| Re-check while the camera is off asks for the mic only | Keeps the camera light off. |
| The call opens the Ready check's camera (`prejoinCameraId`, as `ideal`) on join, on the first camera start after joining camera-off, and keeps it across a rejoin | Before this, the call ignored the camera picked on the Ready check (only the mic and speaker were carried over). `ideal` = an unplugged camera falls back to the default instead of failing. |
Verified: dev build, unit specs 11/11. **Not tried with real devices** (needs a signed-in call page on starlabs-test).
Revert (this part): in ready-check restore `toggleJoinMic/Cam` to only flip the flags, `pickMic/pickCamera` to
call `requestDevices()`, drop `keepCamOff`, the mic-back-on line, `cameraConstraint`, `startPreviewCamera`,
`stopPreviewCamera`, `emitJoinPrefs`, and the camera picker back to `cameras.length > 1`; in join-livekit-call drop
`prejoinCameraId` and `withPrejoinCamera`.
