# Journal — Daily Question: answers, Streaks tab, closed days (2026-12-10)

- **Screen:** `/eiflixdailyquestion` (journal `2026-12-08-eiflix-daily-question-config` for the base screen).
- **Approved designs:**
  - The answers: `2026-12-10-eiflix-daily-question-responses/mockup.html`. Option B was chosen and built first; the
    same day the operator switched to **Option A, a Responses tab** (see "Option A replaces the dialog view").
  - The Streaks mockup: `2026-12-10-eiflix-daily-question-streaks/mockup.html`. The operator said "go with the mockup".
- **Files** in `src/app/New-Workshop/eiflix-daily-question/`:
  - `.responses.ts` (new, pure) + `.responses.unit.spec.ts`;
  - `.streaks.ts` (new, pure) + `.streaks.unit.spec.ts`;
  - `.model.ts` (`isDayClosed`, `parseQuestionData`), `.data.ts` (`readResponses`, `readStreaks`, `readPeople`,
    `readQuestionDocsBetween`), `.component.{ts,html,css}`.
- **Hub:** EDQ-08 rewritten; EDQ-11..13 are new. The world is `seedDailyQuestionInsights` in `workshops/support/wshop.ts`.
- **State:** UNCOMMITTED on `nanda-development` (the hub too). After the switch to Option A: unit tests 140/140,
  `ng build --configuration development` green, hub EDQ-01..13 13/13 on the emulator, readiness MATCHED (2,085
  selectors).

## What the operator asked
1. "in the same screen i want to view the response also": Option B, built as the mockup showed. It has:
   - an answer count on each question in the calendar;
   - Question | Responses tabs in the question dialog.
2. "monitor the streaks also from _streaks document … who are all started and who are all going to miss … only show
   from who are all in _streaks only … and also … new users". This became the Streaks tab.
3. "new profileid from new_user_data its a new user … when movedtoexist true that user is not consider as new user …
   check other screens".
4. "when a day completed dont allow to Edit question / delete … and also in the responses also i want to show the new
   user tag also".
5. "for the daily questions i want to change the response screen to Option A — a Responses tab".
6. "the table in the responses and also in the streaks i want with pagination and also sorting". Mockup
   `2026-12-10-eiflix-daily-question-tables/mockup.html`; the operator said "go with option A" (the mat-paginator style
   pager; option B was page numbers).

## Decisions and WHY

### Option A replaces the dialog view (operator, 2026-12-10)
- A **Responses** tab after Questions (Questions | Responses | Streaks | Settings), as mockup A1–A4:
  - left: one month's questions dated today or before, newest first. Switched-off ones are listed too (Off), because
    they can have answers. Each row: the day without the year, Today, Off, the count, the type, the wording.
  - right: the picked question's day, wording, type (+ Off), then the same answers view as before (stats, bars, search,
    table, 50 at a time, long text folds).
  - Month arrows; no month after today's (nothing there can have answers). A month change picks the newest question.
- The question dialog is the question only again: its Question | Responses tabs, the 820px width and the "Save is off
  on Responses" / "focus stays in the dialog" fixes are gone with it.
- **My defaults (not asked):**
  - The **calendar keeps its answer counts** (built with B). They cost no extra reads and the operator did not ask to
    remove them. Easy to drop.
  - The list shows **0** for a question nobody answered. The calendar still shows nothing at 0.
  - Today's question (the newest) is picked first. Leaving the tab and coming back keeps the picked question and reads
    the list and its answers again; what is on screen stays until the new read arrives.
  - A month with no question says **"No question"** (the calendar's own words for a day without one).
  - Narrower than 960px (its own size container, as Streaks) the list sits above the answers and scrolls on its own
    (300px), as mockup A4.
- **Hub:** EDQ-11 and EDQ-13 rewritten for the tab (the list, its counts, month arrows, the empty month, the picked
  question kept, the list and answer read failures). The dialog hooks `edq-editor-tab-*` are gone.
- **Phone tabs:** four tabs at 14px with 28px gaps need 348px, wider than a 375px phone's page (the page scrolled
  sideways at 360px). At ≤640px the tabs are now 13px with 12px gaps: they fit down to 320px.
