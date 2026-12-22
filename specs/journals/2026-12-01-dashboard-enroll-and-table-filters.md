# 2026-12-01 — Workshop dashboard: Enroll dialog rebuilt, side-panel email, progress-table filters

Operator asked (one message): make the Enroll button fast; a search in the dropdown; the dashboard theme on the dialog;
search by email too, with a "New user" tag; fix the stuck dialog and the double-click duplicate; email in the side
panel and searchable; and on Participant Progress Details, filters for new / existing users, journey "and what are all
the possible filters".

## What changed (all uncommitted — the operator commits starlabs-angular)

- `enroll/enroll.component.{ts,html,css}` — rebuilt. Searchable checkbox list (name or email, every word), an
  Everyone / Existing / New users switch, "New user" tag, picked people as chips, Enroll / Cancel. Heritage Ledger look
  (white, DM Sans, navy), `enr-` classes, panel class `enr-panel`. Hooks `enr-*`; `enr-enroll-1` / `enr-cancel-2` kept.
- `enroll/enroll-candidates.ts` (+ unit spec) — the pure rules: merge, sort, search, page, initials, chunk.
- `workshop-dashboard.component.ts` — `manualenroll()` opens one dialog at a time, preloads on hover/focus
  (`warmEnroll`), hands the dialog the still-new users, shows a snackbar ("N enrolled", "M already enrolled, skipped").
- Side panel: email line under each name (`wd-side-email`, not on New Sign-ups which already shows contact), search
  matches name OR email (`filterParticipantsByText` in the engine, + unit spec).
- Progress table: `workshop-dashboard.table-filters.ts` (+ unit spec) — Show (New / Existing users), Status (now on
  every workshop), Journey (+ "No journey"), Current challenge, Customer status, Tag (+ "No tag"). Count reads
  "x of y participants"; one Clear for all. Hooks `wd-table-*`.
- `workshop-access.service.ts` — a FAILED directory read is no longer remembered for the session (it returned [] and
  every later picker / Enroll dialog got [] until reload).

## Why

- **Why it was slow.** The old dialog called `guard.getProfileMap()`: the whole `profile_data` collection, every full
  document, written into IndexedDB (10-min life) — before showing anything. Then every person became a `mat-option`
  (thousands, no virtual scroll) and the whole map was `console.log`ged. Now: the participant directory the access
  pickers already share (`participant metadata` → `{id,name,email}`, memory for the session + IndexedDB 10 min), the
  new users the dashboard already holds, and only the first 100 matches are drawn ("Show more" / search for the rest).
- **Why `participant metadata` instead of `profile_data`.** The CF `profiledata_to_participantmetadata` mirrors every
  `profile_data` write into `participant metadata` by profileid, so nobody enrollable is lost; still-new users have no
  `profile_data` at all, so the old dialog could never enroll them — the operator's "New user" tag needs them listed.
- **Why "New user" = still-new new_user_data.** Same rule as the rest of the dashboard (`isNewUserProfile`): a
  new_user_data doc without `movedtoexist`. For them the new_user_data name / email come first, as in the table.
- **Why the dialog never waits for new_user_data** (load-time rule): the dashboard passes a promise; existing
  participants show first, new users drop in with a "Loading new users…" note meanwhile.
- **Duplicates (one enrolment per workshop).** Three causes, three guards: (1) Enroll stayed clickable during the
  sequential `setDoc`s and a failure left the dialog open with no message → `saving` disables Enroll, the dialog can't
  be closed mid-save, errors show; (2) a second click on the dashboard's Enroll opened a second dialog →
  `enrollDialogOpen`; (3) someone enrolled elsewhere → the list is live (drops them from list AND selection) and just
  before writing each pick is checked on the server (`getDocsFromServer`, two equality filters = no composite index).
  Each person's two docs go in one write batch, so a failure never leaves half an enrolment. The documents written are
  field-for-field the old ones (status `'enrolled'`, auto ids).
- **Why no timeout on a slow save.** A timed-out batch can still land later; letting the user retry then WOULD
  duplicate. So after 10 s the dialog says "Still saving. Keep this open" and keeps waiting.
