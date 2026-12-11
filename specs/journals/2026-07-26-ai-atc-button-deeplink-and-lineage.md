# Journal — AI-ATC button: deep-link race, token clobber, lineage-blind query

**2026-07-26** · Continues `2026-07-06-ai-atc-flow-end-to-end-debug.md` and
`2026-07-05-ai-atc-button-allowlist-gating.md`. File: `queue system/dynamic-studio-v2`.

## The question that started it

Operator: the studio URL accepts `?profileid=<id>` to load someone else's studio — *"does the
AI-generated query fetch from that?"* — because with `enabled`/`global` both true and a participant
who demonstrably has an AI ATC, the button still didn't show on
`/dynamicstudio?profileid=egkjOAB6jxpCOND2HSLB&step=prescribe-atc`.

**Answer: no, and it never did.** `?profileid=` overrides `this.profileid` — the *specialist*
identity (`:1187`, `:1207`), which decides whose studios/pairings load. `checkAiAtcAvailability()`
queries by `participantProfileId` — the *participant* on the live assignment. Two different axes,
by design (`2026-07-05` journal, "gate the specialist, not the participant"). Changing the URL id
changes which live assignment loads, and therefore which participant is asked about — nothing more.
The one place the override does bleed through is the allowlist branch (`:3854`
`cfg.allowedProfileIds.includes(this.profileid)`), which is skipped entirely under `global:true`.

So the URL param was a red herring, and the real causes were three separate defects.

## What was actually wrong

1. **Deep-link race (the primary cause for this URL).** `?step=prescribe-atc` is consumed in the
   `visibleSteps` re-sync, which fires `checkAiAtcAvailability()` the instant the step list first
   builds. On the auto-enter path the `queue_token` isn't attached yet, so the check hit its
   `!queueTokenId` guard, returned **silently**, and nothing re-ran it: `ensureTokenForAssignment()`
   stamps the token but never re-fired the check, and the re-sync block only runs when the step
   *signature changes*. Manually clicking into the step worked — which is why the feature looked
   fine everywhere else and broke only on the deep link.
   → re-fire the check from `ensureTokenForAssignment()` once the token lands.

2. **The token could be wiped after hydration.** `onStudioSelect`'s `queue_token` subscription did
   `liveAssignment["token"] = token.find(...)` unconditionally (`:2270`). That query is scoped
   (this queue + `Approved` + `Active` + `currentstage in studioStage`), so for a participant
   outside that scope `find` returns `undefined` and the assignment **erased** a token
   `ensureTokenForAssignment` had just hydrated — taking the AI check and the sidebar's
   product/queue-position fields down with it. → assign only on a match.

3. **The query itself could not see a valid generation.** It pinned
   `profileid + queue_token_id + queueref` and added `orderBy('createdAt','desc')`. Three
   independent ways to hide a real doc: `orderBy` silently drops docs missing the field and
   `createdAt` is **optional** on this collection (`atc-ops.types.ts:52` — already bitten us,
   `2026-07-06` bug #3); the composite index it needs may not exist (error → caught → button
   hidden); and a **transferred** participant's generation carries the *ancestor* token id, so the
   equality can never match.

## Why the new shape

One equality filter (`profileid`), everything else scored in memory. A participant has a handful of
generations at most, so this is cheaper to reason about than a composite index and — the point —
fully observable. Ties break on `createdAt`, treating a missing value as oldest rather than dropping
the doc.

**Lineage runs in BOTH transfer directions** (operator catch, same session — the first cut only
climbed backwards). A generation stays stamped with whichever token was current when it ran, so it
can sit on either side of the token the studio is holding: an ancestor via `tokentransferredfrom`
(they transferred IN, doc generated in the queue they came from) *or* a descendant via
`tokentransferredto` (they transferred OUT, doc generated in the queue they went to — a studio can
still be open on the older token while the pipeline attributes the newer one). Both happen.
`evolution-prep-participants-v2` resolves the same two directions for the same reason and already
documents the precedence (`applyGenDoc`, `:917-930`), so the scope score mirrors it — 0 never
offered: `4` this exact token · `3` transferredfrom ancestor · `2` transferredto descendant · `1`
same queue, different token. A doc generated HERE always beats an inherited one.

Forward hops require the `transferredto` + `tokentransferredto` **pair**, matching that component's
`isTransferredOut` (`:524`) — a half-written transfer is not a transfer. Backward hops take the
single ref, as `walkPairings` does. 12-level cap per direction, shared `seen` map as the cycle
guard; an unreadable hop shortens that direction instead of failing the check.

`[AI-ATC]` logs are **kept**, not stripped like last session's: one line for the config gate (exists
/ enabled / global / specialist id / project) and one per participant check listing every candidate
doc with its status, token, queueref, `hasCreatedAt` and score. Every past debugging round on this
feature has been "the doc exists but the button is hidden" with no way to see which gate closed.
Volume is one line per step activation, not per tick.

## Gotchas for future sessions

- Seeing the generation in `viewrubrics_scoring_atc` proves nothing: that screen reads
  `queue_atc_generation` from the **default** DB (`atc-generated-from-queue-stage.component.ts:125`)
  while the studio reads **`firestore-atc`**. Two surfaces, two databases — flagged on 07-06, still true.
- The purple info banner (`html:758`) keys on `aiAtcAvailable` alone, but the two purple buttons
  additionally need the stage's `studiowidgets` to include `addvalidatedatc`/`addunvalidatedatc`
  (`html:777`, `:784`). Banner but no buttons ⇒ stage config, not the query. Useful discriminator.
- `checkAiAtcAvailability()` runs from the `visibleSteps` **getter**, i.e. inside change detection.
  Keep it keyed (`aiAtcCheckedKey`) and cheap.

## What live testing actually covered

Operator reloaded the deep link and pasted the console. Confirmed **live**:

- The deep-link race fix fires — `[AI-ATC] deferred — waiting for token hydration` (no token yet)
  followed by a real `[AI-ATC] availability check` with `studioTokenId`/`studioQueueId` populated.
  Pre-fix, the run ended at "deferred".
- The config gate is open in this project: the check body only runs past `aiAtcAllowedForUser`.
- A transferred participant resolved with `tokenLineage: ["self:VQtu…", "ancestor:F4GQ…"]`,
  one candidate at `scope: 4`, `status: completed`, `hasCreatedAt: true` → `aiAtcAvailable: true`.

**Still unexercised** (the code paths exist and type-check, but no live case hit them):
`scope 3` ancestor selection (the lineage HAD an ancestor, but the self-doc outranked it),
`scope 2` descendant, `scope 1` same-queue fallback, and the token-clobber guard. Also not
re-tested this session: clicking through to the prescribe draft — unchanged for `scope 4`
(same docid the old code picked), untested when an inherited doc wins.

Stage-config note from the same run: this stage's `studiowidgets` has `addunvalidatedatc` but not
`addvalidatedatc`, so only the "Requires Validation" purple button can render here. Not a bug.

## State

`tsc --noEmit` clean for the touched file (4 pre-existing repo errors remain: 3 stale `.spec`
imports + optional `amazon-chime-sdk-js`). Not built/run as the app per project rule; browser
verification is an operator step — reload the deep link and read the `[AI-ATC]` console lines.
Committed on `feature/queue-atc-generated-view`; push is operator-gated.
