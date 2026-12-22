# Plan — Workshop dashboard: small progress summaries instead of 92 MB of progress docs

Status: **DRAFT, awaiting operator approval** (2026-12-01). Nothing below is built yet; nothing touches production until
the operator says so, step by step.

## Why

Measured on production (dashboard console line, 1,175 enrolled):
`shown after 5.1s · progress in after 52.7s · … · progress doc ~81 KB (detail page ~7 KB, challenges ~73 KB) ≈ 92.5 MB`.

- The page now shows at ~5 s (2026-12-01 fix), but every progress figure, the table and the challenge overview wait
  23–53 s for the `participant workshop` (PW) listener to download ~92 MB.
- ~73 KB of each doc is the person's own copy of the workshop's `challenges` (headings, descriptions, form / video
  data…). The dashboard needs only the **statuses** inside it. Firestore cannot download part of an array, and leaving
  out `detailpage` saves only ~9%, so the browser cannot fix this alone.

## What

A Cloud Function keeps one **small summary doc per PW doc** with only what the dashboard's live views read
(~3–5 KB → ~5 MB for this workshop, about 20× less). The dashboard listens to the summaries and reads a full PW doc
only when one person is opened or something is written. If the summaries are missing or incomplete for a workshop, the
dashboard silently uses today's full listener.

### 1. Summary doc — collection `participant workshop summary`, doc id = the PW doc id
Same field names and shapes as the PW doc, so the dashboard's existing code reads it unchanged:

| Field | From the PW doc | Used by |
|---|---|---|
| `profileid`, `workshopref` (DocumentReference) | same | map key, the `where('workshopref','==',ref)` query |
| `participantworkshopref` | the PW doc's ref | on-demand full reads |
| `platform_name`, `cohortparticipant`, `workshopcategory` | same | platform stats, category / cohort |
| `evergreenaccessto.extendworkshop[]` → `{created, extenduntill}` | same | evergreen Completed / Extended, Extend |
| `challenges[i]` → `{type, status, heading, subheading, title, challenges[j]}` | same index order and length; `null` stays `null` | progress %, current step, challenge statistics, labels |
| `challenges[i].challenges[j]` → `{type, status, completed, platform_name, name, title, assignmenttype, submissionformat, hasResult, assignmentResultCount, oldResultCount, completionNotesCount}` | step fields; the counts and `hasResult` are derived (`!!result \|\| !!assignmentresult`) | glance (last completed), All Assignments / Forms / VideoAsk headers |
| `schema: 1`, `updated` (server time) | — | the dashboard checks the schema version |

**Never stored:** `detailpage`, step `description`, `result`, `assignmentresult`, `quizResults`, `oldresult[]`,
`contentref`, `reviewid`, `formid`, text answers, file URLs. These are read from the full doc on demand.
**No precomputed progress %:** zoom-call completion and category access come from the live workshop doc, so progress
stays computed in the browser from the raw statuses (as today).

### 2. Cloud Function — `participantworkshop_summary` (starlabs-cloud-function, its own component file)
- `onDocumentWritten('participant workshop/{docid}')`, v2, default region (as the other Firestore triggers).
- **Delete** → delete the summary. **Create / update** → re-read the PW doc (so out-of-order events converge on the
  latest state), build the summary, and **skip the write if it equals the existing one**. One `triggerFunction` workshop
  save rewrites all ~1,175 PW docs, and most of those writes don't change a status.
- Writes only to the summary collection: no write-back to `participant workshop`, so no trigger loop.
- Added to `functions/index.emulator.js` and to `functions-manifest.json` so the hub's emulator runs it.
- Cost per PW write: 1 invocation, 1 read, at most 1 small write. Participants write about 2× per activity.

### 3. Backfill — one-time script `scripts/backfill-participant-workshop-summary.js` (CF repo)
- Admin SDK, **dry-run by default**, `--project`, optional `--workshop <id>`, batches of 400, resumable, prints counts.
- Run on starlabs-test first, then staging. **Production is run by the operator**: per CLAUDE.md, Claude uses the
  production service account read-only.

