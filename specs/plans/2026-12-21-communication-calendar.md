# Plan — Communication Calendar (`/communicationcalendar`)

**Approved 2026-12-21** (mockup `specs/journals/2026-12-21-communication-calendar/mockup.html`), with these operator
decisions: plain text boxes; the day dialog 95% of the window wide; collection **`workshopcommunicationcalendar`**; every
category has an **id** in the one `classify` document, so a rename keeps the id. Store only: nothing is ever sent.

## Data
| Where | What |
|---|---|
| `workshopcommunicationcalendar/{auto id}`, one per block (round 4; a category may repeat in a day) | `date` (`YYYY-MM-DD`), `category` (the category id), `messages` (list of `{ title, text }`; `title` empty = not named; round 3), `time` (`HH:MM`, 24 h, empty = none), `notes`, `workshopid` (a `workshopconfiguration` id, empty = none; round 7), `order`, `createdat`, `updatedat` |
| `classify/communicationcategories` | `categories`: list of `{ id, name }`; `createdat`, `updatedat` |

Starters until the document exists: Notification, Wati, Email. The first save writes it; opening the screen writes nothing.

## Code
`src/app/New-Workshop/communication-calendar/`: `model.ts` (pure rules + unit spec), `data.ts` (Firestore), the component.
Month and date helpers are imported from the Daily Question's model. Route guarded by `authGuard`. Hook prefix `cmc`.

## The widget (round 6, approved 2026-12-21, `mockup-widget.html`)
"Communication" in the app bar's gear menu, before Developers Settings, for the people in `static meta data/Workshop Admin` → `workshopcommunication` (profile ids; round 7). A floating window on
every screen: one day (today first, the date can be changed), by time, a Copy button per name and text. Read only, live, stays on
top of dialogs. `communication-calendar/communication-widget/`, hook prefix `cmw`; `app-user-menu` and `app-communication` in
`app.component.html`.

## Workshops (round 7)
A block can belong to a workshop: a dropdown after Time, found by typing. The calendar filters by workshop; the widget by workshop
and by category. `communication-workshops.service.ts` reads the list once for both (titles only, over REST); the dropdown is
`communication-picker/`, hook prefix `cpk`.

## Tests
Unit: `communication-calendar.model.unit.spec.ts`. Hub (workshops suite): `workshops/communication-calendar.spec.ts`, CMC-01..15;
`workshops/communication-widget.spec.ts`, CMW-01..07.

## Go live
1. Production Firestore rules, `workshopcommunicationcalendar`: `allow read, write` (they had `read, create`, so a saved block could
not be changed or removed). 2. Push starlabs-angular. 3. Give `/communicationcalendar` an access entry in production. 4. Put the
profile ids for the menu item in `workshopcommunication`.
No cloud function, no index (single-field queries only).
