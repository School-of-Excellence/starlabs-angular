# PROGRESS

## Current state (2026-12-10)
- **`nanda-development` @ `04171646`** is in sync with origin.
  - It holds the Daily Question screen `/eiflixdailyquestion` (the operator's "release daily ci questions" commits on
    top of `0f3e82ae`).
  - `development` already has PR #468 (`27adf01e`).
- **Uncommitted on `nanda-development`. The operator commits:**
  - **Daily Question: answers, Streaks tab, closed days** (journal `2026-12-10-eiflix-daily-question-responses`):
    - calendar answer counts, and a **Responses tab** (mockup Option A; the operator switched from the first-built
      dialog view, Option B, the same day) with a New tag;
    - a Streaks tab that lists only `ciquestions/_streaks/responses` and works each status out with the apps' own rule
      and read;
    - a question whose day is over is view only (no edit, no Delete).
    - both tables (the answers and the Streaks) sort by every column and have a pager (mockup
      `2026-12-10-eiflix-daily-question-tables`, Option A); unit 164/164, e2e EDQ-01..13 13/13.
  - The EiFlix KPI redesign + custom range (journal `2026-12-07-eiflix-kpi-dashboard`, Round 8).
  - Move next no longer scrolls (journal `2026-12-09-dashboard-move-next-no-scroll`).
- **Hub `starlabs-e2e-tests` `main` @ `9163a55`** is in sync. Uncommitted:
  - `eiflix-daily-question.spec.ts` + `support/wshop.ts`: EDQ-08 rewritten, EDQ-11..13 new (EDQ-11/13 drive the
    Responses tab);
  - `eiflix-kpi-dashboard.spec.ts`.
- **The other developer's:** the ATC scope-enhancement map is in production, the video map is merged (PR #470), and
  SE recordings → Participant Videos (their journal `2026-12-09-se-recording-to-participant-videos`).

## Last session changes (2026-12-10)
- **Daily Question:**
  - answers: Option B first, then switched to Option A (a Responses tab; the dialog is the question only again);
  - the Streaks tab (mockup approved);
  - "New" = a `new_user_data` doc whose `movedtoexist` is not true, the shared rule;
  - the closed-day lock, which replaces the 2026-12-08 rule that a past question's wording could still be edited.
- **Two review workflows; every confirmed finding was fixed:**
  - streak parity with the apps' missed-day read: the first `maxmisseddays + 1` docs by date, with Off docs filling
    places;
  - a settings save re-works the streak list;
  - midnight while the dialog is open: Save, Delete and Switch off check the day again;
  - the Streaks layout uses a container query (stacks below 980px wide);
  - focus stays in the dialog;
  - Save question is off on Responses.
- **Verified:** unit 140/140; dev build OK; hub EDQ-01..13 13/13 on the emulator; readiness MATCHED (2,085
  selectors). A third review (wf_f3873bf3-4b8) on Option A: 3 confirmed, all fixed.
- **Emulator:** it was left running with no parent again. I stopped it and set `functions/package.json` `main` back to
  `index.js`.

12. **Dashboard crash, workshop with no challenges (2026-12-10)** — guarded `workshopData.challenges[...]` reads in `workshop-dashboard.component.{html,ts}` + Move next early return + hook `wd-cur-cell`; dev build OK. Hub `a18b38d` (WEE seed) + `43d4a6f` (WNC-01..04) pushed, not run locally. Operator: push the app change. Journal `specs/journals/2026-12-10-dashboard-no-challenges-crash.md`.

## Pending
1. **Daily Question, by hand in the console:**
   - staff read on `ciquestions/{questionId}/responses/{profileId}`;
   - **new:** `match /ciquestions/_streaks/responses/{profileId} { allow read: if isStaff(); }`;
   - the earlier rules + the `dashboard` route doc from journal `2026-12-08-eiflix-daily-question-config`.
   - Keep "Show in app" OFF until the apps ship.
2. **Commit and push** the work above, in both repos (the operator).
3. **Security, decide:** move the WATI template list behind a cloud function so the production key leaves the browser.
4. **Before production:** a route-config entry + `authGuard` for `/eiflixkpidashboard` and
   `/eiflixoperationsdashboard`.
5. **Reminder:** the KPI dashboard's Top cities card is hidden; build it later (it needs city capture first).
6. **Other developer:** deploy the SE → Participant Videos server (Cloud Run), per their journal.
7. **Carried over:**
   - the console `approveRollout` should reuse an open PR;
   - Hosting storage headroom;
   - the verify-in-production list (2026-11-20);
   - ⚠️ never deploy functions while `functions/package.json` main is `index.emulator.js`;
   - `starlabs-test` Storage is publicly listable;
   - `graphify` is not installed here;
   - the findings in journal `2026-12-08-handoff-e2e-specs`.
10. **(2026-12-10) Enrolment email = the Email template chosen in Settings → Mail template; none chosen → NO email**
   (operator). Plan `specs/plans/2026-12-10-enrolment-email-from-chosen-template.md`, journal of the same date.
   - cloud-function `functions/components/workshop.js` (`workshopenrolledwatti` + `queueEnrolmentEmail`), uncommitted,
     **not deployed**; unit 25/25 (`test/unit/workshop-enrolment-email.test.js`, local only).
   - StarLabs settings: old Subject / Description / Live call text boxes hidden (values kept), note `ws-mail-enrol-note`,
     rail dot = template chosen; uncommitted. Dev build OK. Hub WME-01..02 pushed (`161c557`); 19/19 with WMT.
   - Hub pushed `6cf8cd0`, NOT run: WME-03 (Save keeps the old texts) and `workshop-enrol-email.spec.ts` WEE-01..03
     (Settings → Enroll → the real trigger in-process → email archive row). Run with `CF_PATH=../cloud-function`.
11. **(2026-12-10) e2e gaps closed, pushed, NOT run** (operator: "dont run"): Daily Question EDQ-14..25 + EDQ-08
   fix (`0f0f398`), KPI EKD-14..15 (`690c82a`). Static checks only. First emulator run of EDQ/EKD/WEE still to do.
   - **Before deploying the function: choose a template on each workshop** — 0 of 21 have one today, so after the
     deploy no workshop sends an enrolment email until one is chosen.
