# 2026-12-10 — Specialist marks onboarding with the onboarding report; Overall Participants live refresh

Approved by operator 2026-12-10.

| # | File | Change |
|---|---|---|
| 1 | `Journey Onboarding/onboarding-remark/onboarding-remark-save.ts` (new) | Shared "after the report is submitted" writes: journey product update + sales lead referral |
| 2 | `journeycoach-dashboard.component.ts` `markOnboarded()` | Use the shared helper; keeps marking the appointment attended itself |
| 3 | `Scheduling/mark-appointment-status/mark-appointment-status.component.ts` | Journey onboarding marked Attended → load its journey product, open the onboarding report, save via the helper, then the usual appointment update. Report closed without submit → nothing saved. Not attended / other types unchanged |
| 4 | `journeycoach-dashboard.component.ts` appointments listener | `markForCheck()` on every emission (OnPush), and clear the coaching map when the list is empty |

Test on starlabs-test; journal with revert guide; nothing committed.
