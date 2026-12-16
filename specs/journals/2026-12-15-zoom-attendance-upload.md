# 2026-12-15 — Zoom attendance sheet upload (workshop dashboard)

Plan: `specs/plans/2026-12-15-zoom-attendance-upload.md` (approved; addendum at the end). Mockup:
`specs/journals/2026-12-15-zoom-attendance/zoom-attendance-mockup.html`.

## What was built
- **Dashboard** (`workshop-dashboard.component.{ts,html,css}`): an expanded zoom call in the Challenge Progress Overview
  shows an "Attendance" icon button (upload icon; eye once saved), "N attended" once saved, else a short note. Only
  for people with the new **Zoom attendance** action (`workshop-access.model.ts`, key `zoomattendance`).
- **Dialog** `zoom-attendance-dialog/` (hook prefix `zat`): choose an .xlsx/.xls/.csv (A = Name, B = Email) → each row
  matched to the ENROLLED people → pick a person for rows below 100% → Upload. View-only once saved.
- **Pure matcher** `zoom-attendance.ts` + `zoom-attendance.unit.spec.ts` (34 cases).
- **Saved shape:** `workshopsettings/{workshopId}.zoomattendance.<zoom call challengeid> = { profileids, zoomsheet
  (download URL), sheetpath, filename, rows, uploadedat, uploadedby }`. Sheet in Storage at
  `workshop/zoomattendance/<workshop>/<call>/<millis>_<file>`.

## Why each constraint landed
- **Keyed per zoom call by challengeid** (operator: "Per zoom call"). A zoom call with no challengeid (saved before ids
  existed) gets a disabled button and the note "Save this workshop's Challenges once, then upload".
- **No second upload** (operator; *superseded the same day, see "Who may upload, replace, delete"*: the Clear list can
  now replace or delete). The check runs INSIDE a transaction (read → refuse if the key exists → write), so two
  admins uploading at once cannot both win. The loser sees the winner's entry and "Someone else uploaded … yours was
  not saved"; their sheet is deleted from Storage.
- **`mergeFields: ['workshopid', FieldPath('zoomattendance', key)]`**: the same doc holds dashboard access, the mail
  template and Q & A. Only this one key is written, whether or not the doc exists (verified: ZAT-01 checks the access
  map is untouched).
- **An exact name only ONE enrolled person has = 100%** (operator, "approved, exact unique name also 100%").
- **Storage first, then Firestore**: the URL has to exist before the entry. Any failure after the upload deletes the
  file (not awaited, so a slow delete never traps the dialog).

## Review (wf_3ec79427-d2c, 4 lenses) — what it found and what changed
All fixed unless noted:
- **Retried transaction deleting its own sheet.** If a commit landed but its reply was lost, the SDK retries, sees the
  entry it just wrote, and treated it as someone else's → deleted the linked sheet. Now an entry with this upload's
  own `sheetpath` counts as saved.
- **Dialog stuck up to ~10 min on a dead connection** (Storage retries). Upload now uses `uploadBytesResumable`; Cancel /
  the close button cancel it ("Upload cancelled. Nothing was saved.").
- **Wrong success snackbar** when another upload won. The dialog now closes with `{ entry, savedNow }`.
- **CSV accents garbled** (SheetJS reads CSV bytes as Latin-1: José → JosÃ©). A .csv is decoded as UTF-8 first; bytes
  that are not valid UTF-8 (old Excel CSV) still go to SheetJS's own reading.
- **Tamil / Hindi names collapsing** (ராம் and மீரா both → "ம ர"): the punctuation strip removed vowel signs, so an
  exact-name 100% could pick the WRONG person. Combining marks now stay in their word.
- **Rows silently dropped**: "-" / "N/A" in column B were treated as an email and deduped. Now a repeat = same email
  AND same name; placeholders are not emails.
- **Email of one person + exact name of another** → was 100% the email owner. Now 99, both offered, "email and name
  differ" (see addendum).
