# Journal — Communication Calendar (2026-12-21)

**State:** built 2026-12-21 from the approved mockup (`2026-12-21-communication-calendar/mockup.html`), plan
`specs/plans/2026-12-21-communication-calendar.md`. The operator commits and pushes.

**Asked for:** a new screen with the Daily Question calendar. Each day holds communications by category (Notification,
Wati, Email, …), several text areas per category, several categories per day. One collection with a category field;
the category list in a new `classify` document. It only stores: nothing is sent.

## Design choices and WHY
- Same calendar shell, colours and type as `/eiflixdailyquestion`, so the two screens feel like one tool.
- Click a day → one dialog for the whole day, categories stacked. All of a day's messages are read together, and the
  same layout works on a phone.
- No separate "Add" button: every day is clickable, past days too (this is a store, not a schedule that locks).
- Category colours come from the position in the list, so a new category needs no colour choice.

## Found
- `communication planner` (the `/communication-grid-planner` screen) and `workshopcampaigncalendar` (`wccalendar`)
  already exist. The first ties templates to an event and is also read by the event funnel; the second holds campaign
  events. Neither stores free text per category, so the new screen needs its own collection and must not reuse those.

## Round 2 — built (2026-12-21)
Operator: mockup approved, plain boxes; dialog 95% wide; collection `workshopcommunicationcalendar`; categories with an id
inside the one classify document, "so we will edit name with the same id". Decisions and WHY:
- **A day stores the category id, never its name.** A rename is one write and shows on every day at once.
- **Doc id = date + category id.** Two admins adding the same category to the same day meet on one doc, never two.
- **Saves are transactions.** The day save compares what is stored with what the dialog read; if someone else changed it,
  nothing is written and the typed text stays on screen. Only changed categories are written. The category save puts this
  admin's changes onto the stored list, so another admin's new category is not lost.
- **A category that still has messages can't be removed**: its name would be gone and its days unreadable.
- **Opening the screen writes nothing.** The starters have fixed ids, so two first-time admins get the same ones.
- **Reads come from the server**: offline, an error with Try again instead of a month that looks empty; the days are off then.
- The X and Escape ask before losing typed text; Cancel does not.
- Only the day dialog is 95% wide; Categories stays small (one short list).

### Checked in the running app (emulator, port 4201)
Add, edit, remove, rename (id kept, every day shows the new name), a used category refused, a day changed by someone else
meanwhile (nothing written, the text stays), phone view. The rules' unit tests: 8 of 8. The hub cases were NOT run; CI runs them.

**Surprises, both fixed:**
- The app toolbar is drawn above any dialog that lives inside the page, whatever its z-index, and covered the title and the X.
  The scrim's top padding clears it (same rule as the Daily Question dialog).
- Setting the cursor in a `setTimeout` missed the new box: change detection is coalesced, so the box was not drawn yet when
  the button had no focus (as in Safari). `afterNextRender` is the reliable way.

**Hub:** `690ed6f` (CMC-01..08 and the route grant).

## Round 3 — a message has its own name (2026-12-21)
Operator, on the dialog's "Message 1 / Message 2": click it and write their own words. (The mockup still shows fixed labels.)
- **`messages` is now `[{ title, text }]`**, not a list of texts: the name belongs to its message, so removing or adding one
  never shifts names (a second list of names could). A plain string, as the first version stored it, still opens as a text
  without a name and is rewritten in the new form by the next save of that day.
- **"Message N" is never stored.** An unnamed message has an empty title, so the numbers stay right when one is removed. A name
  left blank, or typed back to the default, is no name.
- **The name is always a field that looks like a label** (pencil, border on hover), not a label that turns into one: one click,
  and it works by keyboard. "Message N" is selected as a whole on focus, so typing replaces it.
- **A name without text is kept** (planning first, writing later); before, a box without text was dropped at save.
- The month still shows the first line of the text; the name only when there is no text.

**Surprise, fixed:** Enter in the name moves to the text box, and the same key press then put an empty line in it
(`preventDefault`). Found by clicking through, covered in CMC-09.

