# Journal — Partial dashboard access (2026-12-01)

> **SUPERSEDED 2026-12-02, never committed:** the operator replaced Partial with open reading for everyone plus
> per-workshop ticks — see `2026-12-02-dashboard-access-open-reads.md`. Partial's code, Settings picker, unit spec and
> hub WPA spec were removed.

Operator: beside Full dashboard access, Workshop editing and New users screen, add **Partial dashboard access**:
like Full (every workshop), but no Send communication, Q&A, Diagnose, Enroll …; only Export, Participant progress,
All Assignments, All Forms, All VideoAsk. People in Full cannot be picked in Partial; people in Partial can be picked
in Full.

## What landed
- `workshop-access.model.ts`: `WorkshopAdminLists.partialDashboard` (stored as
  `static meta data/Workshop Admin`.`workshopdashboardpartial`), `PARTIAL_DASHBOARD_KEYS`, and `WorkshopAccess` takes
  the partial list (5th argument): `isPartialAdmin`, `can()` gives those five keys on every dashboard, the person is not
  locked out, and the dashboard labels them "Limited access". Unit: `workshop-access.partial.unit.spec.ts` (7) +
  the existing model spec, 19/19.
- `workshop-access.service.ts`: `saveAdminLists` writes the partial list (minus anyone on the full list);
  `accessFor` passes it to `WorkshopAccess`.
- Settings → Dashboard Access: a fourth picker (`ws-access-partial-*`) in a 2×2 grid (Full | Partial, Editing | New
  users); the banner says "four lists"; the summary reads "N full · N partial · N people".

## Why
- **Full wins, everywhere.** The partial picker leaves full admins out; picking a partial person into Full moves them
  off Partial (`toggleAdminList`); a save drops anyone on both; and `WorkshopAccess` treats a person on both as full.
  Data entered by hand on both lists therefore can never narrow a full admin.
- **Partial adds, never subtracts.** A partial person can still be given more on one workshop under "This workshop"
  (e.g. Q&A there); the five keys come on top of whatever that workshop grants.
- **Clear is unchanged:** still only the clear list or the workshop's own tick. Extend is not in the five.

## Hub
- `workshops/workshop-dashboard-partial-access.spec.ts` WPA-01 (picker leaves admins out; Full moves a person off
  Partial; Save writes `workshopdashboardpartial` and leaves the full list) and WPA-02 (on no list → no access; on the
  partial list → W_ACTIVE opens with Export and the three sections, no Communication / Q&A / Diagnose / Enroll /
  Clear, "Limited access"). Helpers `setWorkshopPartialList`, `workshopAdminLists().partialDashboard`.
- Targeted run: the new spec + `workshop-dashboard-access` + `workshop-dashboard-clear-access` 24/24. Gate: all
  selectors present.

## Pending
- Operator commits; hub push on the operator's word. Firestore rules must allow admins to write the new field
  (same document as the other three lists).