- **Review wf_f3873bf3-4b8** (3 lenses, each finding re-checked by a refuter): 3 confirmed, all fixed:
  - a header Save that changes the time zone while on Responses left the tab on the old zone (list cut-off, Today tag,
    answer times): that save now reads the tab again (`openResponses`), keeping what is on screen meanwhile;
  - the keyboard focus ring on a list row was clipped by the scrolling list (invisible with one row): drawn inside;
  - a leftover Option B section comment.

### Answers are read only when asked for
- The calendar count is an aggregate count per question, dated today or earlier. A failed count shows `—`, never 0.
- The answer docs are read only for the question picked in the Responses tab.
- **Why:** a month of questions can hold thousands of answers. A count costs one read per 1,000 docs, so the calendar
  stays cheap and the full read happens only for the one question being looked at.

### Save question is off on Responses (mockup B2) — gone with Option B
- Save question and Delete belong to the Question view only.
- **Why:** a blocked save shows its reason next to the field. On Responses that field is not on screen, so the click
  would either do nothing or quietly undo an edit. (Review wf_d4871e4e-328.)

### Focus stays in the dialog — gone with Option B
- The "Show more" buttons and "Try again" remove themselves when clicked. The focus is then put back on the dialog.
- **Why:** the focus fell to `<body>`, so Escape stopped closing the dialog (review wf_d4871e4e-328).

### Answer wordings that are no longer options get their own bar
- Type and Options stay editable after answers come in. The operator did not answer that question, so this is my
  default.
- **Why:** editing does not change the answers already stored. Showing an old wording as its own bar is honest, and
  hiding it would make the percentages add up wrong.

### "New" is the rule every other StarLabs screen uses
- A person is new when their profile id has a `new_user_data` doc whose `movedtoexist` is not `true`.
  - This is `isStillNewUser` in `content-analytics.engine.ts`, and the ops / workshop / engagement dashboards use the
    same rule.
  - The operator said "check other screens".
- The mockup's card said "New (last 7 days)". The card is now **New users**, because the definition is no longer about
  time.
- The New tag shows in both the Streaks table and the Responses table.
- Names are looked up in profile_data, then participant metadata, then new_user_data. Each query asks for 30 ids with
  `documentId() in`, 8 queries at a time. A failed lookup is not cached, so it is tried again next time.

### Streaks: only people with a record, and the apps' own rule
- The tab lists only `ciquestions/_streaks/responses/*` and never writes to it.
- Each status is `planDailyQuestion` from the apps, using the **saved** settings and today in the saved zone. The
  apps go by what is saved, so a status worked out from unsaved edits would not match what the person sees.
- **The missed days come from the apps' own read, per person** (review wf_2d7e45f2-a9a; there were 2 parity findings):
  - The apps' query is `date > last`, `date < today`, ordered by the stored date and then the doc id.
  - It is limited to `maxmisseddays + 1` docs, or 400 for restore-any-day people.
  - Only after that read do the apps drop switched-off docs and docs `fromMap` rejects. Those still use up the limit.
  - A stored date with a trailing space falls in the range and is trimmed.
  - Without this, someone with an Off and an On question on the same day could show "Streak lost" while their app
    offers a restore. Unit cases (A), (B), the rejected doc, and the trailing space cover this.
  - `readQuestionDocsBetween` returns the raw docs, so the rejected ones can still use up a limit slot.
- **Saving settings re-works the list.** The Save button sits in the page header, so it works on the Streaks tab
  too. Before this fix, the list kept the old rules (review).

### A question whose day is over is view only (operator, 2026-12-10)
- `isDayClosed`: a saved question dated before today in the saved zone. On such a question:
  - every field, the type and both switches are disabled;
  - there is no Delete;
  - Save question is off;
  - `checkDraft.dayClosed` blocks any save.
- This **replaces** a 2026-12-08 rule, under which a past question kept its wording editable and could be switched
  off. That rule was the operator's choice for its day; the new request overrides it. EDQ-08 changed with it.
