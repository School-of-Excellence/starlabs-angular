# 2026-12-18 — Pull from surya-development: hero event, product funnel approve + sales panel, B!G finance health

Source: `origin/surya-development` at `9f962883` (2 Dec). Operator picked all five components.

## How it was merged, and why
Our copies were unchanged since Surya's branch point (`60203095`), but Surya's copies were built on older files: taken
whole they would have removed fixes made on our side during earlier pulls (see 2026-11-05 and 2026-11-19 pulls). So each
file is a three-way merge that applies only Surya's NEW edits:
- Events files: base = Surya's version at `6ca7e600`, the commit our 2026-11-19 pull took.
- B!G leaderboard: base = `aedaf1bc^`, so only Surya's commit `aedaf1bc` (24 Nov) is applied. Surya's 31 Oct big-ladder
  commit is still not taken: it only reverted our hooks and the undated-cohort fix (as the 2026-11-19 journal says).

Two conflicts, both in the product funnel:
- `segmentRows` filter: kept our `financeMatches` and added Surya's `ctaFilter` (Surya's line had dropped Finance again).
- New "Event insights" button beside Edit event: taken, with the hook `pf-insights-toggle` added.

## What came in
| # | Screen | Change | Data |
|---|---|---|---|
| 1 | Event CTA config | "Hero event message" field (`ecta-heroeventmessage`) | Saved with the other CTA messages |
| 2 | Update event detail | Save needs exactly one product marked hero; an image already gone from Storage no longer blocks the save | No new reads or writes |
| 3 | Participation confirmations list | Edit hidden for queue events | None |
| 4 | Product funnel | Approve pop-up per sub-event with a delivery type each; hero-event check before approving; Event insights side panel with sales conversions (add-on / upgrade / continuity) | Approve writes `event participation request` (approved, or a new approved doc) and `participantsproduct` (`initiated`, `deliverytype` per sub-event) in batches; more reads of `event participation request`, `participantsproduct`, `big cohorts` |
| 5 | B!G leaderboard | Finance health counts and filter (good: regular / fully paid; at risk: banned / late / defaulted / locked / discontinued); Extended Life Impact tab in the side panel | New read of **`atc_alpha` in `firestore-atc`** (`specialistinvolved` array-contains, sums `extendedlifeimpact`) |

## Kept from our side (checked after the merge)
No-show segment, selection rules (`selectionMode` / `isSelectable`), Finance and Customer status filters, `epc-copy-link`,
`pf-bar-finance`, `pf-table-row-select`, all 57 `bld-*` hooks, the undated-cohort sort fix.

## Changed on our side after the merge (for tests and the ATC rule)
- **B!G leaderboard reads ATC only on its tab.** Surya's panel read `atc_alpha` every time a participant's panel opened. It now
  reads when the Extended Life Impact tab is shown (`showImpactTab()`, once per opened participant; the number shows "…" until
  then). Clicking the Life Impact cell in the table opens that tab directly, so behaviour there is the same.
- **Hook fixes:** the new tab had the Level tab's id; it is `bld-side-tab-impact` now, and its number `bld-impact-years`.
- **Hooks added to Surya's new controls:** `pf-insights-scrim`, `pf-insights-close`, `pf-insights-addon`, `pf-insights-upgrade`,
  `pf-insights-continuity`, `pf-us-close`, `pf-us-search`, `pf-us-search-clear`, `pf-us-col-all`, `pf-us-cell`, `pf-us-cancel`,
  `pf-us-proceed`, `bld-fin-good`, `bld-fin-atrisk`, `bld-cell-extended-impact`. A commented-out duplicate of the Addon number
  was deleted. Hub registration: `specs/journals/2026-12-18-pull-sashong-surya-hooks.md` in the tests repo.

## Fix after the first CI run (EPC-02 failed)
- **Approve from "Not requested" never worked in Surya's version.** For a participant with no earlier request the request
  object had `productRef` (capital R) and no `profileid`; `runApprove` writes `productref` / `profileid`, so both were
  undefined and Firestore rejected the whole batch. Every such approval failed. The object now carries `profileid` and
  `productref` (it keeps `productRef` for the `ActionMap` type).
- **The failures dialog and Retry:** `failed` holds request objects, but the dialog listed names by id and Retry passed the
  array where a per-participant map is expected. They now use the participant ids and rebuild the map.
- Revert: undo the `arenaObject` line in `approveSelected` and the `failedPids` / `retryMap` lines in `runApprove`.

## Not done yet
- e2e: all new hooks are registered (fixme blocks), none is driven by a case yet.
- Type check passes. Not opened in a browser, no suites run.

## Revert guide (per screen)
Each file can be restored on its own: `git checkout <commit before this pull> -- <file>`.
- **1 Event CTA config:** `src/app/Events/event-list/event-cta-config/event-cta-config.component.{ts,html}`.
- **2 Update event detail:** `src/app/Events/event-list/update-event-detail/update-event-detail.component.ts`.
- **3 Confirmations list:** `src/app/Events/event-participation-confirmations/event-participation-confirmations.component.html`.
- **4 Product funnel:** `src/app/Events/event-participation-confirmations/product-funnel.component.{ts,html,css}`. Restoring
  these also brings back the old one-step approve.
- **5 B!G leaderboard:** `src/app/big/big-ladder/big-ladder.component.{ts,html,css}`.
- 2 and 4 both enforce the hero product; reverting one leaves the other's check in place.
