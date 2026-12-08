# Participant Intelligence — event & queue filters (2026-12-08)

## Context
Participant Intelligence (`src/app/Participant Intelligence/participant-intelligence/participant-intelligence.component.ts`, single file) can only filter events by **Attended** (`productevent`) or **Confirmed** (approved request), and queues by **Completed / Live**. It has no event columns. The operator wants the event-funnel knowledge brought in: more event states, child sub-event eligibility, venue fee, cohorts, zones, last event attended, and queue stages.
Event and queue data live outside `participant metadata`, so their loads move behind an explicit **Fetch** button instead of firing on every tick.

Decisions taken (operator, 2026-12-08):
- Last event attended gets both a column and a filter.
- Fetch works as "pick → Fetch → refine instantly".
- Child-event buckets use the same rules as the event funnel.
- Confirmed stays `approved` only.

## Amendment (operator, 2026-12-08)
One **universal Fetch button** at the top of the filter rail replaces the per-section Event / Queue buttons. It also covers the current filter's product subscription. It lists what it would load and then offers Refetch.

## Behaviour

**Event section**
- **Switch:** Attended · Requested · Confirmed. Requested is new and means `status == 'requested'`.
- **Attended:** applies instantly from metadata, as today.
- **Requested / Confirmed and the four detail groups below:** need **Fetch**. Until the ticked events are fetched, that part of the filter is **not applied**. The section shows a "Fetch N events" button, and its chip reads "… (fetch to apply)".
- **After Fetch, a "Details" block appears** under the event list. It is built from the included events, uses include/exclude like every other group, and applies with no further API calls:

| Detail group | Options | Matches when |
|---|---|---|
| Venue fee | Paid / Not paid / Exempted | The person's request for that event → `e-ticket eligibility[eventparticipationid]`: `exempted`, then `venue_fee_paid` (same rule as `product-funnel.getVenueFeeStatus`) |
| Cohort | `big cohorts` with `eventref` = the event, plus each arena's `eligibility.cohortid` | pid is in `participantidlist` |
| Zone | `event zones` (`eventref`) by `zonename`, plus "No zone" | `event participant zones.selectedzone` |
| Child event | For each non-hero `arena events` doc: "‹title› · Eligible" and "‹title› · Not requested" | Eligible = requested + `participantBucket` → eligible + not in an active queue (funnel rules). Not requested = owns the arena's product (`participantsproduct`, `status == null`) with no request for that `arenaeventid` |

**Queue section**
- The Completed / Live switch stays.
- **Live mode** adds a **Stage** list: the ticked queues' `queue generation.stages[]`, already loaded in `loadReference`, so no new API call. It matches the token's `currentstage`.
- The page-load `queue_token` query moves behind the queue **Fetch** button.

**Last event attended**
- **Column:** "Last event attended" shows the name and date, from `productevent` ids → `ref.events` start_date (latest one).
- **Filter:** a section with options by event name (include/exclude) plus an optional "attended between" date range.
- No API calls.

## Fetch: what one click loads (per ticked event, `in` chunks of 30)
1. `event participation request` where `eventref in` [events], all statuses. This one query feeds Requested, Confirmed, the venue-fee join and the child-event requests (`arenaeventid`). The existing `loadConfirmed` is replaced by it.
2. `e-ticket eligibility` where `eventid in`.
3. `big cohorts` where `eventref in`, plus the cohort ids named in arena eligibility.
4. `event zones` and `event participant zones` where `eventref in`.
5. `arena events` where `eventref in`. Then, for the non-hero arenas: `participantsproduct` by `productref` and `queue_token` by `queueref` (for "not in an active queue").
6. Queue Fetch: the existing `loadQueueTokens` query, unchanged.

## Edits (all in `participant-intelligence.component.ts` unless noted)

| # | Area | Edit |
|---|---|---|
| 1 | Types | `EventStatus` adds `'requested'`. New `CHECK_GROUPS`: `venuefee`, `eventcohorts`, `eventzones`, `childevents`, `queuestages`, `lastevent`. `FilterModel` adds `lastEventRange {from,to}`. `DatedRef` (queues) adds `stages: string[]`. |
| 2 | `FilterContext` / `hasValue` | New member sets: `requestedByEvent`, `venueFeeByStatus`, `cohortMembers`, `zoneMembers`, `childEligible` / `childNotRequested`, `queueStageMembers`. `hasValue` gets cases for each new group. `lastevent` reads a per-participant computed value. |
| 3 | Pending rule | `applyFilters` skips the Requested / Confirmed / detail groups whose events aren't fetched yet. Reuses the `audienceCounts` "pending → null" pattern, and `filterSignature` + `deriveChips` cover the new groups. |
| 4 | Data service | Replace `loadConfirmed` with `loadEventDetails(eventIds)` (items 1–5 above), returning plain id → pid[] maps. Bucket logic is ported from `product-funnel.participantBucket` as a pure function so it can be unit-tested. |
| 5 | Store | Replace the `confirmedByEvent` signal and auto-load effect with `eventDetails` signal + `fetchEvents()` / `fetchedEventIds`. Same for queues: `fetchQueues()` replaces the page-load call. |
| 6 | Reference | `loadReference` keeps `stages` on queues. A `lastEvent` per participant is computed from `productevent` + `ref.events`. |
| 7 | Rail template | Event section: 3-way switch, Fetch button + state ("Fetched 2 events · refetch"), Details block. Queue section: Fetch button, Stage list in Live mode. New "Last event attended" section with its date range. |
| 8 | Columns / export | `COLUMN_CATALOG` adds `lastEvent` (type `date`, showing the name); `cellText` / `exportValue` / `sortValue` handle it. |
| 9 | Saved filters | `pifilter` save/load adds the new groups, `lastEventRange` and `eventStatus: 'requested'`. Older saves still load. |
| 10 | Test hooks | Literal `data-testid`s under the existing `pi-` prefix (`pi-filter-event-requested`, `pi-filter-event-fetch`, `pi-filter-queue-fetch`, `pi-filter-queue-stage`, `pi-filter-lastevent-from/to`, …). |
| 11 | Unit spec | `participant-intelligence.unit.spec.ts`: Requested status, venue fee, cohort, zone, child Eligible/Not requested, queue stage, last-event column + filter, pending-before-fetch, signature + saved-filter round trip. |

## Out of scope / notes
- No Firestore writes; read-only additions.
- Indexes: `eventref in` + no other range should need no composite index. If one is rejected, show the message the way `productSubErrors` does.
- ATC collections are not touched.

## Verification
1. `ng build --configuration production` is clean (watch the ng-serve terminal for silent failures).
2. Unit spec passes (`ng test --include` on the PI unit spec).
3. On the operator's dev server (:4200, starlabs-test), in the browser pane:
   - Tick an event → no network calls → Fetch → one batch of requests.
   - Requested / Confirmed counts and the Details options appear.
   - Venue fee, zone, cohort and child refinements change the table with no new requests.
   - Queue Live + Stage works.
   - Last-event column and filter work.
   - Save the filter, reload, and check it restores.
4. Before push: `screen-e2e-coverage` skill → `profiles` suite spec in `starlabs-e2e-tests` (hooks first, spec second), then `hook-diff.py`.
5. Journal `specs/journals/2026-12-08-pi-event-queue-filters.md` with a revert guide. Approved plan copied to `specs/plans/2026-12-08-pi-event-queue-filters.md`. No commit until the operator asks.
