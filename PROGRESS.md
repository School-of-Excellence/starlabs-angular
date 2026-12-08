# PROGRESS

## Current state (2026-12-02)
- **Production is live with `nanda-development` @ `93c7a0eb`**, unchanged since 2026-11-26 (PR #436 → development,
  PR #437 → production).
- **starlabs-e2e-tests `main`** has been pushed through `32df557` (2026-12-02: the dashboard access rework specs —
  WDA/WCA/WSQ; WPA deleted). Nothing local.
- **Committed on `nanda-development` as `ef499f2c` ("release workshop dashboard"), not pushed yet.** The operator is
  merging `development` (PR #448 charan-release) into it:
  - the 11-26 All Assignments export, and New Sign-ups limited to enrolled users;
  - the 12-01 dashboard work: Enroll dialog, side-panel email, table filters, early paint, light reads;
  - the Zoom attendance removal, including the deleted `zoom-call/` folder;
  - the new `wc1-save-scope` hook;
  - the Affiliate module removal;
  - the **dashboard access rework** (12-02, journal `2026-12-02-dashboard-access-open-reads`, plan approved):
    - Export / Participant progress / All Assignments / All Forms / All VideoAsk are open to everyone the route
      config lets in;
    - "This workshop" ticks Send communication, Q&A, Diagnose, Enroll, **Move to next step** (new) and Extend;
    - Clear comes only from the Clear list;
    - Partial dashboard access (11-26 → 12-01, never committed) is removed.
  - Readiness: MATCHED, 1,849 selectors. Unit 414/414.
- **Production data changed this session** (one-off scripts, backups kept in `Development/`):
  - `zoomattend` / `zoomattended` removed from the 2 workshops that had them. About 1,150 docs; nothing else changed;
    `triggerFunction` is OFF on both.
  - The 3 Affiliate docs were deleted.
- **`starlabs-test` Hosting:** the live channel keeps 10 releases; about 6.9 GB used of the 10 GB cap.
- **Arrived with the `development` merge (another developer's work):** the scope-enhancement ATC map
  (`/scope-enhancement-atc-map`, `src/app/ATC-Ops/scope-enhancement-map/`; journal
  `2026-11-26-scope-enhancement-atc-map`). Per its own PROGRESS (2026-11-30):
  - production `firestore-atc/atc_se_transcript` holds 399 loaded docs;
  - unit 41/41;
  - its hub branch `test/scope-enhancement-atc-map` (`e76c2c0`, SEM-01..11) still needs its push and PR.

- **New (2026-12-03), uncommitted:** the HTML page section in the workshop editor (`detailpage.htmlpage` +
  `detailpage.pagelink { link, showenrollbutton, showtop }`). It also stops the Enrollment save deleting those fields.
  Journal `2026-12-03-workshop-config-html-page`. Hub `846bd52` (WHP-01..03) is local and not pushed.

- **New (2026-12-07), uncommitted:** marketing's **EiFlix KPI dashboard** at `/eiflixkpidashboard`
  (`src/app/New-Workshop/eiflix-kpi-dashboard/`). Plan `specs/plans/2026-12-07-eiflix-kpi-dashboard.md`, journal
  `2026-12-07-eiflix-kpi-dashboard`. Route unguarded for testing (operator). Hub `4615a22` (EKD-01..05) is local and
  not pushed. Pull `development` before pushing (the readiness gate needs its newer ATC hooks).

- **New (2026-12-08):** e2e specs for the EiFlix Web handoff: WCP-01..06 (zoom popup / offer send message), WS-78..79
  (Daily Question), WMC-01..02 (Move next keeps `claimed`), plus `completedSubChallengeFrom` and its unit tests.
  Written, not run (the operator runs CI). Hub `a1e722f` is local and not pushed. Journal
  `2026-12-08-handoff-e2e-specs` lists the security finding (WATI key read in the browser).

## Last session changes (2026-12-01 → 02) — journal `2026-12-01-dashboard-enroll-and-table-filters`
- **Enroll dialog rebuilt:**
  - a searchable list (name or email) with a New user tag, in the dashboard theme;
  - lists shown 100 at a time;
  - the save is locked while running and skips people already enrolled, so no duplicates and no stuck dialog;
  - a light directory read.
- **Side panel:** shows the email and searches by it.
- **Participant Progress Details:** filters for new/existing, status, journey, stage, customer status and tag. The
  filter menus wrap long names.
- **Dashboard load:** the page now shows at about 5 s instead of 23 s. Progress parts show "Loading progress…" and
  refuse clicks until the data arrives, and a failed read says so.
  - Why progress is slow: each record is about 81 KB (73 KB is its copy of the challenges), about 92 MB for 1,175
    people. A field mask would save only about 9%.
  - The Cloud Function summary plan was drafted and declined by the operator.
- **Zoom attendance:**
  - The dashboard Zoom dialog and attendees view were removed.
  - The editor no longer writes `zoomattend`.
  - Production was cleaned in the 2 workshops and checked afterwards: 0 keys left.
- **Affiliate module removed:** the code, the route, the production docs (backed up), the journal and the notes.
- **Hub e2e:**
  - specs WEF-01..05, WEX-01..08, WAX-01..02 and WZA-01, plus a dependency-free `.xlsx` reader;
  - 62 passed;
  - rebased onto 10 new remote commits and pushed.
- **Failures:**
  - The local functions emulator fails ("functions.config() … v7"). The dashboard specs don't need it.
  - Stopping the emulator from a task left the CF `main` as `index.emulator.js` twice; both times it was restored
    with `git checkout`.

## Pending
0. **Operator: finish the `development` merge** (PROGRESS.md conflict resolved), **then push `nanda-development`.**
   The hub (`32df557`) is already pushed, as the order requires.
0c. **Move next:** 16 production person-workshop entries hold the old Participant progress tick and lose the Move
   next button after the rework. The operator chose to leave it (2026-12-02): admins re-tick "Move to next step"
   where needed.
1. **Console fix (hub `console/functions` `approveRollout`):** reuse an already-open PR instead of failing with
   "already exists". Needs a console functions deploy.
2. **Hosting storage headroom:** preview channels keep 10 releases × about 78 MB each across about 9 branches. Lower
   the per-channel retention in the branch-channels workflow if the 429 returns.
3. **Verify in production** (from 2026-11-20):
   - the `/workshoplive` route-config entry;
   - `static meta data/Workshop Admin.clearworkshop`;
   - the rules for `newusertags` / `new_user_data` / `tags`, and now `workshopsettings` `q&a`.
4. **Open decisions:**
   - the Manage tag for clear-list members without participant progress;
   - whether delivery honours Delivery on hold;
   - the 390px header overflow.
5. **Carried over (see `specs/journals/2026-11-04-storage-signed-urls.md`):**
   - ⚠️ never deploy functions while `functions/package.json` has `"main": "index.emulator.js"` (check after every
     emulator stop);
   - ⚠️ `starlabs-test` Storage is publicly listable;
   - `getMediaUrls` waits on the `serviceAccountTokenCreator` grant;
   - the slider 1-based migration;
   - the ATC suite has not been run locally.
6. **Scope-enhancement ATC map (the other developer's items):**
   - push the hub branch `test/scope-enhancement-atc-map` and open its PR;
   - deploy;
   - on production, paste one transcript to prove the Firestore rules allow the write.
