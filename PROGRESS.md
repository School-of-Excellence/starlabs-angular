# PROGRESS

## Current state (2026-12-15)
- **`nanda-development` @ `810d20b5`**, in sync with origin. It already has the dashboard no-challenges crash fix and
  the Daily Question response work (operator commits).
- **Uncommitted, the operator commits: Zoom attendance upload** (plan `specs/plans/2026-12-15-zoom-attendance-upload.md`,
  journal `specs/journals/2026-12-15-zoom-attendance-upload.md`):
  - new `src/app/New-Workshop/workshop-dashboard/zoom-attendance-dialog/` (4 files + unit spec);
  - `workshop-dashboard.component.{ts,html,css}` (the access model is back to its committed state);
  - `specs/plans/2026-12-15-zoom-attendance-upload.md`, `specs/journals/2026-12-15-zoom-attendance*/`, this file.
- **Hub `starlabs-e2e-tests` `main` @ `3fd3235`, PUSHED** (rebased onto Charan's PI-23..25): ZAT-01..10 (`a85533e`,
  `0133bee`, `a5e9f75`, `3fd3235`).
- **Production `static meta data/Workshop Admin.clearworkshop`**: Arun Dass added (operator-asked); 4 people now.

## Last session changes (2026-12-15)
- **Built Zoom attendance**: an expanded zoom call in the Challenge Progress Overview has an Attendance button → a dialog
  that reads an Excel/CSV sheet (A = Name, B = Email), matches rows to ENROLLED people (email, or an exact name only one
  person has = 100%), lets the admin pick for the rest, and saves `workshopsettings/{id}.zoomattendance.<challengeid>`
  (profile ids + Storage URL of the sheet), one per zoom call.
- **Who (operator, same day):** everyone with the dashboard sees who attended; only the Clear-button list uploads,
  **replaces** and **deletes** (both act only on the entry shown, never on a newer one). The per-workshop "Zoom
  attendance" tick was dropped. Clicking "N attended" opens the side panel listing those people (heading "Attended").
- **Bug caught by ZAT-08 and fixed:** after Delete the dialog stayed open on an empty body.
- **A 4-lens review found 20 issues; all fixed** (see journal): a retried save could delete its own sheet; CSV accents
  garbled; Tamil/Hindi names collapsing into false 100% matches; rows dropped for "-"/"N/A" emails; a success message
  when another upload won; slow matching (6.3 s → 0.5 s); a non-cancellable upload; focus. Two matching rules were
  refined — **plan addendum, please confirm**.
- **Fixed after operator testing:** the results list could not scroll (a long table was clipped to the dialog's
  height); CSS fix plus a wheel-scroll test (ZAT-06) that fails on the old layout.
- **Verified:** unit 34/34; tsc + dev build OK; readiness green (31 zat hooks referenced); hub on the emulator
  **ZAT-01..10 10/10**, WDC-13 1/1; readiness 2,147 selectors present.
- Local emulator config refreshed from the CI overlay (gitignored files; it was missing Storage). CF `main` restored to
  `index.js` after the emulator stopped.

## Pending
1. **Operator:** commit + push the Zoom attendance app files. The hub tests are already pushed, so the gate finds them.
   Until the app lands, the hub-ahead guard skips the spec file (its hooks are not in the app yet). The other dashboard
   spec files have not been re-run since this round's dashboard changes (suggested before or with the app push).
2. **Production console:** confirm Storage rules let the Clear-list people write AND delete `workshop/zoomattendance/**`
   (new path) and Firestore lets them update `workshopsettings/{id}`. The clear-list check is in the app only.
3. **Carried over (unchanged):** Daily Question console rules (`ciquestions` responses + `_streaks`), keep "Show in app"
   off; enrolment-email cloud function not deployed (choose a template per workshop first); EDQ/EKD/WEE specs never run
   on the emulator; route-config + `authGuard` for `/eiflixkpidashboard` and `/eiflixoperationsdashboard`; WATI
   template list behind a cloud function; KPI Top cities card later; `graphify` not installed here; never deploy
   functions while main is `index.emulator.js`.
