# Customer Status by journey group — 2026-12-17

Operator: show the Segment Board's groups in the Customer Status card, the journey name when a journey is in no group; in the participant
list, journey counts above the list for a group, and clicking one shows its participants.

## What and why
- `JOURNEY_GROUPS` in `journeycoach.engine.ts` copies the Segment Board list (`segment-board.engine.ts`, `journeyGroups`). That file is a
  `@ts-nocheck` prototype script and its board does not apply the list to real people, so it is not imported. Two places to edit for now.
- **Names are matched without case, spaces or punctuation** (`!` = `i`). The recorded `journey` names differ from the list ('FTM with SLD CI',
  'CPM upgrade'). Added by hand: 'Launch Your Legacy' / 'Launch Your Legacy L2' (= LYL, see `validated/01-journey-and-products.md`), 'EI Solutions'.
- **Grouping is the last step**, after the Ecosystem / DFU and ASV / GSV filters, so totals are unchanged. A group whose journeys differ in type has no tag
  and shows on both type tabs with only that type's journeys.
- The popup's breakdown comes from the group row itself, so its counts always add up to the number clicked. Export follows the journey picked.

## Checked
Unit 101/101 (4 new). Real component and template with the loading step replaced by invented people: card, all filters, journey chips, ungrouped
journey, no-status list, dark, phone width. Not checked: real data, the exported file. No e2e yet (`jcd-sg-journeys`, `jcd-sg-all`, `jcd-sg-journey`).

## Noticed, not changed
The popup header keeps a light background in dark mode (`.dlg-hd` has fixed colours), so its title is unreadable. Older than this change.

## 2026-12-18 follow-up
Monthly Movement panel moved below the Subscription End / Customer Status / Delivery Modes row (operator's request); still loads only when scrolled to. Checked the card order in the made-up-data preview.

## 2026-12-18 — top date filter shown on the cards it changes
Traced which loaders read the toolbar window (`startDate`/`endDate`, `getUniversalDateWindow`): sales leads → Gross Sales, Assured Sales;
`onboardedtime` → Onboarding's "Onboarded this month" only; `subscriptionend` query → Subscription End's journey × month table only (its
This/Next/Prev/Total boxes use today's month); Ask AH / Love Letter → Ecosystem Health. Not filtered: AR Health, Participant Overview, Journey
Engagement, Customer Status, Delivery Modes, Participant Health; Monthly Movement has its own range. The Love pill in the toolbar also uses the range.
Each filtered card shows `topDateLabel` (engine `dateRangeLabel`: 'Dec 2026', '3 Nov – 17 Dec 2026', 'Last 7 days · …'); hooks `jcd-drange-*`.
Unit 102/102. Checked month, next/previous month, days and range in the preview (no database).

## 2026-12-18: Monthly Movement title and S.No

- Title is now just "Monthly Movement"; the "Ecosystem vs DFU" suffix was dropped at the user's request (the tabs already say Ecosystem / DFU).
- The metrics table has an S.No column (hook `mmv-sno`). S.No is pinned at left 0 and 44px wide, and the Metric column now sticks at left 44px, so the two stay side by side on horizontal scroll instead of overlapping.
