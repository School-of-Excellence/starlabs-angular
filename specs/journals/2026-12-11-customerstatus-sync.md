# 2026-12-11 — customerstatus sync to Watson and SalesCRM

## What we found
StarLabs `journey_to_pmd` (starlabs-cloud-function `components/participantmetadata.js`) works out
`participant metadata.customerstatus` and posts it to both systems. Neither receiver handled it properly:

| Receiver | Problem |
|---|---|
| SalesCRM `updatepersonfromstarlabs` | Ignored `customerstatus` and the subscription fields. It replied 200, so StarLabs logged success. `person.customerstatus` only changed through the manual `syncMetadataToPerson` backfill in SalesCRM-Scripts `dashboards.js`. |
| Watson `updateParticipantProfile` | Wrote `Participants.subscriptionstatus` but never sent a response. Every call hung until timeout, which also held up `journey_to_pmd` for about 60 s per run. |

## What changed
- **Watson production backfill:** ran `syncMetadataToParticipants` (dashboards.js logic) as a standalone script, not
  through dashboards.js. 87 `subscriptionstatus` values corrected, 0 failed, and a recheck shows 0 still different.
  29 metadata profiles have no Watson participant. 9 profileids are on more than one Watson doc, and only one of them is updated.
- **SalesCRM** `29217ac`: stores `customerstatus`, `journeyongoing`, subscription dates and `last*` fields.
  Deployed to test and production.
- **Watson** `4cbb194`: awaits its writes and replies 200 / 400 / 404 / 500. Deployed to test and production.
- **Watson** new trigger `fullyPaidDebitPlanAsv`: when `Participants.customerstatus` changes to "fully paid",
  set `debitplan: 'Automated'`. That is the stored value for ASV, the value every other writer uses and the Growth
  Tracker shows as ASV. It runs only on the change into fully paid, so a later hand edit is kept.
  `7a209e0` + `af5130a`. Tested in watson-test (5/5 cases), then deployed to production.
- **Operator decisions:** Bulk-ASV / Bulk-GSV debit plans are never overwritten, because the Growth Tracker counts
  Bulk-ASV as its own category. The backfill covered active (non-archived) participants only.
- **Watson production backfill:** 355 fully-paid active participants set to `Automated` (197 were Manual, 158 blank),
  0 failed. A recheck shows 0 left. About 1,166 archived and 48 Bulk records were left as they are on purpose.
  The run took about 10 minutes instead of under a minute. Each write sets off the Participants update triggers,
  and the writer slows down when they collide.

## Why these choices
- SalesCRM takes the payload with `customerstatus` as the subscription snapshot, because the product payload from
  `productsdata_to_pmd` never carries that key.
- Field names copy `syncMetadataToPerson`, so the backfill and the live sync write the same shape.

## Pending
- SalesCRM `person` records that are already stale stay that way until their journey changes, or until
  `syncMetadataToPerson` is re-run.
- SalesCRM `production` branch was not merged (only `development`).
