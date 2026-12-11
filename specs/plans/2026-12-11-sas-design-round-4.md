# 2026-12-11 — Specialist Appointment Studio: design round 4 (approved)

Source: the Usability team's "Specialist Appointments · Before and after · 8 and 9 Dec 2026" write-up
(https://claude.ai/artifact/GZ2bekUDuDKqBwYkZaGWkv) and its prototype (https://claude.ai/artifact/7boanmQk4MgRRSFjyCAKpT).
Operator went through each item on 2026-12-11 and accepted the suggested answers. Built on `feature/sas-design-round-3`
(origin/development merged in first). Tested on starlabs-test only. WHY: `specs/journals/2026-12-11-sas-design-round-4.md`.

| # | Change | Writes |
|---|---|---|
| 1 | Top cards: Total available · Total booked · Booked·Not delivered · Booked·Delivered (+ utilisation %) · Unutilised · Cancelled (no-shows included). On the calendar screens and Specialists › Hours | none |
| 6 | Bulk add preview: each time and each date can be left out. Unchanged preview saves as Auto; a time left out saves the kept slots as Static (one availability per slot); only dates left out stays Auto on the kept dates (changed while building, see journal). Kept Static slots may not overlap. No start-time editing | `availability` (as today) |
| 8 | Saved Utilisation filters become Specialist groups in the new collection `availability_studio_filters` {name, specialists[profile refs], team, createdBy, created}. Team groups for all A&H; Only me groups for the creator; only the creator deletes. Browser-saved filters are not carried over | `availability_studio_filters` (new) |
| 10 | Overview month: one dot per appointment (blue booked, deep blue in session, green completed, amber to close, red cancelled, grey no-show). One dot style on every month calendar, specialist filter, click a day to list its appointments | none |
| 11 | A&H menu: Overview · Specialist Calendar (was Specialist Availability, + Book session button) · Mentors · Specialists (was Utilisation; Hours) · Book Session · Delivery Type Details. Same words everywhere: Utilisation, To close, Not booked | none |

Decided 2026-12-11 (operator):
- **Dropped:** 7 the 12-hour delete rule (built, then removed: unbooked slots can be deleted any time before they start) · 4 Running late.
- **Reschedule (3):** can be done any time before the session starts, with no 30-minute close. Round 3 already works this way; no change.
- **To be discussed:** 2 Participants tab and 9 Specialist load together (both need the rule for who counts as a specialist's participants; Load's hours and utilisation alone would repeat the Specialists table) · 5 Automatic messages.
