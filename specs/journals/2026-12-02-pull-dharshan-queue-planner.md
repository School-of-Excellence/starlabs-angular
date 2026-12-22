# 2026-12-02 — Pull from dharshan-working: Queue Planner enhancements

Operator: "pull dharshan-working code" → "pull it". One component: `src/app/queue system/queue-planning/` (ts, html, css),
Dharshan `cf69432c` (26 Nov) + `958d5f96` (30 Nov). Taken as Dharshan's files whole — safe because `charan-release` has
not touched these files since the branches last met (`65e3cf8c`; all three blobs equal the merge base).
(Pulled once on 2026-12-01, reviewed, reverted at the operator's request before commit; re-pulled today unchanged.)

## What it brings
| Area | Change | Writes? |
|---|---|---|
| Filters | Slot type, Specialist (multi, searchable), search in tag / list filters; past slots hidden unless "Include past" | No |
| Row summary | Hover popover per row: stages with / without slots, appointments + queue slots in time order, seats booked / total, first–last date. Follows the active filters | No |
| Dialogs | Search in the variation and segment dialogs | No |
| Appointment reserving | Booked and already-reserved slots shown greyed (were hidden) and cannot be ticked; Weekdays / Weekends, "Free only", free/total per specialist; success dialog after reserving (range, count, segments, skipped, per specialist) instead of a snackbar | No new writes — the existing `queue availability` create / update / delete are unchanged |
| Booked check | Shared `isSlotBooked` (appointment = `appointmentref` / `bookedby`; queue = `usedslot` / participants) | No |

## Known gap (pre-existing, not introduced here)
Reserving writes only `queue availability`; the specialist's `availability` slot stays `available: true` until a queue
participant books it in the app (Flutter `queueAppointment.dart` marks it then). The normal booking screens
(`Book Appointment.dart`, `scheduleOnboarding.dart`, `orientationOnboarding.dart`) do not read `queue availability`,
so they can book a reserved time; the queue participant then gets "Slot No Longer Available". Leave/availability
rewrites by the Cloud Function can also orphan a reservation. Not fixed — decision for the operator and Dharshan.

Build green. e2e before push: 17 new `qp-*` hooks (queue suite), none removed, no unhooked controls.

## Revert guide (per screen)
- Before commit: `git restore --staged --worktree "src/app/queue system/queue-planning/"`.
- After commit: `git revert <sha>`. The three files revert together; nothing else depends on them.

## CI follow-up (2026-12-03, run 47046244489 on 38c8f9d6)

| Failure | Why | Fix |
|---|---|---|
| unit QPL-05 ×2 (window overlap, all filters together) | The rework hides slots that have already ended unless `includePastSlots` is on. The spec's fixture slots sit on fixed 2026-11-10 dates, which are now in the past. | QPL-05 `beforeEach` turns `includePastSlots` on. A new case pins the past-slot rule with dates in 2020 and 2099, so it never ages. |
| hub queue `slot-deletion` QSD-01..07 | `.date-entry` is now `.slot-card`, the bin is `mat-icon.slot-card__icon--delete`, and the date label is `d MMM y` (no zero padding). | Hub spec locators only. The delete rule is unchanged (same `isSlotBooked` guard). |
| hub atc `ei-ai` EIA-04 | No ATC code changed. It passes 4/4 on the local emulator lane. | None (flaky). The CI job was re-run. |

**Revert:** spec-only; `git revert` the commit. No screen code changed.
