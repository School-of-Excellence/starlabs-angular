# Plan (approved 2026-12-18) — Notification dialog: choose apps with checkboxes

**Ask (operator, 2026-12-18):** in the Notification dialog, "Choose the App to send notification" becomes checkboxes
(pick one, two or all three apps), with no "All" option. The cloud function must follow.

## How it works today
- Dialog `src/app/Participants Profile Management/participants-analytics/ah-notification/` — a dropdown `receivingApp`:
  All / breakthroughsapp / eiflixapp / solarvoiceapp (default breakthroughsapp). It hands `receivingapp` back to the
  screen that opened it (~20 screens), and also stores it on saved and scheduled notifications (`savednotifications`).
- Every screen passes `result.receivingapp` to `authguard.saveNotificationRecord`, which writes `notificationrecord`.
- Cloud function `notifyMobileApp` (`cloud-function/functions/components/communication.js`) reads the one text value:
  breakthroughs tokens, EiFlix tokens, Solar Voice tokens, or all three for "all". It also writes the in-app log
  (`notifications/{uid}/logs`) with that same text.
- The EiFlix app shows a log only when it says `eiflixapp` or `all` (workshop repo `notification_logic.dart`). The local
  Breakthroughs app copy does not filter. Solar Voice: code not on this Mac.
- Found on the way: scheduled notifications (`appointment.js`, 5-minute tick) never pass the app on, so a scheduled
  send always goes to Breakthroughs only, whatever was chosen.

## Change
1. **Dialog:** three checkboxes (Breakthroughs, EiFlix, Solar Voice), Breakthroughs ticked by default (as today). Send,
   Save and Schedule are refused with a message when none is ticked. Returns `receivingapp` as the list of ticked apps.
   A saved notification that stored `all` or one app opens with the right boxes ticked.
2. ~~`authguard.saveNotificationRecord` writes a list~~ **Changed while building:** `authguard.service.ts` routes to all
   15 CI suites (ATC included), so it is left alone. The dialog itself returns `receivingapp` as ONE text value (one
   app, `all` for all three, or two joined by a comma: `breakthroughsapp,eiflixapp`), so the ~20 screens and authguard
   pass it on unchanged. Helper: `ah-notification/receiving-apps.ts`.
3. **Cloud function `notifyMobileApp`:** parses that text (`components/receivingapps.js`) and sends to exactly those apps; old values behave as today.
   The in-app log keeps one entry per person and gets `receivingapps` too; its text tag stays readable by the apps
   (one app → that app; EiFlix among two or three → `all`; Breakthroughs + Solar Voice → `breakthroughsapp`).
4. **Cloud function, scheduled sends (`appointmentremainder`):** pass the saved app choice on (fixes the bug above).

## Order
Deploy the cloud functions (`notifyMobileApp` and the scheduler) first, then push StarLabs. Until then a two-app send
from a new StarLabs would reach no app.

## Tests (written, not run locally — operator runs CI)
- Hub `workshops/` (the workshops suite owns this dialog too, so no other suite is touched): a new spec opens the dialog
  from the new users screen, checks the three boxes and the default, refuses no ticks, sends to two apps and checks the
  `notificationrecord` (`receivingapps` + `receivingapp`).
- Cloud function: a jest unit test for the app list → which token collections and which log tag.

## Not changed
The mobile apps. EiFlix and Breakthroughs keep working off the text tag; a later app update could read `receivingapps`.
