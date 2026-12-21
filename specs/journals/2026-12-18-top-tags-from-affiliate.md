# 2026-12-18 — Workshop dashboard: "From affiliate" under Top tags

**Asked:** "in the Top tags i want to show the user from affiliate also that is in the new_user_data we have affiliate".

**What it shows:** one extra row at the bottom of the Top tags card, set apart by a dashed hairline:
`From affiliate · <n> · <pct>%`. `n` = enrolled people (one per person) whose `new_user_data` doc has an `affiliate`
map with a non-blank code, profileid or email; `pct` is over Total Enrolled, like the tag rows. A click opens the side
panel "From affiliate" with exactly those people. Hidden when nobody came through an affiliate.

**Why it is built this way**
- **No new read.** The dashboard already reads the whole `new_user_data` collection once (`mapProfileNew`, with the
  `affiliate` map in it). The row is computed from that map, so it adds no Firestore cost.
- **Same rule as the New users screen's From affiliate column** (`affiliate.code / profileid / email`): one person reads
  as "from an affiliate" in both places. The root `affiliatecode` alone does not count, as there.
- **Moved-to-existing people still count.** They keep their `new_user_data` doc; where someone signed up from does not
  change when they move to existing.
- **A separate row, not a tag in the ranking.** As a ranked tag it would vanish whenever five tags had more people;
  it also has its own hooks, so the existing Top tags cases (WDG-05/06/08, which count `wdash-top-tag` rows) are untouched.
- **Waits for new_user_data only for itself.** Until that read is 'ready' the row is simply absent; nothing else waits.
  The panel id `fromAffiliate` is in `NEW_USER_DATA_PANELS`, like the other lists that read it.
- The bar uses the tag rows' scale (the larger of the top tag and this row is full width).

**Files:** `workshop-dashboard.glance.ts` (`hasAffiliate`, `affiliateEnrolled`, `emptyGlanceAffiliate`) + unit spec;
`workshop-dashboard.component.ts` (`glanceAffiliate`, `computeAffiliateRow`, metric/label/tone `fromAffiliate`);
`.html` (hooks `wdash-top-tags-affiliate`, `wdash-top-tags-affiliate-count`); `.css` (`.wdx-gl-aff`, `.wdx-tag-aff`).

**Checks:** glance unit spec 53/53; production build clean; readiness gate (base origin/development) passes, 2231 selectors.
Hub: `workshops/workshop-dashboard-top-tags-affiliate.spec.ts` WTA-01..03, its own world (`seedTopAffWorld`) with negative
controls (no affiliate map, blank map, metadata only, an affiliate sign-up enrolled nowhere). Not run locally (operator runs
CI); type-checked and listed. Hub commit `1e507c0`, not pushed yet.

**Pushed:** hub `1e507c0` (WTA-01..03), operator asked.

## Follow-up (same day): who each person came through, in the panel
**Asked:** "show which affiliate each person came from in the panel".

Each card in the From affiliate panel gets a line under the email: `Affiliate: <who> · <code>`. `who` is the affiliate's
name, else the saved email, else the code (then no code part). Same order as the New users column, so one person reads the
same in both places; the raw id is never shown.
- **The name is read only when the panel opens** (`loadAffiliateNames`): one `participant metadata` read for the affiliate
  ids not asked yet, through `readParticipantMetaByProfileIds` (Lite, parallel batches of 30, as the dashboard's own
  metadata read). The dashboard's first paint pays nothing for it. Until it lands the line shows the email or code.
  An affiliate whose name is already in memory (an enrolled person, or a new user) shows it at once; the read fills in
  the rest.
- A failed read takes its ids out of the "asked" set, so the next open asks again.
- **Only in this panel.** Other panels list the same people without the line (hub WTA-04 checks Total Enrolled).
- Pure parts in `glance.ts`: `affiliateLine`, `affiliateOwnerIds` (plain document ids only, each once). Hooks
  `wdash-side-affiliate`, `wdash-side-affiliate-code`.

**Checks:** glance unit spec 57/57; production build; readiness gate passes (2233 selectors). Hub WTA-04 added to the same
file (the seed gains OWNER's metadata name and an `affEmail` person whose affiliate id nobody has, so each fallback is
covered; the row is now 3 of 6 = 50%). Not run locally; type-checked and listed.

**Pending:** operator commits the app files; push the hub when asked.
