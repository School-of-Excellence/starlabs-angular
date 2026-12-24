# A&H feedback on the Specialist Appointment Studio, and one cancel dialog on the journey screens

Plan: `specs/plans/2026-12-16-sas-ah-feedback.md`. Branch `feature/sas-design-round-3`.

## What changed and why

| Area | Change | Why |
|---|---|---|
| Journey Coach dashboard, Onboarding Pipeline, Delivery dashboard | Clicking a booked call opens only the shared who-cancelled dialog (`schedule-dialog/cancel-booked-call.ts`). The red "Do you want to cancel Booked Slot?" step is gone from `schedule-dialog` | Two dialogs opened one after the other, and the first matched nothing else. Writes are the same; the note still goes to the participant's general notes, now with `arrayUnion` so notes added elsewhere are not overwritten |
| `guard.cancelAppointment` | Returns `{ note }` or `null` (was true / false) | The note is typed in the shared dialog, and the general notes need it. Callers test truthiness, so they did not change |
| Overview and Specialist Calendar are one tab | The Specialist Calendar tab is removed; Overview has the specialist picker, "All specialists" by default | First built as two tabs showing the same screen; the operator then asked to merge them, since the picker was the only difference |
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

Real cancels on starlabs-test, Test 86, booked then cancelled through the dialog:

| Screen | Call | Who | Result |
|---|---|---|---|
| Journey Coach dashboard | Onboarding, 22 Dec 9:00 | Participant | Appointment cancelled with reason and note, slot open again, row back to "to schedule", note in general notes |
| Onboarding Pipeline | Onboarding, 22 Dec 9:00 | Specialist | Same, and the slot stayed closed (the specialist cancelled) |
| Journey Coach dashboard | Coaching, 17 Dec 9:00, no journey product id | Participant | Cancelled, slot open again, note added. This is the case that throws on `development` |

Production preview channel: an "Only me" specialist group saved and was still there after a reload, so the
`availability_studio_filters` rule works.

Found while testing, fixed after `a2cfded0`:

- A double-click on a booked call opened two cancel dialogs, because the dialog opens only after the appointment is
  read. `cancelBookedCall` now ignores a second call while one is open.
- Delivery dashboard: booked onboarding cards open submissions and have no cancel. Only waiting cards have Book
  Appointment, and some still carry `onboardingscheduled` from an old call (Test 55). That old call was already
  cancelled, so the button said "already cancelled" and the person could never be booked. It now opens the cancel
  dialog only when the old call is still open (`isCallOpen`), otherwise booking.

Added on the operator's request: cancelling a Journey Coaching or onboarding call from the studio also puts the note on
the participant's general notes (`svc.addGeneralNote` → `addCancelNote`), as the journey screens do. Other sessions do
not. Update Status "didn't happen" and the old appointment calendar's cancel still add none. Checked on starlabs-test
with one coaching and one onboarding cancel for Test 86; 157 specs pass.

Added on the operator's request: one Overview tab for A&H (`SasTab` loses `avail`, `HomeTab` mode is `self` or `all`, the
"pick a specialist first" state is gone). Checked on starlabs-test: five tabs, everyone by default, one specialist's
hours once picked, everyone again after.

Update Status showed "[object Object]" where the specialist goes: it prints `data.hosts`, which old callers pass as text
and the studio passes as profile refs. `hostText` in `mark-appointment-status` now handles both. Checked on starlabs-test.

Added 2026-12-18 on the operator's report: the cancel dialog had no "Participant didn't show up", although Update
Status has it. A call whose time has passed (a red date on the Journey Coach dashboard, the Onboarding Pipeline, the
Queue Planner revert) is cancelled through that dialog, not Update Status, so a no-show could only be recorded as
"Participant". `cancel-who` now offers it in every mode once the start time has passed (`offerNoShow`), and for a
started session says the time stays closed. Checked on the Journey Coach dashboard with a past onboarding call, closed
with Keep session; one new spec. Revert: `offerNoShow` back to `status` in `cancel-who.component.html`.

Not checked: a real cancel from the Delivery dashboard (no waiting card there has an open old call). Nothing in this app
clears `productonboardingscheduled`, so a product onboarding call cancelled elsewhere keeps showing as Scheduled there.

## Revert

Journey screens: the `if (isReschedule)` block in the three callers, plus the old step in `schedule-dialog`. Studio: the
three files in `specialist-appointment-studio/`. One tab only: put `avail` back in `SasTab`, `NAV.ah` and the
`HomeTab` map.