### 4. Dashboard — source selection, with a silent fallback
- At load, two `count()` queries off the shared connection (Lite): PW docs and summaries for this workshop.
  - **They match** (allowing one recount for a live enrolment) → listen to the summaries. A summary with the wrong
    `schema` is ignored.
  - **They don't match, a count fails** (e.g. no read rule yet) or no summary has the right schema → today's full
    listener.
  - The chosen source goes into the console line. No `console.error` on this path: the hub's console guard fails on it.
- **Full PW doc read on demand** (never from the summary):
  - **Participant Data** (one person): a single-doc listener.
  - **Move next:** read the full doc **in a transaction** before rewriting `challenges`. Writing from a summary would wipe
    every field the summary lacks. This also closes today's race with the participant's own writes.
  - **Expanding an All Assignments / Forms / VideoAsk card,** and their Excel exports: read the full docs of the people
    involved, in batches of 30.
  - **Assignment review and Extend** already read the full doc or use `arrayUnion`. No change.
- Everything else (progress, table, cards, glance, challenge overview, side panels, CSV export) works unchanged on the
  summary data.

### 5. Security rules (Firebase console — not in any repo)
`participant workshop summary`: **read** for the same users who can read `participant workshop`; **no client writes**
(the Admin SDK bypasses rules). This is needed in starlabs-test, staging and production. Until a project has the rule,
`count()` fails there and its dashboards keep using the full listener.

## Tests

- **Cloud Function:** unit tests for the summary builder:
  - a `null` `challenges` array;
  - empty steps kept as `{}` so indexes stay aligned;
  - the counts and `hasResult`;
  - unchanged input → no write;
  - delete.
- **Hub (`starlabs-e2e-tests`):**
  - Export the trigger in the emulator.
  - Seeds that write PW docs wait for their summaries (poll the counts).
  - A new spec file, so the hub-ahead guard doesn't skip existing files, covering:
    - the summary source is chosen when the counts match;
    - the fallback when a summary is missing;
    - Move next keeps every non-summary field (WS-12 checks only one step today);
    - Participant Data shows the full doc;
    - All Assignments card contents come from the full docs.
  - Rerun the dashboard spec files (82 tests today).
- **Local:** the functions emulator fails with "functions.config() has been removed in firebase-functions v7" because
  the local firebase-tools 14.4.0 is too old (CI pins 15.36.0). Upgrade the local firebase-tools before the e2e work.

## Rollout (each step waits for the operator)

1. **Cloud Function:** component, emulator export and manifest. Pushing to `development` deploys it to starlabs-test.
2. **Hub:** seeds, waits and the new spec.
3. **Console read rule:** starlabs-test.
4. **Backfill:** starlabs-test. Check that a starlabs-test dashboard picks "summary" and the numbers match the full
   listener.
5. **App:** with the fallback. Production keeps the full listener until steps 6–7.
6. **Production:** deploy the function (manual workflow run), add the console rule, then the operator runs the backfill.
7. **Production check:** the console line says "summary". Measure `progress in after`.

**Rollback at any step:** delete the read rule, or the summaries. The dashboard falls back to the full listener by
itself.

## Risks and open points

- **Lag:** a summary updates about 1–2 s after its PW doc, so live figures trail by that much.
- **Every writer** goes through the trigger, including the Flutter apps (`workshop`, EiFlix mobile, the older
  Breakthroughs app), the legacy `/workshopold` screen and the `workshopconfiguration` fan-out. Nothing in those apps
  changes.
- **Labels:** the summary keeps each person's own copy of the headings and names, so labels look exactly as today.
- **Open: card text in the list view.** Do any All Assignments cards show typed text answers before they are expanded?
  If yes, either add a short preview to the summary or accept a read when the section opens.
- **Repo copies:** `starlabs-cloud-function` (the hub's symlink target) is a shallow clone at 2026-10-04, and
  `cloud-function` is the newer `nanda-development` checkout. Build in the right one; the operator to confirm which.
- **Seen in passing, not in scope:** `/formtemplateworkshop` has no `authGuard`, and it writes any PW doc path given in
  its query string.
