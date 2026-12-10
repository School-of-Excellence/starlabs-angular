# Journal — EiFlix Daily Question configuration screen (2026-12-08)

- **Plan (the WHAT):** `specs/plans/2026-12-08-eiflix-daily-question-config.md`.
- **Approved design:** mockup B, copied here as `2026-12-08-eiflix-daily-question-config/mockup-b.html`.
  The operator chose B on 2026-12-08. The mockup-stage review recommended A; the operator picked B. B's open points
  were settled by the build decisions below.
- **Screen:** `/eiflixdailyquestion` (lazy, standalone, `canActivate: [authGuard]`), in
  `src/app/New-Workshop/eiflix-daily-question/`:
  - `eiflix-daily-question.model.ts`: every rule, pure;
  - `eiflix-daily-question.data.ts`: the Firestore reads and writes, no hooks;
  - `eiflix-daily-question.component.{ts,html,css}`: hook prefix `edq`;
  - `eiflix-daily-question.model.unit.spec.ts`.
- **State:** UNCOMMITTED on `nanda-development`. Unit tests 73/73 (after the review fixes below). `ng build --configuration development` is green,
  with no warning from these files. Not opened in a browser yet (see Pending).

## Session log
1. A first builder wrote the folder and the plan, then stopped before running anything. The code was parked in
   `script/backups/starlabs-daily-question-config-parked-2026-12-08/`, then restored unchanged.
2. This session read every file against mockup B, the plan and the decisions:
   - all 61 distinct mockup hook ids are present as literals; the one extra hook is `edq-day-question`;
   - every CSS class the template uses is defined;
   - every label is from the mockup.
3. Small fixes and additions:
   - `answerCountFrom()` (pure): the raw aggregate count becomes `{ok, count}`. Anything that is not a whole number
     ≥ 0 is a failed count, which counts as "has answers". `countAnswers` in the data layer uses it.
   - Options are read the way Dart's `'$e'` reads them, so a `null` option shows as the text "null", as in the apps.
   - A map with a null prototype is still read as a map, and a class instance (such as a Timestamp) is not.
   - Five new unit cases: the count helper with its negative cases, option parity, map vs class instance, a six-week
     month (August 2026), and restore-any-day ids deduped.
4. Ran the unit tests, then the build, one at a time. Both passed on the first run.

## Decisions and WHY

### Two save paths that never mix
- The header **Save** writes only `classify/eiflixstreak`: the "Show in app" switch plus the Settings tab.
- Each question is saved alone from its dialog with **Save question**.
- **Why:** a question is a document of its own and goes live on its date, while the settings are one shared document.
  If one Save wrote both, an unfinished question could go live together with a settings change, or a failed question
  write could leave the settings half-saved. With two paths, each write either succeeds or fails on its own.

### The master switch is loaded, never changed on load
- The live value is `false`, and the screen shows that value.
- Defaults are only used when the document does not exist (`StreakSettings.off`, which is also off).
- **Why:** switching it on turns on the phone widget and the in-app card in every released build that reads it.

### Settings load: a missing doc is the first run; a load error blocks Save
- **Missing document:** the screen shows the app defaults. This is the normal state before the first save, so no error
  is shown.
- **Read error:** the screen shows "Could not load the daily question" and Try again, and Save stays disabled.
- **Why:** after a failed read the form would hold defaults (`restore.enabled = false`, empty wording). Saving them
  would overwrite the live values without anyone noticing.

### Settings write: `setDoc(..., { mergeFields })`, only the paths this admin changed (revised in the review fixes)
- The possible paths: `enabled`, `utcoffsetminutes`, `restore.enabled`, `restore.maxmisseddays`, `restore.permonth`,
  `restoreanydayusers`, `texts.<key>` for each of the 17 wording keys, and `updatedat` (`SETTINGS_MERGE_FIELDS`).
  A Save masks only the ones that differ from the form as loaded (or as last saved), plus `updatedat`
  (`changedMergeFields` / `settingsWrite`).
- **Why only the changed paths:** the first version wrote every managed path from the form loaded when the page
  opened. A tab left open since the morning would then write the master `enabled: false` back over a release-time
  switch-on, and revert other admins' numbers and wording. A value nobody touched here is now never written.
