#!/usr/bin/env python3
"""Builds the Daily Question "Responses" mockup (static HTML + CSS, no scripts). Revision 2 (after the review).

The screen's own stylesheet is copied in unchanged (so the mockup looks exactly like the built screen), then the new
response styles are added. Sample data only. The phone frame is an <iframe srcdoc> 375 px wide, so the real media
queries apply (no scripts).
"""
import html
import pathlib
import sys

CSS_SRC = pathlib.Path.home() / 'Documents/Development/starlabs-angular/src/app/New-Workshop/eiflix-daily-question/eiflix-daily-question.component.css'
OUT = pathlib.Path(sys.argv[1])
screen_css = CSS_SRC.read_text().replace(':host { display: block; }', '')
e = html.escape

ICON_PEOPLE = '<svg class="edq-ic edq-ic--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>'
ICON_SEARCH = '<svg class="edq-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>'
ICON_PREV = '<svg class="edq-ic" viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>'
ICON_NEXT = '<svg class="edq-ic" viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>'
ICON_PLUS = '<svg class="edq-ic" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>'
ICON_X = '<svg class="edq-ic" viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg>'
ICON_ALERT = '<svg class="edq-ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>'

TYPE = {'text': ('Text', 'edq-type--text'), 'radio': ('Single choice', 'edq-type--radio'),
        'checkbox': ('Multiple choice', 'edq-type--checkbox')}
DAYNAME = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
TODAY = 10                      # Thu 10 Dec 2026
def wd(d): return DAYNAME[d % 7]  # 1 Dec 2026 = Tue

# date → list of (type, question, answers or None for future, enabled)
Q = {
    1: [('radio', 'How did your morning practice feel today?', 58, True)],
    2: [('text', 'What is one thing you are grateful for today?', 49, True)],
    3: [('checkbox', 'Which practices did you do today?', 55, True)],
    4: [('text', 'Write one belief you want to let go of.', 61, True)],
    5: [('radio', 'How much did you sleep last night?', 52, True)],
    6: [('text', 'Who made a difference to you this week?', 47, True)],
    7: [('checkbox', 'Where did you feel resistance today?', 44, True)],
    8: [('radio', 'How focused were you at work today?', 50, True),
        ('radio', 'How rested do you feel today?', 3, False)],
    9: [('checkbox', 'Which practices did you do today?', 42, True)],
    10: [('text', 'What would make tomorrow a great day?', 17, True)],
    11: [('radio', 'How connected do you feel to your goal?', None, True)],
    12: [('text', 'What did you learn from a mistake this week?', None, True)],
    14: [('checkbox', 'What helped you stay calm today?', None, True)],
    15: [('radio', 'How kind were you to yourself today?', None, True)],
}

def type_tag(t):
    label, cls = TYPE[t]
    return f'<span class="edq-type {cls}">{label}</span>'

def count_span(cls, n):
    return f'<span class="{cls}" aria-label="{n} answers">{ICON_PEOPLE}{n}</span>'

# ── sample answers, oldest first (the table's order: answer time, earliest first) ───────────────────────────────
# (main, sub, answer, time, From, restored-on-day or None); sub None = no second line; '#…' = a profile id
CHECK_ROWS = [
    ('Priya Raman', 'priya.raman@example.com', ['Meditation', 'Journaling'], '6:12 am', 'App', None),
    ('Arjun Mehta', 'arjun.m@example.com', ['Meditation'], '6:40 am', 'Web', None),
    ('Lakshmi Iyer', 'lakshmi.iyer@example.com', ['Meditation', 'Gratitude', 'Walk'], '7:05 am', 'Widget', None),
    ('Meera Nair', 'meera.nair@example.com', ['Meditation', 'Walk'], '7:58 am', 'App', None),
    ('s.krishnan@example.com', None, ['Gratitude'], '9:21 am', 'Web', None),
    ('Anita Joseph', 'anita.joseph@example.com', ['Meditation', 'Journaling', 'Gratitude'], '12:47 pm', 'App', None),
    ('#8fK2pQx7LmN3vR1tYz0a', None, ['Walk'], '6:30 pm', 'App', None),
    ('Rahul Verma', 'rahul.verma@example.com', [], '10:02 pm', 'Widget', None),
    ('Daniel Thomas', 'dthomas@example.com', ['Journaling'], '8:10 pm', 'App', 10),
]
LONG = ("That asking for help means I am weak.\n"
        "I grew up hearing that you sort out your own problems, and I still feel that pull every time I get stuck "
        "at work. Today I noticed it twice, once with my manager and once at home, and both times saying it out "
        "loud made it smaller. I want to keep practising this until asking feels normal and not like a failure. "
        "Writing it here is the first step.")