- The active box had a double border (visible in the operator's screenshot): the page-wide focus outline outweighed the
  single-class rules that switch it off. Those rules now start with `.cmc-root`.

**Checked** in the running app: rename, Enter, leave blank, remove a named message, an old plain-text day (opens, saved in the
new form), a long name on a phone. Unit tests 10 of 10. CMC-09 written, not run (CI runs it).

## Round 4 — a category repeats in a day; time and notes per block (2026-12-21)
Operator: several Watis, several Emails in one day; a notes field at the end of each category; "for each and every" a time to
pick and store.
- **One doc per block, with an id of its own.** Round 2's id (date + category) allowed one block per category; that rule is gone.
  Docs with the old id still open and are edited in place. Two admins adding a Wati at the same moment now get two Watis: both
  are wanted, so that is no longer a conflict. The same block changed by both still is.
- **A day goes by time**, in the dialog and in the month; blocks without a time come last, in the category list's order. While
  the dialog is open nothing jumps: a new block stays at the bottom, the order applies when the day is opened again. `order`
  only decides between blocks of one category at the same time.
- **The time is the wall clock (`HH:MM`), with no time zone**, like the date: this is a plan, nothing is sent from it. Whoever
  builds sending must decide the zone (India time is the likely answer).
- **The time is optional**; days saved before this round have none.
- **A half-typed time (no AM/PM) stops the save.** The browser reports it as empty, so it would have been lost silently.
- **Notes are the block's last field, tinted**, so they don't read as one more message. Notes or a time alone keep a block; the
  month shows the notes only when there is no message.

**Checked** in the running app: Email + two Watis added out of order (listed 9:15, 1:00, 6:30), reopened, one Wati removed (only
its doc went), notes alone, an old-id plain-text day, the phone view. Unit tests 14 of 14. CMC-10 and CMC-11 written, not run.

## Round 5 — View and Edit tabs (2026-12-21)
Operator: a saved day should open on a good-looking tab to read, not on the form.
- **View is the default when something is stored; an empty day opens on Edit** (there is nothing to read). A late read from the
  server may still pick the tab, unless the admin clicked one.
- **View is a timeline**: time, a dot in the category's colour, a card with the messages; notes beside them where there is room,
  below on narrow screens. It uses the dialog's width without making lines too long to read (80 characters at most).
- **View shows what Save would store**, so unsaved text is in it too; Save and Cancel then stay on offer. With nothing unsaved
  there is no footer: nothing to do there but read.
- **A half-typed time keeps the Edit tab**: leaving it removes the field and the time would be gone (same rule as Save).
- **The day dialog now hangs from the top** instead of being centred: the two tabs differ in height and the tab buttons would
  have moved under the pointer.

**Checked** in the running app: a full day, a short one, an empty one, unsaved text in View and saved from there, the half-typed
time, the phone view. Unit tests 15 of 15. CMC-12 written, not run; the writing cases now go through the Edit tab.

## Round 6 — a widget on every screen (2026-12-21)
Operator: "Communication" in the app bar's gear menu, before Developers Settings; shows today's saved communications, with the
date changeable, as something that floats, to copy from while filling in Send a notification. Mockup approved the same day:
`2026-12-21-communication-calendar/mockup-widget.html`. Code: `communication-calendar/communication-widget/` (hooks `cmw`).

**Why it is built this way**
- **Not a dialog.** Send a notification is a modal Material dialog: a second dialog would block the first, and the page behind is
  hidden from screen readers. So it is a CDK overlay without a backdrop, z-index 1200 inside the overlay container (all others 1000).
- **Escape** pressed in the widget only makes it small. CDK listens for keys on the body and hands Escape to the topmost overlay
  wherever the focus is, so without `stopPropagation` it would close the dialog under the widget. It does not close the widget
  either: the gear is covered while a dialog is open, so it could not be opened again.
- **Live** (`watchDay`): the calendar screen reads once, but this stays open for hours, and copying a text someone has since
  changed is the one mistake it must not cause. Offline, Firestore answers a listener with an empty result "from cache": that is
  shown as "Could not load this day", not as an empty day.
- **Who sees it:** whoever may open `/communicationcalendar`, by the route guard's rule but on the screens list the side menu
  already holds (no extra read). So until the production access entry exists, nobody has the menu item.
- "Open the calendar" opens a new tab: changing the screen under an open dialog could lose what was typed there.
- "Message 2" (a name nobody gave) has no Copy button; a real name has one, for the Title box.
- The code is loaded on the first click. The widget closes itself on sign-out.

**Checked** in the running app: over the real Send a notification dialog, copying (the text with its line breaks was in the
clipboard), dragging, Escape, the small button, dates, another admin's change, another screen, sign-out, a user without access,
the phone size, the connection lost. **Not checked by hand:** the paste itself (the test browser does not pass cmd+V on as a
paste); CMW-02 does it in CI. Unit tests 15 of 15. CMW-01..06 written, not run.

## Round 7 — workshops, filters, and who gets the menu item (2026-12-21)
Operator: choose a workshop after the time; filter by workshop on the calendar and in the widget, there by category too; show the menu
item only to the profile ids in `Workshop Admin` → `workshopcommunication`. WHY it is built this way:
- **The block stores the workshop's id**, so a renamed workshop shows its new title. One that is gone reads "Removed workshop" and
  the id is kept.
- **A workshop alone is nothing written.** With a filter on, a new block starts with that workshop; an untouched one must not be saved.
- **Our own dropdown, not `<select>`**: many workshops, some with the same title. It searches, and shows the start date under a title.
  It is an overlay above the widget (1201 over 1200); Escape closes only the list.
- **Titles only, over REST** (as the participant directory does): the SDK downloads whole workshop docs with all their challenges.
  If that fails, the SDK read. Only the dropdown waits for the list.
- **The calendar's filter is for the month and View; Edit always has the whole day**, so nobody saves a day without seeing all of it.
  View has "Show N more on this day".
- **The menu item reads the list itself**, at sign-in and each time the menu opens. Using the shared, kept lists would have made the
  workshop screens work with access read at sign-in instead of when they open.

### "Could not save" on the operator's machine: the production rules, not the code
Production Firestore rules name every collection; there is no catch-all. This one had `allow read, create`, so new blocks were saved
(all three docs were created at 4:25 PM and never updated) but a change or a removal was refused. Proven on the emulator: with that
rule the same error, with `read, write` it saves and removes. The rule is the operator's to change. A refused save now says so instead
of "Please try again". **The emulator allows everything, so no hub case can catch a missing rule.** `appwidgets` and
`availability_studio_filters` have the same `read, create`; not checked whether that is meant.

### Checked in the running app (emulator, 4201)
Search, arrows, Enter, Escape; both filters, together and over a change of day; the count on the small button; View and Edit with a
filter on; the list not readable, then Try again; the slow read when the fast one fails; phone size; menu item for a listed admin,
not for one with all other access; added and taken out without a reload. Unit 18 + 22 passed, strict types clean, readiness matched.
CMC-13..15 and CMW-07 are new, CMW-01b is rewritten; none has been run yet (CI).

### Test cases for everything since the last push (evening; written, not run)
CMC-16..21 and CMW-08..10. The refused save on production had no case because the emulator allows everything: the hub now has
`withClientRule`, which gives ONE collection production's rule for a moment and always puts the hub's own rules back (CMC-16). That
proves how the screen behaves when it is refused; it still can't tell whether production's rule is right.

**Before pushing:** merge `development` into `nanda-development` first. PR 502 (call feedback on OpenVidu Recordings) landed there on
2026-12-21, 15:58; without it the release check says "test suites need update" for 7 `or-feedback-*` hooks that are not ours.

Known, not changed: the workshop list is read once per page load, so a workshop created later in the same tab is missing in the
dropdown until a reload.
