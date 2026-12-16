# A&H feedback on the Specialist Appointment Studio, and one cancel dialog on the journey screens

Plan: `specs/plans/2026-12-16-sas-ah-feedback.md`. Branch `feature/sas-design-round-3`.

## What changed and why

| Area | Change | Why |
|---|---|---|
| Journey Coach dashboard, Onboarding Pipeline, Delivery dashboard | Clicking a booked call opens only the shared who-cancelled dialog (`schedule-dialog/cancel-booked-call.ts`). The red "Do you want to cancel Booked Slot?" step is gone from `schedule-dialog` | Two dialogs opened one after the other, and the first matched nothing else. Writes are the same; the note still goes to the participant's general notes, now with `arrayUnion` so notes added elsewhere are not overwritten |
| `guard.cancelAppointment` | Returns `{ note }` or `null` (was true / false) | The note is typed in the shared dialog, and the general notes need it. Callers test truthiness, so they did not change |
| Overview = Specialist Calendar | Same screen; the specialist picker is the only extra | Operator's rule. Month on Specialist Calendar now shows dots and the day list like Overview, not window times |
| Calendar legend | Filters every view, several at once; "Available"; No-show is its own status (`noshow`, grey) | A&H asked for a clickable legend. No-show sat inside Cancelled, so it could not be picked. The Cancelled card still counts no-shows, so it selects both |
| `wait` status | Only in slot views: an open joint slot nobody can pair with | Otherwise "Available" would list time nobody can book. `unused` is only in window views, because slot views never list passed slots. `calHas()` drops a picked status the new view does not have, or the calendar would go blank |
| Availability section | `freeTime()`: bookable slots minus Queue Planner reservations and joint slots without a partner; header = sum of rows | "Only genuinely available time". The card formulas are unchanged, so Unutilised's "still open" can be higher than this total when time is reserved |
| Past sessions | Own Product and Session pickers | Counts follow the pick before them; a pick survives a period change |
| Mentors | Grouped by product, product filter | A product can have two mentors. Figures are the mentor's whole team, so they repeat under each product; totals count everyone once |
| Specialist groups | Plain message when saving is refused; a failed read says so | It showed Firestore's English error, and a failed read looked like "no groups" |

## Why cancel is broken on `development`

`development` has none of the round 4 cancel work. From the code and starlabs-test data (not reproduced on the deployed site):

1. Update Status "didn't happen" on a journey coaching call throws before saving: those bookings have no journey
   product id and the old code builds a doc path from it.
2. `schedule-dialog.cancelAppointment()` does not wait for the guard, so it says "Cancelled Successfully" whatever happened.
3. 4 of 5 booked onboarding rows on starlabs-test point at a call that is over (3 attended, 1 cancelled).

For 3: a row whose call is already cancelled is set back to "to schedule" when clicked; a completed call is refused
with a message, because the old flow would have marked a delivered call cancelled.

## Checked

ngc clean; 157 studio + cancel-session specs pass. On starlabs-test, nothing saved: both A&H calendars, legend, Past
pickers, Availability, Mentors, the Journey Coach dashboard dialog (closed with Keep) and a completed call being refused.

Not checked live: a real cancel from the three journey screens, the Onboarding Pipeline and Delivery dashboard clicks,
saving a group on production. The Delivery dashboard reads `onboardingscheduled` on a product card, which it never
sets, so its cancel path may never be reached (as before).

## Revert

Journey screens: the `if (isReschedule)` block in the three callers, plus the old step in `schedule-dialog`. Studio: the
three files in `specialist-appointment-studio/`.
