#!/usr/bin/env python3
"""Daily Question — pages and sorting for the Responses and Streaks tables (mockup, 2026-12-10). Static HTML + CSS.

The screen's own stylesheet is copied in unchanged; the NEW block is the only new styling. Sample rows come from the two
earlier mockups of the same day (their generators are run for their data and markup helpers only). The phone frame is an
<iframe srcdoc> 375 px wide, so the real media/container queries apply. No scripts.
Usage: python3 gen-mockup.py <out.html>
"""
import html
import pathlib
import runpy
import sys

HERE = pathlib.Path(__file__).resolve().parent
JOURNALS = HERE.parent
OUT = pathlib.Path(sys.argv[1])
e = html.escape

# The earlier generators write their own mockup when run: send that to a throwaway file.
_argv = sys.argv
sys.argv = ['x', str(OUT.parent / '_ignore.html')]
R = runpy.run_path(str(JOURNALS / '2026-12-10-eiflix-daily-question-responses' / 'gen-mockup.py'))
S = runpy.run_path(str(JOURNALS / '2026-12-10-eiflix-daily-question-streaks' / 'gen-mockup.py'))
sys.argv = _argv
(OUT.parent / '_ignore.html').unlink(missing_ok=True)

screen_css = R['screen_css']
ICON_SEARCH = R['ICON_SEARCH']

def svg(d, cls='edq-ic'):
    return f'<svg class="{cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="{d}"/></svg>'

UP = svg('M12 19V5M5 12l7-7 7 7', 'edq-ic edq-sort-ic')
DOWN = svg('M12 5v14M19 12l-7 7-7-7', 'edq-ic edq-sort-ic')
UPDOWN = svg('M8 9l4-4 4 4M16 15l-4 4-4-4', 'edq-ic edq-sort-ic')
FIRST = svg('M6 5v14M18 18l-6-6 6-6')
PREV = svg('M15 18l-6-6 6-6')
NEXT = svg('M9 18l6-6-6-6')
LAST = svg('M18 5v14M6 18l6-6-6-6')
DIR_UP = svg('M12 19V5M5 12l7-7 7 7')
DIR_DOWN = svg('M12 5v14M19 12l-7 7-7-7')


# ─────────────────────────── the pieces ───────────────────────────

def th(label, *, num=False, sort=None):
    """A sortable header. sort: None | 'asc' | 'desc'."""
    cls = ' class="edq-num"' if num else ''
    aria = {'asc': ' aria-sort="ascending"', 'desc': ' aria-sort="descending"'}.get(sort, '')
    ic = {'asc': UP, 'desc': DOWN}.get(sort, UPDOWN)
    on = ' is-on' if sort else ''
    return f'<th scope="col"{cls}{aria}><button class="edq-sort{on}" type="button">{label}{ic}</button></th>'


def pager(start, end, total, size=50, *, first_off=None, last_off=None):
    first_off = start <= 1 if first_off is None else first_off
    last_off = end >= total if last_off is None else last_off
    opts = ''.join(f'<option{" selected" if n == size else ""}>{n}</option>' for n in (25, 50, 100))
    d1 = ' disabled' if first_off else ''
    d2 = ' disabled' if last_off else ''
    return f'''
      <div class="edq-pager">
        <label class="edq-pager-size">Items per page <select class="edq-select edq-select--sm" aria-label="Items per page">{opts}</select></label>
        <span class="edq-pager-range">{start} – {end} of {total}</span>
        <span class="edq-pager-nav">
          <button class="edq-iconbtn" type="button" aria-label="First page"{d1}>{FIRST}</button>
          <button class="edq-iconbtn" type="button" aria-label="Previous page"{d1}>{PREV}</button>
          <button class="edq-iconbtn" type="button" aria-label="Next page"{d2}>{NEXT}</button>
          <button class="edq-iconbtn" type="button" aria-label="Last page"{d2}>{LAST}</button>
        </span>
      </div>'''


def pager_numbers(page, pages, start, end, total):
    nums = ''.join(f'<button class="edq-pg{" is-on" if n == page else ""}" type="button"{" aria-current=\"page\"" if n == page else ""}>{n}</button>' for n in range(1, pages + 1))
    return f'''
      <div class="edq-pager edq-pager--b">
        <span class="edq-pager-range">{start} – {end} of {total}</span>
        <span class="edq-pager-nav">
          <button class="edq-iconbtn" type="button" aria-label="Previous page"{" disabled" if page == 1 else ""}>{PREV}</button>
          {nums}
          <button class="edq-iconbtn" type="button" aria-label="Next page"{" disabled" if page == pages else ""}>{NEXT}</button>
        </span>
      </div>'''


