# 2026-12-17 — /newusersprofile: "From affiliate" column

**Asked:** one more choice in Show columns, before Status, with the affiliate details a new user was saved with.

**What it shows:** the affiliate's name with the affiliate code under it. No name: the email, then the code alone. Nobody: a dash.
Production has 15 such users: 10 show a name, 5 only the code (their affiliates are archived, so the CRM sends no id or email).

**Why it is built this way**
- The saved id means nothing to a reader, so it is turned into a name by the lookup Referred by already uses (`loadNames`, one
  "already asked" list for both). Each column reads only its own ids, and only when it is shown or a search is typed.
- The raw id is never shown: there is always a code to fall back to.
- Off by default, like Status and Referred by. The saved choice of people who already picked columns is kept.
- Sorting keeps people without an affiliate last in both directions: they are nearly everyone, so otherwise the column's own rows
  would be many pages away.
- Phone layout: the code is `inline-block`, so it drops to the next line. As plain text it ran 46px past the edge with a long email.

**Not done:** the Excel export has no such column (not asked; it would change the file people get by default).

**Checks:** 112 unit tests of this folder; hub NUA-01/02 and the screen's other 43 e2e cases on the emulator.
