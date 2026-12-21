# 2026-12-18 — Notification dialog: apps as checkboxes

**Ask:** in the Notification dialog (`ah-notification`, opened from ~20 screens), "Choose the App to send notification" was a
dropdown (All / breakthroughsapp / eiflixapp / solarvoiceapp). The operator wants checkboxes, no "All", and the cloud function
to follow. Plan: `specs/plans/2026-12-18-notification-app-checkboxes.md`.

**What landed**
- Dialog: three checkboxes (Breakthroughs, EiFlix, Solar Voice), Breakthroughs ticked by default as before. With none ticked a
  line says "Choose at least one app." and Send / Save / Schedule are disabled (and refuse in code too). Saved notifications
  open with their stored choice ticked (`all` → all three).
- The choice is stored as ONE text value in `receivingapp` (`receiving-apps.ts`): one app → that app, all three → `all`
  (both as before), two → joined by a comma in a fixed order (`breakthroughsapp,eiflixapp`).
- Cloud function (`cloud-function/functions/components/receivingapps.js`): `notifyMobileApp` parses the same forms and pushes
  to exactly those apps; absent → Breakthroughs only, unknown → no app, as before. The in-app log keeps one entry per person;
  its `receivingapp` tag stays one of the values the apps read, and `receivingapps` (the exact list) is added.
- **Bug fixed on the way:** scheduled sends (`appointmentremainder`, every 5 minutes) never passed the app on, so every
  scheduled notification went to Breakthroughs only.

**Why it is built this way**
- **One text value, not a list field.** A list would need `authguard.saveNotificationRecord` (and so every screen's record) to
  change; `authguard.service.ts` is routed to all 15 CI suites, ATC included. The text form travels through the ~20 screens and
  authguard untouched. The plan said "authguard writes a list"; this was changed while building (plan file updated).
- **The log tag:** the EiFlix app shows a log only when its `receivingapp` is `eiflixapp` or `all` (workshop repo
  `lib/widgets/notifications/notification_logic.dart`); the local Breakthroughs app copy (May 2026) shows every log. So: one app →
  that app; EiFlix with any other, or all three → `all`; Breakthroughs + Solar Voice → `breakthroughsapp` (keeps it out of
  EiFlix). One log per person, never one per app: the Breakthroughs sticky pop-up reads any unread sticky log, so two logs would
  pop up twice. Solar Voice's own rule is not on this Mac; a Breakthroughs + Solar Voice log may not show there.
- **Deploy order:** cloud functions (`notifyMobileApp`, `appointmentremainder`) before StarLabs. The old function reads
  `breakthroughsapp,eiflixapp` as an unknown app and sends nothing.

**Tests (written, not run: operator's rule 2026-12-18)**
- App unit: `receiving-apps.spec.ts`. Cloud function: `functions/test/unit/receivingapps.test.js` (local only, gitignored).
- Hub: `workshops/notification-app-checkboxes.spec.ts` (WNA-01/02), opened from the new users screen. Readiness: MATCHED; the
  console routes this dialog to the **queue** suite, so WNA runs only when the workshops suite runs.
- Static: hub tsc on the spec clean, `--list` OK, production build.

**Not touched:** someone else's uncommitted edits in the cloud function copy (`communication.js` minInstances on
`sendBatchEmailTest`, `user_registration.js`).
