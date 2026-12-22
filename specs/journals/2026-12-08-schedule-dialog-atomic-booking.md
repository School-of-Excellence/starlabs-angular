# 2026-12-08 — Journey Onboarding Schedule dialog: booking is all-or-nothing

File: `src/app/Journey Onboarding/schedule-dialog/schedule-dialog.component.ts` → `confirmSlot()`.

## What happened (production)
Saanya Punjkaran's Journey Onboarding window, 9 Dec 2026 12:00–13:00 IST (`availability/5Xpb8aIuKyRQdDxitHJS`),
showed **Unused** in the Specialist Appointment Studio but **Booked** when opened. The slot had been set
`booked: true` on 7 Dec 2026 at 15:01 IST, 27 s after the window was created, and no appointment pointed at it.
It was meant for Ramesh Raghava Varier's add-on onboarding (Super Life Directives & Charisma Intensification,
`participantjourneyproduct/ABBy2aAQx2aluv0BrGuI`).

## Why
| Step in the old `confirmSlot` | Problem |
|---|---|
| Slot marks: `getDoc(...).then(updateDoc(...))` per window, not awaited | Sent **before** the appointment was even built, so they landed whatever happened next |
| `journeyid: pjp['journeyref'].id` | Add-on journey products have `journeyref: null` → TypeError |
| The map was built **outside** the `try` | The TypeError skipped the alert and never closed the spinner; no appointment, no journey-product update |

The Studio reads a window's status from its appointments (none → Unused) and the slot detail from the slot flag
(booked), so the two disagreed.

## Change
- Slot marks, the appointment and the `participantjourneyproduct` / `participantsproduct` update commit in **one
  `runTransaction`**. The transaction re-reads each window and refuses (`slot-taken`) if the picked slot is no
  longer free.
- `journeyid` = `journeyref?.id ?? null`; `participantproductid`, `loggedid`, `platform` default to `null`
  (Firestore rejects `undefined`); a role with no host maps to `[]` instead of throwing.
- Building the map is inside the `try`; the spinner closes in `finally`, and also on the "no longer available"
  path (it was left open before).
- Same slot-matching rules as before (overlap → `available: false`; the exact picked slot → `booked: true`).

## Data fix (production, 2026-12-08, operator-approved)
Created `appointments/17z7rTyLwVOerYNHvzVa` (Journey Onboarding, 9 Dec 12:00–13:00 IST, Ramesh, host Saanya,
`slotdata` → the already-booked slot, `platform: openvidu`, `loggedid: null`, `backendnote`) and set the add-on
journey product's `onboardingscheduled`, `onboardedby`, `appointmentid`, `orientationstatus: scheduled`.

## Verified
- `tsc -p tsconfig.app.json --noEmit`: clean.
- Live on **starlabs-test** (throwaway detached worktree `starlabs-angular-sched-test` on :4350 with this file and the
  starlabs-test environment — the main checkout's dev config points at production, so :4200 was not used):
  - Add-on journey product with `journeyref: null` (Test 125, `participantjourneyproduct/xV6bB1dynT0uR9UyFD4q`; seeded
    `paymentplan: "fully paid"` so it lands in To Be Onboarded) → Onboarding Pipeline → Schedule → 9 Dec 12:00:
    "Appointment Booked Successfully", no console error. `appointments/qAFQ4VLCX3qEPvJxu3Nc` has `journeyid: null`,
    `participantjourneyproductid`, `onboarding: true`; the journey product got `appointmentid`, `onboardingscheduled`,
    `onboardedby`, `orientationstatus: scheduled`; only the 12:00 slot closed.
  - Slot taken after the list loaded (12:30 marked booked behind the dialog) → "The selected slot is no longer
    available", spinner closed, no appointment written. Slot restored afterwards.
  - Not exercised: a slot taken in the gap between the pre-check and the transaction (same check, inside the transaction).

## Revert guide (per screen)
- **schedule-dialog.component.ts**: restore `confirmSlot()` from `git show HEAD~:` (the commit before this one)
  — the old version sends the slot `updateDoc`s first, then `setDoc` + `updateDoc` outside a transaction. Drop
  `runTransaction` from the `@angular/fire/firestore` import.

## Not changed
`reschedule-dialog.component.ts` (`slotelement.booked = true` around line 729) follows the same
fire-and-forget pattern and can leave the same orphan; not touched here.