- The dialog is still titled "Edit question". I added no new words.
- **Midnight while the dialog is open** (review): Save, Delete (checked before and after the native confirm) and
  "Switch off instead" all check the day again. If it has closed, nothing is written. The dialog goes back to the
  saved question, view only, with the existing "Could not save the question." message.
- **Why lock instead of warn:**
  - Answers and streaks were made against what the question said on its day.
  - Changing or deleting it afterwards changes history.
  - Deleting a past day's question also removes that day as a missed day for everyone, so streak statuses change
    after the fact.

### Streaks layout follows the width it actually gets (review)
- With 7 fixed columns, the table squeezed Name to 0px between about 641 and 980px and cut off Restores. Six cards cut
  their labels mid-letter.
- The block is now a size container (`container: edqsk`). Below 980px wide, the cards go three by three and each
  person stacks with labelled numbers. Below 600px, the cards go two by two.
- Each card label sits in its own span, so a squeezed label ends in "…".
- **Why a container query:** StarLabs has a side menu, so the viewport width says little about the space the table
  gets.
- The container is on the Streaks block only. The page itself is not a container, because layout containment would
  trap the dialog's fixed-position scrim.
- Measured at 1328, 1040, 990, 960, 901, 860, 768, 700 and 375px: nothing is clipped, and at 1040px Name is 198px wide.

### Tables: sorting + pages (operator, 2026-12-10, mockup tables Option A)
- Pure rules in the new `.table.ts` (+ `.table.unit.spec.ts`); each table's columns live with it (`RESP_COLUMNS` /
  `sortResponseViews` in `.responses.ts`, `STREAK_COLUMNS` / `sortStreakViews` in `.streaks.ts`). `RESPONSES_PAGE`,
  `pageLabel` and both "Show more" buttons are gone (a long text answer keeps its own Show more).
- A head is a button; again flips. First click: Name / Answer / From / Status A→Z (Status = the status order), numbers
  and days largest / latest first. No value (a row showing the profile id, no time, no real day, From "—") is last in
  BOTH directions. Ties keep the old order (`compareRows` / `compareStreakViews`), so the default sorts (Answered
  earliest first; Status) give exactly the order of before.
- StreakView got `lastDay` / `firstDay` (the stored day when it is a real day, else '') and `used` (restores used) to
  sort by; the shown labels did not change.
- Pager in the other StarLabs tables' words: Items per page 25 / 50 / 100 (50), `1 – 50 of 186`, first / previous /
  next / last (switched off at the ends), shown when there are more than 25 rows. A search, a card, a sort or a size
  goes back to page 1; a re-read keeps the page (clamped). The sort and the size are kept from question to question.
- Where the heads are hidden, a Sort by menu + a direction button (aria-label Ascending / Descending, the mockup's
  words): Responses at ≤640px (the existing phone stack), Streaks below a 1060px block. The arrows needed wider Streaks
  columns (measured), so the Streaks table now stacks below 1060px (was 980px; the cards still change at 980px), which
  keeps Name at about 200px.
- **Hook names:** the pager buttons are `edq-{resp,streak}-page-{first,prev,next,last}`. The first try used
  `edq-streak-first` / `edq-streak-last`, which clashed with the First answer / Last answered cells — caught by EDQ-12
  (strict-mode violation, 51 matches).

## Firestore rules the operator must add (console; nothing here deploys)
- Staff read on `ciquestions/{questionId}/responses/{profileId}`. This was already proposed for the answers.
- **New:** `match /ciquestions/_streaks/responses/{profileId} { allow read: if isStaff(); }`.
- The names come from profile_data, participant metadata and new_user_data, which staff already read on other screens.

## Verification
- Unit tests: 134/134. New: 28 responses, about 33 streaks with the parity cases, closed-day cases.
- Build green. The only CSS warnings come from other screens and were there before.
- Two review workflows. Every confirmed finding was fixed:
  - wf_d4871e4e-328: 2 confirmed;
  - wf_2d7e45f2-a9a: 8 confirmed, 0 rejected.
