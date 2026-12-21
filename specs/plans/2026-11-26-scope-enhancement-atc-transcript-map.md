# Plan — Scope Enhancement transcript map for required-author ATCs

**Status:** APPROVED 2026-11-26 (v4). Seed ordering: the seed script runs right after step 1 (operator), no local-file fallback.
**Reference:** `~/a_and_h_office_projects/map-scope-enhancement-to-required-atc` (`scripts/build_matches.js`, `QUERY.md`).
**Not touched:** `/evolution-prep-participants-v2`. Nothing is shared with it except UI patterns.

---

## 1. What the screen answers

> "For every episode of ATCs written by a required author, up to an end date: which forms put this person in scope,
>  and is a Scope Enhancement transcript mapped to it? If not, let me paste one."

```
   WHO            WHY THEM                 WHAT                         ACTION
 ┌────────┐    ┌──────────────────┐    ┌───────────────────────┐    ┌─────────────────────┐
 │required│───►│ forms submitted  │───►│ ATC EPISODE           │───►│ SE transcript ✔/✘   │
 │authors │    │ 0–60 d before    │    │ (ATCs grouped by      │    │ paste → saved in    │
 │(classify)   │ the episode      │    │  nearest gap ≤ 60 d)  │    │ firestore-atc       │
 └────────┘    └──────────────────┘    └───────────────────────┘    └─────────────────────┘
```

---

## 2. Decisions (operator, 2026-11-26)