- **Table filters only change the table** — never the exports or metric cards. Options come from the whole table (not
  the filtered view) so a choice never vanishes while picked; a picked value nobody has any more is dropped. Tag names
  are read the first time the Tag filter opens (a tiny by-id read of only the tags in use) — not on dashboard load.
  Category-based workshops keep their access-based Status inside the engine; the new module skips status for them.

## e2e (hub `starlabs-e2e-tests`) — first pass (all later committed and pushed, see the end)

- New `workshops/workshop-dashboard-enroll-filters.spec.ts` — WEF-01..05 with its own seeded world (E1 existing 100%,
  N1 new 0%, both enrolled on W_DASH; p2 / NU_B not enrolled).
- `workshops-deep.spec.ts` WS-08 (old mat-select) REMOVED, moved to WEF-02 with the same oracle — kept in the old file
  it would make the hub-ahead guard skip all of workshops-deep on branches without the new hooks.
- Readiness (`--files` for this change): only `wdash-export-assignments` is missing — that is the 2026-11-26
  assignments export, already pending.

## Surprises

- Another Claude session was running `workshops-deep.spec.ts` on the shared emulator and has its own uncommitted edits
  in that same hub file (workshops list test mode). Hub commits must be split by hunk — don't sweep their changes in.
- gcloud token expired again, so the production size comparison (`profile_data` vs `participant metadata`) was not run.

## Pending (first pass — superseded by "Pending at the end" below)

- `workshop-dashboardv2` (not routed) also opens EnrollComponent with `{workshopId}` only — still works, no new-user tags.

## Later the same day — review fixes, a lighter directory read, and the slow "Loading workshop dashboard..."

### Review (two-lens workflow + skeptic per area): 6 confirmed, 3 rejected
- **Sorting froze the Enroll dialog.** `localeCompare(…, options)` builds an ICU collator per comparison (~0.5 s for
  4k names, several times per open). Now one module-level `Intl.Collator`; the merged list is built only when a source
  changes (`mergeCandidates`), and an enrolled-snapshot change just filters (`withoutEnrolled`). Unit test: 5,000 names.
- **Enroll could be clipped** on short / zoomed windows (`overflow:hidden` on the surface). Removed; list min-height 64px.
- **"Everyone is already enrolled"** showed when the list had failed to load. `nobodyLeft` now excludes failed sources.
- **Table Tag filter went stale / treated a failed read as success.** Names now come from the live enrolled docs on
  every refresh; new tag ids are read as they appear; ids still missing after a read = 'failed' (message + retry on the
  next open). `loadTagNames` caches a deleted tag as '' and leaves a FAILED id out — that is the signal.
- **Light read timeout** stopped at the headers; now it also covers the body download.

### Participant directory read made light (`workshop-access/participant-directory-light.ts`)
REST `runQuery` with a `select` of `name`, `email` only, in pages of 5,000 ordered by `__name__`, with the user's ID
token (same rules, same reads, a fraction of the bytes). Any failure → the old whole-document SDK read. Shared by the
Enroll dialog and the Dashboard Access pickers. No App Check in this app, so plain REST works.

### Why the dashboard sat on "Loading workshop dashboard..." (workflow investigation, code-only)
- First paint (`loading = false`) waited for ~1,175 `participant metadata` docs, read as ~40 full-SDK `in` batches on
  the ONE shared Listen channel — registered after the ~1,175 `participant workshop` (progress) listener, whose docs each
  carry a full copy of the workshop `detailpage` + `challenges` (the dashboard never reads `detailpage`). So the details
  came back behind the progress download. Plus a duplicate `getRoles()` (2 reads in series) before anything started.
- If the details read failed, `loading` never cleared (stuck spinner) — a pre-existing bug.

### What changed
- Details read with **Firestore Lite** (`readParticipantMetaByProfileIds` in `workshop-dashboard.new-user-data.ts`,
  same emulator wiring): parallel REST requests off the channel, retried (1s, 3s; 45s cap), full-SDK fallback. Whole
  docs as before — the dashboard already mixes Lite docs into `mapProfile` (new users), Timestamps/refs read by duck type.
  Hub holds (WNU-03/04, signups) match only runQuery bodies on `new_user_data`, so these pass through.
- **Progress listener starts after the first enrolled snapshot**, so the enrolled list isn't stuck behind it.
- **The page appears when details AND the first progress snapshot are in** (`finishLoadingIfReady`) — no false "0"
  cards; either read failing still shows the page (with a snackbar) instead of a spinner forever.
