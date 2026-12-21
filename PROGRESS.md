# PROGRESS

## Current state (2026-12-18)
- **StarLabs released to production** by the operator: PR 498 (`nanda-development` → `development`), PR 499
  (`development` → `production`), Firebase deploy 09:38 UTC succeeded. It carries everything below.
- **Cloud function `a8abc36`** on `nanda-development` and `development`. `notifyMobileApp` and `appointmentremainder`
  were deployed to production at 08:27 UTC; the 08:33 scheduler run logged cleanly, in the new order.
- **Hub `starlabs-e2e-tests` `main` @ `4ca8b5b`.** CI on the pushed StarLabs (branch suites run 50258001789) is green:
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
0b. **Postmark status on Email templates — built, waiting on the operator** (plan `specs/plans/2026-12-18-postmark-template-errors.md`,
   journal Round 5). (1) Deploy `createPostMarkEmailTemplate` to production (cloud-function commit `199fb50`, not pushed).
   (2) Commit + push the `create-email-template` screen (+ `.postmark.ts` and its unit spec); hub tests PMS-01..06 are
   on hub `ac4d999`. (3) Then fix BTC Enrollment Confirmation (remove its Google Fonts `<link>`) and work through the
   strip's stuck templates with Send again.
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
