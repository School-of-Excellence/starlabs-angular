# Monthly Movement panel (Onboarding tab of Journey Coach Health) — 2026-12-17

Built from the operator's prototype "Monthly Movement – Ecosystem vs DFU (2).html". New folder
`src/app/Journey Onboarding/monthly-movement/`, shown as a full-width card in `journeycoach-dashboard`. No existing card changed.

## Why it works this way
- **Own component, `@defer (on viewport)`:** it reads months of `salesleads`; nobody who does not scroll to it pays for that.
- **Two sales queries (`purchasedate`, `date`), not one `or()`:** with a range on two fields Firestore drops every document that lacks
  either field. New sales, upgrades and cancellations all came back 0 on the emulator until this was split.
- **New Sales by purchase date, approved only:** same basis as the Gross Sales card.
- **Active / Non Active / Discontinued from subscription dates:** no status history is stored. Only the latest subscription is
  on the person, so older months are undercounted for people who renewed. No discontinuation date is stored either: someone stopped
  early carries today's status in every month since their start.
- **Downgrades New / Old = `downgradetonewpurchase`.** Upgrades have no equivalent flag, so that column is left out there.
- **Popup is a native `<dialog>` with `showModal()`:** the host `.card` animation (`fadeUp … both`) leaves a transform behind, which traps
  `position: fixed` inside the card and cut off the popup's title bar.

## Checked
Unit 14/14; development build passes. Panel alone (not the full dashboard) on a Firestore emulator with 260 invented people: all
All / Ecosystem / DFU counts equal an independent recount of the raw documents; filters, calendar, comparison, popup, dark, phone width.

## Not checked
Real data (the dev environment points at production, and the dashboard also reads ATC collections); the panel inside the full
dashboard; the Export file; the profile link. No e2e suite yet.

## Noticed, not changed
`journey-coach-health-dashboard.component.html` binds `embedOnboarding` and `hostDark` on `app-journeycoach-dashboard`, which declares neither.

# Round 2 — prototype v3 (same day)
Added the Referral row and list, a date column in every list, and Comparison opening on the last 7 days against the 7 before.
- **Referral = approved new sales whose `referral` is `true` or `Yes`.** Older sales hold booleans, newer ones the report's 'Yes' / 'No'. So it is
  always part of New Sales. Sales with no onboarding report yet do not count.
- **Referred By** is not on the sale. It comes from `new_user_data/{profileid}.refferedprofile` (12 of 100 sampled docs have one), so many rows show —.
- **Purchase Date on Active / Non Active / Discontinued** = latest approved new or upgrade sale up to the period's last day. Read when the
  list opens, then kept. A failed read shows "Some details could not be loaded."
- **Kept from round 1:** the Discontinued row (v3 counts those people as Non Active). Upgrades still has no New / Old: v3 uses a sample list.
- **Checked on the emulator** against an independent recount: referral counts (All / Ecosystem / DFU), the November referrers, the purchase dates of
  all November Active people. Unit 16/16, development build passes.
- **Found, not changed (operator: "panel changes only"):** the Referrals count in the CURA sales popup of `journeycoach-dashboard` tests `referral`
  for any non-empty value, so 'No' counts as a referral, also in the CURA total and Love Factor. The new row will not match it.
