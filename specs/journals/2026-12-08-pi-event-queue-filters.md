# 2026-12-08 — Participant Intelligence: event & queue filters behind Fetch

Plan: `specs/plans/2026-12-08-pi-event-queue-filters.md` (approved by the operator 2026-12-08).
File: `src/app/Participant Intelligence/participant-intelligence/participant-intelligence.component.ts` (+ its `.unit.spec.ts`).

## What changed

| Where | Change |
|---|---|
| Event section | Switch is now **Attended · Requested · Confirmed**. Requested = request `status == 'requested'`. Confirmed stays `approved` only (operator choice). |
| Filter rail | **One universal Fetch button** at the top of the rail (operator: "keep the fetch button universally, so there will be no confusion"). It loads everything the current filter needs from outside participant metadata in one click (events, queue tokens, product subscription), shows what it would load ("1 event, queues"), then reads "Data fetched · Refetch". Per-section buttons were removed; sections only say "Press Fetch at the top of the filters to apply". |
| Event data (on Fetch) | For the events the section names: requests (all statuses), `e-ticket eligibility`, `big cohorts` (eventref + arena eligibility cohorts), `event zones`, `event participant zones`, `arena events`, and `participantsproduct` holders of each child arena's product. |
| New Details groups (after Fetch) | **Venue fee** (Paid / Not paid / Exempted), **Cohort**, **Zone** (+ No zone), **Child event** (‹arena› · Eligible / · Not requested). |
| Queue section | The page-load `queue_token` read moved behind the rail's Fetch. **Live** mode adds a **Stage** list (from `queue generation.stages`, matched on `currentstage`). Completed clears ticked stages. |
| Product subscription | The current filter's `participantsproduct` read moved behind the rail's Fetch too; not fetched = not applied, chip "(fetch to apply)". Saved filters' product subscriptions still auto-load, so their counts stay right. |
| Last event attended | New columns **Last event attended** / **Last event date** and a filter section (event options + "Attended between" range). Built from `productevent` + event `start_date`, so there are no API calls. |
| Saved filters | `searchquery.pifilter` gains `venuefee, eventcohorts, eventzones, childevents, queuestages, lastevent, lastEventRange`, and `eventStatus` may be `'requested'`. Older saves load unchanged. |

## Why

- **Why one universal button:** per-section buttons left the operator unsure which section still needed a fetch. One bar that lists what is missing removes that.
- **Why Fetch and not auto-load:** each event / queue part lives outside `participant metadata`. Loading on every tick fired queries per click, and the operator asked for one explicit button.
- **Why an unfetched group is *skipped*, not "matches nobody":**
  - Before this, Confirmed narrowed to nobody until its auto-load finished, and the queue filter matched nobody until the page-load read finished.
  - With an explicit button, the table must not silently empty while the operator is still picking.
  - `groupReady()` drops such a group from `applyFilters`, and its chip says "(fetch to apply)".
  - Saved-filter counts show "—" until fetched (same `audienceCounts` null rule as before).
- **Why the child-event buckets copy the funnel:** "Eligible" must mean what the event-confirmation screen calls eligible (`product-funnel.participantBucket`). It is ported as the pure `childEventBucket()`, so the two screens agree and it is unit-tested. "Not requested" = holds the arena's product (`participantsproduct.status == null`) with no request for that `arenaeventid`.
- **Why venue fee ignores revoked / unattended requests:** those requests are over, so a stale "paid" on one shouldn't count. No eligibility doc = Not paid (the funnel's rule).
- **Why Details AND with the event switch:** every filter narrows, as everywhere else on this screen. So Details refine *the switch's people* (e.g. Requested ∩ Paid). Child "Not requested" therefore needs a switch that includes those people. This is flagged to the operator as a possible follow-up.
- **Why Last event uses `productevent`:** it is already on every row, so no extra query. The date is the event's `start_date` (productevent has no attendance date).

## Found / surprised

- The operator's `ng serve` on :4200 points at **production** (`fir-sample-aae4a`, `environment.development.ts`). The feature is read-only. Browser verification needs the operator's sign-in, and saving a filter there would write prod `searchquery`, so that step was not run.
- Requests with no `eventref` to an `event collection` doc (queue events) aren't covered. PI's Event list is `event collection` only.

