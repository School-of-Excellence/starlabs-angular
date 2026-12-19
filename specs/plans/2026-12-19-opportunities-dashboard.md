# Plan — Opportunities Dashboard (live)

**Status:** approved by operator 2026-12-18/19 ("build the dashboard followed the ui that i shared and add that in a different component").

## What
A new standalone screen, `src/app/Journey Onboarding/opportunities-dashboard/`, that turns the "Opportunities Dashboard" mock artifact into live StarLabs data. No existing component is changed; the operator adds the route (suggested path `opportunities-dashboard` — `/opportunities` is taken by journeycoach-opportunities).

## Files
| File | Role |
|---|---|
| `opportunities.types.ts` | shared types (Person, Touchpoint, PlanChange, GroupMember, pattern rows) |
| `opportunities.engine.ts` | pure rules: boxes, upgrade pattern, downgrade signal, quiet, paths, flows, lift table |
| `opportunities-data.service.ts` | one-shot base-wide reads (last 180 days); only write = New log → `healthtracker_activity` |
| `opportunities-dashboard.component.*` | UI, `data-testid` prefix `opd-` |

## Sections (from the artifact)
Header (theme toggle, journey filter) · 5 tiles (Expected upgrades / downgrades / Going quiet / No engagement planned / Live now) · status strip · tile drill-down (live band, status chips, top paths, not-contacted table) · live panel · all participants · participant detail (month filter, 3 mini KPIs, serpentine journey map, About panel, referrals) · Patterns (next step → upgrade, quiet → back → upgraded) · Upgrade flows · Touchpoints lift table · How this is worked out · New log dialog (Call / Schedule / Note).

## Rules (agreed)
- Expected upgrade: upgraders of last 90 d → types in the 90 d before upgrade vs everyone else on the same dates; pattern = share ≥ 15% and ≥ 1.2×; expected = not upgraded in 90 d and ≥ 70% of pattern types in last 90 d. (Agreed 50% share produced 0 people in the Excel test; 15% is the documented alternative constant.)
- Expected downgrade: Finance & Accounts / downgrade / cancellation ticket in 90 d, no downgrade since; Strong via category or DGK word list.
- Going quiet: active, nothing of their own in period (25/35/45/60 d), no plan change in it.
- No engagement planned: active, nothing booked from today, no monthly plan this month.
- JP intervention: any non-sales call (attended appointments, MyOperator, coach calls). MyOperator caller ids are not linked to staff, so all MyOperator calls count.

## Out of scope / limits
ATC collections never read. Sales CRM / Watson (Journey-app calls, JE CRM calls, emails) not readable from StarLabs. Solar Voice / EiFlix history used for Live (12 h) only. City and profession dropped.
