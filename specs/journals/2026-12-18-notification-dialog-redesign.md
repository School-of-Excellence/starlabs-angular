# 2026-12-18 — Notification dialog redesign (mockup round 1)

**Ask:** "update the UI UX of the notification dialog ... responsive clean and neat ... change the complete UI UX".
Mockup for sign-off: `specs/journals/2026-12-18-notification-dialog-redesign/notification-dialog-mockup.html`
(plain HTML + CSS, no scripts). No Angular change yet.

**Proposal**
- Steps: Send to (app cards) → Message (title, subtitle, message with counters, image, "opens in the app" link) →
  Options (pop-up, keep in notification list as switches) → When (Now / Later). One main button that says what will
  happen ("Send now to 10 people", "Schedule for Sat 20 Dec, 5:40 PM"); "Save for later" beside it.
- Live phone preview, one card per ticked app.
- Recipients as one line ("10 people will get this · 2 on hold"), opening into the list; hold note in plain words (the
  old tooltip printed the stored field name — against the no-field-names rule).
- Saved notifications in their own tab: search, filters (All / Scheduled / Missed / Sent / Saved), a status per row
  (Scheduled for…, Missed — was due…, Sent…, Saved) and the apps it goes to.
- NEW behaviour to confirm: schedule straight from the form (today only via save + clock icon in the table).
- Responsive with container queries: under ~760 px one column, preview on top, sticky full-width main button; saved
  rows become cards with a ⋯ menu.

**Why these choices**
- Every class is `ahn-*` and headings are pinned with two-class selectors: checked in the harness with the real global
  sheets (fresh build's styles), where `.mat-typography h2/h3` first enlarged the title (20 px / 32 px) — fixed.
- Container queries, not media queries: the dialog's width (not the window's) decides the layout, and the same markup
  renders both the desktop and phone frames in the mockup.

**Pending:** operator sign-off or changes; then the Angular build keeps every current rule and the `ahn-*` hooks.

## Round 2 — built (same day, mockup approved)

Plan: `specs/plans/2026-12-18-notification-dialog-redesign.md`. Files: `ah-notification.component.html/.ts/.css`,
`schedule-status.ts` (+ `savedStatus`), specs.

**Found while building**
- The old header × used `mat-dialog-close` with no value → the dialog closed with `""`. Callers check
  `result != null && result != undefined`, so `""` counted as a send: the new users screen called
  `saveNotificationRecord` with an undefined title/message (Firestore refuses undefined → an error, no record, but a
  failed send on every ×). The new × and Cancel call `dialogRef.close()` → `undefined` → callers do nothing.
- `logged: row.logged || true` (edit and send-from-table) always turned "keep in list" back on → `row.logged !== false`.
- Recipients from the new users screen carry the name under `metadata` → the old list showed "Unknown"; now read from
  either place.
- The readiness gate counts every new button / (click) / (change) without a hook (`newUnhooked`) and every new hook no
  spec references (`untestedNew`). So every control got a literal `ahn-*` hook and the hub got WND-01…05 driving them;
  readiness MATCHED, 51 hooks, all referenced.

**Choices**
- App cards are real checkboxes laid over the card (keyboard, screen reader, and the WNA spec can `.check()` them);
  switches are native checkboxes drawn as switches; date/time are native inputs (phone-friendly) — no Material form
  fields left, so no Material/Bootstrap theme styles inside the dialog.
- Saved list is plain markup with its own search/filter/paging (the old mat-table + paginator dropped).
- Phone width: row actions wrap under the row instead of the mockup's ⋯ menu (no hidden actions, no menu hooks).
- Counters are advice only (65 / 240 turn amber); nothing is blocked.