TEXT_ROWS = [
    ('Priya Raman', 'priya.raman@example.com', 'That I have to be perfect before I start.', '6:05 am', 'App', None),
    ('Arjun Mehta', 'arjun.m@example.com', 'I am not good with money.', '6:31 am', 'Web', None),
    ('Lakshmi Iyer', 'lakshmi.iyer@example.com', LONG, '7:12 am', 'App', None),
    ('Meera Nair', 'meera.nair@example.com', 'Rest has to be earned.', '8:44 am', 'App', None),
    ('Karthik Subramanian', 'karthik.s@example.com', 'That it is too late to change careers.', '11:20 am', 'Web', None),
    ('Anita Joseph', 'anita.joseph@example.com', 'I can not speak in front of a group.', '1:02 pm', 'App', None),
    ('Rahul Verma', 'rahul.verma@example.com', 'Everyone else has it figured out.', '9:48 pm', 'App', None),
    ('Daniel Thomas', 'dthomas@example.com', 'That I am not a morning person.', '9:40 pm', 'App', 6),
]

def chips(xs):
    return '<span class="edq-achips">' + ''.join(f'<span class="edq-achip">{e(x)}</span>' for x in xs) + '</span>'

def text_cell(s):
    if len(s) > 200:
        return f'<span class="edq-atext is-clamped">{e(s)}</span><button class="edq-link edq-amore" type="button">Show more</button>'
    return f'<span class="edq-atext">{e(s)}</span>'

def rows_html(rows, cell, *, from_col=True):
    out = []
    for main, sub, ans, at, via, restored_on in rows:
        when = f'{restored_on} Dec, {at}' if restored_on else at
        tag = '<span class="edq-tag edq-tag--late">Restored</span>' if restored_on else ''
        if main.startswith('#'):
            who = f'<td class="edq-rt-who"><b class="is-id">{e(main[1:])}</b></td>'
        else:
            who = f'<td class="edq-rt-who"><b>{e(main)}</b>' + (f'<small>{e(sub)}</small>' if sub else '') + '</td>'
        out.append(f'<tr>{who}<td class="edq-rt-ans">{cell(ans)}</td>'
                   f'<td class="edq-rt-on"><span class="edq-rt-date">{when}</span>{tag}</td>'
                   + (f'<td class="edq-rt-via">{via}</td>' if from_col else '') + '</tr>')
    return '\n'.join(out)

def table(rows, cell, *, foot='', more=0, from_col=True):
    cols = ('<colgroup><col class="c-who"><col><col class="c-on">' + ('<col class="c-via">' if from_col else '') + '</colgroup>')
    head = ('<tr><th scope="col">Name</th><th scope="col">Answer</th><th scope="col">Answered</th>'
            + ('<th scope="col">From</th>' if from_col else '') + '</tr>')
    crop = f'<div class="mk-crop">… {more} more rows in the mockup sample</div>' if more else ''
    return f'''
      <div class="edq-rt-tools">
        <span class="edq-search edq-rt-search">{ICON_SEARCH}<input class="edq-input" type="text" placeholder="Search name or email" aria-label="Search name or email"></span>
      </div>
      <div class="edq-rt-wrap"><table class="edq-rt">{cols}
        <thead>{head}</thead>
        <tbody>{rows_html(rows, cell, from_col=from_col)}</tbody>
      </table>{crop}</div>{foot}'''

def bars(rows, total):
    out = []
    for label, n in rows:
        pct = round(n * 100 / total)
        out.append(f'<div class="edq-bar"><span class="edq-bar-l">{e(label)}</span>'
                   f'<span class="edq-bar-t"><span class="edq-bar-f" style="width:{pct}%"></span></span>'
                   f'<span class="edq-bar-n"><b>{n}</b> · {pct}%</span></div>')
    return '<div class="edq-bars">' + ''.join(out) + '</div>'

def stats(total, restored):
    return (f'<div class="edq-stats"><div class="edq-stat"><span class="edq-flabel">Answers</span><b>{total}</b></div>'
            f'<div class="edq-stat"><span class="edq-flabel">On time</span><b>{total - restored}</b></div>'
            f'<div class="edq-stat"><span class="edq-flabel">Restored</span><b>{restored}</b></div></div>')

