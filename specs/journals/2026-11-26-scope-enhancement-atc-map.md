# 2026-11-26 → 11-30 — Scope Enhancement ↔ required-author ATC map (`/scope-enhancement-atc-map`)

Plan: `specs/plans/2026-11-26-scope-enhancement-atc-transcript-map.md` (approved v4 + §11 revision 2026-11-30).
Branch `feature/scope-enhancement-atc-map` (from `origin/development`). Commits `46c3ac0e`, `a0780e9f`, `6ffa6b57`.
Not pushed. Reference project: `~/a_and_h_office_projects/map-scope-enhancement-to-required-atc` (not a git repo).

## What it is
A new ATC-Ops screen that lists every **episode** of ATCs written by a required author (prescribed on/before
2026-01-31) with participant, specialist, prescription range, queue, the forms that put the person in scope
("why picked") and whether a Scope Enhancement transcript is saved. The operator pastes a missing transcript.
It started as a study of `/evolution-prep-participants-v2`; the operator then dropped "keep v1 working" — this is a
new screen that only borrows UI patterns. v2 is untouched.

## Why each constraint landed
- **Episodes, not single ATCs.** One engagement's ATC is split over several `atc_alpha` docs. Operator asked how a
  profile's multiple ATCs combine. First proposal (−90/+30 window around an anchor) was flawed: processing oldest
  first, nothing is ever "90 d before" the anchor. Operator chose **nearest-gap chaining** ("each profile has its own
  timeframe — group by the nearest"); default **60 d** = the reference `EPISODE_GAP_DAYS`, so totals are comparable.
  A pairwise gap has one value, so before/after asymmetry does not apply to ATC-to-ATC grouping.
- **No Scope Enhancement window.** The reference's −90/+30 d SE window existed only to search Dropbox; here the
  operator pastes the transcript (operator decision).
- **Forms shown ("why picked").** Operator asked to see the forms used to filter the person: class, form names,
  group date, days before the episode, and a dialog with each form's Q&A (label/video/audio/empty dropped, dates
  YYYY-MM-DD — the reference `fetchForms` rule).
- **Precomputed, one collection (§11).** The first build ran the whole pipeline in the browser (all qualifying
  `formsByClient` + ~2,000 per-profile `atc_alpha` queries, full docs — the web SDK cannot project fields). Operator:
  "it's past data, every time it fetches the same documents". Now `export_episodes.js` (reference project, read-only,
  pass-env) runs the rules once; the screen imports the JSON into **one** collection,
  `firestore-atc/atc_se_transcript/{anchorAtcId}`, which holds the episode metadata **and** the pasted transcript in the
  same doc (operator: "only one collection; everything else local"). Load = 1 classify read + 1 query.
- **Re-import never clobbers a transcript:** the import writes metadata fields only (`setDoc` merge).
- **Author list in `classify/requiredatcauthors`** (operator requirement), shown on screen. Seeded through an in-app
  "Set up author list" dialog under the operator's login, not a script: the reference service account is read-only
  (Datastore Viewer), and `requiredauthorlist.json` identifies real people so it must never be committed.
- **Literal `sem-` test ids** everywhere so the deferred testing phase needs no markup change.

## Verified
- `ng build --configuration development` exit 0 (needs `NODE_OPTIONS=--max-old-space-size=8192`; the default heap
  is OOM-killed, exit 137). No warnings from the new files.
- Emulator walkthroughs (fake `demo-sem` project, synthetic data, Playwright + system Chrome; harness in `/tmp/sem-emu`,
  not in the repo). v1 pipeline: 11 screenshots, every planned feature correct incl. negative controls. v2
  (one collection): import preview (malformed entry skipped) → table → view forms → paste (<200 rejected) → save →
  **re-import + reload keeps the transcript** → filters. Stored doc matched the approved shape.
- Real login needs a phone OTP — emulator runs inject an auth-emulator session into IndexedDB instead.

## Surprises
- `authGuard` also requires a `dashboard` route-config entry per route; a new route without one shows
  "No roles configured — contact admin". **The operator must add `/scope-enhancement-atc-map` in route config.**
- The base real export (2026-11-30 09:30) gave **96 / 126 / 92 = 314**, not the reference's 96 / 134 / 95 = 325
  (`build_matches.js`, 2026-11-26). Same rules, so the gap is unexplained — data changed since, or a difference
  between the two scripts. Not investigated yet.
- `self_atc` skips are 0 in every run, and `unclassified` is ~644 — the skipped list is large.
- `pkill -f`/`pgrep -f` patterns matched the agent's own shell twice (exit 144); kill by port/pid instead.

