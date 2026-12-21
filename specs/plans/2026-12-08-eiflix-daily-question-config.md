# Plan — EiFlix Daily Question configuration screen (2026-12-08)

Status: APPROVED by the operator on 2026-12-08 by choosing **mockup B**
(`specs/journals/2026-12-08-eiflix-daily-question-config/mockup-b.html`), with the build decisions listed below.
Journal (the WHY): `specs/journals/2026-12-08-eiflix-daily-question-config.md`.

## Screen
- **Route:** `/eiflixdailyquestion`, `canActivate: [authGuard]`, lazy standalone
  `src/app/New-Workshop/eiflix-daily-question/eiflix-daily-question.component`.
- **Needs a `dashboard` doc** for the route (authGuard blocks everyone without one; the same doc gives the sidenav
  entry). The operator creates it by hand.
- **Hook prefix:** `edq` (one component; the question dialog lives in the same component, so the same prefix).
- **Look:** Heritage Ledger tokens on `.edq-root` (never `:root`), KPI page shell, mockup B layout.

## Layout (mockup B)
- Header: eyebrow `EiFlix`, h1 `Daily Question`; on the right the `Show in app` master switch, the save-state pill and
  `Save`.
- Tabs: `Questions` | `Settings`.
- Questions tab: Monday-first month calendar with previous / next / `Today` and `Add question`.
- Settings tab: Day start (Time zone), Restore (switch, Max missed days, Restores per month), Restore any day (chips +
  Add person search), Wording (App group + Widget group, one input per key).
- States: Loading…, load error + Try again (Save stays off), Saving…, Saved just now; four snackbars.

## Data
1. `classify/eiflixstreak` — `enabled`, `utcoffsetminutes` (330), `restore {enabled, maxmisseddays 2, permonth 5}`,
   `restoreanydayusers` (profile ids), `texts` (17 keys: 12 app + 5 widget; empty / missing = app default),
   `updatedat`. Defaults and keys copied from the web `StreakSettings.fromMap` / `defaultTexts` and the mobile
   `kDailyQuestionWidgetTexts`.
2. `ciquestions/{autoId}` — `date` `YYYY-MM-DD` (settings zone), `question`, `type` `text|radio|checkbox`, `options`
   (choice types), `description`, `maxlength` (text, 1..5000, default 500), `required` (true), `enabled` (true),
   `createdat` / `updatedat`. Answers in `ciquestions/{id}/responses/{profileId}` (counted only).
   `ciquestions/_streaks/**` is RESERVED: never listed, read, written or deleted.

## Decisions (operator + defaults applied)
1. Header **Save writes only the settings doc** (master switch + Settings tab). Each question saves on its own from its
   dialog (`Save question`). The two save paths never mix.
2. The master switch is loaded, never changed on load (live value is `false`).
3. Calendar:
   - a day lists **all** its questions (enabled first; switched-off ones dimmed with the `Off` tag) — B's original
     showed only one;
   - today ringed with the `Today` pill;
   - **gap** = an empty day from today on that falls before the last day with an enabled question → amber
     `No question` cell;
   - other empty days from today on → dashed cell with `+`;
   - **past** empty days → plain, no `+`.
4. Dialog editor: Date, Type (Text / Single choice / Multiple choice), Question, Description (Optional), Options
   (add / remove; the last one can't be removed) for choice types, Max length (placeholder 500) for text, Required,
   Show this question; footer Delete (edit only) / Cancel / Save question.
5. `Save question` is **disabled** when: question empty; a choice type with no non-empty option; max length outside
   1..5000; a date clash (another ENABLED question on that date while this one is on — shows
   `<d MMM yyyy> already has a question.` + `Open it`); a NEW question on a past date; switching ON a question whose
   date is past; moving a date into the past. The clash is **re-checked with a fresh query right before the write**.
6. The **date is locked** once the question has answers (and while the count is unknown or failed).
7. Delete: aggregate-count the responses; a failed count = HAS answers (fail closed). Has answers →
   `Answered questions can't be deleted.` + `Switch off instead`. No answers → native confirm
   `Delete "<question>"?`, then delete the doc.
8. Question writes contain only `date, question, type, description, enabled, required`, `options` (choice only),
   `maxlength` (text only), `updatedat` (+ `createdat` on create). Text type never writes options.
9. Settings tab: Time zone select as drawn (UTC+05:00 / UTC+05:30 · India / UTC+05:45, plus the stored value if it is
   none of those); Restore fields get the disabled look while Restore is off; Restore any day chips show NAME + EMAIL
   (the id only when the person is not found), person search reuses `WorkshopAccessService.getParticipantDirectory()`
   (participant metadata name + email, the existing StarLabs picker source); Wording placeholders = app defaults, empty
   = default.
10. Settings save:
    - missing doc = normal first run (defaults shown, not an error);
    - load error = error state + Try again, Save disabled (never overwrite live values with defaults);
    - `setDoc(..., { mergeFields })`: only the managed paths THIS admin changed since the load (or the last save), so a
      stale tab never reverts someone else's change (the master included); wording key by key (`texts.<key>`, a
      cleared key = `deleteField()`, so the app default comes back); unknown top-level fields, unknown `restore`
      sub-fields and unknown `texts` keys are never written; `updatedat` = serverTimestamp. (Review fix 2026-12-08;
      it replaced the first "write every managed path, `texts` whole" design.)
11. Date keys: built from `Date.now()` in UTC + `utcoffsetminutes` (same as the apps' `streakDayKey`); never
    `toISOString()` on a local date, never the browser zone.
12. Copy: only the labels drawn in mockup B. No explainer sentences; disabled states explain themselves.

## Files
- `eiflix-daily-question.model.ts` — pure helpers (day keys, month grid, grouping, day classification, editor checks,
  payloads, settings parse/build, person search). `eiflix-daily-question.model.unit.spec.ts`.
- `eiflix-daily-question.data.ts` — the Firestore reads/writes (no hooks).
- `eiflix-daily-question.component.{ts,html,css}`.
- `src/app/app.routes.ts` — one route line next to `eiflixkpidashboard`.

## Tests
- Unit specs for every model rule, including negative cases.
- Hub e2e (workshops suite, `starlabs-e2e-tests/workshops/eiflix-daily-question.spec.ts`) is a follow-up before push:
  seed route grant + negative controls (disabled duplicate, dateless doc, `_streaks` doc, answered question).

## Release caution
The master switch stays OFF until the apps that read the daily question are released and the Home `homeconfig` entry
exists. Firestore rules for the StarLabs writes must be added by hand first (snippet in the journal).