| Topic | Decision |
|---|---|
| Rows | one row = one **episode** (a profile's ATCs grouped by nearest gap) |
| Episode rule | **nearest-gap chaining, threshold 60 days** (reference value), no max-length cap. Threshold is a setting on screen |
| Form match | form-group dated **0–60 days before** the episode's first ATC (reference rule, unchanged) |
| Scope Enhancement window | **none.** The reference's −90/+30 window existed only for the Dropbox search |
| End date | end date only, default **2026-01-31** (reference `RX_BEFORE`), inclusive |
| Author list | `classify/requiredatcauthors`, seeded once by operator; **shown on screen**, read-only |
| Forms | shown per row ("why picked") + **View forms** dialog with Q&A |
| Skipped episodes | shown as a viewable list with the reason |
| Transcript store | `firestore-atc/atc_se_transcript/{anchorAtcId}` + `atcids` array; one doc per episode |
| Reference transcripts | the 19 extracted ones are **not** imported |
| Testing suite | **last** phase; logic kept in a pure module so it is testable without rework |

---

## 3. Episode grouping: nearest-gap chaining (60 d)

Each profile's ATCs are sorted by `prescription_date`. Walking left to right, an ATC **joins the current episode if its
gap to the previous ATC is ≤ 60 days**; otherwise it starts a new episode. Every profile gets its own grouping, driven
by its own dates. Nothing is anchored on a fixed date.

```
 profile A
   ATC₁      ATC₂        ATC₃                                  ATC₄    ATC₅
   ●──12d──●───20d───●──────────────── 140 d ─────────────●──8d──●
   └──────── episode 1 ────────┘   (140 > 60 → split)     └─ ep 2 ─┘
   rxStart = ATC₁   rxEnd = ATC₃                           rxStart = ATC₄   rxEnd = ATC₅

 profile B
   ATC₁                        ATC₂     ATC₃
   ●─────────── 75 d ─────────●──25d──●
   └ ep 1 ┘   (75 > 60 → split)└─ ep 2 ┘

 profile C   (one ATC only)
   ●   → episode of 1 ATC
```

Why 60: it is the reference's `EPISODE_GAP_DAYS`, so the first build can be **proved correct** against
`data/matches.json`: **first_cycle 96 · second_cycle 134 · standalone_preatc 95 = 325**. The threshold is a setting
(30 / 60 / 90) for comparing counts afterwards.

---

## 4. Form matching and classification ("why this person")

Forms in the **same queue** form one **form-group**, and its date is that of its earliest form. Each episode, oldest
first, takes the **closest unused** form-group dated **0–60 days before** its first ATC.

```
                     form-group (queue Q)          episode
                     earliest form date            first ATC
   ─────────────────────────●────────── 0–60 d ─────────●═══●═══●────────►
                            │                           │
                            └── gap = 19 d  ✔ in window ┘

   form-group in queue P ●──────────── 95 d ─────────────●   ✘ too early (> 60 d)
   form-group in queue R                       ●──────────────── after the ATC ✘ (gap < 0)
```

The forms in the matched group decide the class:

```
   form ids in the matched group                       →  class
   ───────────────────────────────────────────────────────────────────────
   { Guided Pre-ATC }  and the name is NOT "Self-ATC"  →  standalone_preatc
   { Guided Pre-ATC, uP! Life Aspiration Report }      →  first_cycle
   { Guided Pre-ATC, B!G/Legacy  OR  uP! Life Report } →  second_cycle
   anything else                                       →  SKIPPED: "unclassified form mix"
   no form-group in 0–60 d                             →  SKIPPED: "no forms in window"
```

| Form | `formid` |
|---|---|
| Guided Pre-ATC (also reused by Self-ATC) | `pSvB62jcyrgSSUI1WqtC` |
| uP! Life Aspiration Report | `PXG71F09gzNoDCraQFBG` |
| uP! Life Report | `jaGY5kDrrhECQsny95Ns` |
| B!G / Legacy / uP! Life Report | `QundpMXgXlXiCJYZ7WU4` |

**Queue column** = the matched form-group's `queueref` → `queue generation/{id}.queuename`.

---

## 5. Data pipeline (what Load does)

```
 ┌──────────────────────────────┐
 │ default DB                   │  ① 1 read
 │ classify/requiredatcauthors  │──────────► Set<authorId>, id → name
 └──────────────────────────────┘                     │
 ┌──────────────────────────────┐                     │
 │ firestore-forms              │  ② 1 query          │
 │ formsByClient                │  formid in [4 ids]  │  (no orderBy → no composite index; sorted client-side)
 │                              │──────────► keep: queueref + date + profileid
 └──────────────────────────────┘            group: profileid → queueid → [forms]  = FORM-GROUPS
                                                      │ profileids
 ┌──────────────────────────────┐                     ▼
 │ firestore-atc                │  ③ 1 query per profile, pool of 12, progress banner
 │ atc_alpha                    │  where profileid == pid
 │                              │──────────► keep: isdelete ≠ true
 └──────────────────────────────┘                   status ∈ {validated, null, missing}
                                                    product ∈ {uP!, LYL, B!G}
                                                    ≥ 1 author[].id ∈ required list
                                                    prescription_date < endDate + 1 day
                                                      │
                                                      ▼
                                   ④ EPISODES   nearest-gap chaining ≤ 60 d       (§3)
                                   ⑤ MATCH      form-group 0–60 d before, 1:1     (§4)
                                   ⑥ CLASSIFY   first / second / standalone / skipped
                                                      │
 ┌──────────────────────────────┐                     ▼
 │ default DB                   │  ⑦ batched getDoc (unique ids, cached)
 │ profile_data/{pid}           │──────────► participant name  (name ‖ first + last)
 │ queue generation/{qid}       │──────────► queue name
 └──────────────────────────────┘                     │
 ┌──────────────────────────────┐                     ▼
 │ firestore-atc                │  ⑧ where atcids array-contains-any [≤30 per query]
 │ atc_se_transcript            │──────────► transcript ✔ / ✘ per episode
 └──────────────────────────────┘                     │
                                                      ▼
                                       EPISODE ROWS → tiles · filters · table
```

Everything is **read-only** except the one transcript write in §7. DB handles: `AtcFirebaseService.atcDb` /
`.formsDb` for the named databases (as v2 does) and the default `Firestore` for the rest.

---

## 6. Screen layout

```
┌────────────────────────────────── /scope-enhancement-atc-map ──────────────────────────────────────┐
│ Scope Enhancement ↔ ATC map                                                        [ Load ]          │
│ End date [2026-01-31 ▾]   Episode gap [60 d ▾]                                                       │
│ Rules: ATCs ≤ 60 d apart = one episode · forms 0–60 d before the episode · authors from classify    │
├──────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ REQUIRED AUTHORS (11)  Bindu · Pallavi · Sudha · Chandrika · Disha Varma · …          [▾ show ids]  │
├──────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ TILES (click = filter)                                                                                │
│ ┌─────────┐┌─────────┐┌──────────┐┌────────────┐┌───────────┐┌───────────┐┌──────────────────┐      │
│ │ 325     ││ first 96││second 134││standalone95││ SE ✔  n   ││ SE ✘  n   ││ skipped n  [view]│      │
│ │episodes ││         ││          ││            ││           ││           ││                  │      │
│ └─────────┘└─────────┘└──────────┘└────────────┘└───────────┘└───────────┘└──────────────────┘      │
├──────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ [search name/id] [Specialist ▾] [Class ▾] [Queue ▾] [Transcript: all/yes/no]   [Clear] showing n/N  │
├─────────────┬──────────────┬───────────────────┬────────────┬──────────────────────┬─────────┬──────┤
│ Participant │ Specialist   │ Prescription      │ Queue      │ Forms (why picked)   │ SE tx   │Action│
├─────────────┼──────────────┼───────────────────┼────────────┼──────────────────────┼─────────┼──────┤
│ A. Kumar    │ Bindu        │ 2025-11-04        │ uP! Prep   │ first_cycle          │ ✔ 12.4k │ view │
│ profileid…  │              │ → 2025-12-01      │            │ Pre-ATC + Aspiration │         │ repl.│
│             │              │ 3 ATCs            │            │ 2025-10-20 · −15 d   │         │      │
│             │              │                   │            │ [view forms]         │         │      │
├─────────────┼──────────────┼───────────────────┼────────────┼──────────────────────┼─────────┼──────┤
│ R. Shah     │ Pallavi,     │ 2025-12-19        │ B!G Diag   │ second_cycle         │ ✘       │paste │
│ profileid…  │ Sudha        │ 1 ATC             │            │ Pre-ATC + B!G        │         │      │
│             │              │                   │            │ 2025-11-30 · −19 d   │         │      │
│             │              │                   │            │ [view forms]         │         │      │
├─────────────┴──────────────┴───────────────────┴────────────┴──────────────────────┴─────────┴──────┤
│                                              ◄ 1 2 3 … ►  25 / 50 / 100 per page                    │
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Column rules:
- **Participant:** `profile_data` name, with the profileid below it.
- **Specialist:** names of the episode's authors who are **in the required list** (from classify), de-duplicated.
- **Prescription:** rxStart → rxEnd (one date if they are equal), plus the ATC count.
- **Queue:** the matched form-group's queue name.
- **Forms:** class, form names, group date, and its gap to rxStart.
- **SE tx:** ✔ with the character count, or ✘.

### 6a. View forms dialog ("how we picked this person")

```
┌─────────────────────────── R. Shah · second_cycle ────────────────────────────┐
│ WHY: form-group in queue "B!G Diag" dated 2025-11-30,                          │
│      19 days before the episode's first ATC (window 0–60 d)                    │
│                                                                                │
│ MATCHED FORMS                                                                  │
│  ▸ Guided Pre-ATC          2025-11-30   [▾ Q&A]                                │
│      What brings you here? : …                                                 │
│      Your goal for 90 days : …                                                 │
│  ▸ B!G Life Report         2025-12-02   [▾ Q&A]                                │
│                                                                                │
│ EPISODE ATCs                                                                   │
│  c3d4…  2025-12-19  product B!G  authors: Pallavi, Sudha                       │
│                                                                                │
│ OTHER FORM-GROUPS OF THIS PERSON                                               │
│  queue "uP! Prep" 2024-03-02  → used by episode 2024-04-10                     │
│  queue "X"        2023-01-15  → not used (no episode in window)                │
│                                                                       [Close]  │
└────────────────────────────────────────────────────────────────────────────────┘
```
- Q&A is loaded **only when a form is expanded**: one `getDoc` on `formsByClient`.
- Fields of type `label`, `video` or `audio`, and empty answers, are dropped. Date answers are shown as `YYYY-MM-DD`
  (the reference `fetchForms` rule).

### 6b. Skipped list (from the "skipped" tile)

```
┌──────────────────────────── Skipped episodes (n) ─────────────────────────────┐
│ Participant   Episode            ATCs  Specialist   Reason                      │
│ M. Rao        2025-06-02         2     Bindu        no forms in 0–60 d window   │
│ K. Iyer       2025-09-14         1     Sudha        unclassified form mix:      │
│                                                     Pre-ATC + Aspiration + B!G  │
│ S. Nair       2025-10-01         1     Pallavi      Pre-ATC named "Self-ATC"    │
└────────────────────────────────────────────────────────────────────────────────┘
```

### 6c. Transcript dialog (paste / view / replace)

```
┌──────────────────── Scope Enhancement transcript ─────────────────────┐
│ R. Shah · second_cycle · episode 2025-12-19 · 1 ATC                    │
│ ATC ids: c3d4…   authors: Pallavi, Sudha                               │
│ ┌────────────────────────────────────────────────────────────────────┐ │
│ │ paste the transcript here…                                         │ │
│ │                                                                    │ │
│ └────────────────────────────────────────────────────────────────────┘ │
│ 0 characters (minimum 200)                         [Cancel]  [Save]    │
│ (on replace: "saved 2026-11-20 by X · 12,431 chars" + confirm)         │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 7. Saving the transcript

```
  [Save] ─► validate: trimmed text ≥ 200 chars ─✘─► inline error, Save disabled
                │✔
                ▼
          doc exists? ──yes──► confirm "Replace existing transcript?" ──no──► stop
                │no / yes
                ▼
  setDoc( firestore-atc / atc_se_transcript / {anchorAtcId}, payload, { merge: true } )
                ▼
  row flips to ✔ in place · tiles update · snackbar "Saved for R. Shah"
```

Document shape: **one doc per episode**, findable by **any** of its ATC ids.

```
 firestore-atc
 └─ atc_se_transcript
    └─ {anchorAtcId}                 ← the episode's FIRST ATC id
         anchoratcid       "c3d4…"
         atcids            ["c3d4…", "e5f6…"]   ← lookup: where('atcids','array-contains', anyAtcId)
         profileid         "…"
         participantname   "R. Shah"
         class             "second_cycle"
         rxstart, rxend    Timestamp
         formids           ["pSvB…", "Qund…"]
         formgroupqueueid  "…"
         authorids         ["DTql…", "ygGo…"]   (required authors only)
         episodegapdays    60
         transcript_text   "…"
         chars             12431
         source            "paste"
         savedby           { uid, pid }   savedat  (first save — kept on replace)
         updatedby         { uid, pid }   updatedat
```

If the threshold changes later, an episode's anchor can change too. The presence lookup therefore goes through
`atcids array-contains-any`, not the doc id, so a transcript saved under one grouping is still found under another.

---

## 8. Code layout

```
src/app/ATC-Ops/scope-enhancement-map/
 ├─ scope-enhancement-map.ts              PURE (no Angular, no Firestore): everything rule-shaped
 │    CONSTANTS        FORM_IDS, ALLOWED_PRODUCT, ALLOWED_STATUS, MATCH_WINDOW_DAYS=60,
 │                     DEFAULT_GAP_DAYS=60, DEFAULT_END='2026-01-31', MIN_TRANSCRIPT_CHARS=200
 │    parseAuthorList  {authors:[{id,name}]}  |  {name:id}   → { ids:Set, nameOf }
 │    endExclusive     end date → next-day midnight
 │    groupForms       raw forms → profileid → queueid → FormGroup
 │    isRequiredAtc    status / product / isdelete / author / date
 │    clusterEpisodes  sorted ATCs + gapDays → Episode[]
 │    matchFormGroups  episodes × groups → 1:1 greedy, closest, 0–60 d
 │    classifyGroup    form ids + names → class | skip reason
 │    toEpisodeRow     episode + group + names → row view model
 │    renderFormQA     formarray → [{q, a}]
 │    filterRows / tileCounts / chunk30
 │    validateTranscript / transcriptPayload
 ├─ scope-enhancement-map.component.ts/.html/.css   load orchestration, table, tiles, filters
 ├─ forms-view.dialog.ts                            §6a
 ├─ skipped-list.dialog.ts                          §6b
 └─ se-transcript.dialog.ts                         §6c
src/app/app.routes.ts      + { path: 'scope-enhancement-atc-map', loadComponent: …, canActivate: [authGuard] }
scripts/seed-required-atc-authors.js   one-off, operator-run under pass-env; JSON never committed
```

`data-testid` prefix **`sem`**, literal strings only, so the testing phase needs no markup changes.

---

## 9. Build order (each step ends with a clean `ng build` and a commit)

```
 0 PROBE ──► 1 PURE ──► 2 READ PATH ──► 3 DIALOGS ──► 4 WRITE PATH ──► 5 REVIEW ──► 6 SEED ──► 7 TESTS ──► 8 JOURNAL
  (you)      module     table+tiles      forms +       transcript       you, real    classify   unit +      PROGRESS
                        = 96/134/95      skipped       + rules check    data         (you)      e2e         .md
```

| # | Step | Done when |
|---|---|---|
| 0 | Read-only probe (operator runs `pass-env …`; it needs your passphrase): forms count + `formarray` size, the shape of `atc_alpha.author`, whether ATCs carry `authorprofileid` | the shapes are known. If forms are too heavy, drop `formarray` from the list load and fetch Q&A on expand only |
| 1 | Pure module | compiles; every function used by step 2 |
| 2 | Read path: authors strip, settings, pipeline, tiles, filters, table | **with gap 60 and end 2026-01-31: 96 / 134 / 95** |
| 3 | Forms dialog + skipped list | every row can explain itself |
| 4 | Transcript dialog + write + presence lookup; check firestore-atc rules allow the write | paste → ✔ without reload; reopen shows the text |
| 5 | Operator review on real data | sign-off |
| 6 | Seed `classify/requiredatcauthors` (operator, prod write) | the screen loads authors from classify |
| 7 | Testing suite (operator directive: last): unit spec for every pure fn incl. window edges + negative cases; interactive emulator run; hub `atc` suite (needs approval as the 4th ATC screen) | green |
| 8 | Journal `specs/journals/2026-11-26-scope-enhancement-atc-map.md` + PROGRESS.md | written |

**Until step 6 lands**, step 2 needs the author list. The screen shows an "authors not configured" state. For local
development, an optional dev-only fallback reads the list from an untracked local file, never committed. The seed can
also be moved earlier if you prefer.

---

## 10. Risks

| Risk | Mitigation |
|---|---|
| Forms pull is large (every qualifying form + `formarray`) | step-0 measure → Q&A on demand |
| Hundreds of per-profile ATC queries | pool of 12, progress banner, tiles fill as it goes (v2 pattern) |
| `author` field has different shapes across ATC versions | `isRequiredAtc` accepts the array-of-`{id}` and map shapes (step 0 confirms) |
| firestore-atc rules block the new collection | checked in step 4 before the UI write ships |
| ATC data rule (CLAUDE.md) | the screen reads prod as an app (normal); automated tests touch **emulator only** |

---

## 11. Revision 2026-11-30 (operator-approved): precomputed, one collection

**Why:** this is past data (end date fixed at 2026-01-31), so recomputing it in the browser on every load re-reads the
same thousands of forms + ~2,000 per-profile ATC queries each time. The reference project already runs this query.

```
 OFFLINE, ONCE (reference project, read-only, pass-env)            IN THE APP
 scripts/export_episodes.js  ─►  data/episodes_export.json  ──[Import, once]──►  firestore-atc/atc_se_transcript/{anchorAtcId}
   (build_matches.js steps 0–5 + queue,      meta + episodes + skipped           one doc per episode: metadata + transcript
    form ids/doc ids, author ids; no Dropbox) (local, never committed)
```

- **One collection only:** `firestore-atc/atc_se_transcript/{anchorAtcId}` holds the episode metadata
  (`atcids, profileid, participantname, class, product, rxstart, rxend, authorids, authornames,
  formgroup{queueid, queuename, date, gapdays, formids, formnames, formdocids}, importedat`) and, once pasted,
  `transcript_text, chars, savedby/savedat, updatedby/updatedat` in the SAME doc.
- **Local only:** build meta (builtAt, rxBefore, gap, window, counts) and skipped episodes stay in the JSON file.
- **classify/requiredatcauthors** unchanged (authors strip + specialist filter).
- **Screen load:** 1 classify read + 1 query (325 docs). View forms reads only `formdocids` on click.
- **Re-import** merges metadata only; transcript fields are never touched by an import.
- Removed from the screen: gap / end-date controls, the skipped list, the in-browser matching pipeline
  (the rules now live only in `export_episodes.js`).
- Known trade-off: transcripts download with the list; if that grows heavy, move `transcript_text` to a
  subcollection of the same doc.

---

## 12. Revision 2026-11-30 (operator-approved): two exports, one collection, no classify

**Input:** two finished exports (reference project `data/`), imported once each into the same collection:

| set | file | meta | episodes |
|---|---|---|---|
| `core` | `episodes_export_latest_before_rx.json` | products uP!/LYL · required authors · groupDate `latest_before_rx` | 378 (113 / 173 / 92) |
| `lfl` | `episodes_export_lfl_latest_before_rx.json` | products LFL · **any author** · groupDate `latest_before_rx` | 21 (0 / 21 / 0) |

No shared anchor ids or ATC ids between them; every display field is present in both.

- **`source` map on every doc** (copied from the file's `meta` at import): `set` (`lfl` if products include LFL,
  else `core`), `products[]`, `anyauthor`, `groupdate`, `rxbefore`, `gapdays`, `windowdays`, `builtat`.
  The rules strip is built from the distinct sources; a **Set** filter (Core / LFL) scopes tiles and table.
  Files without `meta.products` / `meta.groupDate` (older exports) are rejected.
- **Transcript field `source:'paste'` → `transcriptsource`** so it cannot clash with the `source` map.
- **classify/requiredatcauthors dropped.** The LFL set's 12 authors are not in the required list, so the specialist
  filter is built from the authors stored on the rows. The classify read, the authors strip and the author-setup
  dialog are removed. Load = 1 query.
- **Dates shown as IST days** (UTC+5:30), not UTC — 14 core rows were off by one day.