def detail_head(d, t, q, *, off=False):
    offtag = '<span class="edq-tag edq-tag--off">Off</span>' if off else ''
    return f'''
          <div class="edq-rd-head">
            <div class="edq-eyebrow">{wd(d)}, {d} Dec 2026</div>
            <h2 class="edq-h2 edq-rd-q">{e(q)}</h2>
            <div class="edq-rd-tags">{type_tag(t)}{offtag}</div>
          </div>'''

CHECK_BARS = [('Meditation', 34), ('Journaling', 21), ('Gratitude', 17), ('Walk', 12)]

def a_detail_choice():
    t, q, n, _ = Q[9][0]
    return f'''
        <section class="edq-sheet edq-rd">{detail_head(9, t, q)}
          <div class="edq-sheet-body">
            {stats(n, 3)}
            {bars(CHECK_BARS, n)}
            {table(CHECK_ROWS, chips, more=n - len(CHECK_ROWS))}
          </div>
        </section>'''

def a_detail_text():
    t, q, n, _ = Q[4][0]
    foot = f'<div class="edq-rt-foot"><span>50 of {n}</span><button class="edq-tool edq-tool--sm" type="button">Show more</button></div>'
    return f'''
        <section class="edq-sheet edq-rd">{detail_head(4, t, q)}
          <div class="edq-sheet-body">
            {stats(n, 2)}
            {table(TEXT_ROWS, text_cell, foot=foot, more=50 - len(TEXT_ROWS))}
          </div>
        </section>'''

def a_states():
    t, q, _, _ = Q[10][0]
    def sheet(body):
        return f'<section class="edq-sheet edq-rd">{detail_head(10, t, q)}<div class="edq-sheet-body">{body}</div></section>'
    loading = '<div class="edq-loading"><span class="edq-spin"></span>Loading…</div>'
    failed = (f'<div class="edq-msg"><span class="edq-msg-ic">{ICON_ALERT}</span>'
              '<h2 class="edq-msg-title">Could not load the daily question</h2>'
              '<button class="edq-tool edq-tool--sm" type="button">Try again</button></div>')
    empty = '<div class="edq-rd-empty">No answers yet</div>'
    return f'<div class="mk-three">{sheet(loading)}{sheet(failed)}{sheet(empty)}</div>'

def a_list(selected):
    rows = []
    for d in range(TODAY, 0, -1):
        for (t, q, n, on) in Q[d]:
            picked = d == selected and on
            today = '<span class="edq-today">Today</span>' if d == TODAY else ''
            off = '' if on else '<span class="edq-tag edq-tag--off">Off</span>'
            cur = ' aria-current="true"' if picked else ''
            rows.append(
                f'<button class="edq-rq{" is-on" if picked else ""}{"" if on else " is-off"}" type="button"{cur}>'
                f'<span class="edq-rq-top"><span class="edq-rq-date">{wd(d)}, {d} Dec</span>{today}{off}'
                f'{count_span("edq-rq-n", n)}</span>'
                f'<span class="edq-rq-q">{type_tag(t)}<span>{e(q)}</span></span></button>')
    return '\n'.join(rows)

def header(tab, tabs=('Questions', 'Responses', 'Settings')):
    def btn(n):
        on = n == tab
        return f'<button class="edq-tab{" is-on" if on else ""}" type="button" role="tab" aria-selected="{"true" if on else "false"}">{n}</button>'
    return f'''
    <header class="edq-head">
      <div><div class="edq-eyebrow">EiFlix</div><h1 class="edq-title">Daily Question</h1></div>
      <div class="edq-tools">
        <label class="edq-master">Show in app <button class="edq-switch is-on" type="button" role="switch" aria-checked="true" aria-label="Show in app"></button></label>
        <span class="edq-pill edq-pill--mute">No changes</span>
        <button class="edq-primary" type="button" disabled>Save</button>
      </div>
    </header>
    <div class="edq-tabs" role="tablist">{"".join(btn(n) for n in tabs)}</div>'''