def sort_bar(options, picked, direction):
    """Shown only when the rows stack (no column headers): the same sort as a menu + a direction button."""
    opts = ''.join(f'<option{" selected" if o == picked else ""}>{o}</option>' for o in options)
    icon, label = (DIR_UP, 'Ascending') if direction == 'asc' else (DIR_DOWN, 'Descending')
    return f'''<span class="edq-sortbar"><select class="edq-select edq-select--sm" aria-label="Sort by">{opts}</select><button class="edq-iconbtn edq-iconbtn--b" type="button" aria-label="{label}">{icon}</button></span>'''


# ─────────────────────────── Responses ───────────────────────────

RESP_COLS = ['Name', 'Answer', 'Answered', 'From']

def resp_table(rows, cell, sort_col, sort_dir, *, foot, more=0):
    heads = ''.join(th(c, sort=sort_dir if c == sort_col else None) for c in RESP_COLS)
    crop = f'<div class="mk-crop">… {more} more rows in the mockup sample</div>' if more else ''
    return f'''
      <div class="edq-rt-tools">
        <span class="edq-search edq-rt-search">{ICON_SEARCH}<input class="edq-input" type="text" placeholder="Search name or email" aria-label="Search name or email"></span>
        {sort_bar(RESP_COLS, sort_col, sort_dir)}
      </div>
      <div class="edq-rt-wrap"><table class="edq-rt">
        <colgroup><col class="c-who"><col><col class="c-on"><col class="c-via"></colgroup>
        <thead><tr>{heads}</tr></thead>
        <tbody>{R['rows_html'](rows, cell)}</tbody>
      </table>{crop}</div>{foot}'''


def resp_detail(rows, sort_col, sort_dir, foot, more):
    t, q, n, _ = R['Q'][4][0]
    return f'''
        <section class="edq-sheet edq-rd">{R['detail_head'](4, t, q)}
          <div class="edq-sheet-body edq-rd-body">
            {R['stats'](n, 2)}
            {resp_table(rows, R['text_cell'], sort_col, sort_dir, foot=foot, more=more)}
          </div>
        </section>'''


def resp_page():
    t, q, n, _ = R['Q'][4][0]
    rows = R['TEXT_ROWS']
    detail = resp_detail(rows, 'Answered', 'asc', pager(1, 50, n), 50 - len(rows))
    return f'''
<div class="edq-root"><div class="edq-page">
  {R['header']('Responses', ('Questions', 'Responses', 'Streaks', 'Settings'))}
  <div class="edq-rs-wrap"><div class="edq-resp">
    <section class="edq-sheet edq-rl">
      <div class="edq-sheet-head edq-rl-head"><div class="edq-monthnav">
        <button class="edq-iconbtn edq-iconbtn--b" type="button" aria-label="Previous month">{R['ICON_PREV']}</button>
        <h2 class="edq-h2 edq-month">December 2026</h2>
        <button class="edq-iconbtn edq-iconbtn--b" type="button" aria-label="Next month" disabled>{R['ICON_NEXT']}</button>
      </div></div>
      <div class="edq-rl-list">{R['a_list'](4)}</div>
    </section>
    {detail}
  </div></div>
</div></div>'''


def resp_name_page2():
    """The same question sorted by Name A→Z, on its last page."""
    t, q, n, _ = R['Q'][4][0]
    rows = sorted(R['TEXT_ROWS'], key=lambda r: r[0].lower())[-5:]
    return resp_detail(rows, 'Name', 'asc', pager(51, n, n), max(n - 50 - len(rows), 0))


# ─────────────────────────── Streaks ───────────────────────────

SK_COLS = [('Name', False), ('Status', False), ('Streak', True), ('Best', True), ('Last answered', False),
           ('Answers', True), ('First answer', False), ('Restores', True)]

def sk_table(people, sort_col, sort_dir, *, foot, more=0):
    heads = ''.join(th(c, num=num, sort=sort_dir if c == sort_col else None) for c, num in SK_COLS)
    crop = f'<div class="mk-crop">… {more} more rows in the mockup sample</div>' if more else ''
    return f'''
      <div class="edq-rt-wrap"><table class="edq-rt edq-sk">
        <colgroup><col class="c-who"><col class="c-st"><col class="c-streak"><col class="c-best"><col class="c-last"><col class="c-ans"><col class="c-first"><col class="c-rest"></colgroup>
        <thead><tr>{heads}</tr></thead>
        <tbody>{S['rows_html'](people)}</tbody>
      </table>{crop}</div>{foot}'''


