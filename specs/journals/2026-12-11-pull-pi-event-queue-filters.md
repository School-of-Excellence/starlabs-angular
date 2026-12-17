# 2026-12-11 — Pull from `feature/pi-event-queue-filters` into `charan-release`

Operator picked both commits the branch had over `charan-release`:

| # | Commit | Screen | Taken as |
|---|---|---|---|
| 1 | `9e874691` | Participant Intelligence — event/queue filters behind one Fetch, Requested, last event attended, extend-subscription checks | whole files (our copies equalled the merge base) |
| 2 | `8c8315dc` | Bulk add products — add-on purchases don't count as journeys in Auto package mode | whole files (same) |

The WHY of each lives in the pulled journals: `2026-12-08-pi-event-queue-filters.md` (with the extend-dialog
addendum) and `2026-12-09-bulk-add-products-ignore-addons.md`.

**Deliberately NOT pulled:** `39a10b3f` (the audience engine — PI's filter rules moved into
`src/app/Participant Intelligence/audience-engine/` + the Cloud Functions sync workflow). It was committed to the
feature branch afterwards, on the operator's instruction, and stays there.

**Untracked audience-engine files found in this checkout** (an older 0.1.0 copy, not ours) were set aside in a stash
and, once the newer copy was committed on the feature branch, dropped on the operator's OK.

## e2e
31 new `pi-` hooks → hub `profiles/participant-intelligence.spec.ts`: PI-23 (Requested + the Fetch bar), PI-24 (last
event attended + its range), PI-25 (extend dialog checks and write), PI-ADDR4 (transient / unseeded fetch states);
PI-08 and PI-21 now press Fetch. Hub journal: `specs/journals/2026-12-11-pi-fetch-lastevent-extend.md`.

## Revert guide (per screen)
- **Participant Intelligence:** `git checkout <commit before this pull> -- "src/app/Participant Intelligence/participant-intelligence/participant-intelligence.component.ts" "src/app/Participant Intelligence/participant-intelligence/participant-intelligence.unit.spec.ts"`. Finer-grained undo (Fetch only, Details only, extend dialog only): the revert guides in `2026-12-08-pi-event-queue-filters.md`.
- **Bulk add products:** restore `bulk-add-products.component.ts` from the commit before this pull and delete `bulk-add-products.unit.spec.ts`.

## Production rules for Extend (checked 2026-12-11, read-only)
Deployed ruleset `5ff9fff1…` (released 2026-12-08 11:57 UTC) on `fir-sample-aae4a`:
- `subscription extend log`: `allow read, create: if request.auth.uid != null;` — PI's `setDoc` on a new auto-id doc is a create, so it is allowed. Update and delete are not (PI never does either).
- `participantjourneyproduct`: `allow write, read: if request.auth.uid != null;` — the `updateDoc` is allowed.
So the extend dialog's two writes pass in production for any signed-in user; the "permission denied" path only fires if these rules change.