def a_page():
    return f'''
<div class="edq-root"><div class="edq-page">
  {header('Responses')}
  <div class="edq-resp">
    <section class="edq-sheet edq-rl">
      <div class="edq-sheet-head edq-rl-head"><div class="edq-monthnav">
        <button class="edq-iconbtn edq-iconbtn--b" type="button" aria-label="Previous month">{ICON_PREV}</button>
        <h2 class="edq-h2 edq-month">December 2026</h2>
        <button class="edq-iconbtn edq-iconbtn--b" type="button" aria-label="Next month" disabled>{ICON_NEXT}</button>
      </div></div>
      <div class="edq-rl-list">{a_list(9)}</div>
    </section>
    {a_detail_choice()}
  </div>
</div></div>'''

# ── B ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
def b_calendar():
    cells = [f'<div class="edq-wd">{w}</div>' for w in DAYNAME]
    cells.append('<div class="edq-day is-out"><span class="edq-day-top"><span class="edq-day-n">30</span></span></div>')
    for d in range(1, 32):
        is_today, past = d == TODAY, d < TODAY
        if d in Q:
            qs = Q[d]
            multi = len(qs) > 1
            cls = 'edq-day is-has' + (' is-past' if past else '') + (' is-today' if is_today else '') + (' is-multi' if multi else '')
            today = '<span class="edq-today">Today</span>' if is_today else ''
            inner = []
            for (t, q, n, on) in qs:
                off = '' if on or not multi else '<span class="edq-tag edq-tag--off">Off</span>'
                cnt = count_span('edq-dq-count', n) if n is not None else ''
                inner.append(f'<button class="edq-dq{"" if on else " is-off"}" type="button"><span class="edq-dq-tags">{type_tag(t)}{off}{cnt}</span>'
                             f'<span class="edq-day-q">{e(q)}</span></button>')
            cells.append(f'<div class="{cls}"><span class="edq-day-top"><span class="edq-day-n">{d}</span>{today}</span>{"".join(inner)}</div>')
        elif d == 13:
            cells.append(f'<button class="edq-day is-gap" type="button"><span class="edq-day-top"><span class="edq-day-n">{d}</span></span><span class="edq-day-empty">No question</span></button>')
        else:
            cells.append(f'<button class="edq-day is-empty" type="button"><span class="edq-day-top"><span class="edq-day-n">{d}</span></span><span class="edq-day-empty">{ICON_PLUS}</span></button>')
    for d in range(1, 4):
        cells.append(f'<div class="edq-day is-out"><span class="edq-day-top"><span class="edq-day-n">{d}</span></span></div>')
    return '<div class="edq-cal">' + ''.join(cells) + '</div>'

def b_page():
    return f'''
<div class="edq-root"><div class="edq-page">
  {header('Questions', ('Questions', 'Settings'))}
  <section class="edq-sheet">
    <div class="edq-sheet-head">
      <div class="edq-monthnav"><button class="edq-iconbtn edq-iconbtn--b" type="button" aria-label="Previous month">{ICON_PREV}</button><h2 class="edq-h2 edq-month">December 2026</h2><button class="edq-iconbtn edq-iconbtn--b" type="button" aria-label="Next month">{ICON_NEXT}</button><button class="edq-tool edq-tool--sm" type="button">Today</button></div>
      <button class="edq-primary" type="button">{ICON_PLUS}Add question</button>
    </div>
    {b_calendar()}
  </section>
</div></div>'''

def b_dialog():
    t, q, n, _ = Q[9][0]
    return f'''
<div class="edq-root mk-transparent">
  <div class="edq-dialog edq-dialog--wide" role="dialog" aria-label="Edit question">
    <div class="edq-dialog-head">
      <h2 class="edq-dialog-title">Edit question</h2>
      <button class="edq-iconbtn" type="button" aria-label="Close">{ICON_X}</button>
    </div>
    <div class="edq-tabs edq-dtabs" role="tablist"><button class="edq-tab" type="button" role="tab" aria-selected="false">Question</button><button class="edq-tab is-on" type="button" role="tab" aria-selected="true">Responses</button></div>
    <div class="edq-dialog-body">
      <div class="edq-rd-head edq-rd-head--in">
        <div class="edq-eyebrow">{wd(9)}, 9 Dec 2026</div>
        <div class="edq-rd-qline">{type_tag(t)}<b>{e(q)}</b></div>
      </div>
      {stats(n, 3)}
      {bars(CHECK_BARS, n)}
      {table(CHECK_ROWS, chips, more=n - len(CHECK_ROWS))}
    </div>
    <div class="edq-dialog-foot">
      <span class="edq-spacer"></span>
      <button class="edq-tool" type="button">Cancel</button>
      <button class="edq-primary" type="button" disabled>Save question</button>
    </div>
  </div>
</div>'''

