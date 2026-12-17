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