- `loggedinProfile` now from `accessService.currentProfileId()` (cached), not a second `getRoles()`.
- One console line on first paint: `[workshop dashboard] shown after Xs · access · workshop · enrolled (n) · details ·
  progress (n)` — timings only, to measure production where it happens.

### Not done (needs a decision or a measurement)
- Showing the page BEFORE progress lands (skeletons on progress cards) — the operator's load-time rule points there, but
  it needs guards (an early Extend could write a second extension) and template work. Decide after seeing the console
  timings.
- Every progress doc copies the workshop `detailpage` (written by the Enroll dialog / app); dropping it would shrink the
  progress download a lot, but participant screens may read it — product decision, and old docs keep it.

### Measured on production by the operator (console line), then "Both"
`shown after 23.3s · access 0.6s · workshop 1.3s · enrolled 3.2s (1175) · details 6.1s · progress 23.3s (1175)` —
the progress download is ~20 of the 23 seconds. Operator chose both fixes:
1. **Show the page on the details (~6s); progress fills in** (done). `progressState: 'loading'|'ready'|'failed'`.
   While loading: progress figures show the skeleton (`wdash-progress-wait`, no `metric-value` class so hub number
   reads keep retrying), progress cards are disabled, the challenge overview / table / assignment-form-VideoAsk-platform
   empty states say "Loading progress…" (`wdash-progress-wait-block`), evergreen Completed/Extended nodes are hidden, and
   every handler that builds a list from progress refuses with a snackbar (`progressPending`): the PROGRESS_PANELS,
   challenge status clicks, category / cohort clicks, Completed day bucket, **confirmExtend** (an early Completed list
   could have offered Extend twice), Extended timeline, and the participants CSV (would export everyone "Not Started").
   'failed' → figures "—" plus a snackbar. The console line now prints `shown after … · progress in after …`.
2. **Shrink the progress download** — measured next (below): not worth a field mask.

### Noticed, not ours
- The cloud-function emulator logs "functions.config() has been removed in firebase-functions v7" and fails to load
  the functions; the dashboard specs do not need them (alignWorkshopMetadataNames), but CF-dependent specs would.
- An emulator killed mid-run leaves `starlabs-cloud-function/functions/package.json` `main` = `index.emulator.js`
  (the restore trap never runs) — check it after any interrupted session.

### Review of the early paint (workflow, 3 lenses + skeptics): 13 confirmed → 6 fixes, 0 rejected
- **'failed' was treated as loaded** → every guard is now `progressState !== 'ready'` (cards disabled, Extend /
  Completed node / export refused, sections say "Progress could not be loaded. Reload the page to try again.").
- **The wait lifted ~300ms before challenge counts and the assignment / form / VideoAsk lists were rebuilt** (they are
  built in the debounced recalculation) → `onProgressFirst` runs `recalculateStatistics()` first.
- **"x/y completed" lines under Progress by group** showed false zeros → only when ready.
- **progressDocSizes converted all 1,175 docs again** → 40-doc sample, after the reveal, total passed separately.
- **A side panel opened while loading** kept wrong cohort / category labels and an empty category filter → patched in
  place on the first progress snapshot (`refreshOpenPanelProgress`), and the Total Enrolled category filter falls back
  to the enrolled doc's category (as Not Started already did).
- **Retry** could leave the spinner up (details failure branch) or never restart progress → both fixed.
- E2E: 9 dashboard spec files, 82/82 on the emulator. Unit: 411/411 (dashboard + access).

## Zoom attendance removed (operator decision, 2026-12-01)

**Findings (read-only, production).**
- Workshop records: 18 workshops, 13 with Zoom-call sets (64 calls), and **0** with `zoomattended`.
  - The editor's `zoomattend` is on 156 of 181 sets and 490 of 613 activities, **always empty**.
- Progress records: only two workshops still carried attendance, in `challenges[i].zoomattended`, copied there by the
  `triggerFunction` fan-out:
  - **Conversational Programming Live Workshop** (`DVGBJv2rMFR5AY0r35K5`): 174 of 175 records;
  - **CTD Pivot to Pivot (May 2026)** (`DhM8bpP7mKneQDFzecB0`): 974 of 975 records.
  - The lists contain duplicate ids (158 entries for 144 people, 525 for 496).