def sk_sheet(people, sort_col, sort_dir, *, total=186, start=1, end=50, size=50, foot=None, more=None):
    foot = pager(start, end, total, size) if foot is None else foot
    more = max(min(total, end) - start + 1 - len(people), 0) if more is None else more
    return f'''
    {S['cards']('all').replace('New (last 7 days)', 'New users')}
    <section class="edq-sheet">
      <div class="edq-sheet-body">
        <div class="edq-sk-tools">
          <span class="edq-search edq-rt-search">{ICON_SEARCH}<input class="edq-input" type="text" placeholder="Search name or email" aria-label="Search name or email"></span>
          {sort_bar([c for c, _ in SK_COLS], sort_col, sort_dir)}
        </div>
        {sk_table(people, sort_col, sort_dir, foot=foot, more=more)}
      </div>
    </section>'''


def sk_page(people, sort_col, sort_dir, **kw):
    return f'''
<div class="edq-root"><div class="edq-page">
  {R['header']('Streaks', ('Questions', 'Responses', 'Streaks', 'Settings'))}
  <div class="edq-sk-wrap">{sk_sheet(people, sort_col, sort_dir, **kw)}</div>
</div></div>'''


BY_STREAK = sorted(S['P'], key=lambda p: (-p[4], -p[5], p[0].lower()))


# ─────────────────────────── styles ───────────────────────────

NEW_CSS = '''
/* ═════════ NEW — sorting and pages (2026-12-10) ═════════ */
/* a sortable column head is a button; the sorted one is darker with its arrow, the others show a faint ↕ */
.edq-rt th:has(> .edq-sort) { padding:0; }
.edq-sort { display:flex; align-items:center; gap:4px; width:100%; padding:9px 10px; font:inherit; letter-spacing:inherit; text-transform:inherit; color:inherit; text-align:inherit; white-space:nowrap; }
.edq-rt th.edq-num .edq-sort { flex-direction:row-reverse; justify-content:flex-start; }
.edq-sort-ic { flex:none; width:12px; height:12px; opacity:.35; }
/* Streaks: each column as wide as its head + arrow needs (measured); so the table now stacks below a 1060px block
   (was 980), which keeps Name at 200px+ */
.edq-sk col.c-st { width:172px; } .edq-sk col.c-streak { width:88px; } .edq-sk col.c-best { width:76px; }
.edq-sk col.c-last { width:142px; } .edq-sk col.c-ans { width:100px; } .edq-sk col.c-first { width:130px; }
.edq-sk col.c-rest { width:102px; }
.edq-sort:hover { color:var(--t1); }
.edq-sort:hover .edq-sort-ic { opacity:.7; }
.edq-sort.is-on { color:var(--primary); }
.edq-sort.is-on .edq-sort-ic { opacity:1; }
/* the pager (the other StarLabs tables' words: Items per page · 1 – 50 of 186 · first / previous / next / last) */
.edq-pager { display:flex; align-items:center; justify-content:flex-end; flex-wrap:wrap; gap:8px 20px; margin-top:12px; font-size:12.5px; color:var(--t2); }
.edq-pager-size { display:inline-flex; align-items:center; gap:8px; white-space:nowrap; }
.edq-select--sm { width:auto; height:32px; padding:0 30px 0 10px; font-size:13px; background-position:right 10px center; }
.edq-pager-range { color:var(--t1); font-variant-numeric:tabular-nums; white-space:nowrap; }
.edq-pager-nav { display:inline-flex; align-items:center; gap:2px; }
.edq-pager-nav .edq-iconbtn { width:32px; height:32px; }
.edq-pager--b { justify-content:space-between; }
.edq-pg { min-width:32px; height:32px; padding:0 8px; border-radius:8px; font-size:13px; font-weight:600; color:var(--t2); }
.edq-pg:hover { background:var(--picked); color:var(--t1); }
.edq-pg.is-on { background:var(--primary); color:#fff; }
/* the stacked layouts have no column heads: the same sort as a menu + a direction button (hidden otherwise) */
.edq-rt-tools, .edq-sk-tools { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.edq-sortbar { display:none; align-items:center; gap:6px; }
@container edqsk (max-width:980px) { .edq-sk-tools .edq-sortbar { display:inline-flex; } }
@media (max-width:640px) {
  .edq-rd-body .edq-rt-tools .edq-sortbar { display:inline-flex; }
  .edq-rt-tools .edq-rt-search, .edq-sk-tools .edq-rt-search { flex:1 1 100%; }
  .edq-pager { justify-content:space-between; gap:10px 12px; }
}
'''

MK_CSS = R['MK_CSS'] + '''
.mk-note-row { display:flex; gap:24px; align-items:flex-start; }
.mk-list { margin:8px 0 0; padding-left:18px; font-size:13px; color:#56647b; line-height:1.6; max-width:980px; }
.mk-list b { color:#1a2535; }
.mk-heads { display:flex; gap:28px; align-items:center; padding:18px 24px; background:#f4f6f9; }
.mk-heads table { width:180px; }
.mk-cap { font-size:11px; color:#617086; text-align:center; margin-top:6px; }
'''


