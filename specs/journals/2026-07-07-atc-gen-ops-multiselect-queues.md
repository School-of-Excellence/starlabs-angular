# 2026-07-07 — ATC Generation Ops: multi-select queues

## What was done
Extended the `queue-atc-generation` screen (`AtcGenerationOpsComponent`,
`src/app/ATC-Ops/atc-generation-ops/`) with three operator-requested changes:

1. **Queue multi-select.** The `Queue` picker went from single (`mat-select`) to
   `mat-select multiple`. State moved from `selectedQueueId: string | null` to
   `selectedQueueIds: string[]`.
2. **Queue column.** A new `queue` column labels which queue each row came from —
   needed because the same participant (`profileid`) now shows one doc per queue
   and rows would otherwise be indistinguishable.
3. **Prompt built column.** A new `promptAt` column surfaces `promptUpdatedAt`
   (relative time + `medium`-date tooltip), the timestamp the pipeline / operator
   set when the prompt was built or edited.

## WHY the load-bearing choices
- **Merged live listeners, not an `in` query.** `listenQueueDocs` filters
  `where('queueref','==', queueRef)` where `queueRef` is a `DocumentReference` on
  the `firestore-atc` named DB. We open **one `onSnapshot` per selected queue** and
  merge in `rebuildRows()`, keyed by queue id in `queueDocs: Map<queueId, DocLite[]>`.
  Chosen over a single `where('queueref','in',[...])` query because: (a) it reuses
  the existing, already-rules-validated per-queue query verbatim — no new index /
  rules surface on the off-limits ATC DB; (b) no 30-value `in` cap; (c) each queue
  stays independently realtime. Cost: N listeners and a full re-merge on any
  snapshot, which is fine at the queue counts operators select.
- **`listLoading` gated on all-reported.** `queuesReported: Set<queueId>` hides the
  spinner only once every selected queue has delivered its first snapshot, avoiding
  a flash of partial data. Empty queues still fire an (empty) snapshot, so they
  report and never hang the spinner.
- **Probe restricted to single-queue.** `runProbe()` (the 0-doc diagnostic) only
  makes sense for one queue's `queueref`, so `rebuildRows()` calls it only when
  exactly one queue is selected; otherwise the generic empty state shows.
- **Row still carries queue identity.** `toRow()` gained `queueId`/`queueName`
  params so `AtcRow` self-describes its origin — the sort accessor and the new
  column read `queueName` directly rather than re-looking-up by id at render.

## Constraint note
No ATC Firestore data was read, written, or seeded. This is UI-only; the named DB
stays read-only via the existing service. End-to-end drive was intentionally NOT
run (would require reading off-limits `firestore-atc` collections + a live ops
login). Verification was the production AOT build, which type-checks every template
binding and the component — passed clean.

## Pending / follow-ups
- The detail drawer does not yet show which queue the selected doc belongs to;
  only the table column does. Add a `Queue` row to the drawer `.meta` grid if
  operators want it there too.
- Participant search matches name/profileid only, not queue name — add if asked.
