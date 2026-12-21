# 2026-12-18 — Workshop editor: the outcome Title box could not be typed in

**Reported:** `/workshopconfig/WB7ljrWAXtwFbnsgEzbA` (an evergreen workshop), Enrollment Page → Outcomes: "I can't type".

**What was wrong:** each outcome row (`workshop-configurationv2.component.html`, the `formArrayName="outcome"` card) carried
`<div class="help">{{ h('title') }}</div>`. `h('title')` is the help of the **workshop's own Title field** ("The big heading on the
enrollment page…"), not anything about outcomes. The row is a flex row and `.list-row .input { flex: 1 }` lets the Title box shrink
to nothing, while the long help text takes its full width. In the half-width Outcomes card the Title box ended up 0 px wide inside,
so it could not be clicked or typed in. The Value box (fixed 110 px) still worked.

**Not just evergreen:** every workshop had it, since the screen came in (`25469757`, 8 Sept). It is the only list row on the
screen with a help line inside it.

**How it was confirmed:** production's outcome data for that workshop is normal (3 rows, values set, titles empty; read only). A
copy of the document in the local emulator reproduced it: clicking the Title box timed out, its inner width was 0, and typing went
nowhere; the Value box took typing.

**Fix:** delete that help line from the row (the card already has its own help line at the top, `h('outcome')`), and add the
hook `wc2-outcome-title` on the Title input. Nothing else changes: same form controls, same save shape (`detailpage.outcome` =
`[{ value, title }]`).

**Test:** hub `workshops/workshop-config-outcomes.spec.ts` (WCO-01), its own file so the hub-ahead guard skips it on branches
without the hook. Seeds an evergreen workshop with outcomes as stored on the reported one, checks the workshop-title help is not in
the card and every Title box is wider than 100 px, types titles into stored rows and a new row, saves, checks Firestore, reloads.
Not run locally: the operator asked (2026-12-18) for tests to be written and run in CI only. Static checks: tsc clean, listed,
readiness MATCHED against `origin/development`.