NEW_CSS = '''
/* ═════════ NEW — Responses ═════════ */
.edq-tag--late { color:var(--off); background:var(--off-bg); border-color:var(--off-line); }

/* A · Responses tab: the month's questions (today and before) on the left, the picked one's answers on the right */
.edq-resp { display:grid; grid-template-columns:340px minmax(0,1fr); gap:16px; align-items:start; }
.edq-resp > .edq-sheet { margin-bottom:0; }
.edq-rl-head { padding:12px 14px; }
.edq-rl-head .edq-monthnav { width:100%; justify-content:space-between; }
.edq-root .edq-rl-head h2.edq-month { min-width:0; font-size:17px; }
.edq-rl-list { display:flex; flex-direction:column; max-height:760px; overflow-y:auto; }
.edq-rq { display:flex; flex-direction:column; gap:6px; padding:11px 14px 12px 12px; border-left:3px solid transparent; border-bottom:1px solid var(--border-light); text-align:left; }
.edq-rq:last-child { border-bottom:0; }
.edq-rq:hover { background:#f8fafd; }
.edq-rq.is-on { background:var(--picked); border-left-color:var(--accent); }
.edq-rq.is-off .edq-rq-q { opacity:.6; }
.edq-rq-top { display:flex; align-items:center; gap:8px; }
.edq-rq-date { font-size:12.5px; font-weight:700; color:var(--t1); }
.edq-rq-n { margin-left:auto; display:inline-flex; align-items:center; gap:5px; font-size:12.5px; font-weight:700; color:var(--t1); }
.edq-rq-n .edq-ic { color:var(--t3); }
.edq-rq-q { display:flex; flex-direction:column; align-items:flex-start; gap:5px; min-width:0; }
.edq-rq-q > span:last-child { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; font-size:13px; line-height:1.35; color:var(--t2); }
.edq-rq.is-on .edq-rq-q > span:last-child { color:var(--t1); }

.edq-rd-head { display:flex; flex-direction:column; gap:6px; padding:16px 20px 14px; border-bottom:1px solid var(--border-light); }
.edq-root h2.edq-rd-q { font-size:21px; line-height:1.25; }
.edq-rd-tags { display:flex; align-items:center; gap:6px; }
.edq-rd-empty { display:grid; place-items:center; min-height:120px; border:1px dashed var(--border); border-radius:10px; color:var(--t3); font-size:13.5px; font-weight:600; }

.edq-stats { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:10px; margin-bottom:18px; }
.edq-stat { display:flex; flex-direction:column; gap:2px; padding:10px 14px; border:1px solid var(--border-light); border-radius:10px; background:var(--head); }
.edq-stat b { font:600 22px/1.15 'Playfair Display',Georgia,serif; color:var(--primary); }

/* option bars: % of Answers (a checkbox answer can pick several, an empty answer picks none) */
.edq-bars { display:flex; flex-direction:column; gap:10px; margin-bottom:20px; padding-bottom:18px; border-bottom:1px solid var(--border-light); }
.edq-bar { display:grid; grid-template-columns:minmax(90px,200px) minmax(0,1fr) auto; align-items:center; gap:12px; font-size:13px; }
.edq-bar-l { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; font-weight:600; line-height:1.3; color:var(--t1); }
.edq-bar-t { height:10px; border-radius:999px; background:#edf1f6; overflow:hidden; }
.edq-bar-f { display:block; height:100%; border-radius:999px; background:linear-gradient(90deg,var(--primary-light),var(--primary)); }
.edq-bar-n { min-width:70px; text-align:right; color:var(--t2); white-space:nowrap; }
.edq-bar-n b { color:var(--t1); }

/* the answers table: every answer of the question is read once; search covers all of them */
.edq-rt-tools { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:10px; }
.edq-rt-search { width:100%; max-width:320px; }
.edq-rt-wrap { border:1px solid var(--border-light); border-radius:10px; overflow:hidden; }
.edq-rt { width:100%; border-collapse:collapse; table-layout:fixed; font-size:13px; }
.edq-rt col.c-who { width:28%; } .edq-rt col.c-on { width:140px; } .edq-rt col.c-via { width:84px; }
.edq-rt th { padding:9px 12px; background:var(--head); border-bottom:1px solid var(--border-light); font-size:11.5px; font-weight:700; letter-spacing:.06em; text-transform:uppercase; color:var(--t3); text-align:left; white-space:nowrap; }
.edq-rt td { padding:10px 12px; border-bottom:1px solid var(--border-light); vertical-align:top; }
.edq-rt tr:last-child td { border-bottom:0; }
.edq-rt-who b { display:block; font-weight:600; color:var(--t1); overflow-wrap:anywhere; }
.edq-rt-who b.is-id { font-weight:500; color:var(--t3); font-size:12.5px; }
.edq-rt-who small { display:block; font-size:12px; color:var(--t3); overflow-wrap:anywhere; }
.edq-rt-on { white-space:nowrap; }
.edq-rt-on .edq-tag { margin-top:5px; }
.edq-rt-date { display:block; color:var(--t1); }
.edq-rt-via { color:var(--t2); }
.edq-atext { display:block; color:var(--t1); line-height:1.45; white-space:pre-line; overflow-wrap:anywhere; }
.edq-atext.is-clamped { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:4; overflow:hidden; }
.edq-amore { margin:2px 0 0 -6px; min-height:28px; }
.edq-achips { display:flex; flex-wrap:wrap; gap:5px; }
.edq-achip { display:inline-flex; align-items:center; max-width:100%; min-height:24px; padding:3px 9px; border:1px solid var(--border); border-radius:12px; background:#fff; font-size:12.5px; font-weight:500; line-height:1.3; color:var(--t1); }
.edq-rt-foot { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:10px; font-size:12.5px; color:var(--t3); }

/* B · each answered question in the calendar carries its own count; the dialog gets Question | Responses */
.edq-cal .edq-dq-tags { flex-wrap:wrap; row-gap:4px; }
.edq-dq-count { margin-left:auto; display:inline-flex; align-items:center; gap:4px; height:20px; padding:0 7px; border-radius:999px; background:#f1f3f7; color:var(--t1); font-size:11.5px; font-weight:700; }
.edq-dq-count .edq-ic { width:13px; height:13px; color:var(--t3); }
.edq-dialog--wide { width:820px; }
.edq-dtabs { margin:0 20px 4px; }
.edq-rd-head--in { padding:4px 0 0; border:0; }
.edq-rd-qline { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.edq-rd-qline b { font:600 17px/1.3 'Playfair Display',Georgia,serif; color:var(--primary); }
.edq-dialog .edq-stats, .edq-dialog .edq-bars { margin-bottom:4px; }

@media (max-width:900px) {
  .edq-resp { grid-template-columns:minmax(0,1fr); }
  .edq-rl-list { max-height:300px; }
}
@media (max-width:640px) {
  .edq-root h2.edq-rd-q { font-size:18px; }
  .edq-stats { gap:8px; }
  .edq-stat { padding:8px 10px; }
  .edq-stat b { font-size:19px; }
  .edq-bar { grid-template-columns:minmax(0,1fr) auto; gap:4px 10px; }
  .edq-bar-t { grid-column:1 / -1; grid-row:2; }
  .edq-rt-search { max-width:none; }
  .edq-rt, .edq-rt tbody, .edq-rt tr, .edq-rt td { display:block; width:auto; }
  .edq-rt colgroup, .edq-rt thead { display:none; }
  .edq-rt tr { padding:11px 12px; border-bottom:1px solid var(--border-light); }
  .edq-rt tr:last-child { border-bottom:0; }
  .edq-rt td { padding:0; border:0; }
  .edq-rt-ans { margin-top:7px; }
  .edq-rt td.edq-rt-on, .edq-rt td.edq-rt-via { display:inline-flex; align-items:center; gap:6px; margin-top:7px; font-size:12px; color:var(--t3); }
  .edq-rt-on .edq-rt-date { color:var(--t3); }
  .edq-rt-on .edq-tag { margin-top:0; }
  .edq-rt td.edq-rt-via { margin-left:6px; }
  .edq-rt-via::before { content:"·"; margin-right:6px; }
  .edq-dq-count { display:none; }
  /* the calendar's phone rules hide type tags and stretch the Today pill: not in the Responses view */
  .edq-rq .edq-type, .edq-rd-tags .edq-type { display:inline-flex; }
  .edq-rq .edq-today { width:auto; padding:0 7px; font-size:11px; }
  .edq-rq-date { white-space:nowrap; }
}
'''