## Operator changes after the build (export script, reference project)
`export_episodes.js` gained env options: `PRODUCTS` (e.g. `LFL`), `ANY_AUTHOR=1` (drop the required-author filter),
`GROUP_DATE` (`earliest` | `latest_before_rx`), `OUT`. Exports on disk (meta only checked):
`episodes_export.json` 314 · `_latest` 366 · `_latest_before_rx` 378 · `_lfl` 21 · `_lfl_latest_before_rx` 21.
The screen's rules strip still says "product uP!/LYL/B!G · required authors" — it does not know which variant was
imported.

## Pending
1. Explain 314 vs 325 before importing; choose which export file is the one to import.
2. Operator: add the route-config entry; run the screen, set up the author list, import, paste one transcript
   (also proves the prod `firestore-atc` rules allow writes to `atc_se_transcript`).
3. Open question: drop `skipped[]` from the export (screen never reads it; kept only for count checks).
4. Rules strip should reflect the imported variant (products / any-author / group date) — e.g. store the export
   `meta` on import or show it from the file.
5. Testing suite (operator: last): unit spec for the pure module + export rules, emulator e2e (needs approval as a
   4th ATC screen in the hub `atc` suite; e2e repo not on this machine).

---

## 2026-11-30 (later) — §12: two exports, one collection, no classify

Commits `8b2d5d5e` (feature), `3c952752` (unit spec), `815bdd0b` (polish). Plan §12.

**Input settled by the operator:** the export already ran. Two files are final:
`episodes_export_latest_before_rx.json` (uP!/LYL, required authors, 378 = 113/173/92) and
`episodes_export_lfl_latest_before_rx.json` (LFL, any author, 21 = all second cycle). The 314-vs-325 question is
dropped: grouping and matching live in the export, and the screen only displays them.

**Field audit (export → doc → screen):** every display field is present and non-empty in both files. There are no shared
anchor or ATC ids, so both files fit in one collection. Benign: in 8 episodes `formDocIds` is longer than `formIds`
(ids are de-duplicated, docs are not, i.e. the same form was submitted twice). 17 episodes have more than one author,
and 37 profiles have more than one episode.

### Why each change landed
- **`source` map on every doc.** `meta` used to be dropped on import, so after two imports nothing could tell Core
  rows from LFL rows, and the fixed rules strip said "required authors" for LFL, which is wrong (`anyAuthor: true`).
  Copying `meta` per doc (8 small fields) keeps the "one collection" rule. A separate meta doc would need a second
  read or a special case in the query.
- **`set` derived from products** (`LFL` → `lfl`, else `core`) rather than chosen in the dialog, so the operator can't
  import a file under the wrong set.
- **Older exports rejected** when `meta.products` / `meta.groupDate` are missing; otherwise their set and rules would
  be guessed.
- **classify dropped.** None of the LFL set's 12 authors are in the required list, so a classify-based specialist filter
  could not select them. Options now come from the stored `authorids`/`authornames`. Load = 1 query, and the one-time
  author setup step (an operator chore) is gone.
- **`transcriptsource`** replaces the transcript's `source:'paste'`, which would otherwise collide with the new map.
  No real docs existed yet, so no migration is needed.
- **IST days** (fixed +5:30, the same result in any browser TZ): 14 core rows prescribed in the UTC evening showed the
  previous day.
- **Tiles follow the Set filter only; tile clicks keep the set; Clear resets everything.** That way the tiles read as
  the selected set's totals.

### Verified
- Unit spec `scope-enhancement-map.spec.ts`: **24/24** (headless Chrome, `--include` the folder). It caught a real
  bug: a missing name fell back to a title-cased id ("A9").
- Emulator walkthrough (`/tmp/sem-emu/shots3.js`, synthetic people, demo-sem, temp gitignored
  `environment.emulator.ts`, since removed): **21/21 checks**. Covered: old export rejected; Core → LFL import previews;
  rules strip has one line per set; IST day; Set filter with a negative control; LFL author in the specialist filter;
  forms dialog shows the set + group-date rule; transcript survives an LFL re-import; zero classify reads. Stored doc
  shape checked with the admin SDK.
- `ng build --configuration development` exit 0.

### Pending
1. Operator: route-config (`dashboard`) entry for `/scope-enhancement-atc-map` → import Core, then LFL → expect tiles
   113/173/92 + 21 = 399 → paste one transcript (proves prod `firestore-atc` rules) → spot-check View forms.
