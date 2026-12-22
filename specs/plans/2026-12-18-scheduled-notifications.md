# Plan (approved 2026-12-18) — Scheduled notifications: never lost, never early, keep the app choice

**Problems agreed 2026-12-18** (read from code + production, read-only):
1. The 5-minute job (`appointmentremainder`, cloud-function `functions/components/appointment.js`) never passed the
   chosen apps on → every scheduled notification went to Breakthroughs only. *Already fixed in today's uncommitted
   change (plan 2026-12-18-notification-app-checkboxes).*
2. The job only takes notifications due in the **next 5 minutes** (`scheduledat >= now AND <= now+5min`). One saved
   after the run that covered its time is never picked up and stays "scheduled" with no warning. Real case: 21 Aug,
   saved 17:38:36 for 17:40, never sent.
3. Sends go out up to ~3 minutes early (01:30 sent at 01:27) for the same reason.

## The fix

### Cloud function (cloud-function repo) — the SAME function `appointmentremainder`, no new cloud function
- Move the "send saved notifications" step out of `appointment.js` into a small module
  `components/scheduled-notifications.js`; `appointmentremainder` calls it **first** in each run (it now runs after
  the appointment reminders, ~2 min into the run).
- Which ones are sent: `schedule == true`, `sent == false`, and `scheduledat` between **30 minutes ago and now**.
  - due now → sent (never early);
  - saved late or a run failed → picked up by the next run (≤ 5 min late);
  - more than 30 minutes overdue → not sent automatically (no surprise sends of old ones, e.g. the 21 Aug one);
    StarLabs shows it as missed.
  Same fields as today's query → the existing Firestore index covers it.
- Each one is **claimed** in a transaction (still `schedule true / sent false` → set `schedule false, sent true,
  sentat`) before its record is written, so two overlapping runs can never send it twice.
- Record written exactly as today (`commonService.saveNotificationRecord`), plus `receivingapp` (fix 1).

### StarLabs (ah-notification dialog, saved table, Schedule column)
- A small red label **"Missed — was due 21 Aug, 11:10 PM"** (`schedule-status.ts`) when a row is still scheduled, not sent, and more than
  30 minutes past its time. Hooks `data-testid="ahn-schedule-missed"` and `ahn-table-filter` (the table's search box, for the e2e). The admin can re-schedule it (clock icon) or
  turn it off, as today.
- No change to what is saved.

## Blast radius
- Cloud function: only the saved-notifications step of `appointmentremainder`. Appointment reminders and the workshop
  payment safety-net are untouched (they start a moment later in the same run). `notifyMobileApp` unchanged here.
- StarLabs: one label in one table column. Same files as today's checkbox change.
- Data: no new fields.

## Tests (written, not run)
- Cloud function unit test with a fake Firestore: due now → one record; 2 min overdue → sent; 40 min overdue → not
  sent; tomorrow → not yet; turned off → not sent; two overlapping runs → one record; app choice passed on.
- StarLabs unit: the "missed" rule.
- Hub e2e, new file `workshops/notification-schedule-missed.spec.ts`: seed one saved notification 2 h overdue
  (label shown) and one due tomorrow (no label — negative control).

## Deploy order
Cloud functions `appointmentremainder` + `notifyMobileApp` first, then StarLabs.

## Alternative not chosen
Keep sending up to 5 min early and only add the catch-up: smaller change, but problem 3 stays.