- Why it vanished from the workshop record: the Challenges tab rebuilds the whole `challenges` array from its form, and
  the form knew only the dead `zoomattend`, never `zoomattended`. The fan-out keeps participant keys the config lacks,
  so the copies survived.
- 12 of the 18 workshops have `triggerFunction` ON. Writing to their workshop record would rewrite every participant's
  progress record (read-modify-write, no transaction), so no cleanup touches them.

**Decision.** Stop recording attendance.

**Code.**
- Dashboard: Zoom Attendees button + block, `openZoomAttendees`, `openZoomDialog` and the side-panel `zoomattended` case
  removed.
- The `zoom-call` dialog component is deleted.
- The unrouted dashboard v2: its zoom chips and methods removed.
- Both workshop editors no longer write `zoomattend`, so existing workshops drop it on their next save.
- Hub: WDC-13 now asserts there are no Zoom attendance buttons at all. The `wd-open-zoom-*`, `wd1-open-zoom-*` and `zc-*`
  references are removed (new-workshop-controls, new-workshop-child-controls).
- Results: unit 390/390; e2e communication + controls 36/36; readiness is clean for this change.

**Data.**
- Only the two workshops above: both keys come out of their progress records and their workshop records, via
  `remove_zoom_fields.py` (scratchpad).
- The script runs dry by default. Each write is preconditioned on the record's updateTime, and the script refuses to
  run while `triggerFunction` is ON.
- The operator switched `triggerFunction` off for those two workshops first, and I verified it.
- The real run waits for the operator's yes after the dry-run counts.

**Data cleanup — DONE (production, operator-approved).**
- **Scope:** both workshops, 1,150 progress records and the 2 workshop records. Only `zoomattended` / `zoomattend`
  removed (56,519 keys).
- **Before:**
  - proven on a private emulator with 82 real records: field-by-field identical apart from the two keys; a stale write
    is refused (400 FAILED_PRECONDITION); a restore from the backup gives the exact original;
  - three reviewers: no reader in any repo, no trigger on `participant workshop`, `workshopconfiguration` trigger exits
    (triggerFunction off), `firebase ext:list`: none.
- **Run:**
  - The sequential pass stalled at 98 records (a hung request), so I switched to 8 workers.
  - A network timeout (Errno 60) stopped it at ~290/975 of the CTD workshop. I added a retry on network errors and 5xx;
    the rerun skipped the already-clean records and finished.
- **After:**
  - a read-only dry run shows 0 keys left in both workshops;
  - 40 random cleaned records compared with their backups show no other difference.
- **Backup:** `/Users/nanda/Documents/Development/zoom-attendance-backup/2026-12-01-before-cleanup.jsonl`
  - 1,153 lines, 1,152 unique docs;
  - each line is the original typed `challenges` of one doc;
  - the first line per doc is the true original.


## Progress record sizes, measured (2026-12-01, operator's console line)
`shown after 5.1s · progress in after 52.7s · … · progress doc ~81 KB (detail page ~7 KB, challenges ~73 KB, rest ~1 KB)
≈ 92.5 MB for 1175`.
- The page now shows at ~5 s. The progress download (92 MB) takes 23–53 s depending on the connection.
- Leaving out `detailpage` saves ~9%. The bulk is each person's copy of the workshop `challenges`, and Firestore cannot
  project inside an array. So the browser cannot download less of it.
- A Cloud Function keeping small per-person progress summaries was drafted
  (`specs/plans/2026-12-01-progress-summaries.md`).
  - The operator does not want a Cloud Function, so it was not built.
  - The draft stays as written.
  - No other fix was chosen; the slow progress fill-in remains.
- Structure research (workflow, code-only) of `workshopconfiguration` and `participant workshop` found these issues,
  none acted on except Zoom:
  - **Zoom attendance:** the Challenges tab dropped `zoomattended`.
  - **Move next:** it overwrites per-person activity fields with the live config activity, without re-reading.
  - **Status mismatch:** EiFlix writes 'finished', which the dashboard shows as "Not started" until Next. EiFlix never
    writes 'inreview', so its assignments can't be reviewed.
  - **Admin Enroll fields:** it writes fewer fields than EiFlix (no evergreen flag, no platform).
  - **The `triggerFunction` fan-out:** it copies every changed root field (paymentmap included) and can drop progress
    for an activity whose id changed. Its editor help text calls it unused.
  - **Duplicate:** it keeps `webactive`, so the copy can go live at once.

