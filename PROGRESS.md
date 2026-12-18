# PROGRESS

## Current state (2026-12-17)
- **`nanda-development` @ `e570c56c`**, in sync with origin. It holds everything up to 2026-12-16: both KPI dashboard rounds, the
  Material theme link removal, the popup on a video activity, the offer button name and "no template needed".
- **Hub `starlabs-e2e-tests` `main`**, pushed (fixes up to `a89bbac`). The workshops suite runs in 5 parts at the same time.
- **Live in production** (checked 2026-12-17, read only): StarLabs `e570c56c`; `claimWorkshopCallPopup` (16 Dec);
  `eiflixAffiliateSignupToCrm` and `discoverpagelog` (17 Dec).

## Last session changes (2026-12-18)
- **New users screen: From affiliate in the Excel export** (not committed yet, operator commits). Export chip before Status,
  off by default, Select all adds it; cell = name (code). Hub tests NAX-01/02 committed and pushed; NUR-06 accepts 8 or 9 columns.
- **Workshop editor, Outcomes: the Title box could not be typed in** (not committed yet, operator commits). A help line meant for
  the workshop's own Title sat inside every outcome row and squeezed the Title box to 0 px; removed. All workshops had it since
  September. Hub test WCO-01 written for CI (not run locally, operator's choice). Journal `2026-12-18-workshop-config-outcome-title.md`.
- **Scheduled notifications fixed** (StarLabs side not committed; cloud function pushed, see below; plan + journal 2026-12-18): the 5-minute job lost any notification
  saved less than ~5 min ahead and sent the rest early and to Breakthroughs only. Now sent when due (≤5 min late),
  caught up to 30 min, claimed once, apps kept; StarLabs marks older ones "Missed". Same function `appointmentremainder`.
- **Notification dialog redesigned** (mockup approved; not committed): new layout, schedule from Compose, Saved tab with statuses/filters; × no longer triggers an empty send; a failed image upload now stops with a message; Send now on a saved one keeps its image. Hub WND-01…08. Plan + journal 2026-12-18.
- **Notification dialog: apps as checkboxes** (not committed yet, operator commits; plan + journal 2026-12-18). Breakthroughs /
  EiFlix / Solar Voice, no All; stored as one text (`all`, one app, or two joined by a comma). Cloud function **committed and pushed**
  `a8abc36` on `nanda-development` (`receivingapps.js`, `scheduled-notifications.js`, `notifyMobileApp`, `appointmentremainder`);
  NOT deployed (deploy runs on a push to `development`). Someone else's uncommitted edits left as they were
  (`communication.js` minInstances, `user_registration.js`). **Deploy `notifyMobileApp` and `appointmentremainder` before
  pushing StarLabs.** Hub WNA-01/02 written for CI.
- **`nanda-development` merged into `development`** (PR 492, From affiliate column) and deployed to TEST (`starlabs-test`).
- **Cloud function PR 7 closed** (it only existed to trigger `cf-e2e`, which failed 20/20).

## Earlier (2026-12-17)
- **Workshops suite in CI: 59 min → 15 min 39 s**, same commit, 56 files each run once. Why: the suite ran on one machine and was
  nearing the 75-minute limit. The split lives in the hub's shared workflow, so every app branch has it. In the console it shows
  as "workshops 1-of-5" to "5-of-5". New spec files are included without any change.
- **A workshops spec file that cannot run now fails.** Before, a seed that threw or a file that did not load counted as passed.
- **Operator decision: workshops only.** The first version of that rule covered every suite; it was cut back the same day. Other
  suites give the same verdicts as before. `atc` (31 min) is not split.
- **Failure seen, not ours:** `journey` DPS-01 fails on `nanda-development` because its app fix (`b852c58e`) is only on
  `charan-release`. It goes away once that fix reaches the branch.
- **Three workshops tests no longer need a retry** (WNU-01, WNE-10, ZAT-01): a cloud function renamed the test people some seconds
  after the data was loaded. The seed now writes the final names. Last run: 398 passed, 0 failed, 14 min 50 s.
- **Cloud function repo, seen but not touched:** `cf-e2e` has failed on every run since October (react / redux / redux-thunk are not
  installed there), and `deploy-functions` fails at sign-in (no `FIREBASE_SERVICE_ACCOUNT` secret), so GitHub deploys nothing.
- **New users screen: From affiliate column** (`70d0b827`, on `nanda-development`). In Show columns before Status, off by default;
  shows the affiliate's name and code. Workshops run 50062320984 is green (399 passed) after a hub test fix (NUR-13, `ba6e25e`).
- **Discover Slack messages** (`cloud-function` `2b99535`): committed and pushed to `nanda-development` and `development`; 23 of 23
  of its tests pass. The function was last deployed 15:49 IST, six minutes after the file was last saved.
- Hub journals: `2026-12-17-workshops-suite-in-parts.md`, `-spec-file-that-cannot-run.md`, `-workshops-people-renamed-late.md`.

## Pending
1. **Workshops tests that still need a retry now and then:** `eiflix-home-config` (a click times out, since before the split);
   `form-template-workshop` once.
2. **Video popup:** the workshop app has it, and the offer button name, on `release` (`fe17eb9`). One real send is still to be tested.
3. **Enrolment email:** only 1 workshop has an email template chosen; a workshop without one sends no enrolment email.
4. **KPI dashboard access in production:** the entry exists for admin, ah and developer. Marketing people without one of those
   roles cannot open it. `/eiflixoperationsdashboard` has its entry too (also workshop).
5. **Cloud function repo:** PR 7 (`nanda-development` -> `cicd-dev`) closed 2026-12-18 by operator choice; it only existed to
   trigger `cf-e2e`, which failed 20/20 (missing react / redux / redux-thunk step + stale `feature/cicd-rollout` app branch).
   Branch kept. `deploy-functions` still needs its secret.
6. **Later:** KPI Top cities card (no city is stored yet); WATI template list behind a cloud function; `graphify` not installed
   here. Never deploy functions while main is `index.emulator.js`.

Checked and closed 2026-12-17: production rules let signed-in people use the Zoom attendance file (write and delete),
`workshopsettings` and `ciquestions` with its answers.
