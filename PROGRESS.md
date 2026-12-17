# PROGRESS

## Current state (2026-12-16)
- **`nanda-development` @ `0ffe312c`**, in sync with origin. It has the Zoom attendance upload (`dec66f76`).
- **Uncommitted, the operator commits: two rounds on the EiFlix KPI dashboard** (`/eiflixkpidashboard`):
  `src/app/New-Workshop/eiflix-kpi-dashboard/` (component ts/html/css, engine, data, both unit specs), the plan addenda and
  journal rounds 9 and 10 (`specs/{plans,journals}/2026-12-07-eiflix-kpi-dashboard.md`), this file.
- **Also uncommitted, a separate change:** `src/index.html` + `src/styles.css` (Material theme link from unpkg removed, journal
  `2026-12-16-material-theme-link.md`).
- **Also uncommitted, a third change:** popup on a video activity + offer button name, `workshop-configurationv2/` (challenges ts/html, `wc2-help.ts`),
  journal `2026-12-16-video-activity-popup.md`.
- **Hub `starlabs-e2e-tests` `main`: 6 commits, pushed 2026-12-16**: `2640e1a`, `0560217`, `0df72ac`, `2b4f453` (KPI, EKD-16..22) and
  `362dc4a` + `a433271` (video popup + offer button name, WVP-01..05).

## Last session changes (2026-12-16)
- **Round 9, from marketing's mock page:** Installs change and sign-up share, video lengths, average watched, "n/a" Day-7
  retention for Today.
- **Round 10, two new cards from the EiFlix operations dashboard:** Free → Paid conversion (New Users to Paid ÷ sign-ups of
  the same period) and Master Class purchases (count, ₹ total, buyers). Same rules as there; EKD-21 opens both screens and
  compares. The operations 7D / 30D buttons count one day more than Last 7 / 30 days here (said in the (i)).
  The paid split now says "Where they signed up:" (operator ask).
- **Top videos on phones and upright tablets:** one block per video instead of a squeezed table (up to 900px; laptops
  unchanged); every (i) panel stays on the screen. EKD-22.
- **Found in review and fixed before commit:** a failed extra read could block a later period's Installs card (round 9); the
  Master Class total dropped paise, and (i) panels ran off the screen on phones (round 10).
- **Verified:** unit 73/73; EKD-01..22 pass on the emulator (after the phone fix only the 7 cases it touches were re-run);
  readiness green.
- **Unversioned Material theme link removed:** it served v22 to a v19 app. Compared on 20 screens: no visual change (its one
  effect, stepper hover corners, is kept in `styles.css`). Not checked on a production build.
- **Popup on a video activity** (workshop configuration): the Zoom call's popup, WhatsApp / email included, same stored keys.
  `claimWorkshopCallPopup` learned to send it. WVP-01..05, WCP-01..06 and the function's unit test pass.
- **Button name on an offer activity** (`buttonname`, a string). The apps do not read it yet.
- **Offer: no template needed.** "Enable send message" on with no WATI / email template no longer blocks Save (as the popups).
  The matching hub test (`317d141`) is pushed; WVP-06 fails in CI until this change is on the branch.
- **Failure:** one run was stopped because the Mac was nearly out of memory (whole-app type check next to everything else).

## Pending
1. **Operator:** commit + push the app files. The hub is already pushed; until these land, CI skips the KPI and the video popup
   spec files (hub-ahead guard).
2. **Video popup:** deploy `claimWorkshopCallPopup` (repo `cloud-function`, `c11b40d`, merged to `development` as `ab94646`; by hand, the GitHub deploy has no service account) first;
   then the web and mobile apps, which the operator changes (call it with `activityChallengeId` = the video).
3. **KPI dashboard in production:** the route has `authGuard` again (`a3042d03`), but whether its access entry exists there
   is unverified (gcloud login expired); without the entry the guard blocks everyone.
4. **Zoom attendance:** confirm production Storage rules let the Clear-list people write AND delete
   `workshop/zoomattendance/**` and Firestore lets them update `workshopsettings/{id}`; confirm the two refined matching
   rules (plan addendum 2026-12-15). The other workshop-dashboard spec files were not re-run after that change.
5. **Carried over (unchanged):** Daily Question console rules (`ciquestions` responses + `_streaks`), keep "Show in app"
   off; enrolment-email cloud function not deployed (choose a template per workshop first); EDQ/WEE specs never run on
   the emulator; access entry for `/eiflixoperationsdashboard`; WATI template list behind a cloud function; KPI Top
   cities card later (no city is stored yet); `graphify` not installed here; never deploy functions while main is
   `index.emulator.js`.
