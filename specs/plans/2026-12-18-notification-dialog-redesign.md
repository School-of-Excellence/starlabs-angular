# Plan (approved 2026-12-18) — Notification dialog redesign

**Approved design:** the operator signed off the mockup
`specs/journals/2026-12-18-notification-dialog-redesign/notification-dialog-mockup.html` ("mockup approved, go ahead").

**Scope:** `ah-notification.component.html/.ts/.css` only (+ `schedule-status.ts` helper). The ~24 screens that open
the dialog are unchanged: same data in, same result out (`receivingapp` text, title, message, …).

**Build**
- Header: title, "N people will get this · M on hold", "See who" list; Compose / Saved tabs (Saved shows a missed count).
- Compose: 1 Send to (app cards, real checkboxes) · 2 Message (title/subtitle/message with soft counters, image under
  1 MB with preview and remove, link opened in the app) · 3 Options (pop-up, keep in list) · 4 When (Now / Later with
  date + time). Live phone preview, one card per ticked app. Sticky footer: what is missing or who gets it; Cancel,
  Save for later (Save changes when editing), Send now to N people / Schedule for <time>.
- Saved: search, filters All/Scheduled/Missed/Sent/Saved, status per row, apps per row, pages of 10, empty state;
  row actions Schedule (Compose + Later), Cancel schedule, Send now, Edit, Delete.
- Responsive with container queries (the dialog's width decides): one column under ~760 px.
- Hooks: every control `ahn-*`, literal; all referenced by hub specs WNA / WNS / WND.

**Behaviour changes (beyond layout)**
1. Schedule straight from Compose (Later). New → a saved notification added scheduled; editing → that one updated.
2. Editing a still-scheduled notification and pressing Send now also turns its schedule off (no second send).
3. × and Cancel close the dialog with NO result. Before, × used `mat-dialog-close`, whose empty-string result the
   screens read as "send" and tried to write an empty notification record.
4. Editing / sending a saved notification keeps its "keep in list" choice (`row.logged || true` always turned it on).
5. Images over 1 MB are refused with a message (the old label only said "Less than 1 MB").
6. (Round 3, operator "fix both") A failed image upload stops Save / Save changes / Schedule with a message.
   Before, it saved or scheduled without the image and said nothing.
7. (Round 3) "Send now" on a saved notification keeps its image. The dialog downloads it and hands the screen a
   file, so none of the ~24 screens change. An image that can't be fetched stops the send with a message.
