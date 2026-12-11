# 2026-12-11 — Specialist Studio design round 4: why it landed this way

Plan: `specs/plans/2026-12-11-sas-design-round-4.md`. Revert: row 10 of `specs/journals/2026-11-23-sas-calendar-status-filter.md`.
Source: the Usability team's 8–9 Dec before-and-after write-up and prototype (links in the plan).

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Top cards (1) | Six cards from `summaryHours`: Total available = Total booked + Unutilised + Cancelled; Total booked = Not delivered + Delivered. Utilisation % moved under Delivered. Specialists › Hours shows the same six, summed over the shown specialists (`UtilTab.cards`) | One set of numbers on every screen. The old Utilisation page used `hoursSummary` (Unutilised = available − delivered, Booked = booked slot time), which double-counted cancelled time and didn't add up to the cards. Its table's Available / Booked / Unutilised columns now read the same summary; Delivered / Cancelled / No-show were already equal |
| Bulk add (6) | Tap a time or a date in the Auto preview to leave it out. Untouched → Auto, as before. **A time left out → the kept slots are saved as Static**, one availability doc per slot. **Only dates left out → still Auto**, one window per kept date | Operator rule: "save as it is = auto, any edit = static". Changed for dates while building: Auto's starts are 30 min apart (9:00, 9:30, 10:00 for a 1 h type), so as Static they overlap, and booking only closes slots inside its own availability doc (`appointment-booking.service.book`), so two overlapping Static slots could both be booked. Skipping a date needs none of that, so it stays Auto. For the same reason kept Static slots may not overlap (same check as hand-made Static rows) |
| 12-hour rule (7) | `canRemoveAt(start, now)`: unbooked availability can be removed only ≥ 12 h before it starts — card delete (explains why), window dialog (says it can't), Delete selected (says how many stay), Remove availability (cut-off line, kept rows "Starts in the next 12 hours", and the transaction re-checks the start) | Operator approved for everyone, A&H included. The studio removes whole windows, and a window's first slot starts with the window, so the window start is the test |
| 12-hour rule dropped (operator review, same day) | Reverted: unbooked availability can be deleted any time before it starts (the pre-round-4 rule). `canRemoveAt` / `removeCutoff`, the cut-off lines and the "Starts in the next 12 hours" rows are gone | Operator: "no need to check this for 12 hours - let them delete anytime" |
| Specialist groups (8) | New collection `availability_studio_filters` {name, specialists: profile refs, team: bool, createdBy: profile ref, created / updated}. Read = `team == true` + `createdBy == me`. Same name (any case) by the same person updates it. Only the creator sees the delete x | Operator: "create new collection - availability studio filters". Two simple equality queries need no composite index. Round 3's browser-saved filters are not carried over (accepted) |
| Team calendar (10) | Overview month: one dot per session, ≤ 12 then "+N", sorted completed → in session → booked → to close → cancelled; no-show grey. Clicking a day lists its sessions (time, participant, specialists, product · activity, status) under the grid; "Open the day" goes to Day view. One specialist's month keeps its window lines and gets the same dots | Write-up: "One dot style for every month calendar". The old count lines ("2 cancelled") were replaced by the dots, so every month calendar draws sessions the same way |
| Menu & words (11) | A&H: Overview · Specialist Calendar (+ Book session button → Book Session) · Mentors · Specialists · Book Session · Delivery Type Details. "Completion pending" → "To close", "Team utilisation" → "Utilisation" everywhere in the studio | Write-up wording. No Load \| Hours switch while Load is held: a one-option switch is noise |
| Overview vs Specialist Calendar (operator review) | Overview has no specialist picker: it is always the whole team. One specialist = Specialist Calendar | Operator: picking a specialist on Overview gave exactly the Specialist Calendar screen |
| Specialists tab (operator review) | CW specialists only; the Role filter and the picker's Mentors group are gone | Operator: mentors already have the Mentors tab |
| Bulk-add chips (operator review) | Each time / date chip shows ✕ (leave out, red on hover) or + (add back); left-out chips are dashed with the text struck | Operator couldn't tell the chips could be cancelled |
| Remove availability close (operator review) | Closing the dialog clears the rows ticked in the page's Availability list | Operator: the earlier selection stayed ticked after closing |
| Not built (operator, 2026-12-11) | Dropped: 7 the 12-hour rule, 4 Running late. Reschedule (3): any time before the start, no 30-minute close, as round 3 built it. To be discussed: 2 Participants tab with 9 Load (same participant rule; hours-only Load would repeat the Specialists table), 5 Automatic messages | Operator review of the round-4 list |

## Found
- **starlabs-test's deployed Firestore rules refused `availability_studio_filters`** at first ("Missing or insufficient permissions"). The repo's `firestore.rules` (allow all) is not what is deployed. The operator added the rule on starlabs-test the same day; save, reload, apply and delete then worked. Production still needs it before release.
- Static availability gets its slot cut by the cloud function within seconds (1 given, 1 open per doc).
- gcloud token expired again mid-session; Firestore docs were checked through the screen instead of REST.

## Verified (starlabs-test, worktree :4350, signed in as Vignesh S)
- Unit specs 144/144 across the studio folder (new: 6-card sums, groups apply/save/update/delete, month dots ≤ 12 + day list, bulk-add Auto/Static/date-only/overlap/all-left-out, 12-hour window dialog, `canRemoveAt`). Production build passes.
- Mentor Home: six cards add up (38h 30m = 0 + 30h + 8h 30m).
- A&H menu labels; Overview month dots and Friday 4 Dec day list (8 sessions with statuses).
- Specialists: cards = table totals (609h = 22h 45m + 550h 30m + 35h 45m).
- Bulk add for Abishek Vimal, 11–12 Dec 15:00–17:00, 3:30 left out → 4 Static docs; today's two (inside 12 h) not selectable, window dialog says it can't be deleted, Remove availability lists them as staying; Saturday's two deletable. **Test data left in starlabs-test:** those 4 availability windows (Abishek Vimal, 11 and 12 Dec, 15:00 and 16:00, EI Starter Pack Celebration Call).
- Not testable live: saving a group (rules), Delete selected's "kept" message (needs a window crossing the cut-off while selected).

## Pending
- Deploy the `availability_studio_filters` rule to production before release (starlabs-test done).
- e2e: register the new hooks (`sas-home-stat-totalbooked`, `sas-home-month-dots(-more)`, `sas-home-daylist*`, `sas-avail-book`, `sas-add-preview-time/-day/-total/-reset`, `sas-util-group*`, `sas-util-stat-utilisation`, `sas-util-unutilised`, `sas-util-booked`) and drop the removed `sas-util-saved*` / `sas-util-save-filter` / `sas-util-role` before push.
- To be discussed: Participants tab (2) with Load (9), and Automatic messages (5).

## Operator review (same day)
- Verified on starlabs-test after the changes: Overview has no specialist picker; Specialists lists CW only with no Role filter; bulk-add chips show ✕ / + and the left-out state; today's windows are selectable and Remove availability now counts them; groups save, load after reload, apply and delete. Unit specs 143/143 (the 12-hour tests were replaced by one "deletable any time before it starts" test).

## One who-cancelled dialog everywhere (same day, plan `specs/plans/2026-12-11-sas-cancel-who-everywhere.md`)

**Why:** the operator wants the same "who cancelled" question wherever a booked session is cancelled — upcoming or
past, Journey Coaching and onboarding included — instead of `confirm()` in some places and a "Select Reason"
dropdown in Update Status. Journey Coaching / onboarding must be booked from the Journey Coach dashboard only.

| Change | Why |
|---|---|
| New `Scheduling/cancel-session/`: `CancelWhoComponent` (the question) + `CancelSessionDialogComponent` (wraps it for cancels), hook prefix `csd`; the studio's `CancelDialog` + `#cancelTpl` removed | one component, so every screen asks the same thing |
| `guard.cancelAppointment` opens it (lazy `import()`, the dialog imports the studio service which imports the guard) and writes through `SpecialistAppointmentService.cancelSession`; returns `Promise<boolean>` | old version wrote no `cancelledby`, freed slots in an unawaited loop, and callers couldn't tell if the user said no |
| `cancelledreason` keeps the four fixed texts, the typed note moves to new `cancellednote` | reports already group by the fixed texts; operator chose "fixed text + note field" |
| `kindFromReason` / `cancelNote` read old rows | older Update Status cancels have only the fixed text: the card now says "Cancelled by participant" etc. |
| Update Status: dropdown removed; the question (`CancelWhoComponent`, `app-cancel-who`) shows **inline** in the Update Status dialog when "Appointment happened" is unticked, with "Participant didn't show up"; Update Status stays disabled until it's answered | operator: "don't put in separate dialog, put inside the update status dialog only"; no-show stays `Client didn't show up` so `isNoShow` keeps working |
| `SpecialistAppointmentService` is `providedIn: 'root'` (studio still provides its own; it opens the dialog with its injector) | the dialog is opened from screens outside the studio |
| Book Session drops JC / onboarding types (`appointmenttype.journeycoach / productonboarding / onboardingcall`), banner + link to `/journey-coach-health`; `book-appointment` got `excludeTypeIds` | operator: book those from the Journey Coach dashboard |
| schedule-dialog / reschedule-dialog now `await` the cancel and stop when it is closed | before, the reschedule calendar opened even if the confirm was declined (the flag was set on a different object) |

**Verified (starlabs-test, :4350):** Book Session with "EI start up test" drops DFU Onboarding and shows the banner;
studio Reschedule on a Journey Onboarding session opens the dialog as a cancel with the dashboard hint; the guard
path (Appointment details / JC dashboard / Queue Planner) opens the same dialog in reschedule mode and returns
false on Keep; Update Status → untick "happened" shows the four choices inside the same dialog, Update Status disabled until one is picked. A real click path (calendar card → Cancel Appointment → Participant) enables "Cancel session". Every
check backed out with Keep / Back — nothing was cancelled. Unit: studio + cancel-session 150/150, tsc clean.

**Not checked live:** an actual confirmed cancel (no throwaway booked session on starlabs-test); the write is unit
tested (`cancelFields`). The dashboard link goes to `/journey-coach-health` (the route that hosts the Journey Coach
dashboard) — confirm that's the screen the team calls "Journey Coach dashboard".

**Revert:** delete `src/app/Scheduling/cancel-session/`; restore from `1b0df09a` the studio component (+spec),
`sas-logic.ts`, `specialist-appointment.service.ts`, `authguard.service.ts`, mark-appointment-status,
appointment-status-update, book-appointment, schedule-dialog, reschedule-dialog, appointment-calendar.

**Bug found in operator testing (same day):** Update Status → not attended on a Journey Coaching / onboarding session
crashed with "Cannot read properties of undefined (reading 'indexOf')" and saved nothing. The appointment had no
`participantjourneyproduct(id)`, and `doc(firestore, 'participantjourneyproduct', undefined)` throws. The line was
there before this work. Fixed: the id is read as a string or a reference, and the journey product reset is skipped
when there is none. Same normalising in `guard.cancelAppointment`.

**Operator follow-ups (same day):** the note is now required (Save / Cancel stay disabled until it's filled). A cancelled
session says who cancelled it: Appointment details shows "Cancelled By: <name> (<participant / specialist / A&H team>)"
and the note; the Journey Coach dashboard's day schedule shows the same line under a cancelled row. One helper,
`cancelledByText` in sas-logic (`hostIdsOf` moved there too, re-exported by the service). Sessions cancelled before
this with nothing recorded say "Not recorded".
Then: picking Journey Coaching / onboarding in Book Session now shows only the "book from the Journey Coach
dashboard" line, no participant lookup, slots or form below it, and no link (operator: plain message only).

**Update Status now matches the Journey Coach dashboard for journey calls (operator, same day).** Two gaps, both
older than this work: (1) "didn't happen" in Update Status (Appointment details and the end-of-call screen) didn't
recompute the last journey coach date, and the end-of-call one didn't send the journey product back to "to schedule";
(2) the end-of-call screen marked an onboarding attended without the onboarding report, so the journey product was
never marked onboarded. Fix: `guard.journeyCallNotHeld(appt)` holds the dashboard-cancel follow-ups (journey product
reset + `updateJourneyCoach`), used by cancelAppointment and both Update Status screens after the appointment is
saved (updateJourneyCoach reads non-cancelled sessions, so it must run after). `askOnboardingReport` in
onboarding-remark-save opens and saves the same report the dashboard's Mark Onboard does; both Update Status
screens use it, and it now accepts the journey product id as text or a reference. Studio `afterCancel` still has
its own copy of the same steps (its spec fakes the guard). Not checked live: it needs a real status save.
