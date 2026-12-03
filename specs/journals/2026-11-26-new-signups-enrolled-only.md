# Journal — New Sign-ups counts people enrolled in this workshop only (2026-11-26)

Operator: "New Sign-ups … i want only enrolled users only not all users".

## What changed
- `newSignups(map, window, enrolledIds?)` (`workshop-dashboard.glance.ts`): with the workshop's enrolled profileids
  it keeps only people enrolled in THIS workshop. The new_user_data doc id is the profileid, so it is a set lookup.
  Unit-tested (48/48 in the glance spec).
- The dashboard passes the enrolled snapshot's profileids and re-derives the card when that snapshot changes, so
  an enrolment (or a removed one) moves the count live. The card waits (quiet bar, disabled) until BOTH
  new_user_data and the enrolled list have arrived, rather than briefly showing 0.
- Tooltip now says "Enrolled people who signed up …". New hook `wdash-signups-label` on the card title.

## Why the hook
- The rule change keeps every hook the same, so the updated hub spec would have failed every app branch that still
  counts everyone (the 2026-11-24 JP-PD lesson). The hub-ahead guard skips a spec that references a hook the branch
  lacks, so referencing `wdash-signups-label` makes older branches skip WSU instead of failing it.

## Hub
- `workshop-dashboard-signups.spec.ts`: the oracle intersects the window with the enrolled profileids; the world
  enrols every person on each windowed workshop (so existing lists stand) plus `notEnrolled`, inside every window
  and enrolled nowhere (negative control). New WSU-09: enrol them live → counted; remove the enrolment → gone.
  9/9 on the emulator. Committed locally (not pushed).

## Pending
- The assignments export (`wdash-export-assignments`) still needs its hub test; the gate blocks on it.