- **Slow matching** on big lists (200 guest rows × 1,500 enrolled: 6.3 s → 0.5 s). Names prepared once; letter pairs as
  sorted numbers. 2,000 non-matching rows × 1,500 still ~6 s — far beyond a real call; left.
- **Pick lists**: ngModel made every option re-select the whole list as it rendered (quadratic). Plain `(change)` +
  `[selected]`, labels worked out once.
- **Excel "used range" to row 1,048,576** after stray formatting read a million rows. Trimmed to the last row with a
  value in A/B.
- Zoom's export headers ("Name (Original Name)", "User Email") recognised; "Name <a@b.co>" email cells; Zoom's
  "Display (Original Name)" — the bracketed name is tried too.
- The saved view now reads name/email by id for people the dashboard does not hold (the uploader is usually not
  enrolled), so "by …" shows.
- A 1 MiB guard: an upload that would take the settings doc past ~900 KB is refused with a message.
- Focus: the button is no longer disabled while its own dialog is open (focus could not return to it); focus moves to
  the first pick after reading and to Close after saving; `role="status"` on the saved notice.
- Not changed: none of the findings was refuted outright; all were real or cheap enough to fix.

## What surprised us
- SheetJS 0.18.5's CSV codepage default, and Excel's `<dimension>` used range — both silent.
- `\p{M}` matters: Latin accents are safe to drop, Indic vowel signs are not.
- The local emulator config was stale (no Storage). Copied the CI overlay files into the gitignored local copies
  (`environment.emulator.ts`, hub-root `firebase.emulator.json` / rules / indexes / `storage.rules`); old copies
  backed up in the session scratchpad. Ran the app on :4201 with a throwaway Playwright config so the operator's
  :4200 (production) was never touched.
- Stopping the emulator again left `functions/package.json` main = `index.emulator.js`; restored to `index.js`.

## Verified
- Unit: zoom-attendance 34/34; workshop-access.model 20/20.
- `tsc` clean; `ng build --configuration development` OK.
- Hub (emulator, Storage on 9199): ZAT-01..06 6/6; WDC-13 1/1; workshop-dashboard-access 17/17.
- Readiness: 2,140 selectors present; all 27 new hooks referenced literally.
- Screenshots of row / choose / results / saved / after, from the emulator run.

## Follow-up — the long list could not scroll (operator, same day)
- **Seen on real data:** 261 rows, 27 below 100%; only 5 could be seen and nothing scrolled.
- **Cause:** the dialog body is a CSS grid, and the results table had `overflow: hidden`. That made the table a scroll
  box whose minimum height is 0, so the grid squashed its row to fit the dialog. The table was clipped, and the body
  had nothing left to scroll. My first e2e used 4 rows, which fit.
- **Fix** (CSS only): `grid-auto-rows: max-content` on the body, and `overflow: clip` on the table (rounded corners
  without a scroll box). Bonus: the column headings now stick while the body scrolls.
- **Measured, 30 rows at 1280×720:** before, table 193 px with 1,937 px of content and body 486/486 (nothing to
  scroll); after, table 1,937/1,937 and body 486/2,230.
- **Hub ZAT-06** scrolls with the mouse wheel; it failed on the old CSS and passes on the fix.
  `scrollIntoViewIfNeeded` was not enough: a script can scroll a clipped box that no wheel can, so the first version
  passed on the broken layout.

## Who may upload, replace, delete (operator, same day, after testing)
- **Operator:** "only allow these clear button access users only to upload zoom call sheet and update… and to view see
  who attended.. dont restrict by the clear button access … allow these profileids to delete and reupload".
- **Upload, Replace and Delete = the shared Clear list only** (`static meta data/Workshop Admin.clearworkshop`, the
  people with the Clear button; `access.inClearList()`, like Manage tag). Full dashboard access does not give it.
