# PROGRESS

## Current state
- **Scope-enhancement ATC map (the other developer's):**
  - **Production:** `/scope-enhancement-atc-map` v1 (transcripts, Dropbox video link, video-only save, Remove), via
    PR #444/#446 and the releases. The production write was checked by the operator (test transcript removed). 399
    episodes are in `atc_se_transcript`.
  - **`feature/scope-enhancement-atc-map`** (pushed 2026-12-04, not yet in development): Mapped videos column, the
    queue ↔ event map (`classify/sequeueeventmap`), and matched SE video links saved on the episode (auto/manual,
    multi-link, approval).
  - Hub `starlabs-e2e-tests` `test/sem-video-map`: SEM-13..19 and the fixed SEM-06/07/12. The PR into `main` is open,
    not merged.
- **`nanda-development` @ `27adf01e` ("release ci questions"), merging `development` now, not pushed yet:**
  - the dashboard access rework (journal `2026-12-02-dashboard-access-open-reads`);
  - the workshop editor's HTML page section (`detailpage.htmlpage` + `pagelink`);
  - marketing's **EiFlix KPI dashboard** `/eiflixkpidashboard`. The route is **unguarded for testing** (operator);
    before production, add the route-config entry, then `authGuard`;
  - the EiFlix Web session's handoff: the zoom popup / offer send message, Daily Question, Move next keeps `claimed`
    (`completedSubChallengeFrom`), and the dashboard zoom recording "N Completed" chip.
- **Hub `starlabs-e2e-tests` `main`:** pushed through `6f49dde` (2026-12-08). It includes EKD-01..07,
  WCP-01..06, WS-78..79, WMC-01..02 and WDC-17. Nothing local.

## Last session changes
- **Ours (2026-12-02 → 08):**
  - dashboard access: the reading actions are open to everyone; ticks for Communication / Q&A / Diagnose / Enroll /
    Move to next step / Extend; Clear comes only from the Clear list; Partial removed;
  - the HTML page section (it also stopped the Enrollment save deleting `htmlpage`/`pagelink`);
  - the EiFlix KPI dashboard: Website | Android | iPhone | TV, opens on Last 7 days, DM Sans figures;
  - e2e specs for the handoff, written but not run (the operator runs CI). Journals `2026-12-03-…`, `2026-12-07-…`,
    `2026-12-08-handoff-e2e-specs`.
- **Theirs (2026-12-04)** — journal `2026-12-04-se-map-videos-and-event-map`:
  - e2e for the new batch (65 hooks); the new confirm dialog would have broken the merged SEM-06/07/12, fixed in the
    same hub commit;
  - feature branch merged with `origin/development`: build exit 0, unit 70/70, e2e 19/19 twice locally, gate MATCHED;
  - "Remove" re-filling from the mapping on the next Apply: accepted as is (operator).

## Pending
0. **Ours, push order:**
   - finish this merge and push `nanda-development`. The hub specs are already pushed (`6f49dde`);
   - WS-78/79 and WMC-01 have no new hooks, so they fail on other branches until this app change reaches
     `development`.
1. **Ours, security (decide):** the editor's WATI picker reads the production WATI key into the browser. Move the
   template list behind a cloud function.
2. **Ours, before production:** the route-config entry + `authGuard` for `/eiflixkpidashboard` (and
   `/eiflixoperationsdashboard`).
3. **Theirs:** merge the hub PR into `main`, then re-run the app branch check:
   `gh workflow run branch-channels.yml -R School-of-Excellence/starlabs-angular --ref feature/scope-enhancement-atc-map -f ref=feature/scope-enhancement-atc-map`
4. **Theirs:** Console (cicdconsole.web.app): deploy preview → tester OK → Create PR → dev → merge → release to
   production.
5. **Theirs, on production the first time:**
   - open **Map SE events**, check the pre-ticks, Save → Apply;
   - expect about 283/399 matched, 4 two-link rows (2 same-file duplicates collapse to 1), and 2 blank-link rows
     flagged;
   - mapping dates are mostly empty (923/960 videos undated).
6. **Carried over:**
   - the console `approveRollout` should reuse an open PR;
   - Hosting storage headroom;
   - the verify-in-production list from 2026-11-20;
   - ⚠️ never deploy functions while `functions/package.json` main is `index.emulator.js`;
   - `starlabs-test` Storage is publicly listable;
   - `graphify` is missing on this machine, so the graph is not rebuilt.
7. **Ours, EiFlix Daily Question screen (2026-12-08, UNCOMMITTED):** `/eiflixdailyquestion` (`src/app/New-Workshop/eiflix-daily-question/`, mockup B) is finished and review-fixed: unit 73/73, dev build green; journal `specs/journals/2026-12-08-eiflix-daily-question-config.md`.
   Hub e2e `workshops/eiflix-daily-question.spec.ts` EDQ-01..10 green on the emulator 2026-12-09 + visual check done (hub changes uncommitted). Operator by hand: the PROPOSED Firestore rules and the `dashboard` doc (both in the journal). Keep "Show in app" OFF until the apps are released and the homeconfig entry exists.
