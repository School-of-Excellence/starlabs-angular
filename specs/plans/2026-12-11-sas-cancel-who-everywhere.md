# One "who cancelled" dialog everywhere + no Journey Coaching booking from the studio (2026-12-11)

Approved by the operator 2026-12-11 (branch feature/sas-design-round-3).

| # | Where | Before | After |
|---|---|---|---|
| 1 | Studio ⋯ → Cancel / Reschedule | studio-only who-cancelled dialog | the shared dialog (`Scheduling/cancel-session`) |
| 2 | Appointment details → Cancel (calendar, JC dashboard ⋯ → View details) | `confirm()` in `guard.cancelAppointment` | shared dialog |
| 3 | JC dashboard schedule-dialog / reschedule-dialog | `confirm()` | shared dialog; nothing else runs if it is closed |
| 4 | Queue Planner → revert slot | `confirm()` | shared dialog |
| 5 | Update Status → not attended (mark-appointment-status, appointment-status-update) | "Select Reason" dropdown | dropdown removed; the same question shows inline in the Update Status dialog (no second dialog) with "Participant didn't show up" |
| 6 | Studio Book Session | any type bookable | JC / onboarding types dropped, banner + link to the Journey Coach dashboard |
| 7 | Studio Reschedule of a JC / onboarding session | silently a cancel | cancel, then the same Journey Coach dashboard message |
| — | Automatic cancels (create-watson-profile, saleslead) | — | not touched |

## Data written by every cancel

| Field | Value |
|---|---|
| `cancelledby` | profile_data ref of who cancelled |
| `cancelledreason` | fixed text: "Cancelled By Client" / "Cancelled By Specialist" / "Cancelled By Integrator" (A&H) / "Client didn't show up" |
| `cancellednote` | the optional typed note (new field) |

## Freed time

Same rule everywhere (studio's `reopensTime`): a specialist's own cancel keeps that specialist's time closed (a
joint partner's reopens); within 30 minutes of the start it stays closed whoever cancelled. Update Status does not
touch availability (past sessions).
