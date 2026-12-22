# Journal — workshop dashboard: Export Excel on All Assignments (2026-11-26)

Operator ask: All Forms has an export; give All Assignments the same.

## What landed
- `wdash-export-assignments` ("Export Excel") in the All Assignments header, shown when the person can both export
  and see all assignments (`canExportAssignments` = `export` + `allassignments`, as the forms sheet needs `export`
  + `allforms`). Disabled while exporting or when there are no assignments; asks before downloading.
- `exportAssignmentsToExcel()` → `workshop-assignments-<title>-<date>.xlsx`, one sheet per assignment, one row per
  participant the section lists (completed / in review / rework):
  Name · Email · Status · Completed on · Answer (a typed answer) · Files (how many uploaded) · Previous submissions ·
  Completion notes (counts) · then, for a form-type assignment, one column per question read from its
  `formsByClient` submission (firestore-forms), as the forms sheet does.

## Why
- Counts for files, previous submissions and notes, not their contents: uploads are Storage paths after the
  signed-URL migration (useless in a spreadsheet), and the dashboard cards show the same counts.
- Questions are collected across every submission in list order (the forms sheet takes only the first
  submission's), so a participant who answered a question the first one skipped still gets a column.
- Names come from the current profile map after `newUserDataReady`, exactly like the forms sheet.

## Verified
- `ng build --configuration development` clean. Not yet run in a browser or covered by e2e.

## Pending
- Hub e2e before push: a world with a typed answer, an upload with a previous submission and a note, an
  in-progress negative control, and a person without the export right; read the download with a small xlsx reader
  (the hub has none — `workshops/support/xlsx-mini.ts` only writes).