- **The "Zoom attendance" per-workshop tick is removed.** It never shipped, so `workshop-access.model{,.spec}.ts` are
  back to their committed state. This avoids two ways to grant the same thing.
- **Viewing is open:** everyone who can open the dashboard gets the button on a call with a saved upload, and a
  view-only dialog. On a call with nothing saved, people off the list see only "Not uploaded yet", with no button.
- **Replace** goes through the same matching as an upload. Back returns to the saved attendance unchanged. The
  transaction writes only when the stored entry is still the one shown (same `sheetpath`). If it was deleted
  meanwhile, the write goes ahead. The replaced sheet is then removed from Storage, not awaited.
- **Delete** asks first ("Keep it" / "Delete"). The transaction removes only `zoomattendance.<key>` (`deleteField`),
  and only if the stored entry is still the one shown, so a newer upload is never deleted. Then the sheet leaves
  Storage, the dialog closes, and the dashboard says "Zoom attendance deleted." The call can be uploaded again.
- **The clear-list check is in the app only.** Firestore and Storage rules decide what a client may actually write,
  and they are in the console, not in git.
- **Production write (operator-asked, 2026-12-15 09:51 UTC):** Arun Dass (`SFrMh3ntKtNOo6MYN7dZ`) was added to
  `clearworkshop` with an array-union. It now holds 4 ids: Nandakumar M, Balaji Siva, Vignesh S, Arun Dass. All four
  also have full dashboard access.
- **Hub:**
  - ZAT-01/03/05/06 now upload as `mover` (the seeded Clear list).
  - ZAT-02 views as `limited`.
  - ZAT-04 is rewritten: admin (full access) gets no button, and putting admin on the Clear list gives it.
  - New: ZAT-07 (Replace), ZAT-08 (Delete) and ZAT-09 (Replace and Delete refuse when someone else changed it).

- **A bug ZAT-08 caught:** after a delete, the dialog called `close()`. But `close()` refuses while the stage is
  'deleting' (so Esc cannot interrupt a delete), and the stage was still 'deleting'. The delete landed, but the dialog
  stayed open on an empty body. It now closes the dialog directly with `{ entry: null, deleted: true }`.

## "N attended" opens the side panel (operator, same day)
- **Operator:** "when i click this i want to open a side panel … show the list like how we are showing for other side
  panel".
- The count is now a button: `onZoomAttendedClick(i)` → the shared `showParticipantList(ids, info)`, with status
  `zoomAttended` (heading "Attended", added to `statusDisplayMap`). It carries the challenge index, so the panel
  header stays blue like any Challenge Progress chip.
- Search, filter and Export come with the shared panel. The tag filter and enrolled range do not, because both are
  limited to their own status lists.
- **Open to everyone who sees the count.** It is disabled (with a "Loading people…" tooltip) until the names are in,
  so nobody opens a list of "Unknown"s.
- **Not a `cpo-chip`:** WDC-13 requires a zoom row to carry no status chips. It keeps its green pill look and its
  `wdash-zoom-attendance-count` hook.

## Verified (end of session)
- Hub on the emulator:
  - ZAT-01..10: **10/10 pass**;
  - WDC-13: 1/1 pass.
- `ng build --configuration development`: exit 0 (before the panel change; the dev server compiled the panel change
  with no errors).
- Readiness: 2,147 selectors present, and all 31 `zat` hooks are referenced literally.
- Hub commits, **pushed** after a rebase onto Charan's PI-23..25: `a85533e`, `0133bee`, `a5e9f75`, `3fd3235`.

## Pending
- Operator: commit + push the app files (list in PROGRESS).
- Hub: pushed (`3fd3235`). The other dashboard spec files were not re-run after this round's dashboard changes.
  Only ZAT-01..10 and WDC-13 were run.
- **Production rules are not in git.** Check in the console that:
  - Storage lets the Clear-list people **write and delete** `workshop/zoomattendance/**` (a new path);
  - Firestore lets them update `workshopsettings/{id}`.
