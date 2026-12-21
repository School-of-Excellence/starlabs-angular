# 2026-12-10 — Journey Coach dashboard: "Onboarded this month" counts every onboarded product

File: `src/app/Journey Onboarding/journeycoach-dashboard/journeycoach-dashboard.component.ts` (route `JourneycoachDashboard-new`),
the `journeyproduct2` subscription (~line 2677).

## Why
Anand Kakarla (prod `profile_data/9S4rDXnxUL1rGCRRamwC`) was onboarded on 8 Dec 2026 against
`participantjourneyproduct/3EPY2AdBjL71WEmn23Pn` (SLDCI upgrade, sale 3 Dec). On 9 Dec a second approved sale of the same
journey (`El1ITXVLvF388IJEKaio`, sale 8 Dec, no payment plan) flipped the 3 Dec product to `journeystatus: 'upgraded'`.
"Onboarded this month" sat INSIDE the shared filter (purchase ≥ 2025-01-01, journey ≠ `InLXMl7OBAqlDTZcXwK0`, status ∈
{null, ongoing, initiated}), so any product whose status changes after onboarding vanished from the month's count.
Operator: show everything marked onboarded.

## Change
| Before | After |
|---|---|
| `onboarded == true` + `onboardedtime` in range, only for products passing the status / journey / purchase-date filter | `onboarded == true` + `onboardedtime` in range, checked BEFORE that filter — no other condition |

To Be Onboarded and the "journey not started" splits are unchanged (still behind the filter). The avg Purchase → Onboard and
Onboard → Assured figures use the same list, so they now include these products too.

Still limited to products with a payment plan (the subscription queries `paymentplan != null`); prod on 2026-12-10 had 0
onboarded products in December without one.

## Verified
- `tsc -p tsconfig.app.json --noEmit`: no errors in this file.
- Prod read (2026-12-10): 21 products have `onboarded: true` with `onboardedtime` in December; all 21 are `initiated`, so the
  December count is 21 before and after. Not exercised in the browser.
- Anand still won't appear: his 3 Dec product is `onboarded: false` — see below.

## Found, not changed
Marking an onboarding call done in the **Specialist Appointment Studio** (`Scheduling/mark-appointment-status`,
`updateAppointmentStatus()`) writes only the appointment (`attended`, times, delivery status). It never sets the journey
product's `onboarded` / `onboardedtime`. Only the Journey Coach "Mark Onboard" flow (onboarding-remark dialog →
`journeycoach-dashboard.component.ts` ~line 3315) does. A call marked attended from the specialist side therefore never
counts as onboarded.

## Revert guide (per screen)
- **journeycoach-dashboard.component.ts**: delete the `// Onboarded this month = EVERY product …` block before the shared
  filter, and put back inside `else if (onboardedData['onboarded'] == true) {`:
  `if (onboardedData['onboardedtime']?.toDate() >= startdate && onboardedData['onboardedtime']?.toDate() <= enddate) { tempArray4.push(onboardedData); }`
