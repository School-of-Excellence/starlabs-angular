# 2026-12-16 — Removed the unversioned Material theme link (unpkg) from index.html

**What:** `src/index.html` no longer loads `https://unpkg.com/@angular/material/prebuilt-themes/indigo-pink.css`. Two lines in
`src/styles.css` keep the only thing it still did. Uncommitted; the operator commits.

**Why it had to go**
- **No version.** It served whatever Material release is newest: 22.3.4 that day, while the app uses 19.2. The look of every
  screen could change on somebody else's release day.
- **It sat before everything and blocked the first paint** (about 0.4 s here for a redirect plus 110 KB), and the app
  depended on that website being up. A failed request logged a console error and failed an e2e case (EKD-08).
- **The app already bundles the same theme** (`src/styles.css` import and `angular.json`), and those load after it.

**How we know nothing changes**
- **File comparison:** 2,178 declarations. 676 are overridden by the bundle. The other 1,502 are all theme variables, none is
  an ordinary property. Something in the app reads 65 of those names; the bundle wins for them too (its selectors are
  `html .mat-…`), or they need an accent / warn date picker, which the app does not have.
- **The one real effect:** `--mat-stepper-header-hover/focus-state-layer-shape` = 4px. Without it the grey box behind a hovered
  step falls back to 12px (the azure-blue theme's medium corner). Only Create Queue and Arena Space have steppers.
  Kept at 4px in `styles.css`, so the look is the same.
- **In the browser (emulator):** 20 screens, every element's styles with the link on and off, with hover / focus forced and
  a select, menu and date picker opened where there is one: only those corners. After the change, putting the old link
  back made no difference on 5 of them, both stepper screens included.

**Surprises**
- **The first comparison said "0 differences" and was wrong.** `link.disabled = false` downloads the file again, so the "on
  again" recording had no theme and the noise filter swallowed every real difference. Use `link.sheet.disabled`, and
  always require a known difference to be found.
- Chrome now lists custom properties in a computed style; compare by name or leave them out.

**Not checked:** a production build (dev server only); real phones.

**Other things loaded from outside**
- No version: the OpenVidu video element loads MediaPipe face_mesh from jsdelivr (`openvidu-video-element.component.ts:77`).
- Versioned, fine: Font Awesome 6.5.0 (index.html) and 6.4.0 (arena-design-insights), SortableJS 1.15.2 (segment board).
- Google Fonts: about 30 links in index.html, many asking for the same fonts again. Not touched.
- `src/coi-serviceworker.js` still names the unpkg theme in a comment; left alone, because any change to that file makes
  every browser update its service worker.