2. Emulator e2e in the hub `atc` suite: needs operator approval (4th ATC screen) and the e2e repo, which is not on this
   machine. CLAUDE.md requires e2e coverage before pushing.
3. Push + PR into `development` once 2 is settled.

### Import by script (operator request)
The operator asked for a script to load the collection instead of the Import button:
`map-scope-enhancement-to-required-atc/scripts/import_episodes.js` (reference project, not git). It mirrors the
screen's `isValidMeta` / `isValidEpisode` / `sourceFromMeta` / `episodeMetadata`, so the two must stay in sync.
Safety: it is a dry run by default, and a write needs `--commit=<project_id>` equal to the credential's `project_id`. Every file is
validated before any write, and it uses merge with metadata fields only. Before and after the write it reads and compares the transcript
counts. On the emulator with the two real exports: 399 docs (core 113/173/92, lfl 21); the guards worked (wrong project, old export);
a transcript survived the re-import; and the doc keys are identical to what the in-app import writes.
Not run against production: `pass` needs the operator's passphrase, and the `atc-finetunning` service account is
read-only (Datastore Viewer). The write needs a credential with write access to `firestore-atc`.

### Production load — 2026-11-30 (operator-approved)
The operator approved the run. `pass` was already unlocked in the session. Dry run against `fir-sample-aae4a`: collection empty, 399 new.
`--commit=fir-sample-aae4a` wrote 399 docs in 2 batches; read-back gave core 378 (113/173/92), lfl 21 (21 second cycle),
0 transcripts. **Correction:** the `atc-finetunning` service account CAN write to `firestore-atc` (the earlier "read-only,
Datastore Viewer" note was wrong, or applied to another database). Its scripts are read-only by convention, not by IAM.
Still unproven: whether the *app's* Firestore rules allow the operator's transcript paste (the script's admin SDK bypasses rules).

### Video link input (operator request, 2026-11-30)
The transcript dialog gained an optional **Dropbox video link** field with a live format check. It saves to
`video_url` (direct download), `video_url_shared` (as pasted) and `video_filename` on the same doc.
- **Why this rule:** it reuses `/evolution-prep-participants-v2`'s Dropbox rule (`normalizeDropboxUrl`,
  `isDropboxFolderLink`). Share links serve an HTML page, and folder links 404 at a downloader (one already wasted a
  RunPod job on 2026-07-23). Added checks: `/scl/fi/` links need their `rlkey`; the file name must end in a video
  extension; https only; exact host match (`dropbox.com.evil.com` is rejected).
- **Optional** so pasting a transcript isn't blocked. A filled-in link must pass the check or Save stays disabled.
  The fields are always written (null when empty), so clearing the input removes an old link.
- **Replace → Edit**, pre-filled with the saved text and link, so a link can be added later without re-pasting the transcript.
- Table: a "video" link / "no video" mark per row, plus a Video link filter.
- It checks the format only. It does not prove the file exists or is still shared (a browser HEAD to Dropbox is blocked by CORS).
- Verified: unit 33/33; emulator walkthrough `/tmp/sem-emu/shots4.js` 12/12.

### No document ids in the UI or console; product chip (operator request, 2026-11-30)
- **Operator rule:** no Firestore document id in the frontend or console logs. Removed the profile id under the name,
  the ATC ids (row tooltip, transcript dialog, forms dialog → shown as "N ATCs"), and the queue id tooltip. Fallbacks no
  longer show ids: participant → "Unnamed participant", specialist → "Unknown specialist", queue → "Unnamed queue",
  form → "Form". Search is by participant name only (ids aren't shown, so searching them would be invisible).
- **Errors:** every console.error / snackbar / inline error goes through `safeErrorMessage()`, which redacts Firestore paths
  and 20+ char id-like tokens and keeps the error code. Raw error objects are no longer logged (they can carry paths).
- **Bug found by the new spec:** `episodeMetadata` stored the queue *id* as `queuename` when the name was missing, so
  the id would have shown as the queue. Fixed in the app and in `import_episodes.js`. Production is unaffected: all 399 docs
  have real queue names.
- The row chip next to the participant now shows the **product** (uP!/LYL/B!G/LFL) instead of Core/LFL. The Set filter
  and the rules strip keep Core/LFL.
- Verified: unit 35/35; emulator `shots5.js` 7/7: DOM text, title/aria/tooltip attributes, all three dialogs, the
  snackbar and every console message scanned for the synthetic ids → none.

### Specialist names from profile_data; "Core" removed (operator request, 2026-11-30)
- **Cause of ids in the Specialist column:** for authors outside `requiredauthorlist.json`, the export uses
  `AUTHOR_NAME[id] || e.name || e.id`. All 12 LFL authors got the **id** as their name (the core file's 8 authors have
  real names). The screen title-cased those ids.
- **Fix:** `isMissingName` (empty, or name === id) → `unresolvedAuthorIds()` → the screen queries `profile_data` with
  `documentId() in [...]` (30 per query) for **only those ids**. In prod that's 12 ids, 1 query. Names are held in memory only,
  never written back. Stored real names win. If the lookup fails, the screen shows "Unknown specialist", never the id.
  Read-only prod check first: 12/12 ids exist in `profile_data` with a `name`.
- **"Core" removed from the UI:** the Set filter became a **Product** filter (uP!/LYL/B!G/LFL from the rows), and tiles follow it.
  The rules strip, subtitle, import dialog and snackbar name the products (`uP! / LYL`). `set` stays an internal key only.
- Verified: unit 39/39; emulator `shots6.js` 9/9 (the LFL author stored with an id as name shows as the profile_data name;
  no "Core" or id on the page, in the specialist options or in the console).

### Remove a wrongly saved transcript (operator request, 2026-11-30)
The operator could not empty a wrong transcript: Edit + Save enforces the 200-char minimum. Added a **Remove** button
(view and edit mode, only when something is saved, with a confirm). It deletes every field a save writes
(`TRANSCRIPT_FIELDS`: text, chars, transcriptsource, savedby/at, video_url/_shared/_filename) with `deleteField()`.
Episode metadata is kept, and `removedby/removedat` + `updatedby/updatedat` record who did it. The row returns to
"missing"; a new paste counts as a first save again. Unit 41/41; emulator `shots7.js` 10/10 (doc fields checked with the admin SDK).

### e2e coverage in the hub (operator-approved 2026-11-30)
Hub `starlabs-e2e-tests` branch `test/scope-enhancement-atc-map`, commit `e76c2c0` (plan there:
`specs/plans/2026-11-30-scope-enhancement-atc-map.md`). The `atc` suite claims `src/app/ATC-Ops/scope-enhancement-map/**`
only. Seed: route grant, `profile_data` for the LFL id-as-name author, 4 `formsByClient` answers; `atc_se_transcript` is cleared on
teardown. Spec `atc/scope-enhancement-map.spec.ts` SEM-01..11; the episodes are built in the spec (export files → real
Import dialog, or the Admin SDK for set-up).
- Local run: emulator (firestore/auth/storage, no functions; the screen calls none) + an app worktree overlaid with
  `ci/setup-emulator-config.sh` (the overlay edits angular.json/package.json, so it never touches the main checkout) on
  :4201 (the operator's own `ng serve` held :4200). 11/11 three times; `emulator-wiring` + `pick-for-mentoring` still green.
- Gate: first ⛔ SUITES_MISSING → after the spec ⛔ 3 hooks missing (tile ids passed through a helper — the scanner
  counts only literal `getByTestId('…')`) → fixed → **✅ TEST SUITES MATCHED**.
- SEM-01 initially failed on the test's own timing (the cancelled dialog was still animating out → two file inputs).
- Note: CLAUDE.md's ATC line ("every other src/app/ATC/** screen … stays excluded") is out of date — the hub has
  re-allowed many ATC screens since 2026-10-17, and now this one. Worth updating the line.

### 2026-12-01 — video link alone can be saved; release unit-lane fix
- **Operator:** the video link is optional, but a link could not be saved without a transcript (Save needed ≥ 200 chars).
  `checkEntry(text, video)`: a transcript, a link, or both — at least one, and each must be valid if filled in. A link-only
  save deletes the transcript fields (`deleteField`); reopening shows the link + "No transcript saved" (`sem-tx-text-none`);
  the row offers View / edit. Clearing a saved transcript in Edit asks for confirmation. App `043a668d`, unit 49/49.
  Hub branch `test/sem-video-only` `2ac8b6b` adds SEM-12 (12/12 twice locally, gate MATCHED). The first hub PR
  (`e76c2c0`) is already on hub `main`.
- **Release failed in the unit lane** (10 failures in `delivery-dashboard-days-waiting.unit.spec.ts`, present on development
  and production too): the spec builds the component with `Object.create()`, and 2d7349a5 added a read of
  `this.recordsByProfile`. Fixture fix `e979180c`; full unit lane 2661/2661.
