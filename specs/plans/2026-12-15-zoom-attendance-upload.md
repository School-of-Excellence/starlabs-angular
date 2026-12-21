# Plan (APPROVED 2026-12-15) — Zoom attendance upload on the workshop dashboard (2026-12-15)

Operator request: on /workshop_dashboard/:id → Challenge Progress Overview, an expanded zoom call gets an icon button that
opens a new dialog. Upload an Excel sheet (A = Name, B = Email); match each row against the workshop's ENROLLED people
(names/emails from `participant metadata` and `new_user_data`); show matches with a %; let the admin pick a person for
rows below 100%; Upload saves the profileids and the sheet (Storage, URL in `zoomsheet`) in `workshopsettings/{workshopId}`.
Operator decisions (2026-12-15): saved PER ZOOM CALL; once a zoom call has an upload it can NOT be uploaded again.
Mockup: specs/journals/2026-12-15-zoom-attendance/zoom-attendance-mockup.html

## Data — workshopsettings/{workshopId}
```
zoomattendance: {
  <zoom call's challengeid>: {
    profileids: [ ... ],                  // who attended (100% rows + picked rows, no duplicates)
    zoomsheet: '<download URL>',          // the uploaded sheet, as asked
    sheetpath: 'workshop/zoomattendance/<workshopId>/<challengeid>/<millis>-<file name>',  // so it can move to signed URLs later
    filename, rows, uploadedat, uploadedby
  }
}
```
- Written in a transaction that REFUSES when `zoomattendance.<challengeid>` already exists (the lock — also covers two
  admins uploading at once). Only that key is written: dashboard access, mail template and Q&A settings stay untouched.
- Order: upload the file to Storage → transaction. If the transaction refuses, the just-uploaded file is deleted.
- No Cloud Function listens to `workshopsettings` writes (checked: the only reader is the enrolment trigger, which reads `.mail`).

## Matching — pure helper `zoom-attendance.ts` (no Angular, unit-tested)
- People = every enrolment row of this workshop (Started and Not started), each with every name and email known for them
  from `participant metadata` and `new_user_data` (both — a moved-to-existing user may have two emails).
- Sheet: columns A and B pinned; header row auto-detected (Name/Email); blank rows skipped; "Name (Original name)"
  brackets dropped; the same email twice → one row.
- Score per row: exact email (case/space-insensitive) = 100%. Otherwise name similarity 0–99 (lower-case, accents and
  punctuation removed, word order ignored). An exact name that only ONE enrolled person has is also 100% (operator, 2026-12-15).
- Rows below 100% show up to 3 suggestions (≥ 50%), a search over everyone enrolled, and "Not in this workshop". Nothing
  below 100% is saved unless the admin picks a person.
- Uses the existing `xlsx` dependency (dynamic import, as the New users import does). .xlsx, .xls, .csv; 5 MB cap.
- The dialog waits for the dashboard's new-user data to finish loading (shows "Loading people…"); if it failed, the
  dialog says so instead of reporting false "no match".

## UI
- Expanded zoom call (every zoom call, with or without a recording): "Attendance" + icon button
  (`wdash-zoom-attendance-btn`). Before upload: upload icon, "Not uploaded yet". After: view icon + "N attended".
- Disabled, with a tooltip, when the zoom call has no id (saved before ids existed: "Save this workshop's Challenges once,
  then upload") or while people are still loading.
- Dialog (new standalone component, light dashboard look like Enroll, hook prefix `zat`): choose file → results (counts,
  filter All / Below 100% / 100%, pick per row) → "Upload N people". Saved zoom calls open view-only: count, who/when,
  link to the sheet, list of people.
- The dashboard reads `zoomattendance` from the settings doc it already reads for access (no new listener).
- Permission: new grantable dashboard action "Zoom attendance" (workshop-access.model.ts + its unit spec). Dashboard
  admins get it automatically; others when ticked in Settings → Dashboard access.

## Files
- NEW src/app/New-Workshop/workshop-dashboard/zoom-attendance-dialog/: zoom-attendance-dialog.component.{ts,html,css},
  zoom-attendance.ts (matcher + sheet reader), zoom-attendance.unit.spec.ts.
- workshop-dashboard.component.{ts,html,css}: the button, opening the dialog, reading saved attendance.
- workshop-access.model.ts (+ unit spec): the new action key.

## Tests
- Unit: matcher (email 100, name scores, header detection, brackets, duplicates, enrolled-only, both sources).
- Hub (new file workshops/workshop-dashboard-zoom-attendance.spec.ts, emulator): a seeded zoom call + enrolled people
  with distinct names; upload a generated .xlsx with 100% / partial / no-match / not-enrolled rows → pick → Upload →
  assert the saved profileids, the sheet in the Storage emulator, dashboard access still intact, the locked view on
  reopen, the "N attended" row, and that an actor without the action sees no button. Hub helper: a 2-column xlsx writer.
- Targeted runs only (this file + the dashboard communication spec that checks the zoom row).

## Notes for the operator
- Production Storage rules are not in git: check in the Firebase console that admins can write under `workshop/`.
- `ng s` points at production — try the upload on the emulator, not by hand on :4200.
- A saved upload can't be redone from the app (by design); a wrong sheet would need a manual delete of that key.

## Addendum (2026-12-15, after review — for the operator to confirm)
Two matching rules were refined after the code review (journal `2026-12-15-zoom-attendance-upload.md`):
1. **Email of one enrolled person + the exact name of ANOTHER** (someone joined on a family member's account) is no
   longer 100% for the email owner: it is 99 with both offered and "email and name differ", so the admin picks.
   An email shared by several people + an exact name only one of them has = 100% that one.
2. **Repeats**: a row is dropped as a rejoin only when BOTH its email and its name repeat. Rows sharing an email with a
   different name are kept; a "-" / "N/A" in column B is not an email.
