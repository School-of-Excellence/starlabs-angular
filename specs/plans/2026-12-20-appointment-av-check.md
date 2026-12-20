# Plan — AV check before a queue appointment

**Status: DRAFT, not approved.** UI mockup: `specs/plans/2026-12-20-appointment-av-check-ui.html`.
Builds on the common Ready check (`2026-12-16-ready-check-common-component`, pulled 2026-12-17) and the design
`queue-web-av-check (2).html`.

## 1. Rules (operator, 2026-12-20)

| Rule | Meaning in the code |
|---|---|
| **Appointments only** | Only a booked slot with `bookedslot[stage].slottype === 'appointment'`. Queue slots (`slottype` `'queue'` or missing) never show the AV check. |
| **Opens 30 minutes before** | AV Check button enabled from `bookedslot[stage].startdate − 30 min` until `enddate`. Before that: locked with a countdown. After `enddate`: hidden. |
| **Required before the session** | The participant is asked to pass it; the specialist sees the result (see decision D1). |

Which appointment: the **next appointment that has not ended**, in any stage of the token's `bookedslot`. The studio
already lists appointment participants whose current stage is earlier (`enddate > now`), so the check must not depend
on `currentstage`. Cancelled appointments (`appointments/<appointmentref>.cancelled === true`) are ignored.

## 2. Where it goes (existing screens)

| Screen | Route | File | Change |
|---|---|---|---|
| Queue Web | `/queue-web` | `queue system/QueueWebVerison1/queue-web-version1.component.*` | **AV box** in the Current Queue Activity card, after the explanation (html line 172), before the action button |
| AV check pop-up | opened from the AV box | new `LiveKit/ready-check/av-check-dialog.component.ts` | 4 steps: System, Camera setup, Voice, Speaker |
| Dynamic Studio | `/dynamicstudio` | `queue system/dynamic-studio-v2/dynamic-studio-v2.component.*` | AV badge on the waiting card, next to "Booked your slot" (html line 190) |
| Dynamic Queue Manager | `/dynamicqueuemanager` | `queue system/dynamic-queue-manager-clone/...` | "AV check" line next to the manual "Audio Video Test" (html line 1585) |
| Join Call | `/joinroom/:roomid` | unchanged | Its own Ready check still runs (the room or camera may have changed) |

## 3. Data

New field on the participant's `queue_token` document, keyed by appointment so a rebooked appointment needs a new test:

```
avcheck: {
  <appointmentId>: {
    passed: boolean,
    failedstep: 'system' | 'camera' | 'voice' | 'speaker' | null,
    reason: string | null,          // the plain-language reason shown to the participant
    warnings: string[],             // check ids that passed with a tip
    metrics: { camera: {...}, mic: {...}, network: { down, up } },   // for tuning the limits
    device: 'computer' | 'tablet' | 'phone',
    stagename, testedat: serverTimestamp(), attempts: number
  }
}
```

- Written with a field-path update (`avcheck.<appointmentId>`), so nothing else on the token changes.
- The old manual field `avtest` (Zoom AV test status) is **not** touched.
- Queue Web already listens to the token, so the box updates as soon as the result is written; the studio and queue
  manager already read tokens.

## 4. Phases

### Phase 1 — Checks in the common Ready check (`LiveKit/ready-check/`)
New pure files (no Angular), unit-tested like `lighting.ts`:
- `position.ts` — from the face box FaceFinder already returns: distance (too far / too close), centred, camera too
  high / too low.
- `voice-test.ts` — 3 s silence then 6 s sentence: room noise (dBFS), voice volume, clarity (voice minus noise),
  distortion (clipping), muffled. Measured with `echoCancellation`, `noiseSuppression`, `autoGainControl` **off**.
- `device-type.ts` — computer / tablet / phone.
New config `AV_APPOINTMENT` in `ready-check.config.ts`: phone blocks; face, lighting, position, voice required.

Fixes to the design's engine before porting:
| Design problem | Fix |
|---|---|
| Bluetooth mic always blocked | Bluetooth only adds a tip; only a measured "muffled" result blocks |
| Slightly dim light blocks | Only "too dark" and "light behind you" block; dim is a tip |
| No voice heard still shows "Room is quiet", "Volume is good" | All three voice tiles show "not tested" until a voice is heard |
| Face detection from a CDN, different version | Use the shipped `assets/mediapipe` engine and model (FaceFinder) |
| Offline doesn't stop the test | Offline blocks the System step |
| Internet is only the browser's estimate | Use the measured speed (`net-speed.ts`); slow only warns |

### Phase 2 — AV check pop-up (`av-check-dialog.component.ts`, hook prefix `avc`)
Stepper: **System → Camera setup → Voice → Speaker → Result**, as in the mockup. Opened through `ReadyCheckService`
(or a sibling `open()`), returns the result. Releases the camera and mic on close. Saves a failed result when closed
before passing (the step and reason the person was on), so the queue page can say why.

### Phase 3 — AV box on Queue Web (hook prefix `qwv1`, existing)
- New pure `av-appointment.ts` next to the component: `nextAppointment(bookedslot, now)` and
  `avState(appt, result, now)` → `hidden | locked | open | passed | failed`. Unit-tested with fixed clocks.
- A 1-second timer only while the state is `locked` (countdown) or near a boundary; the page otherwise only
  refreshes on data changes.
- Hidden while an inline form, Evolution Mapping or the studio screen is showing.
- If a studio invitation arrives during the test, the pop-up pauses the test and closes, so the invitation (which
  has its own countdown and chime) is never covered. The test can be run again.

### Phase 4 — Save the result
`avcheck.<appointmentId>` field-path write from the pop-up. **Before coding:** confirm the deployed Firestore rules
let a participant update their own `queue_token` (the repo's `firestore.rules` is emulator-only). If not, a small
callable function writes it instead.

### Phase 5 — Specialist screens
- Dynamic Studio: badge on each appointment card — "AV passed", "AV not passed: <step>", "AV not done".
- Dynamic Queue Manager: "AV check: passed 7:12 PM / not passed (Voice) / not done".

### Phase 6 — Tests and records
- Unit: `position`, `voice-test`, `device-type`, `av-appointment` (clock-driven: 31 min before = locked, 30 = open,
  after end = hidden, queue slot = hidden, cancelled = hidden).
- e2e (starlabs-e2e-tests, queue suite owns `src/app/queue system/**`): seed a token with an appointment slot and a
  queue slot; cases for every box state, the pop-up steps with fake media devices, the studio badge. App hooks land
  first, spec second.
- Journal `specs/journals/2026-12-20-appointment-av-check.md`.

## 5. Decisions still open
| # | Question | Default in this plan |
|---|---|---|
| D1 | If not passed, warn the specialist or block "Bring To Studio"? | **Warn** — a faulty check must not stop a session |
| D2 | Does a pass carry over when an appointment is rescheduled? | Keyed by appointment id: same id keeps the pass, a new booking needs a new test |
| D3 | Tablets allowed? | Yes (design allows them) |
| D4 | Limits (noise dB, light levels) | Design's values, saved with every attempt and tuned after ~20 real participants |

## 6. Deploy order
1. `speedProbe` function (already needed by the Ready check).
2. Firestore rule or callable from Phase 4, if needed.
3. App.

## 7. Revert
- Box only: remove the AV box block from `queue-web-version1.component.html`.
- Everything: delete the new files in `LiveKit/ready-check` and `av-appointment.ts`, revert the three screens' hunks.
  The `avcheck` field on tokens is harmless if left.
