# PROGRESS

## Current state (2026-12-22)
- **Released 22 Dec, ~7:50 AM IST** (PR 504, PR 505): Communication Calendar, its widget, and Workshop Auto communication. Branch suites
  green on attempt 2 (`atc EIA-04` is the known unreliable one).
- **Send WhatsApp: built, ready to push** (`specs/journals/2026-12-22-whatsapp-send-result.md`). New dialog (90% x 80%, iPhone preview, "Yes, send
  now"), true counts, holds shown, approved templates only. **It now sends and shows the progress in the same dialog; the second window is gone.**
  StarLabs uncommitted; hub tests on main (`3d8e5f8`: WSR-01..12, not run); readiness MATCHED. Cloud function `b8261c0` + `a2908e7` committed, not pushed. It goes out together with scheduling (next point has the order).
- **Schedule a WhatsApp message: built, ready to go out with the redesign** (`specs/journals/2026-12-22-schedule-whatsapp.md`). WATI keeps the
  schedule; no new function, no collection. Scheduling and cancelling through `workshopprogressmessage`, the list straight from WATI. StarLabs
  uncommitted; cloud function committed (`d006064`), not pushed; hub tests on main (WSS-01..10, not run). The Scheduled button is also on `/workshops`. **The operator tried it from localhost:4200 against the real WATI on 2026-12-22: "scheduling works".** Next: push StarLabs.
- **Never press Send in the local app, also not on 4201:** its senders call production.

### Before that (2026-12-18)
- **StarLabs released to production** by the operator: PR 498 (`nanda-development` → `development`), PR 499
  (`development` → `production`), Firebase deploy 09:38 UTC succeeded. It carries everything below.
- **Cloud function `a8abc36`** on `nanda-development` and `development`. `notifyMobileApp` and `appointmentremainder`
  were deployed to production at 08:27 UTC; the 08:33 scheduler run logged cleanly, in the new order.
- **Hub `starlabs-e2e-tests` `main` @ `09b3c1f`.** Postmark status (PMS-01..06) green in branch suites #220. Earlier: CI on the pushed StarLabs (branch suites run 50258001789) is green:
  the queue suite and all 5 workshops parts.

## Last session changes (2026-12-18)
- **Notification dialog redesigned** (approved mockup). New layout, scheduling straight from Compose (Later), and a
  Saved tab with statuses, filters and pages.
  - **Bugs fixed on the way:** × closed with an empty result that screens read as "send"; "keep in list" turned
    itself back on when editing; the people list showed "Unknown".
- **Apps as checkboxes:** Breakthroughs / EiFlix / Solar Voice, with no "All". The choice is stored as one text:
  one app, `all`, or two joined by a comma. The cloud function (`receivingapps.js`) reads the same rules.
- **Scheduled notifications.** The 5-minute job lost any notification saved less than ~5 min ahead, sent the rest
  early, and always to Breakthroughs only.
  - **Now:** sent when due, caught up to 30 min late, claimed once in a transaction, apps kept. Same function.
  - **In StarLabs:** older unsent ones show as "Missed".
- **Images:** a failed upload now stops Save / Schedule with a message, where before the notification went out
  without the image. Send now on a saved notification keeps its image: the dialog hands the screens the saved
  image as a file, so none of the ~24 screens changed.
- **Also:** a From affiliate column in the new users Excel export; the workshop editor's Outcomes Title box can be
  typed in again (a help line squeezed it to 0 px).
- **CI: the first run had 4 failures, all test-side**, the app right every time. Fixed in hub `8cf7d11` and `4ca8b5b`:
  - ED2-11 and WDC-07 still used the old ×.
  - The MDC snack-bar label class matches two elements.
  - WND-07 read "dialog open" from a Compose-only element.
- **Tests:** WNA-01/02, WNS-01, WND-01…08, WCO-01, NAX-01/02. Plans and journals are dated 2026-12-18.

## Pending
0. **EiFlix Workshop Postmark server (V6) is live.** Key stored (production + starlabs-test), cloud function
   `f74d78f` on `nanda-development` (not on `development` yet), three email functions deployed 10:52 UTC. "BTC
   Confirmation" is in Postmark (49035303) after an operator-approved approval-mark flip. Still stuck: "BTC Enrollment
   Confirmation" (V2) and "winning saturday" (V6). Journal: `specs/journals/2026-12-18-postmark-eiflix-server.md`.
0b. **Postmark status on Email templates — live, CI green.** `createPostMarkEmailTemplate` deployed to production
   (12:12 UTC, rev 00022) and saving Postmark's refusals; the screen is in `90b2630e`; branch suites #220 green after
   3 attempts (hub `9b4700c`, `20b2f9a`, `09b3c1f`; journal Round 6). Cloud-function `199fb50` is pushed and on
   `development` (fast-forward). Left: (2) BTC Enrollment Confirmation: Edit to fix, remove its Google Fonts `<link>`, save, approve; (3) work through
   the 77 stuck templates (yellow bar → Show them → Send again).
0c. **EiFlix Workshop emails from `eiflix@antanoharini.com`** (plan `specs/plans/2026-12-19-eiflix-workshop-sender.md`).
   Built in cloud-function `workshop.js`, committed 2026-12-21 (`751db60`, on `nanda-development` and `development`); local jest
   green; hub WEE-04 (`abd7d81`) no longer skips itself. Left: deploy `workshopenrolledwatti` +
   `claimWorkshopCallPopup`, and check the next 7-Day A&H Breakthrough Challenge enrolment arrives as "Team EiFlix".
0d. **Communication Calendar (`/communicationcalendar`, new):** built 2026-12-21, a day holds blocks (a category may
   repeat), each with a time, a workshop, named messages and notes; a saved day opens on a
   View tab, Edit beside it; stores only, sends nothing (`specs/journals/2026-12-21-communication-calendar.md`). Also **"Communication" in the app bar's gear
   menu**: a floating widget with today's messages to copy from, on every screen and on top of dialogs. Filters: workshop (both), category (widget).
   Left, all for the operator: **production Firestore rule for `workshopcommunicationcalendar` → `allow read, write`** (it was `read, create`:
   changing a saved block failed), push, a route access entry, profile ids in `Workshop Admin` → `workshopcommunication` for the menu
   item. Hub (`0db9883`): CMC-01..21, CMW-01..10, not run yet.
0e. **Workshop Auto communication (Settings → Communication):** built 2026-12-21, **StarLabs side not pushed**
   (`specs/plans/2026-12-21-workshop-auto-communication.md`). StarLabs section + `sendChallengeAutoCommunication` in
   cloud-function `workshop.js`, called by the 9 PM `workshopautocommunicationschedule`. Function deployed 2026-12-21 17:00. Left: the
   operator pushes StarLabs (after merging `development`, see the journal), then switches it on per workshop. Hub (`262f162`): WAC-01..14,
   WAS-01..06 (the 9 PM send; `workshop.js` is on the cloud function's `development` since `751db60`, so they run now). Night: the
   three screen problems and the daily WhatsApp line break are fixed (journal, last part; WAC-13/14); the operator deploys
   `workshopautocommunicationschedule` once more.
1. **One real check in production:** send a test notification with Breakthroughs + EiFlix ticked, and schedule one
   ~10 minutes ahead. Confirm both arrive (on time, on both apps).
2. **Cloud function repo:**
   - Someone else's uncommitted edits are still in the working copy (`communication.js` minInstances,
     `user_registration.js`).
   - `deploy-functions` needs its `FIREBASE_SERVICE_ACCOUNT` secret.
   - The pre-deploy loop test does not load `notifyMobileApp` ("NO COVERAGE"), so its "pass" proves nothing for it.
   - The unit tests in `functions/test/` are gitignored and never run in CI.
3. **Tests that need a retry now and then:** `eiflix-home-config`, `form-template-workshop`, and WS-64
   (`workshops-list`: two "Active Workshop" rows, passed on retry 2026-12-18).
4. **Video popup:** one real send still to test. **Enrolment email:** only 1 workshop has a template chosen.
   **KPI dashboard:** marketing people without the admin, ah or developer role cannot open it.
5. **Later:** KPI Top cities card (no city is stored yet); WATI template list behind a cloud function; `graphify` is
   not installed here. Never deploy functions while main is `index.emulator.js`.
