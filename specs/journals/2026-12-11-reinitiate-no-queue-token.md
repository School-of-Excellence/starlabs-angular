# 2026-12-11 — Re-initiated product gets no queue token (Usha Shree)

## What was reported
Usha Shree (`profile_data/QBX5bFW9UOWm9UfSgHbz`) was initiated into **A&H Evolution Preparation
Event – December 2026** (`queue generation/cYiwvoK57QDsjOSh4DuL`) but was never added to the queue:
no `queue_token` was created.

## Cause
Her participantsproduct `8ZDFER95b5Kj1P5Hyzyb` was not new. It was initiated on 2026-03-16
(deliverable `vKQFetlivrgGaamBd7E5`, token `IqY259E6qU6ahUKvTtMW`), then cancelled on 2026-03-17.
The cancel branch of `participantsproductinitiated` resets ready/ongoing deliverables to `status: null`.
The token was later deleted. Today (07:59 UTC) the web **Initiate Event Product** screen
(`initiate-event-product.component.ts:510`) set `status: "initiated"` again.

Nothing fired, because both cloud functions in `starlabs-cloud-function/functions/components/participantproduct.js`
gate on the first-time path:
- `participantsproductinitiated` only runs on `status` null → `"initiated"`. Hers was `cancelled` → `initiated`.
- Even if it ran, it skips a product whose `delivery[]` is already filled. Hers still held the March deliverable.
- So no deliverable flipped to `ready`, and `startParticipantNextDeliverySequence` never created a token.

Capacity was not the problem (164 / 3000). She was the only person stuck at `initiated` in that queue.

## Production data fix (operator-approved)
One write on `deliverables/vKQFetlivrgGaamBd7E5`: `status: "ready"`, `fileref: []`. Clearing `fileref`
removed the dead link to the deleted March token; the function's tail loop would otherwise try to
update the missing doc and log an error.

Result: token `queue_token/ilCz1fPXUgFYpDDvtk85` (#7415), stage "Evolution Prep Orientation",
Active/Approved, variation `n3hwlO7Cwhk2KI8g4aBm`. Deliverable → `ongoing`, product → `ongoing`
(Event Mode, next Integration Mode 2027-03-01). No slot booked (she had no `requestedslot`).

**Revert:** delete `queue_token/ilCz1fPXUgFYpDDvtk85`, set the deliverable back to `status: null,
fileref: []` and the product back to `status: "initiated"`.

## Pending
Any cancelled product re-initiated through that screen hits the same gap. A real fix would reset the
old deliverables when a product is re-initiated, either in the screen or in the cloud function. Not done.
No code changed this session.