MK_CSS = '''
/* ---------- mockup framing (not part of the screen) ---------- */
body { margin:0; background:#e7ebf0; color:#1a2535; font:400 14px/1.45 'DM Sans',system-ui,-apple-system,'Segoe UI',sans-serif; }
.mk-wrap { max-width:1328px; margin:0 auto; padding:24px 24px 64px; }
.mk-h { margin:0 0 6px; font:600 24px/1.2 'Playfair Display',Georgia,serif; color:#1a3c5e; }
.mk-label { font-size:11px; font-weight:700; letter-spacing:.12em; text-transform:uppercase; color:#617086; margin:34px 0 10px; }
.mk-frame { border:1px solid #d3d9e2; border-radius:14px; overflow:hidden; }
.mk-frame > .edq-root { min-height:0; }
.mk-stage { display:flex; flex-wrap:wrap; gap:24px; align-items:flex-start; justify-content:center; padding:32px 24px; background:rgba(16,28,44,.42); }
.mk-pad { padding:20px 24px; background:#f4f6f9; }
.mk-three { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:16px; align-items:start; }
.mk-transparent { background:transparent; min-height:0; }
.mk-option { margin-top:56px; padding-top:22px; border-top:2px solid #cfd6e0; }
.mk-crop { padding:9px 12px; border-top:1px dashed #cfd6e0; background:repeating-linear-gradient(135deg,#fafbfc 0 8px,#f3f5f8 8px 16px); font-size:11.5px; font-style:italic; color:#8a98ac; text-align:center; }
.mk-phone-row { display:flex; gap:24px; align-items:flex-start; padding:24px; background:#f4f6f9; }
.mk-phone { flex:none; width:375px; height:1640px; border:1px solid #c4cdd9; border-radius:28px; background:#fff; box-shadow:0 20px 40px -24px rgba(26,37,53,.4); }
.mk-note { font-size:13px; color:#56647b; max-width:420px; line-height:1.55; }
.mk-note b { color:#1a2535; }
'''

