# Plan — Dashboard access rework: the reading actions are open to everyone, the other actions are ticked per workshop (2026-12-02)

Status: APPROVED by the operator 2026-12-02 (Extend stays a per-workshop tick; the route config stays the outer gate).

## The rules after this change
1. **Who can open a dashboard: unchanged.** The route config for `/workshop_dashboard` (`authGuard`, roles/profiles)
   decides. Anyone it lets in can open every workshop's dashboard. The "no access" screen goes away.
2. **Open to everyone who opens a dashboard:**
   - Export;
   - Participant progress;
   - All Assignments;
   - All Forms;
   - All VideoAsk.
3. **Full dashboard access (shared list): everything, as today.** Clear is still not included: it comes only from the
   Clear list or the workshop's own Clear tick.
4. **This workshop (per person, per workshop):** only these ticks:
   - Send communication;
   - Q&A;
   - Diagnose;
   - Enroll;
   - Clear;
   - Extend workshop access (evergreen workshops only).
5. **Partial dashboard access is removed completely**: the list, the picker, the stored field and its tests.

## Consequences to accept
- Anyone the route config allows can export the people, progress and submissions of **every** workshop, emails
  included.
- **The Clear list:** it still means "Clear on every dashboard the person can open". Since everyone can now open every
  dashboard, a Clear-list person has Clear on every workshop.
- **Old ticks:** workshops may already have Export / Participant progress / All Assignments / All Forms / All VideoAsk
  ticks stored. They are ignored, and they are dropped the next time that workshop's Dashboard Access is saved. No bulk
  data change.
- **"Limited access":** the dashboard shows this label for everyone who is not on the Full list.

## App (starlabs-angular; the operator commits and pushes)
- **`workshop-access.model.ts`:**
  - two key groups: OPEN (the 5) and TICKABLE (the 6);
  - `can()` is true for an OPEN key for everyone;
  - the lock-out is removed;
  - `readGrants` keeps only TICKABLE keys;
  - everything Partial is removed;
  - the header comment is rewritten, because "nothing is open by default" is no longer true.
- **`workshop-access.service.ts`:** the Partial read and write are removed; the shared document goes back to three lists.
- **Settings → Dashboard Access:**
  - remove the Partial picker, so there are three lists again;
  - fix the banner text;
  - "This workshop" shows only the 6 ticks, and "All" ticks those 6;
  - the "Nobody has been picked, so this dashboard is closed to everyone" line is replaced with a note that everyone
    can export and read. That note gets a new hook (`ws-access-open-note`), which lands with the change so the hub
    gate can tie the changed specs to this build.
- **Dashboard:**
  - remove the locked-out screen and its early return;
  - the existing `can()` checks stay as they are.
- **Unit tests:**
  - update `workshop-access.model.spec.ts`;
  - delete `workshop-access.partial.unit.spec.ts`;
  - new cases: open keys for a person with nothing; ticks limited to the 6; old ticks ignored.
- **Production (read-only check first):** does `static meta data/Workshop Admin` hold a `workshopdashboardpartial`
  field? If it does, I ask you before removing it (with a backup).

## Hub (starlabs-e2e-tests; I commit, and push only on your word)
- **Delete:**
  - `workshop-dashboard-partial-access.spec.ts` (WPA);
  - `setWorkshopPartialList`;
  - `partialDashboard` in the lists helper.
- **Rewrite for the new rules:**
  - WDA-02 and WDA-04: a person with no ticks opens the dashboard with the 5, and has none of the 6, as the negative
    control;
  - WDA-01, WDA-03, WDA-10, WDA-11, WDA-12;
  - WCA-05;
  - WSQ-03;
  - WAX-02 (All Assignments export).
- **Audit the 5 other specs that log in as the limited user:** live, person-tags, glance, side-person, redesign.
- **New cases:**
  - a Q&A tick on one workshop gives Q&A there but not on another workshop;
  - Settings lists only the 6 ticks;
  - stored old ticks for Export etc. are not shown, and a save drops them.
- **Targeted runs only** (the access, clear, Q&A, assignments-export and audited specs), then the readiness gate.

## Order
1. App model + Settings + dashboard.
2. Unit tests.
3. Hub specs.
4. Targeted e2e runs and the readiness gate.
5. A journal (`specs/journals/2026-12-02-dashboard-access-open-reads.md`), and the Partial journal marked as
   superseded.
6. You commit and push starlabs-angular. Partial is currently uncommitted, so wait for this change before pushing;
   otherwise Partial ships.

## Amendment (operator, 2026-12-02, during implementation)
"Participant progress" also gated the progress table's Move next button, which changes data. On the operator's
answer, viewing progress stays open, and **Move to next step** (`movenext`) is a new per-workshop tick, included in
Full. The Move next column shows only for people who have it. So "This workshop" has 7 ticks: Send communication, Q&A,
Diagnose, Clear, Enroll, Move to next step, Extend.

## Amendment 2 (operator, 2026-12-02): Clear is the Clear list only
Full dashboard access never gives Clear, and "This workshop" has no Clear option. The operator gives Clear by hand
in the shared document's Clear list. A Clear tick stored on a workshop gives nothing, and the next save drops it.
"This workshop" therefore has 6 ticks: Send communication, Q&A, Diagnose, Enroll, Move to next step, Extend.