- **Why wording goes key by key, with `deleteField()` for a cleared key:** `merge: true` deep-merges maps, so a
  cleared wording would stay on the document. A masked `texts.<key>` with `deleteField()` removes exactly that key
  (the SDK accepts the sentinel under `mergeFields`; checked in `@firebase/firestore`), so the app falls back to its
  default, and every other key, known or not, is left as it is.
- **Why the paths are listed one by one:** every field the screen does not manage survives: unknown top-level fields,
  unknown `restore.*` sub-fields and unknown `texts` keys. The `restore` and `texts` maps are never written whole.
- Unit tests apply the `mergeFields` rule the way the SDK does (a masked path missing from the data throws) to
  existing documents: an untouched Save, a stale tab, a cleared key, and mask/payload covering each other exactly.

### Defaults and wording keys copied from the apps
- **Settings:** the 12 app keys and all defaults (`330 / 2 / 5`, enabled only when `true`) come from the web
  `StreakSettings.fromMap` / `defaultTexts`. The 5 widget keys come from the mobile `kDailyQuestionWidgetTexts`.
- **Questions:** parsed like `DailyQuestion.fromMap`. A question needs a `YYYY-MM-DD` date and a question text. A
  choice question needs at least one non-empty option. `maxlength` is clamped to 1..5000, and `enabled` / `required`
  are only off when they are exactly `false`.
- **Why:** the screen should show the same thing the apps show. A document the apps would skip is not listed here
  either. Each wording placeholder is the app default, so an empty field visibly means "app default".

### Day keys come from the settings' zone, never the browser's
- Today = `Date.now()` + `utcoffsetminutes`, then formatted with the UTC getters. This is the apps' `streakDayKey`.
- The screen uses the SAVED offset. An unsaved edit in the select changes nothing until Save.
- **Why:**
  - Midnight in India is 18:30 UTC of the previous day. `toISOString()` on a local date, or the browser's zone,
    would put "today" and the past-date rules one day off for 5½ hours every night, and would store questions one
    day early.
  - Tested at 23:59 / 00:00 IST, at UTC midnight, with a negative zone, and at the new year.

### Calendar (B, extended)
- **A day lists ALL its questions,** enabled first. Switched-off questions are dimmed and carry the Off tag.
  - **Why:** B as drawn showed one question per day, so a switched-off copy on a date that also has an enabled
    question could not be reached. That is exactly the data shape the one-per-date rule allows. Each question is its
    own button (`edq-day-question`) inside the day cell (`edq-day`).
- **Gap** = an empty day from today on, before the last day with an ENABLED question. It is drawn as the amber
  "No question" cell.
  - **Why:** those are the days the app will show nothing in the middle of a running schedule.
  - Days after the last question are plain dashed `+` cells, so an empty month (the real first run) does not look
    like an alarm.
- **Past empty days** are plain, with no `+`, because nothing may be added in the past (see below).
  Past days that have questions can still be opened, so their wording can be fixed.

### Save question is disabled, with no explainer text, when:
- the question is empty;
- a choice type has no non-empty option, because the apps drop such a question and the day would go silently empty;
- max length is outside 1..5000 or not a whole number. An empty field means 500, the placeholder;
- there is a **date clash**: another ENABLED question on that date while this one is on. The mockup's line
  "`<d MMM yyyy>` already has a question." is shown with "Open it".
  - **Why:** the apps take the first enabled doc of `limit(5)`, so two enabled questions on one date means one of
    them is never shown, and which one is arbitrary.
  - Switched-off duplicates are allowed, which is how a spare question is parked.
- a **new question on a past date**, **switching on a past question**, or **moving a date into the past**.
  - **Why:** the apps count as missed days the enabled questions dated after a user's last answer and before today
    (`daily_streak_logic.dart`). A question added to the past is a missed day nobody could have answered. It breaks
    streaks, or uses up a monthly restore, for everyone. This is the same retro-insert trap as the workshop
    back-fill.
  - Wording edits on a past question stay allowed.
- the **date of an answered question changed**. The date input is disabled once the question has answers, and also
  while the count is still running or has failed.
  - **Why:** answers live under the question id. Moving the date re-dates every streak day that was earned on it.
