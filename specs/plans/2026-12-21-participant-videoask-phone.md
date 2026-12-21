# Participant Video Ask — phone version (approved 2026-12-21)

Source: approved design (prototype "STARLABS · Participant Video Ask", phone section: cards, 2 filters, full-screen player).
Branch: feature/participant-videoask (after d16bce36). Phone = screen width ≤ 720px (and landscape phones ≤ 480px tall).
Logic, data and queries stay as they are; this is layout + touch handling only.
**No Desktop / Mobile switch** (operator, 21 Dec): the same page adapts by itself to the screen size; nothing to pick.

| # | Part | Phone version | Notes |
|---|------|---------------|-------|
| 1 | Top of page | Title + small counter chips (To review · Reviewed · Conversion failed), tap to filter as now. | Same numbers, smaller. |
| 2 | Filters | Visible: **Type → its list** and **Participant**. Everything else (Stage / Video Ask, Template, Tags, Date, Group by, Sort, Export, Clear) in a **More filters** sheet that slides up. Filter lists open full width. | Same filters, same behaviour. |
| 3 | Answer list | One **card** per answer: name (+ New user), series / template, event, question, upload date, tags as chips; the answer thumbnail on the right. **Tap the card to play** in the full-screen player. No sideways scrolling. | Replaces the table under 720px. |
| 4 | Series + groups | Participant + series: one card per person per series with "Answer k of n" and dots. Other groupings: a group card (name, numbers, Watch and tag), tap to open its answer cards. | Same data as desktop. |
| 5 | Review buttons | **Review N one by one** and **Just watch** fixed at the bottom of the screen. | |
| 6 | Full-screen player | Video fills the screen; question and name at the top. **Tap right** next answer, **tap left** previous, **swipe** next participant, **hold** to pause. Big **Good to go** button + **Other tag**; tags and team notes in a sheet. Speed and progress bar at the bottom. Phone **Back** closes it. A "How to watch" hint the first time only. | Desktop player unchanged. |
| 7 | Tagging on the phone | **Good to go in one tap, with Undo for 5 seconds** instead of the confirm pop-up (see question 1). Other tags in the sheet, same as desktop. | |
| 8 | Retry, notes, log, participant panel | Retry under the card's thumbnail; notes, View log and the participant panel open as full-screen sheets. | |
| 9 | Templates page | **Unchanged** (operator: leave it as it is). | |
| 10 | Check | Chrome phone emulation (390×844, 360×800, landscape) on 4200, read-only, + your own phone. | |

Decisions (operator, 21 Dec)
1. Phone Good to go: one tap + 5-second Undo, no pop-up. Desktop keeps the pop-up.
2. Templates page: not made for phones; left as it is.
3. Swipe in the player = next participant (skips the rest of this person's answers).
