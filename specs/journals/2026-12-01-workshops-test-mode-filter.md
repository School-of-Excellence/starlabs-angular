# Journal — /workshops: Test mode filter, Active by default (2026-12-01)

Operator: "one more filter as test mode … show test mode workshops only", then "by default show active workshops only".

## What changed (`src/app/New-Workshop/workshops/`)
- `WorkshopStatusFilter` gains `'testmode'`; `isTestModeWorkshop(w)` = root `testmode === true` (the field Settings →
  Mode & visibility saves onto the workshop document). `filterWorkshops(…, 'testmode', type)` keeps only those,
  whatever their live or completed state, and still combines with Type.
- Status row: a **Test mode** chip (`wor-status-filter-testmode`, orange dot) after Completed.
- Every row of a workshop in test mode carries an orange **Test mode** tag beside its title (`wor-testmode-chip`),
  next to the green Active tag when both apply — so test-mode workshops are recognisable in any view.
- `statusFilter` now starts at `'active'`: the list opens on live, not-completed workshops.
- Unit: `workshops.filters.spec.ts` 11/11 (four new Test mode cases).

## Why it is a Status option, not a separate switch
- The operator asked for "show test mode workshops only" — an exclusive view, like Completed. A separate toggle
  combined with Active would hide test-mode drafts (they are usually not live), which is exactly what one wants to find.

## Hub
- The Active default would break every hub spec that opens /workshops and looks for an inactive or completed workshop.
  They now call `showAllWorkshops(page)` (clicks All) right after the visit — a no-op on app branches that still open
  on All, so the hub stays safe to push before this lands.
- The default-Active and Test mode cases now live in `workshops/workshops-list-redesign.spec.ts` (WLR-01, WLR-02), the
  redesign's own file, so the hub-ahead guard skips only it on branches without the new hooks.

## Pending
- Push the hub (after the operator's word) and these app files with the operator's next commit.