- The clash is re-checked with a **fresh query right before the write**. When the date was moved, the answers are
  re-counted too.
  - **Why:** the calendar can be stale, and another admin may be editing at the same time. Firestore clients cannot
    run a query inside a transaction, so a re-query just before the write is the closest check available.

### Delete fails closed
- Delete runs an aggregate `count()` on `ciquestions/{id}/responses`. If the count fails, the question is treated as
  having answers.
  - **Has answers:** the screen shows "Answered questions can't be deleted." with "Switch off instead".
  - **No answers:** the native confirm `Delete "<question>"?`, then `deleteDoc`.
- **Why:**
  - `deleteDoc` does not delete subcollections, so the answers would be orphaned and the users' streak history would
    point at a question that no longer exists.
  - Without a staff read rule on responses the count fails. Fail-open would then let every question be deleted.

### Question writes carry only the managed fields
- Written: `date, question, type, description, enabled, required`, plus `options` (choice types only) or `maxlength`
  (text only), plus `updatedat` (and `createdat` on create).
- An edit uses `updateDoc`, so any other field on the document (`docid`, legacy fields) survives.
- **Why:** this is the contract the apps read. Anything else written here would be data no reader owns.

### `ciquestions/_streaks` is never touched
- That document's `responses` subcollection holds every user's streak.
- **Lists:** every list is a range or equality query on `date`, which the `_streaks` doc does not have. The parser
  drops the `_streaks` id anyway.
- **Writes:** every write, delete and count goes through `assertWritableId`, which refuses `_streaks`, an empty id,
  and anything containing `/`.

### Restore any day: name + email, not ids
- A chip shows the name and the email. The id is shown only when the profile is not in the directory.
- The search reuses `WorkshopAccessService.getParticipantDirectory()`, the existing StarLabs picker source. It reads
  `participant metadata/{profileId}`, name and email only, cached. Its ids are the profile ids the apps compare
  against.
- The directory is read only when the Settings tab opens.
- **Why:** the operator should never have to read profile ids. The directory is a whole-collection read, so it is
  not done for the Questions tab.

### Copy
- Only labels drawn in mockup B. Disabled states carry no text.
- The four snackbars are B's. A failed delete reuses "Could not save the question.", because no other drawn label
  fits.

## PROPOSED Firestore rules — the operator adds these by hand (not deployed, nothing here deploys)

Today the only known rule on `ciquestions` is the apps' signed-in read
(`match /ciquestions/{doc} { allow read: if request.auth.uid != null; }`). Until the following exist, every
StarLabs write is denied, and every answer count fails. A failed count locks the date and blocks delete, which is
safe.

```
// EiFlix Daily Question — StarLabs config screen /eiflixdailyquestion (PROPOSED 2026-12-08).
// isStaff(): replace the body with the staff check the production rules already use. StarLabs has no custom
// claims, and rules cannot map uid → profile_data → role, so it must be something rules can see
// (an email domain, or a uid allow-list doc).
function isStaff() {
  return request.auth != null
    && request.auth.token.email != null
    && request.auth.token.email.lower().matches('^[^@]+@soexcellence[.]com$');   // EXAMPLE ONLY
}

// Questions: staff create / update / delete. Never the reserved _streaks doc. Not recursive.
match /ciquestions/{qid} {
  allow read: if request.auth != null;                          // existing app rule, unchanged
  allow create, update, delete: if isStaff() && qid != '_streaks';
}

// Answers: staff may READ / COUNT (the aggregate count() needs list). NO write here: answers and streaks stay
// written by the apps under their existing rules only.
match /ciquestions/{qid}/responses/{profileId} {
  allow read: if isStaff() && qid != '_streaks';
}

// Settings: staff write on this one doc only (reads stay as they are: guests read it).
match /classify/eiflixstreak {
  allow write: if isStaff();
}
```

- Rules OR together. If a `match /ciquestions/{qid}/responses/{profileId}` block already exists for the apps, add the
  staff `allow read` line inside it and leave the existing lines as they are.
- No `{document=**}` match anywhere. A recursive match on `ciquestions` would also open
  `_streaks/responses/*`.
- The hub emulator's rules allow everything, so e2e cannot catch a missing production rule. Try one save, one
  question save and one Delete on production once the rules are in, before turning anything on.