- e2e (emulator, app on :4300): **13/13 green** (EDQ-01..13, full run, 1.7 min once the emulator was up). The
  readiness check is MATCHED (2,072 selectors). Three runs led there; each failure was in the test, not the screen:
  1. Run 1: 11/13. EDQ-11 expected a "0" chip, but a count of 0 shows no chip, by design (`countLabel`). EDQ-12 expected
     "Streak lost" for a person whose app read holds the switched-off PAST doc, so the app really says "Can restore".
     I kept that person as **OFFSLOT**, which proves the parity rule end to end. A new LOST person (last answer T-9,
     extra question M8) really loses the streak.
  2. Run 2: EDQ-11 showed `participant1+wshop@example.com`. Two of my answer seeds had reused the shared workshop
     roster ids (`wshop_pf_p0` / `wshop_pf_p1`), and my seed overwrote one roster profile, which the cleanup then
     deleted. Those answers now have their own ids, and the base world's two answers on that question are removed
     first. The damage only touched the throwaway emulator, which was stopped afterwards.
  3. The readiness check wanted the six card hooks written out literally, not built from a template string.
- The emulator was left running again with no parent, as on 2026-12-08. I stopped it and set
  `starlabs-cloud-function/functions/package.json` `main` back to `index.js`.
- **Option A (later the same day):** unit 140/140 (6 new: list order, month range, next month, the pick kept, the
  list count, the row day). Width check on the real CSS with mockup A's markup at 1440 (side menu) … 375: no overflow,
  the list stacks below a 960px block, type tags and the Today pill stay as on desktop on phones. e2e on the emulator:
  first run 12/13 — EDQ-09 (the Restore-any-day search clears after a pick, untouched code) failed once; after the
  review fixes the full run was **13/13** and EDQ-09 3/3 on repeat, so a one-off timing flake. Emulator orphaned again;
  stopped, `main` back to `index.js`.

- **Tables: sorting + pages:** unit 164/164 (24 new: the shared rules, both tables' column sorts, the new StreakView
  fields). Build green (the 16 CSS warnings are other screens'). Readiness MATCHED (2,111). e2e EDQ-11 / EDQ-12
  rewritten (Show more → the pager; every head on known data; the phone / narrow Sort by menu; a page size from page 2
  and another question keeping the sort, both added after review): full run **13/13** on the emulator. Review
  workflow wf_a656a1b5-93c: logic and UI lenses found nothing; the e2e lens found two coverage gaps (rejected as
  defects, added anyway). Element screenshots of the pagers and the narrow sort menus in the run's shots folder.
  Emulator orphaned again; stopped, `main` back to `index.js`.

## Session log
- Built Option B, then the Streaks tab, the closed-day lock and the Responses New tag. Then ran two review rounds and
  the fixes above.
- The hub world seeds: 4 answers on today's question, 52 on a past text question, people in all three directories
  (with and without `movedtoexist`), and 58 streak records (one per status plus 50 bulk). The bulk records make the
  list page.

## Pending
- The operator adds the `_streaks/responses` read rule, then opens the Streaks tab signed in as staff.
- Commit and push (the operator does this).

## e2e completed + pushed (later 2026-12-10)
- A read-only coverage review (behaviour vs cases, not hooks — the hooks were already 152/152) found 14 behaviours no
  case asserted; 4 more claims were refuted. EDQ-14..25 cover them (Streaks: sort → page 1 across pages, re-read on
  open keeps list/page/search and survives a failed re-read, statuses use the SAVED settings + header Save re-works the
  list, "today" is the saved zone's day via a timezoneId fixture, the email line; Responses: failed count "—" then the
  real number, a Save that changes the zone re-reads the times, re-read on return, answers read only for the pick,
  only long text folds, multiple-choice rows + bar % of all answers; midnight while a dialog is open). EDQ-08 now also
  checks a past CHOICE question's options; expectViewOnly can no longer pass by checking nothing; EDQ-11's "Today"
  check had matched the question's own wording — now the pill.
- Operator: "dont run". Static only: tsc (the app's compiler — the hub has none) 0 errors, --list 25, literal hooks,
  readiness 2,112 present. One helper passed a hook id through a parameter (respHead) — rewritten to literal calls.
- Hub pushed `0f0f398` (with wshop.ts). EDQ-14..25 have NOT been run; expect a fix round on the first run.
