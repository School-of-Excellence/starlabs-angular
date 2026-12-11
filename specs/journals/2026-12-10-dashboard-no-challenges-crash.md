# 2026-12-10 — Workshop dashboard crash for a workshop with no challenges

## What happened
The first CI run of the enrolment-email spec (hub run 48530104264, WEE-01/02) failed only on the console guard:
3x `TypeError: Cannot read properties of undefined (reading '0')`, one logged as "Error during recalculation".
Its workshop (a copy of the seeded W_INACTIVE) had no `challenges` field, and a person had just been enrolled.

## Why it crashed
- Only the editor's Challenges tab writes `workshopconfiguration.challenges`
  (`workshop-challengesv2.component.ts:1169`). Saving Enrollment creates a workshop without it.
- The dashboard's Enroll dialog writes the person's `participant workshop` with `challenges: ws.challenges || null`.
- The person's side was already safe: `rebuildProgressFromMap` turns null into `[]`, and the engine's loops are bounded by
  the workshop's (empty) list. Participant Data's `displayChallenges` already ended in `|| []`.
- The workshop's own list was read by index with the `?.` stopping at `workshopData`:
  `workshopData?.challenges[participant.currentChallengeIndex]` — 7 template reads (current-step cell, Move next
  button), `getButtonText` / `getButtonTooltip`, the table search's `filterPredicate`, and `moveParticipantToNext`
  (`this.workshopData!.challenges[...]`, which then showed "Failed to move participant").
- The recalculation's `refreshTable()` → `updateDataSource()` → `cdr.detectChanges()` runs the template inside the
  recalculation's try, hence "Error during recalculation"; normal change detection then hit the same lines.

## The fix (app, uncommitted — the operator commits)
- `workshopData?.challenges?.[…]` everywhere the workshop's list is indexed (template + component).
- `moveParticipantToNext` returns before any write when the workshop has no challenge at the current index.
- New hook `wd-cur-cell` on the current-step cell (for the e2e).
- Not changed: `workshop-dashboardv2.component.ts` has the same pattern but no route uses it.
- Production check (read-only): all 21 workshops have challenges, so this was latent, not live.

## e2e
Hub `43d4a6f` — `workshops/workshop-dashboard-no-challenges.spec.ts` WNC-01..04 (own run-tagged world: a copy of
W_DASH without challenges, p1 enrolled with `challenges: null`; WNC-04 is the control with challenges). The new hook
makes the hub-ahead guard skip the file until the app fix is pushed. Static checks only; not run locally.
Earlier the same day hub `a18b38d` gave the WEE workshop W_DASH's challenges so WEE no longer depends on this fix.