**Tests (written, not run — operator's rule)**: hub WND-01…05 (new file `workshops/notification-dialog-redesign.spec.ts`),
WNA and WNS updated for the new markup; unit `schedule-status.spec.ts` (savedStatus). Production build passed.
Not opened in a running app (emulator stack not started: speed + memory); CI renders it.

## Round 3 — images (operator: "here we cant schedule with the image ??" → "yes fix both")

Scheduling with an image already worked end to end: the dialog uploads it and stores the link on the scheduled
notification, the 5-minute job passes it on, and the push carries it on Android and iPhone. Production proof: a
scheduled test notification with an image was sent on 10 March. Two gaps, both fixed in the dialog only:

1. **A failed upload was silent.** Save for later, Save changes and Schedule caught the upload error, logged it, and
   saved or scheduled anyway, without the image. Now `uploadChosenImage()` shows "The image didn't upload. Try again,
   or remove it." under the image, and the caller stops: nothing is saved, and the form and chosen image are kept.
2. **"Send now" on a saved notification dropped its image** (from the Saved list, and after Edit). The dialog handed
   the screen the image *link*. Every one of the 23 screens that handle images uploads `notificationimage` as a
   newly chosen *file* (`uploadBytes`), so the link failed their upload and the image was dropped. The old table's
   Send had the same gap.
   - **Fix:** `savedImageFile()` downloads the saved image and hands it over as a file, so no screen changes. This
     works because Storage serves these links cross-origin: production answers `access-control-allow-origin: *`,
     checked read-only.
   - **Cost:** each such send stores one more copy of the image (the screen uploads it again).
   - **If the image can't be fetched:** "Couldn't get this notification's image, so nothing was sent." The dialog
     stays open.
   - **Ordering:** after Edit, the image is fetched *before* the schedule is turned off, so a failed fetch leaves a
     scheduled notification still scheduled.

**Why not pass the link through:** that means changing the send code on the ~24 screens (all hands-off copies of
the same block). Downloading it in the dialog keeps the one contract the screens already share.

Tests (written, not run): hub WND-06 (a 403 on upload stops Save and Schedule; once uploads work, it is scheduled
with the uploaded link) and WND-07 (row Send now and Edit → Send now both write a record with an uploaded image; a
404 image stops the send). They use the CI Storage emulator; seeded image links are answered by the test.

## Coverage check (operator: "have you completed the e2e tests for all…")

Found four behaviours no case drove; added hub WND-08 (`9e377f6`): "keep in list" off stays off on Edit, a removed
saved image is saved as none, the clock re-schedules the same notification (no copy), and Send now on a scheduled
one turns its schedule off.

**Cloud function side has no CI test:**
- **CI runs the wrong branch.** The hub's CI clones the cloud function's `development` branch; this work is on
  `nanda-development` (`a8abc36`), so a hub case for it would fail until that branch is merged.
- **Schedules don't fire.** The emulator does not run schedules, so `appointmentremainder` never fires in CI.
- **Unit tests stay local.** The cloud function unit tests (`functions/test/unit/receivingapps.test.js`,
  `scheduled-notifications.test.js`) are gitignored, so they are local only and have not been run.
- **Karma specs aren't in CI.** The StarLabs unit specs (`receiving-apps.spec.ts`, `schedule-status.spec.ts`) are
  not in CI either (`ng test` is not a CI step).

## CI on the operator's push (`d995288c`, branch suites run 50258001789) — green after two test-only fixes

The first run had 4 failures, all test-side; the app behaved right every time:
- **ED2-11, WDC-07** still closed the notification composer with the old `button.close-button[mat-dialog-close]`.
  - **Fix:** they now take `button.ahn-close` or the old one, matched by class. A data-testid there would make the
    hub skip both whole files (33 tests) on app branches without the redesign.
- **WND-06/07:** `.mat-mdc-snack-bar-label` matches two nested elements (MDC wrapper + label), a strict-mode error.
  - **Fix:** read `.mat-mdc-snack-bar-container`.
- **WND-07, on re-run:** it read "dialog open" from `ahn-apps`, which exists on the Compose tab only.
  - **Fix:** use the header × (`ahn-close`), shown on both tabs. This also made the "dialog closes" checks after a
    row Send now actually prove something.

After the second re-run, the queue suite and all 5 workshops parts are green, including WND-06 (scheduled with
the uploaded image) and WND-07 (row and Edit Send now keep the image). Hub `8cf7d11`, `4ca8b5b`.
- **Lesson:** a check for "dialog open/closed" must use an element on every tab. And the MDC snack-bar label class
  is not unique.