## Verification

- `tsc -p tsconfig.app.json` clean; `ng build --configuration development` clean.
- Unit spec: **147/147** (the product-sub case now expects "not applied before Fetch" plus the chip suffix) (11 new cases: requested, fetch gate, venue fee, cohort/zone, child buckets, merge, queue stage, last event, signature + saved round-trip). Four existing cases were updated for the Fetch gate (ctx gains `fetchedEvents` / `queuesLoaded`).
- Browser (operator's :4200 → prod, read-only, no filter saved):
  - Ticking Requested + B!G Accelerator Oct 2026 + a completed queue made no calls; the bar read "Fetch · 1 event, queues" and the table stayed at 3,530.
  - One Fetch loaded both (1 of 3,530) and the Details sections appeared.
  - Picking a product subscription gave "Fetch · product subscription" and a "(fetch to apply)" chip; Fetch applied it.
  - Removing a chip re-counted instantly, and Refetch worked.
  - Earlier checks (venue fee, zone, cohort, child, stage, last event) are unchanged.
- e2e (`profiles` suite in starlabs-e2e-tests): **not written yet**. Required before push (new hooks below).

New hooks (prefix `pi-`): `pi-filter-event-requested`, `pi-filter-fetch-bar`, `pi-filter-fetch`, `pi-filter-fetch-needs`, `pi-filter-fetching`, `pi-filter-fetched`, `pi-filter-refetch`, `pi-filter-fetch-idle`, `pi-filter-fetch-error`, `pi-filter-event-needs-fetch`, `pi-filter-queue-needs-fetch`, `pi-filter-lastevent-range`, `pi-filter-lastevent-from`, `pi-filter-lastevent-to`, `pi-filter-lastevent-search`.

## Revert guide (this screen only)

`git diff` of the two PI files is self-contained. To undo:
- **Universal button only:** in `ParticipantStore` delete `fetchNeeds` / `fetching` / `canRefetch` / `fetchError` / `fetchAll`; in the rail delete the `pi-filter-fetch-bar` block; put the current filter back into the product-sub auto-load effect, and in `applyFilters` treat an unloaded product subscription as nobody again.
- **Fetch gate:** restore the `confirmedByEvent` effect + `loadConfirmed` and the `loadQueueTokens` call in `ParticipantStore.init()`; delete `groupReady` from `applyFilters`.
- **Details / stages / last event:** remove the new `CHECK_GROUPS` entries and their `hasValue` cases, `FilterModel` fields, sections, columns `lastevent` / `lasteventdate`, and the `pifilter` keys.

Saved filters written with the new keys still load on the old code (unknown `pifilter` keys are ignored).

## Pending

- `profiles` e2e spec + hook registration before push.
- Operator decision: should the Details apply on their own, without the event switch?
- Nothing committed.

---

# Addendum — Extend subscription dialog: Participant Analytics' checks (2026-12-08)

The operator asked whether PI's extend dialog matches Participant Analytics (PA), then said "Yes, add the checks".

## Compared (before this change)
- **Same write in both:** `participantjourneyproduct` (via `purchaseref` for active, `lastsubscribedpurchaseref` for non active) → copy to `subscription extend log` + `extendreason` → update `subscriptionend` / `extendreason` / `journeystatus`.
- **Only PA had:**
  - a per-row table with untick;
  - the "Profiles need attention" check: no current end, or a fixed date earlier than the current end;
  - Submit blocked while any row needed attention.
- **Only PI had:** the date read from `new Date('yyyy-mm-dd')` as UTC midnight, which gives the previous day west of UTC.

## What changed (PI only)

| Where | Change |
|---|---|
| `SubscriptionDialogComponent` | A table of the extendable selected participants (journey, status, current end, new end), with untick and select-all. The "left out" note lists people with no subscription to extend. An attention banner offers **Show only these** and **Untick them**, and Extend stays disabled while a ticked row needs attention. |
| `extendAttention()` (pure, exported) | **Duration:** flags no current end. **Fixed date:** flags no current end, or a date earlier than the current end. |
| `localDayEnd()` / `extendedEnd()` | The picked day is the end of that LOCAL day. |
| `extendSubscriptions()` | Returns the failures, and the step that failed for each, instead of throwing away errors. |
| `extendSubscriptionForSelected()` | Now async. It updates the table, **awaits** the writes, and puts back any row whose write failed. |
| Snack | Reports success, or "Couldn't extend N: permission denied (‹step›)". |

Why the PA checks and not looser ones: a fixed date earlier than the current end would *shorten* a subscription, with no warning. PA blocks it, so PI now does too. Duration with no current end is also blocked; PA's code crashes on `.toDate()` in that case.

## Tested in starlabs-test (operator: "test in starlabs test")
- **Setup:** an app copy on :4360, wired to `starlabs-test`.
  - It used a temporary `starlabs-test` configuration in `angular.json`, since removed, so `angular.json` is unchanged.
  - Its environment file is `src/environments/environment.starlabs-test.ts`, which is gitignored and **left in place**.
- **Data:** the hub's seed scripts refuse `starlabs-test`, so I used existing data. Only **one** of its 287 participants can be extended: Surya Thiruvengadam (active, ends 31 Dec 2028 IST). Two participants with no subscription were selected as negative controls.
- **Dialog results:**
  - 1 row; "2 … left out"; 3 months previews 31 Mar 2029.
  - A fixed date of 31 Dec 2026 (earlier) flags the row and disables Extend; Untick leaves "Extend 0", still disabled.
  - 31 Dec 2028 shows no flag, and Extend is enabled.
- **Write result:** **denied by starlabs-test's rules on `subscription extend log`** (the read of the purchase succeeds).
  - The old code still showed "Extended subscription for 1 participants" and left the new date in the table. That was the bug that led to the await and undo changes.
  - The new code shows "Couldn't extend 1 participant: permission denied (write extend log)" and puts the row back.
  - Nothing was written: the log is written before the update.
- **PA difference found:** PA fires the log write and the purchase update **concurrently without waiting**. So where the log is denied, PA would still update the purchase, with no log entry and no error shown. PI now refuses to update without a log.
- Unit spec: **151/151** (4 new: local day end, months, the attention rules in each mode).

New hooks (prefix `pi-`): `pi-extend-count`, `pi-extend-close`, `pi-extend-mode-duration`, `pi-extend-mode-date`, `pi-extend-months`, `pi-extend-date`, `pi-extend-reason`, `pi-extend-skipped`, `pi-extend-attention`, `pi-extend-attention-only`, `pi-extend-attention-untick`, `pi-extend-select-all`, `pi-extend-row`, `pi-extend-row-check`, `pi-extend-cancel`, `pi-extend-confirm`.

## Re-test after the operator added the rules (2026-12-08)
- The operator added starlabs-test rules: create on `subscription extend log`, and update on `participantjourneyproduct`.
- Surya, fixed date 31 Dec 2028 → "Extended subscription for 1 participant" (no failure, no undo).
- After a fresh reload, `participant metadata.subscriptionend` = 2028-12-31T18:29:59.999Z (23:59:59 IST). So the purchase update was saved and synced back to metadata.
- **Extension works end to end in starlabs-test.**
- What the update writes on `participantjourneyproduct`: `subscriptionend`, `extendreason`, and `journeystatus` = `completed` if the new end has passed, else `ongoing`. That status is overwritten whatever it was before, the same as in PA.

## Revert guide (extend dialog only)
In the PI component file:
- Restore the `SubscriptionDialogComponent` block and the `extendSubscription()` caller.
- Make `extendSubscriptionForSelected` sync again, with no `profileids`.
- Return `void` from `extendSubscriptions`.
- Drop `localDayEnd`, `extendAttention`, `ExtendRow`, `ExtendFailure` and the `SubscriptionDialog*` interfaces.

## Pending
- Confirm whether **production's** rules allow `subscription extend log` writes for the roles that use this. If they don't, PI will now say so rather than pretend.
- Decide whether starlabs-test's rules should allow it, so the full write can be tested.
- `profiles` e2e spec for the `pi-extend-*` hooks, before push.