## Affiliate module removed (operator, 2026-12-02)
"completely remove all that we did for affiliates".
- **Code:**
  - `src/app/New-Workshop/Affiliate/` (never committed) deleted;
  - the `/affiliates` route removed, so `app.routes.ts` matches HEAD again;
  - no other app file depended on it: the access service's `currentProfileId` / `getParticipantDirectory` predate it.
- **Production data** (created from localhost:4200; read, backed up, then deleted with updateTime preconditions in one
  commit, confirmed gone):
  - `ahaffiliates/3LVxKXuyxldYoRDEpx5s`;
  - `ahaffiliateproducts/CPMM`;
  - `classify/affiliaterules`;
  - `ahaffiliatecommissions` was empty.
  - Backup: `/Users/nanda/Documents/Development/affiliate-data-backup/2026-12-01-production-affiliate-docs.json`.
- **Also removed:**
  - the journal `2026-11-26-affiliate-admin-invite.md`;
  - the Affiliate lines in PROGRESS.md;
  - my Affiliate memory notes;
  - the `affiliate backup` folder.
- **Left alone (not ours):** `affiliate backup.zip`, `AH-Affiliate-System(.zip)`, `ah-affiliate` (a separate project,
  which was running `npm start --port 4201`).
- **Gate effect:**
  - before: 183 uncovered hooks, and every suite applied (cross-cutting `app.routes.ts`);
  - after: only `workshops`, with one uncovered hook (`wdash-export-assignments`).

## e2e completed and pushed (2026-12-02)
- **New hub specs:**
  - `workshop-dashboard-assignments-export.spec.ts`:
    - WAX-01: the downloaded .xlsx checked cell by cell; a 'finished'-only upload is the negative control;
    - WAX-02: All Assignments without Export → no button.
  - `workshop-dashboard-enroll-filters-more.spec.ts`, WEX-01..08:
    - the light directory read and the Lite details read, proven by their runQuery requests;
    - `enr-loading-existing` / `enr-loading-new` while each read is held;
    - Show more past 100;
    - a slow save: Write channel held → "Still saving", exactly one enrolment;
    - the Tag filter picks up a tag added later;
    - long names wrap.
  - `workshop-config-zoom-fields.spec.ts`, WZA-01: a Challenges save writes no `zoomattend` / `zoomattended`.
- **Support:** `workshops/support/xlsx-read.ts`, a dependency-free reader for downloaded .xlsx files (stored or
  deflated, shared or inline strings).
- **App:** a new hook, `wc1-save-scope`, on the Challenges save-bar note.
  - WZA is behaviour-only and would go red on app branches without the change, so it needs a hook that landed with the
    change (the hub-ahead guard skips a spec FILE whose hooks a branch lacks).
- **Runs:**
  - the final run of every touched file: 61 passed, 0 failed (29 skipped = the fixme controls list);
  - WZA-01 ran separately (1/1), because the runner's port-4200 webServer check timed out while the operator's dev
    server was down.
  - Readiness on all app changes: MATCHED, 1,854 selectors.
- **Push:** `origin/main` had 10 new commits (journey / events / atc / appointments PRs, no overlap), so I rebased the 6
  local commits onto it (3 the other session's: WSU, WLR, WPA; 3 mine: WEF, WEX + WZA, WAX) and pushed: `62f8fa4..b2337e1`.
- **Not testable in the hub:** the page showing before progress lands (holding the Listen channel stalls everything),
  and the 'failed' progress state (the emulator never refuses a read). Unit tests cover both.

## Pending at the end
- **Operator:** commit and push `starlabs-angular`. Everything above is uncommitted: the Enroll dialog, filters, side
  panel, load path, light directory, Zoom removal, the `zoom-call` deletion, the `wc1-save-scope` hook, and the Affiliate
  removal.
- The dashboard's progress fill-in stays slow (92 MB) until a fix is chosen.
- The functions emulator fails locally ("functions.config() … v7"): upgrade the local firebase-tools (CI pins 15.36.0).
- After any emulator stop, check `starlabs-cloud-function/functions/package.json` `main` is `index.js`.