def doc(body, extra_css=''):
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Daily Question — Responses mockup</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@600;700&display=swap" rel="stylesheet">
<style>
/* Responses mockup (2026-12-10, rev 2) — StarLabs /eiflixdailyquestion. Static HTML + CSS, no scripts. Sample data only.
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

phone_doc = doc(a_page(), 'body { background:#f4f6f9; } .mk-crop { display:none; }')

BODY = f'''
<div class="mk-wrap">

<h1 class="mk-h">Option A — a Responses tab</h1>
<div class="mk-label">A1 · Responses tab — the month's questions up to today, each with its answer count · Wed 9 Dec picked (multiple choice) · rows in answer-time order</div>
<div class="mk-frame">{a_page()}</div>

<div class="mk-label">A2 · A text question picked (right side only) — 50 rows at a time, a long answer folds to 4 lines</div>
<div class="mk-frame"><div class="edq-root mk-transparent"><div class="mk-pad">{a_detail_text()}</div></div></div>

<div class="mk-label">A3 · Loading · could not load (the screen's own words) · today's question before anyone answered</div>
<div class="mk-frame"><div class="edq-root mk-transparent"><div class="mk-pad">{a_states()}</div></div></div>

<div class="mk-label">A4 · Phone, 375 px — the list keeps its own scroll, each answer stacks</div>
<div class="mk-frame"><div class="mk-phone-row"><iframe class="mk-phone" title="Option A on a phone" srcdoc="{html.escape(phone_doc, quote=True)}"></iframe>
<div class="mk-note"><b>Phone:</b> the list sits above the answers and scrolls on its own (300 px), so the answers are never far below. Each answer shows name, the answer, then time · From on one line.</div></div></div>

<div class="mk-option">
<h1 class="mk-h">Option B — inside the calendar</h1>
<div class="mk-label">B1 · Questions tab — every answered question shows its own count (8 Dec has two questions, one switched off) · no new tab · phones keep the dots only</div>
<div class="mk-frame">{b_page()}</div>

<div class="mk-label">B2 · Clicking an answered question — the dialog (820 px in both views) gets Question | Responses</div>
<div class="mk-frame"><div class="mk-stage">{b_dialog()}</div></div>
</div>

</div>'''

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(doc(BODY))
print('wrote', OUT)
