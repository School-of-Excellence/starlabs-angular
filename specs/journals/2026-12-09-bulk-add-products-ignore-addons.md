# 2026-12-09 — Bulk Add Products: add-on purchases are not journeys

File: `src/app/Participants Profile Management/participants-analytics/bulk-add-products/bulk-add-products.component.ts`
(+ new `bulk-add-products.unit.spec.ts`). The dialog is opened from both Participant Analytics and Participant Intelligence.

## Problem (operator)
- In **Auto from journey** package mode, participants who bought an add-on as a separate sale showed as
  **"Multiple active journeys"** and were not given a package.
- The products added here never go to add-ons, so add-on purchases should not count.

## Cause
- `resolveAutoPackages()` counted every `participantjourneyproduct` doc whose `journeystatus` is initiated, ongoing or completed.
- An add-on sale is its own doc with `journeytype == 'addons'`. The onboarding pipeline and the Watson profile flow already use that field.

## Change

| Where | Change |
|---|---|
| New exported `countsAsActiveJourney(purchase)` | Active status **and** `journeytype !== 'addons'`. |
| `resolveAutoPackages()` | Uses it in place of the inline status check. |

Why this rule:
- Docs without `journeytype` (older purchases) still count, as before.
- Only add-ons are dropped. Upgrade, new and the other journey types are unchanged.

## Verification
- `tsc -p tsconfig.app.json` clean.
- New unit spec 3/3: the active statuses count; add-ons don't (1 journey + 2 add-ons → 1); inactive statuses don't.
- Production, read-only (:4200, Participant Intelligence):
  - Selected 25 active participants who have add-ons and opened the dialog in Auto mode.
  - **24 got a package automatically, and 0 were "Multiple active journeys".** 1 was "Journey has no matching package", which is unrelated.
  - Closed without adding anything.

## Revert guide (this screen only)
- Put back `const ACTIVE = ['initiated', 'ongoing', 'completed']` and `if (!ACTIVE.includes(x['journeystatus'])) return;` in `resolveAutoPackages()`.
- Delete `countsAsActiveJourney`, `ACTIVE_JOURNEY_STATUSES` and `bulk-add-products.unit.spec.ts`.

## Pending
- e2e: the `profiles` suite already has `bulk-add-products.spec.ts`. Before push, add a seeded participant with one journey plus one add-on, and assert they resolve rather than land in "Multiple active journeys".
- Operator's item "2." was empty in the request; not yet known.
- Nothing committed.