## The `dashboard` doc the operator creates (authGuard + sidenav)
- **Why it is needed:** `authGuard` reads the `dashboard` collection for the first URL segment
  (`/eiflixdailyquestion`). With no entry, everyone, admins included, gets the "Contact Admin" dialog. The same doc
  gives the sidenav entry.
- **How to create it:** use `/routeconfiguration` → create route, the way every other screen got its entry. Or add it
  as a child of the existing EiFlix group.
- **Shape**, as `createroutedialog` and the hub's `seedDashboardRoutes` write it:
  ```
  { label: 'Daily Question', route: '/eiflixdailyquestion', icon: 'quiz', showInSidenav: true,
    order: <n>, children: [], roles: [<staff roles>], profileid: [<optional profile ids>] }
  ```
  - `route` takes the leading slash, because the guard compares against `'/' + first segment`.
  - As a child of a group, the same fields go into the parent's `children[]`.

## Release caution
- **Keep "Show in app" OFF** until both of these are true:
  - the web and mobile builds that read the daily question are released. The feature is held out of the current
    release and is uncommitted in the apps;
  - the Home `homeconfig` `dailyquestion` entry exists. Home placement lives only in `/eiflixhomeconfig`, with no
    live entry.
- Switching it on activates the phone widget and the in-app card in any released build that reads it.
- The screen saves questions and wording with the switch off. That is the intended way to prepare the schedule ahead.
- **Changing the time zone** moves when every user's day starts. The screen gives no warning, because no copy may be
  added. Change it only before launch.

## Verification
- **Unit:** 73/73. Run with:
  ```
  CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" npx ng test --watch=false \
    --browsers=ChromeHeadless --ts-config=tsconfig.unit.json \
    --include='src/app/New-Workshop/eiflix-daily-question/**/*.unit.spec.ts'
  ```
  The cases cover:
  - India midnight vs UTC midnight, a negative zone, and the year boundary;
  - Monday-first grids, including four-week and six-week months;
  - parsing like `fromMap`: invalid docs skipped, `_streaks` never listed;
  - all questions of a day listed, enabled first;
  - gap / empty / past cells;
  - every Save question rule, with negative cases: two enabled on one date blocked; a disabled duplicate allowed
    either way round; a new question in the past blocked even when switched off; switching on in the past blocked;
    moving into the past blocked; the date lock when answered; the past rule judged in the settings' zone;
  - payloads: no options on text, no maxlength on choice;
  - fail-closed counts and delete;
  - `assertWritableId`;
  - the 17 wording keys and the defaults;
  - the settings Save writes only the changed paths, a cleared wording is deleted, unknown fields kept (merge
    simulated like the SDK); the answers state, the save plan and the Save gating (see Review fixes);
  - restore validation, zone options, people search and chips.
- **Build:** `npx ng build --configuration development`, green.

## Pending
1. **Hub e2e before any push: DONE 2026-12-09** (see "Hub e2e + visual check" below; the hub changes still need committing). Was: add `starlabs-e2e-tests/workshops/eiflix-daily-question.spec.ts`, owned by the
   `workshops` suite.
   - Add `/eiflixdailyquestion` to `seed-workshops.js` `ROUTES`.
   - Seed negative controls: a disabled duplicate on an enabled date, a dateless doc, a `_streaks` doc that must not
     be listed, and an answered question whose Delete must be blocked.
   - `page.once('dialog')` before the native confirm.
   - Firestore oracles. Register the `edq-day-question` hook, and the month-level `edq-month-loading`,
     `edq-month-load-error`, `edq-month-retry` (review fix 16; the page-level `edq-loading` / `edq-load-error` /
     `edq-retry` now mean the settings load only).
   - `app.routes.ts` is cross-cutting, so every ciReady suite applies.
   - The `hook-diff.py` skill script is not on this machine, so hook alignment was checked by hand.
2. **A visual check: DONE 2026-12-09** on the hub emulator build, served on :4300. The development configuration points at
   production (`fir-sample-aae4a`), so it was not served.
3. **Operator, by hand:** the rules above, the `dashboard` doc, and then the release order above.
4. **Known limits, not built (no copy allowed / not asked):**
   - Options can't be reordered.
   - No warning when the time zone changes.
   - The apps read only `limit(5)` docs per date: with five or more switched-off copies on one date, the enabled one
     could be missed. Nothing stops creating that many.
   - Two admins saving at the same instant can still create two enabled questions on one date (the check-then-write
     gap above).

