# 2026-12-09 — Workshop dashboard: Move next no longer opens / scrolls to Participant Data

## Request (operator)
"in the workshop dashboard in the Participant Progress Details there is a move next button .. when click that button
also its scrolling to bottom Participant Data .. i dont want when click the move next.. here only scroll when click
the row".

## Cause
The Move next button lives inside the progress-table row. The row's `(click)="onParticipantClick(row)"` selects the
person, fills Participant Data and, 500 ms later, calls `scrollToParticipantData()`. The button's click bubbled up to
the row, so every move also opened Participant Data and scrolled the page down. The template comment from the
redesign even said so ("an enabled one still bubbles"); it was carried over from the Material button, never chosen.

## Change (`workshop-dashboard.component.html`, the routed v1 screen only)
- The enabled Move next stops its click: `(click)="$event.stopPropagation(); moveParticipantToNext(participant)"`.
  `moveParticipantToNext` itself never selects or scrolls; it only refreshes Participant Data when the moved person is
  the one already open, which stays as it was.
- **Kept on purpose:** a DISABLED Move next (Completed / Zoom Call) has `pointer-events: none` (needed so its tooltip
  wrapper can show the reason), so a click on it lands on the wrapper and still reaches the row → selects and scrolls,
  as before. Flip it by moving the `stopPropagation` to the wrapper if the operator wants that cell inert too.
- New hook `wd-move-next-wrap` on the tooltip wrapper. Why a hook for a behaviour fix: hub `main` runs against every
  app branch and the hub-ahead guard skips a spec FILE only when it references a hook the branch lacks, so the new
  spec needs one to stay quiet on branches without the fix.
- `workshop-dashboardv2.component.html` not touched: v2 is not routed or imported anywhere.

## e2e (hub `starlabs-e2e-tests`, new file `workshops/workshop-dashboard-move-next-no-scroll.spec.ts`)
- WMN-01 Move next → the write lands (step completed, row reads Completed) but no row picked, Participant Data still
  "No Participant Selected", and no `scrollIntoView` on `#participantDataCard` 1.5 s later.
- WMN-02 [control] row click still opens p0 and scrolls (in viewport); Move next on the open p0 scrolls nowhere and
  keeps p0 open.
- WMN-03 [kept] disabled "Completed" → click on the wrapper reaches the row → p0 opens and scrolls.
- "No scroll" is observed with an init-script recorder on `Element.prototype.scrollIntoView` (by element id), not with
  viewport checks: Playwright auto-scrolling to the button can bring the top of Participant Data into view by itself.

## Verified
- `ng build --configuration development` exit 0 (only the 3 known Journey CSS warnings).
- Readiness gate with the template passed explicitly: MATCHED (`wd-move-next-wrap` referenced literally).
- Emulator, targeted (this file + `workshop-dashboard-move-next-claimed.spec.ts`, which clicks the same button):
  5/5 green. Hub pushed as `9163a55` (rebased over Sashong's journey JCH-21 commits).
- Not touched in the hub: an uncommitted edit to `workshops/eiflix-kpi-dashboard.spec.ts` (12:48, after my morning
  push `a1ff64c`) — another session's work, left in the working tree.