def doc(body, extra_css=''):
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Daily Question — table pages and sorting mockup</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@600;700&display=swap" rel="stylesheet">
<style>
/* Pages + sorting mockup (2026-12-10) — StarLabs /eiflixdailyquestion. Static HTML + CSS, no scripts. Sample data only.
   The screen's own stylesheet is copied in unchanged; the NEW block at the end is the only new styling.
   mk-* classes are mockup framing only. */
{MK_CSS}
{screen_css}
{NEW_CSS}
{extra_css}
</style>
</head>
<body>{body}</body>
</html>
'''


def head_states():
    cell = lambda inner: f'<div><div class="edq-rt-wrap"><table class="edq-rt"><thead><tr>{inner}</tr></thead></table></div>'
    return f'''<div class="edq-root mk-transparent"><div class="mk-heads">
      {cell(th('Answered'))}<div class="mk-cap">not sorted (faint ↕)</div></div>
      {cell(th('Answered', sort='asc'))}<div class="mk-cap">sorted, earliest first</div></div>
      {cell(th('Answered', sort='desc'))}<div class="mk-cap">click again: latest first</div></div>
      {cell(th('Streak', num=True, sort='desc'))}<div class="mk-cap">a number column, largest first</div></div>
    </div></div>'''


phone_doc = doc(sk_page(BY_STREAK[:6], 'Streak', 'desc'),
                'body { background:#f4f6f9; } .mk-crop { display:none; }')
phone_resp_doc = doc(f'<div class="edq-root"><div class="edq-page">{resp_detail(R["TEXT_ROWS"][:4], "Answered", "asc", pager(1, 50, 61), 0)}</div></div>',
                     'body { background:#f4f6f9; } .mk-crop { display:none; }')

BODY = f'''
<div class="mk-wrap">
<h1 class="mk-h">Tables: pages and sorting — Responses and Streaks</h1>
<ul class="mk-list">
  <li><b>Sorting:</b> click a column head; click it again to flip. The first click sorts the useful way: names and
      words A→Z, numbers largest first, dates latest first. Rows with no value (no time, no date) always go last.</li>
  <li><b>Opens as today:</b> Responses by Answered, earliest first; Streaks by Status (Not answered yet → Can restore →
      Answered today → Streak lost), then the longest streak.</li>
  <li><b>Pages</b> replace “Show more”, in the words the other StarLabs tables use (Items per page 25 / 50 / 100, default
      50). The pager shows once there are more than 25 rows. A new search, card, sort or page size goes back to page 1.</li>
  <li>Picking another question keeps the sort and the page size, back on page 1. Long text answers keep their own
      “Show more”.</li>
  <li>The arrows need room: the Streaks columns get a little wider, so the Streaks table stacks (as on a phone, with the
      sort menu) when its block is narrower than 1060 px instead of 980 px.</li>
</ul>

<div class="mk-label">1 · Responses — a text question with 61 answers: sorted by Answered (earliest first), page 1</div>
<div class="mk-frame">{resp_page()}</div>

<div class="mk-label">2 · The same question sorted by Name A→Z, on its last page (51 – 61 of 61)</div>
<div class="mk-frame"><div class="edq-root mk-transparent"><div class="mk-pad">{resp_name_page2()}</div></div></div>

<div class="mk-label">3 · Column heads — the four looks</div>
<div class="mk-frame">{head_states()}</div>

<div class="mk-label">4 · Streaks — sorted by Streak (largest first), page 1 of 4</div>
<div class="mk-frame">{sk_page(BY_STREAK, 'Streak', 'desc')}</div>

<div class="mk-label">5 · Phone, 375 px — no column heads when the rows stack, so the same sort is a menu + a direction button; the pager wraps</div>
<div class="mk-frame"><div class="mk-phone-row">
  <iframe class="mk-phone" style="height:1180px" title="Streaks on a phone" srcdoc="{html.escape(phone_doc, quote=True)}"></iframe>
  <iframe class="mk-phone" style="height:1180px" title="Responses on a phone" srcdoc="{html.escape(phone_resp_doc, quote=True)}"></iframe>
</div></div>

<div class="mk-option">
<h1 class="mk-h">Option B — page numbers instead</h1>
<div class="mk-label">B · Fixed 50 a page; the page numbers in place of first / last and Items per page (sorting as above)</div>
<div class="mk-frame"><div class="edq-root mk-transparent"><div class="mk-pad">
  <section class="edq-sheet"><div class="edq-sheet-body">{sk_table(BY_STREAK[:5], 'Streak', 'desc', foot=pager_numbers(2, 4, 51, 100, 186), more=0)}</div></section>
</div></div></div>
</div>

</div>'''

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(doc(BODY))
print('wrote', OUT)