## Review fixes (2026-12-08, same day)
A review pass (data/tests + conventions/fidelity) found 16 confirmed issues and one unverified one. All 17 were
re-checked against the code and fixed; none was skipped. No copy was added: every label is still from mockup B.
Unit 54 → 73, all green; dev build green, no warning from these files.

**Data safety**
1. **Reads come from the server.** `getDocs` resolves from the local cache when the SDK believes it is offline, and
   the memory cache is then empty: the "fresh" clash check before a save found nothing, Save question went through,
   and the write was queued with no re-check (two enabled questions on one date). All reads now use
   `getDocsFromServer` / `getDocFromServer`: offline, they reject, the save shows "Could not save the question." and
   writes nothing, and a month shows its load error instead of a false empty calendar.
2. **The settings Save writes only what this admin changed** (see the revised decision above). The stale-tab case:
   loaded with the master off, switched on elsewhere at release, a wording fix in the old tab used to write
   `enabled: false` back. Now the untouched master is not in the mask.
3. **The component's fail-closed rules moved into the model and are tested:** `answersStateFrom`, `isAnsweredState`
   (counting / unknown / some all lock the date), `planQuestionSave` ('locked' when a moved date's recount shows
   answers, failed, or did not run; 'blocked' when the FRESH read clashes; else 'write'), `settingsSaveAllowed` (never
   after a failed or unfinished load). Before, mutating any of these left every test green.
4. **Delete counts again after the native confirm.** The confirm can stay open for minutes; an answer arriving then
   would have been orphaned under a deleted question. A non-zero or failed recount shows the "can't be deleted" state.
5. **Nothing in the dialog can be changed or closed while a save or delete runs** (Cancel, ✕, Escape, Open it, every
   input and switch). Before, Cancel during a save closed the dialog but the write still landed. The save also
   checks that its dialog is still the open one right before writing.
6. **A stored date that is not exact (a stray space) reads as Off.** The apps find a day's question by equality on
   the raw string, so such a doc is never shown on its day; the calendar now shows it dimmed with Off, the day counts
   as a gap, and its first save writes the trimmed date. Note: the apps' missed-day RANGE query does still count such
   a doc until it is saved here once.
7. **A day lists its questions in document-id order** (enabled first), the order of the apps' equality query, so the
   first one listed is the one the apps show. It was question-text order.
8. `readQuestionsFrom` has an upper bound (`'9999-12-31'`), so non-date strings such as 'TBD' are not downloaded.
9. The test merge now throws like the SDK when a masked path is missing from the data, and a test checks the mask
   and the payload cover each other exactly (a path typo would otherwise pass every test and break every Save).
10. Tests pin the untouched round trip (live values, master included, written back unchanged) and use full-object
    equality.
11. Tests added: switching ON an off question that clashes; switching OFF a past, answered question is allowed; a max
    length typed as text is written as a number.
15. **Restore numbers only block Save while Restore is on.** A bad stored number under a switched-off Restore used to
    disable every Save, the "Show in app" switch included, with the only hint on disabled inputs. While Restore is
    off, a bad number is never written, so the stored value stays.

**Layout and accessibility**
12. **The dialog no longer opens under the StarLabs toolbar.** The page lives in `mat-drawer-content` (its own
    stacking context), so the toolbar is drawn above the scrim whatever its z-index; on windows 865px or taller the
    dialog's top 16px was hidden. The scrim's top padding is now `clamp(40px, 7.4vh, 64px) + 24px`, the toolbar height
    expression from `app.component.css` (same precedent as the workshop-dashboard panel). Keep the two in sync.
13. **Focus is trapped in the dialog** (`cdkTrapFocus cdkTrapFocusAutoCapture`, `A11yModule`, as in
    newusersprofile): Tab no longer reaches the calendar behind it (where Enter on a day used to replace the open
    draft), Escape always works, and focus returns to the day that opened it.
