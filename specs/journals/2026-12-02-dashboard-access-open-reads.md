# Journal — Dashboard access: reading is open, actions are ticked (2026-12-02)

Plan: `specs/plans/2026-12-02-dashboard-access-open-reads.md` (approved by the operator 2026-12-02).
This replaces Partial dashboard access (`2026-12-01-partial-dashboard-access.md`), which was built but never committed.

## What the operator asked
- Export, Participant progress, All Assignments, All Forms and All VideoAsk should not be restricted. When someone
  opens a dashboard, they get these.
- Full dashboard access stays as it is: everything.
- "This workshop" assigns only Send communication, Q&A, Diagnose, Enroll and Clear, per person, per workshop.
- **Follow-up answers:**
  - Extend stays a per-workshop tick.
  - The dashboard route's route config (authGuard) stays the outer gate.
  - "Move to next step" becomes its own tick. Only people with it (or Full) see the progress table's button column.
  - **Clear comes only from the Clear list**, which the operator keeps by hand in the shared document. Full
    dashboard access doesn't give it, and "This workshop" has no Clear option any more.

## The rules now (`workshop-access.model.ts`)
| Group | Actions | Who |
|---|---|---|
| OPEN_DASHBOARD_KEYS | Export, Participant progress (the list and a person's data), All Assignments, All Forms, All VideoAsk | everyone the `/workshop_dashboard` route config lets in |
| GRANTABLE_ACCESS_KEYS | Send communication, Q & A, Diagnose, Enroll, **Move to next step** (new `movenext`), Extend (evergreen only) | Full dashboard access, or a tick on that workshop |
| CLEAR_LIST_ONLY_KEYS (Clear) | Clear | only `static meta data/Workshop Admin`.`clearworkshop`, kept by hand: every dashboard. Never Full, never a tick: a stored `clear` tick gives nothing, and the next save drops it |

- **Lock-out removed:** `isLockedOut` and the dashboard's "You do not have access to this dashboard" screen
  (`wdash-no-access`) are gone. Nobody past the route gate is locked out now.
- **`isPartial` ("Limited access")** now means anyone not on the Full list.
- **`readGrants` keeps only grantable keys.**
  - A stored tick for an open action (for example the seed's `export`) is ignored.
  - `normaliseGrants` drops it on the next save of that workshop's Dashboard Access, so no bulk data change is needed.
- **Move to next step (`movenext`):**
  - It gates `visibleColumns` (the `action` and parked `assignment` columns), `moveParticipantToNext` and
    `reviewAssignment`.
  - Participant progress now covers only viewing: the list, clicking a row, and the person menu.
- **Settings → Dashboard Access:**
  - back to three shared lists;
  - the old "Only the people picked can open this dashboard" state line now reads "Everyone who opens the dashboard
    can read and export", followed by the five open actions by name (new hook `ws-access-open-note`; the
    `ws-access-state` wrapper hook is kept because three hub specs wait on it);
  - "This workshop" and its legend list only the 7 grantable actions.
- **Partial removed everywhere:** model, service, Settings picker, and `workshop-access.partial.unit.spec.ts`.

## Why these choices
- **Viewing stays open, Move next gets a tick:** Move next is the one data-changing action inside Participant
  progress. All Assignments / All Forms / All VideoAsk open their items read-only (`readonly: true`), so they're safe
  to leave open.
- **Old ticks ignored, not migrated:** migrating them would add nothing, because everyone already has those actions.
- **A Participant progress tick doesn't become Move next:**
  - The operator wants Move next given explicitly.
  - Anyone who relied on an old Participant progress tick to move people on needs the new tick.
  - Full admins are unaffected.
- **The Clear list now means every workshop**, because everyone can open every dashboard. It still adds only Clear.
- **Clear is the list only:** a per-workshop Clear tick was allowed from 2026-11-12 to 2026-12-01. Production had no
  stored Clear ticks (checked read-only), so nothing is lost. Settings says "Clear is given separately by an
  administrator, not here", without naming the field.
- **Keeping `ws-access-state`:** the clear-access and Q&A specs keep working, unchanged, on app branches either side
  of this change. The new `ws-access-open-note` is the hook that gates the rewritten spec files.

## Hub (starlabs-e2e-tests, committed by me; push on the operator's word)
- **Deleted:**
  - `workshop-dashboard-partial-access.spec.ts` (WPA);
  - `setWorkshopPartialList`;
  - `partialDashboard` in `workshopAdminLists`;
  - `wsAccessKeys` (unused).
- **`workshop-dashboard-access.spec.ts`, rewritten for the new rules and gated on `ws-access-open-note`:**
  - WDA-02: limited (no ticks for them) sees All Assignments / Forms / VideoAsk, Participant Data, the pdata and
    submissions links, both exports, and no Move next column.
  - WDA-03: the person menu is open.
  - WDA-04: W_ACTIVE (no ticks) opens with "Limited access" and export; Q&A ticked on W_DASH doesn't carry over, and
    none of the ticked actions show.
  - WDA-09: the admin sees the Move next column.
  - WDA-10: the open note, a legend with only ticked actions, and the stored `['qanda','export']` shown as one tick.
  - WDA-11: the save stores the ticked Diagnose + Move to next step, and drops limited's stored `export`.
  - New WDA-16: a `movenext` tick shows the column on W_DASH and not on W_ACTIVE.
- **`workshop-dashboard-clear-access.spec.ts`:**
  - WCA-05: the Clear list gives Clear on W_ACTIVE too, with a negative check after removal from the list.
  - WCA-06: the save drops `export`.
  - WCA-01 checks the open note (gating).
- **Clear is the list only:**
  - WCA-04: a stored Clear tick gives no Clear, and the same person on the list gets Clear.
  - WCA-01 checks the "given separately" note.
  - WDA-10: neither the legend nor the row has a Clear tick.
  - WPT-04b: it now proves the page rendered with the Q&A button instead of the tick's Clear button, so it holds on
    either side.
- **WSQ-01/02:** a save keeps limited's `['qanda']` and drops the stored `export`. The file is gated on
  `ws-access-open-note` (I missed this in the first audit; the first run caught it).
- **Moved into WDA, the old rule removed:**
  - WAX-02 (export needed both rights);
  - WDR-04 (no pdata / submissions links for limited);
  - WDP-04 (name as plain text without participant progress).

## Runs
- Unit: 414/414 (access, settings, dashboard).
- Readiness: MATCHED, 1,849 selectors.
- e2e: see the end.

## Production (read-only checks, 2026-12-02)
- **Clear:** 3 people are on the Clear list (Nandakumar M, Balaji Siva, Vignesh S), all also on Full. No workshop has
  a Clear tick.
- **Partial:** `workshopdashboardpartial` was never saved.
- **Dashboard Access settings:** 7 `workshopsettings` docs, 6 with ticks.
- **Move next:** 16 person-workshop entries hold the old `participantprogress` tick. They keep viewing
  progress but lose Move next until "Move to next step" is ticked. **Operator decision (2026-12-02): leave it**: no
  carry-over in code or data, and admins re-tick whoever should move people on.
