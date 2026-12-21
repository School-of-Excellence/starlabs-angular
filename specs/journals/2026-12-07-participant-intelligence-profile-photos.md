# 2026-12-07 — Participant Intelligence: profile photos next to names

**Operator:** "in the participant intelligence screen, add the profile images next to names in the table and push".

## What changed
`/participant-intelligence` → the participant table (`app-participant-table`, inline in
`participant-intelligence.component.ts`). The name cell's initials circle is replaced by the shared
`<app-profile-picture [profileId]="p.profileid" [name]="p.name" [size]="28">`, the same avatar ~30 other screens use.
The now-unused `initials()` helper and its `.avatar` style are removed.

## Why it's built this way
- **Shared avatar, read by `profileId`.** The rows come from `participant metadata`, which carries no photo, so there
  is no `src` to pass. The avatar reads `profile_data` once per person and caches it for the session, falling back to
  the default image when there is no photo.
- **Read cost is bounded by the page, not the participant count.** The table is paginated (50 rows by default,
  200 at most), so only the current page's avatars mount.
- **28 px**, the size of the old initials circle, so row height and column widths don't move.
- **Row click is unaffected.** The avatar's click opens its enlarge preview and stops propagation.
- **No new hooks.** The avatar's own `ppc-openpreview` hook is already registered by the profile-picture rollout.

## Revert guide (per screen)
- **Before commit:** `git restore "src/app/Participant Intelligence/participant-intelligence/participant-intelligence.component.ts"`.
- **After commit:** `git revert <sha>`. Alternatively, put back
  `<span class="avatar">{{ initials(p) }}</span>`, the `initials()` helper and the `.avatar` style, then drop the
  `ProfilePictureComponent` import and its entry in `app-participant-table`'s `imports`.
