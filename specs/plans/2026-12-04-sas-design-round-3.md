# 2026-12-04 — Specialist Appointment Studio: design round 3 (approved)

Approved by the operator on 2026-12-04 after commenting on each change in the plan mock
(https://claude.ai/artifact/FqB4Hdj81qHBMtq1Gr1Wwn). WHY: `specs/journals/2026-12-04-sas-design-round-3.md`.

| # | Change | Writes |
|---|---|---|
| 1 | Specialist Availability tab (A&H, after Overview): one specialist at a time, calendar + Availability list | none |
| 2 | Remove availability button in the header (Home, Overview, Specialist Availability) | none |
| 3 | Week "Show by": Time slots · Delivery activities · Availability | none |
| 6 | Remove availability for a date range: deletes whole windows with nothing booked; booked / queue-reserved windows stay and are listed; the activity picker only narrows the list (a window also offering another activity stays) | deletes `availability` docs |
| 8 | Upcoming ⋯ menu: Reschedule, Cancel session — A&H, not started, not booked through the Queue Planner | none |
| 9 | Cancel dialog: who cancelled required, nothing pre-selected (participant / specialist — direct when one host, else picked / A&H team — picked from `ahmember`), optional reason; session + slot release in one transaction | `appointments.cancelledby` (new), `cancelledreason`, `cancelled`, `cancelledon`; availability slot `booked` / `available` |
| 10 | Reschedule = cancel (who asked) → Book Session on that participant and activity | `appointments.rescheduledfrom` / `rescheduledto` (new) |
| 11 | Utilisation: choose specialists (Mentors / CW groups), saved filters, No-show column | local storage only |
| 12 | "start times" → "slots" in the studio's wording | none |

Time rule on cancel: participant or A&H team → reopens; specialist → stays closed; within 30 min of the start → stays closed.
A reopen never opens a slot another booking or a kept-closed time still overlaps.

Dropped: 4 Edit slot, 5 Merge, 7 Slot plan (no hand-closing of single slots — operator, 2026-12-04), 13 30-minute break.
Queue: a session booked through the Queue Planner or a window it reserves allows no actions.
Not in this repo: `requestApptCancel` Cloud Function (Breakthroughs app cancels) storing `cancelledby` = participant.
