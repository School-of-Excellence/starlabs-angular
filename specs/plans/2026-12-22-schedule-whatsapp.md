# Schedule a WhatsApp message (approved 2026-12-22: "WATI keeps it, mockup approved, go ahead and build it")

**Changed the same day by the operator:** "go without the collection", "dont create any new function or new collection", "for scheduling we use the
cloud function is ok", "for showing which are all scheduled ... dont use cloud function".
Mockup: `specs/journals/2026-12-22-send-whatsapp-dialog/mockup-schedule.html` (its "Change time" and "by" are gone). Reference tool: `campaign wati`.

## Who does what
| | |
|---|---|
| Keeps the schedule and sends | WATI |
| Schedules and cancels | the existing `workshopprogressmessage`, `type: 'whatsapp-schedule'` |
| Shows what is scheduled | the app, straight from WATI (settings from the same place as the template list) |
| Stored on our side | nothing: no collection, no rule |

What follows from it:
- Holds are checked when it is scheduled, not when it goes out. The screen says so.
- The list is all of WATI's: also what was scheduled in WATI itself or with another tool, and it can be cancelled from here.
- Not possible any more: Change time (cancel, then schedule again), who scheduled it (only in the function's log).

## WATI calls
- Function, v1: `POST …/api/v1/broadcast/scheduleBroadcast` (in use in production for `wati archive`; 20 to 60 s for about 130 people) and
  `DELETE …/api/v1/broadcast/deleteScheduledBroadcast/{id}` (WATI's documentation; never tried by us).
- App, v3, reading only: `GET /api/ext/v3/broadcasts?date_from&date_to&page_number&page_size` (at most 100 a page, 10 pages read) and
  `/broadcasts/{id}` for how many people (the 20 soonest). The address is without the account number.
- WATI sends AT ONCE when the time is in the past, so the time is checked again before every call.

## Rules
- At most 30 days ahead: WATI finds broadcasts by day, and the list looks 31 days back and ahead.
- Still to come = its time has not come and its status does not say cancelled, failed or similar. WATI does not document its status words.
- 200 people a WATI request, 1,000 a message. Everyone or nobody: if one part is refused, the others are taken out again.
- Never twice: before scheduling the app reads the list; the same broadcast name at the same time is refused, and when the list can't be read
  nothing is scheduled. A lost answer is looked up in the list three times, never tried again.
- Signed-in people only (this type; the old types are unchanged).

## Files
- App: `whatsapp-schedule.ts` (every rule), `whatsapp-schedule.service.ts` (the calls), `whatsapp-scheduled.component.ts` (`wsc-`: button and list), the strip
  in the Send WhatsApp dialog (`sen-when-*`). The button also sits in the workshop dashboard's Communication dialog.
- Function: `components/whatsapp-schedule.js`, called from `communication.js`.
- Tests (written, not run): hub `workshops/whatsapp-schedule.spec.ts` (WSS-01..09).

## Order: StarLabs, then the function right after. First real try: one message to yourself and cancel it, then one that arrives.

## Also on /workshops (operator 2026-12-22)
The same button and list in the header, before More and Create workshop. Shown to people on one of the lists that count for every workshop: full
dashboard access, editing, New Users (`canSeeScheduled`), because a message can be cancelled from it. Hub: WSS-10.
