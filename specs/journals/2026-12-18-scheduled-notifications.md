# 2026-12-18 — Scheduled notifications: never lost, never early, keep the app choice

**Ask:** "is the schedule notification working?" Plan: `specs/plans/2026-12-18-scheduled-notifications.md` (approved).

**What we found** (code + production, read-only)
- The 5-minute job `appointmentremainder` (cloud-function `appointment.js`) ran fine (logs every 5 min) and sent most
  schedules (10 in August, 7 Oct, 26 Nov). But:
  1. it never passed `receivingapp` on → every scheduled send went to Breakthroughs only (the August "all" sends to
     1,896 people never reached EiFlix / Solar Voice);
  2. it took only notifications due in the NEXT 5 minutes, so one saved after the run that covered its time was lost
     for good — 21 Aug: saved 17:38:36 for 17:40, still `schedule: true, sent: false`;
  3. the rest went out up to ~3 minutes early (01:30 sent 01:27).

**What landed**
- Cloud function, same function, no new one: the step moved to `components/scheduled-notifications.js` and runs FIRST
  in each run (it used to wait ~2 min behind the appointment reminders). It sends everything due by now and unsent, up
  to 30 minutes back; claims each one in a transaction before writing the record; passes `receivingapp`.
- StarLabs saved table: "Missed — was due …" on a row still scheduled, unsent and more than 30 minutes overdue
  (`schedule-status.ts`), so the admin re-schedules or turns it off.

**Why**
- **30-minute catch-up, not "everything overdue":** on deploy the 21 Aug one (and any other old leftover) would
  otherwise go out months late. A late save or one failed run is caught within 5 minutes; anything older is visible
  as Missed instead of silently pending.
- **Never early:** the operator agreed sends going out before the chosen time is a bug; sending at the first run after
  it means at most ~5 minutes late now that the step runs first.
- **Claim in a transaction before writing the record:** two overlapping runs can never both send. If the record write
  fails after the claim the notification is lost — the same as before (the old code marked it sent even when
  `saveNotificationRecord` had swallowed an error).
- The appointment reminders' own 5-minute window is computed before the new step, exactly as before.
- Same query fields (schedule ==, sent ==, scheduledat range) → the existing Firestore index covers it.

**Tests (written, not run — operator's rule)**
- Cloud function: `functions/test/unit/scheduled-notifications.test.js` (in-memory Firestore; due/late/early/old/off/
  overlap/failure). Local only (gitignored).
- App: `schedule-status.spec.ts`. Hub: `workshops/notification-schedule-missed.spec.ts` (WNS-01, five seeded rows, one
  marked). The onSchedule job does not run in the emulator, so the hub only covers the table mark.
- Static: readiness MATCHED (routes to the queue suite), hub tsc clean, `--list` OK, production build.

**Deploy order:** `appointmentremainder` + `notifyMobileApp` first, then StarLabs.

**Next (same day):** operator asked for a full UI/UX redesign of the Notification dialog — mockup first.

## Cloud function committed (same day, operator: "commit and push the cloud function change now")

`a8abc36` on `starlabs-cloud-function` `nanda-development` (pushed; `manifest-check` passed). Only this work was
committed: `receivingapps.js`, `scheduled-notifications.js`, `appointment.js`, `service.js`, and four of the five
`communication.js` hunks. Someone else's uncommitted edits were left in the working tree: the `sendBatchEmailTest`
minInstances hunk, and all of `user_registration.js`. The staged `communication.js` was syntax-checked on its own.
Not deployed: `deploy-functions` runs on a push to `development` only. The unit tests under `functions/test/` are
gitignored and stay local.

## Deployed (same day)

Merged into `development` by fast-forward (`a8abc36`). The push started `deploy-functions` to `starlabs-test`, the run
that has failed on every push lately. The operator deployed `notifyMobileApp` and `appointmentremainder` to
production at 08:27 UTC.
- **Checked read-only:** both functions show that update time. The 08:33 run of `appointmentremainder` logged
  "Saved Notifications: 0" straight after "Five Minutes Time" and before "Next 5 Mins Appt", which is the new
  order (the old block ran last). It logged no errors.
- **Pre-deploy loop test proved nothing for `notifyMobileApp`.** It "passed" with
  "notifyMobileApp: 0 executions — not loaded in index.emulator.js? NO COVERAGE", so it never ran that function.
