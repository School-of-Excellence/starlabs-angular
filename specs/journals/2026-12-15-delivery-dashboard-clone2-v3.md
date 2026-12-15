# Delivery dashboard clone2: v3 design, person panel, DD2 e2e

**Done.** `/delivery-dashboard-clone2` follows the "Delivery Dashboard v3" design: tables, fonts, person panel on
stage cards, Utilisation this week, hours as used of given + %, weekly colours. Hook prefix is `dd2` (`ddc` stays
with `/delivery-dashboard`). Suite: `journey/delivery-dashboard-v3.spec.ts` in starlabs-e2e-tests.

**Why it is built this way**
- Open lists are snapshots (`v3Inline`, `v3L`), so `v3RefreshLists()` rebuilds them when appointments arrive.
  Without it a list opened early kept saying "Not assigned".
- Popups and the panel start at `v3Top`, the bottom of the app toolbar. The toolbar paints above page content
  whatever z-index the page uses.
- "Hours given" = this week's `availability` blocks; "h a day" = given / 5.
- The DD2 seed has its own priority-mode product, because stuck now needs ongoing + priority mode + more than 7 days.

**Surprises**
- A new route needs an access record per environment: `authGuard` denies routes without one, admins included.
- `delivery-dashboard-stuck.spec.ts` (DDC-STK, DDC-FLT) also fails without these changes: its seed predates that rule.

**Pending**
- Assign specialist, multiselect and "+ Assign": deferred by the operator.
- The panel's stage-card click needs a check on real data; the emulator has none of the four stage-board products.