14. + 17. **Phones.** Measured with the component's real CSS and DM Sans in a 375px and a 360px frame (static
    headless render; the app itself was not served, because the development configuration points at production):
    - the month row (prev, month, next, Today) overflowed the sheet by ~3px: it now takes the whole row and the
      month name may shrink (16px, ellipsis as a last resort; "September 2026" fits at 360px);
    - the Today pill stuck ~20px into the next day: on phones it sits on its own line under the day number, full cell
      width, 10px; the Off tag drops its dot there for the same reason;
    - the weekday heads (MON, WED, THU, SUN) overflowed their columns: 2px side padding, centred;
    - the edit dialog footer pushed Save question out of the dialog: the footer wraps, Save question stays right;
    - a restore-any-day chip with a long email ran past the sheet: the email ends in … and the name stays whole.
    The suggested fix for the day cell (only `flex-wrap`) was not enough on its own (the 50px pill is wider than a
    37px cell), so the pill also shrinks to the cell width on phones.
16. **The month-level loading / error / retry have their own hooks** (`edq-month-*`), so a hub spec can tell the
    settings-load failure (Save disabled) from a month-read failure (Save works). Register them with the hub spec.


## Hub e2e + visual check (2026-12-09)
- **Spec:** `starlabs-e2e-tests/workshops/eiflix-daily-question.spec.ts` (workshops suite, ids EDQ-01..10, hook prefix `edq`).
  The world lives in `workshops/support/wshop.ts` ("EiFlix Daily Question": `seedDailyQuestionWorld` /
  `clearDailyQuestionWorld`, India days relative to today), and `/eiflixdailyquestion` is granted in
  `seed-workshops.js` ROUTES. The spec references all 65 `edq-*` hooks, `edq-day-question` and the `edq-month-*` hooks
  included. Hub changes are uncommitted.
- **Cases (the oracles read the emulator Firestore):**
  - EDQ-01: settings load. The Save mask is checked against a stale tab: another admin switches the master on after
    the load and it is not written back. A cleared wording key is deleted. Unknown fields (top level, `restore.*`,
    `texts.*`) survive. All 17 placeholders equal the app defaults.
  - EDQ-02: first run (no doc = defaults, no error). Show in app, the time zone and Restore each write only their own
    path.
  - EDQ-03: the calendar. Negative controls: a dateless doc, and a `_streaks` doc that carries a gap day's date, are
    never listed.
  - EDQ-04: add → the exact doc.
  - EDQ-05: the clash, including a clash written while the dialog is open (caught by the re-check before the write);
    Open it; a switched-off duplicate saves.
  - EDQ-06: edit, move, switch off → exactly those fields.
  - EDQ-07: delete blocked + date locked + Switch off instead / the native confirm, dismissed and then accepted.
  - EDQ-08: the past rules and max length 1..5000.
  - EDQ-09: chips NAME · EMAIL, search, add, remove.
  - EDQ-10: settings load error (Save disabled) vs month load error (Save works), and Try again for both.
  - Every case also checks that `ciquestions/_streaks` and its response kept their updateTime.
- **Result:** 10/10 green on the hub emulator, against this app served with `--configuration emulator` on :4300.
  - Run 1 and run 2 each lost one case to a test timeout. The Mac stalled for 40–60 min in the middle of a test,
    with the clock jumping between steps. One more failure in run 1 was a spec mismatch: the chip's gap before "·" is
    CSS margin, so textContent has no space. Fixed in the spec.
  - No app change was needed.
- **Visual check:** 1280×900 screenshots of the Questions tab, the edit dialog and the Settings tab, taken from the
  same runs. They match mockup B.
- **Note for future runs:** the emulator config and the dev server both build slowly on this machine under memory
  pressure (the first `ng serve` took about 2 h).
  - The hub's spawned emulator was orphaned again, and `functions/package.json` `main` was left as
    `index.emulator.js`.
  - Both were cleaned up by hand: the processes were killed, `main` was set back to `index.js`, and the CF `git diff`
    is empty.

## Update 2026-12-09 (StarLabs session)
- Hub e2e committed and pushed: `starlabs-e2e-tests` `cd5af59` (EDQ-01..10 + `support/wshop.ts` helpers +
  `/eiflixdailyquestion` in `seed-workshops.js`).
- The app screen is on `nanda-development` (`a3042d03`, pushed), not yet in `development`.
- **Still the operator's, by hand:** the proposed Firestore rules and the `dashboard` route-config doc. Keep "Show in
  app" OFF until the apps are released and the homeconfig entry exists.
