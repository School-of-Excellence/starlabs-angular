# 2026-12-09 — pull: sashong-development (products timeline, packageref)

**Operator:** "pull from sashong-development" → picks **4, 5, 6** from the 8-row list.

## What came in
- **4 · participant-slideover** (`src/app/Journey Onboarding/journey-coach-health-dashboard/participant-slideover.component.ts`),
  whole file from `origin/sashong-development` @ `158ae620`. Adds a **Products** section to the JC Health slide-over:
  - It shows a journey timeline in the same order as the Manage Purchase screen. Journeys come from `participantjourneyproduct`, oldest first. Cancelled and shifted journeys are hidden. The newest journey opens by default.
  - Each journey lists its `participantsproduct` rows, with cancelled and shifted rows dropped, split into Consumed (`completed`) and Unconsumed.
  - The same product with the same status shows once, as ×N.
  - A bonus, addons or gift package shows as a tag.
  - A purchase with no journey is named from its `journeyproductpurchase.watsonpurchaselabel`.
  - Products are also added to the slide-over's export.
- **5 · journey-product-purchase** (`src/app/Participants Profile Management/journey-product-purchase/journey-product-purchase.component.ts`),
  whole file @ `158ae620`. When a purchase is saved (new or edited), each `participantproducts` item now carries
  `packageref` (a `package` doc ref, or null) next to `productref`. The rest of the diff is whitespace only.
- **6 · journeycoach-dashboard "Scheduled For" column**: **already on charan-release** (`34c47966`, the earlier pull
  of `86f656ef`). Nothing taken. The rest of sashong's copy of that file is OLDER code: it would undo the
  filtered appointments query and the open-ticket count fixes.

## Why whole files were safe for 4 and 5
`charan-release`'s copies were identical to the merge base (`27b3f1b7`), and sashong's diff from that base is additions
(4) and the packageref lines plus whitespace (5). Nothing of ours is dropped.

## Our additions
Test hooks on the new Products section (prefix `jcso`, the slide-over's own): `jcso-prod-toggle`, `jcso-prod-count`,
`jcso-prod-node`, `jcso-prod-detail`, `jcso-prod-consumed`, `jcso-prod-unconsumed`, `jcso-prod-row`. The Consumed and
Unconsumed groups are wrapped in their own `div`, so the shared row template is scoped per group. The first-label
spacing rule changed from `.so-group-label:first-child` to `> div:first-child .so-group-label` to keep the old
spacing.

## e2e
Hub `journey/coach-health.spec.ts` **JCH-21**, with new seed participant **G** (`seed-journey.js` step 6). G is CF-consistent:
- `journey_to_pmd` turns any participant with two journeyref'd journeys into customerstatus `none`. So only G's live journey has a journeyref. The completed and cancelled ones have none: the CF skips them, but the slide-over still reads them.
- `productsdata_to_pmd` rebuilds only G's product lists.
- G is clean on every other JC Health rule.

## Revert guide (per screen)
- **JC Health slide-over (4):** before commit, `git restore --staged --worktree "src/app/Journey Onboarding/journey-coach-health-dashboard/participant-slideover.component.ts"`.
  After commit, revert that file to its parent (`git checkout <sha>~1 -- <file>`). Hub JCH-21 then needs removing too (it asserts the section).
- **Manage Purchase (5):** before commit, `git restore --staged --worktree "src/app/Participants Profile Management/journey-product-purchase/journey-product-purchase.component.ts"`.
  After commit, the same per-file checkout from the parent. Purchases saved in the meantime keep their `packageref` field. It is harmless, because readers that don't know it ignore it.
