# 2026-12-04 — Addon sales' payment plan never reached StarLabs `salesleads`

No starlabs-angular code changed. The fix lives in **salescrm-cloudfunction**: see its `JOURNAL.md`, entry 2026-12-04.

## What was wrong
- When an addon sale is set to a payment plan in SalesCRM Onboarding, SalesCRM saves the plan as `convertedleads.profilestatus`.
- SalesCRM's `profilestatusupdatetostarlabs` trigger should then call StarLabs `salesCRMProfilestatus`
  (`starlabs-cloud-function/functions/components/salescrm-updates.js`). That endpoint writes `paymentplan` and
  `paymentplanassureddate` to `participantjourneyproduct`, then to `salesleads`.
- For addon sales (`journey: null`, product in `addons`), the trigger read `addon` instead. It found nothing and
  returned before calling StarLabs.

## What was done
- Fixed and released salescrm-cloudfunction (`3b6136d`, merged to `production` as `39dfda1`). Only that one function
  was deployed.
- Backfilled 21 sales: StarLabs and Watson were updated, and the result was checked in Firestore.
- 5 addon sales have no `salesleads` doc at all and were left as they are:
  - `DW5pzCmjAHGVdXqT0LNi`
  - `RbErLp3bh3lUUhBM81yA`
  - `fWI0pBpWiGWMdK3dJxm4`
  - `VCSkmBp0SHR1pxP5yxEs`
  - `qLrLG0G9wk4i1ztUSSSn`

## Gotchas for next time
- **Errors only show on the StarLabs side.** The SalesCRM → StarLabs call is fire-and-forget, so a failure only
  appears in the StarLabs function's own logs. A call that is never made shows up only in the SalesCRM trigger's logs.
- **Ordering in `salesCRMProfilestatus`.** It updates `participantjourneyproduct` before `salesleads`. If that first
  doc is missing, the `salesleads` write is skipped.
- **Watson never replies.** Watson `updatePaymentMethod` never sends a response, so callers time out even though its
  writes land.

## Pending
- Decide whether approved addon sales should count toward `incentivedesign`. The fix now lets them reach that write.
- The 5 sales with no `salesleads` doc.
