#!/usr/bin/env python3
"""Daily Question "Streaks" mockup (static HTML + CSS, no scripts). Sample data only.

Who is listed: ONLY people with a streak record (ciquestions/_streaks/responses/{profileId}): everyone who has answered
at least once. The status of each person is the app's own rule (planDailyQuestion), worked out for today.
"""
import html
import pathlib
import sys

CSS_SRC = pathlib.Path.home() / 'Documents/Development/starlabs-angular/src/app/New-Workshop/eiflix-daily-question/eiflix-daily-question.component.css'
OUT = pathlib.Path(sys.argv[1])
screen_css = CSS_SRC.read_text().replace(':host { display: block; }', '')
e = html.escape

ICON_SEARCH = '<svg class="edq-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>'
ICON_ALERT = '<svg class="edq-ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>'

# status → (label, css modifier)
ST = {
    'todo': ('Not answered yet', 'todo'),
    'restore': ('Can restore', 'restore'),
    'done': ('Answered today', 'done'),
    'lost': ('Streak lost', 'lost'),
}
ORDER = ['todo', 'restore', 'done', 'lost']

# Today = Thu 10 Dec 2026; a question every day; max missed days 2; 5 restores a month.
# (main, sub, status, missed, streak, best, last, answers, first, restores used, new)
P = [
    ('Arjun Mehta', 'arjun.m@example.com', 'todo', 0, 12, 12, '9 Dec', 18, '22 Nov', 0, False),
    ('Meera Nair', 'meera.nair@example.com', 'todo', 0, 3, 9, '9 Dec', 14, '25 Nov', 1, False),
    ('Kavya Menon', 'kavya.menon@example.com', 'todo', 0, 2, 2, '9 Dec', 2, '8 Dec', 0, True),
    ('Daniel Thomas', 'dthomas@example.com', 'restore', 2, 15, 15, '7 Dec', 20, '20 Nov', 2, False),
    ('Rahul Verma', 'rahul.verma@example.com', 'restore', 1, 7, 7, '8 Dec', 10, '28 Nov', 0, False),
    ('Priya Raman', 'priya.raman@example.com', 'done', 0, 23, 23, '10 Dec', 23, '18 Nov', 1, False),
    ('Lakshmi Iyer', 'lakshmi.iyer@example.com', 'done', 0, 19, 19, '10 Dec', 22, '18 Nov', 0, False),
    ('s.krishnan@example.com', None, 'done', 0, 5, 5, '10 Dec', 5, '6 Dec', 0, True),
    ('Anita Joseph', 'anita.joseph@example.com', 'done', 0, 1, 6, '10 Dec', 9, '21 Nov', 0, False),
    ('Sneha Pillai', 'sneha.p@example.com', 'done', 0, 1, 1, '10 Dec', 1, '10 Dec', 0, True),
    ('Karthik Subramanian', 'karthik.s@example.com', 'lost', 6, 0, 11, '3 Dec', 12, '19 Nov', 5, False),
    ('Vikram Rao', 'vikram.rao@example.com', 'lost', 8, 0, 4, '1 Dec', 4, '27 Nov', 0, False),
    ('#8fK2pQx7LmN3vR1tYz0a', None, 'lost', 10, 0, 2, '29 Nov', 2, '28 Nov', 0, False),
]
COUNTS = {'all': 186, 'done': 74, 'todo': 61, 'restore': 19, 'lost': 32, 'new': 23}
PER_MONTH = 5
MAX_MISSED = 2


def missed_line(st, missed):
    if st != 'restore':
        return ''
    word = 'day' if missed == 1 else 'days'
    last = ' · last day' if missed == MAX_MISSED else ''
    return f'<small class="edq-st-sub">Missed {missed} {word}{last}</small>'


def rows_html(people):
    out = []
    for (main, sub, st, missed, streak, best, last, answers, first, used, new) in people:
        label, mod = ST[st]
        newtag = '<span class="edq-new">New</span>' if new else ''
        if main.startswith('#'):
            who = f'<td class="edq-rt-who"><span class="edq-who-top"><b class="is-id">{e(main[1:])}</b>{newtag}</span></td>'
        else:
            who = (f'<td class="edq-rt-who"><span class="edq-who-top"><b>{e(main)}</b>{newtag}</span>'
                   + (f'<small>{e(sub)}</small>' if sub else '') + '</td>')
        used_cls = ' is-full' if used >= PER_MONTH else ''
        out.append(
            f'<tr class="is-{mod}">{who}'
            f'<td class="edq-st-cell"><span class="edq-st edq-st--{mod}">{label}</span>{missed_line(st, missed)}</td>'
            f'<td class="edq-num edq-streak{" is-zero" if streak == 0 else ""}" data-label="Streak">{streak}</td>'
            f'<td class="edq-num" data-label="Best">{best}</td>'
            f'<td class="edq-day-c" data-label="Last answered">{last}</td>'
            f'<td class="edq-num" data-label="Answers">{answers}</td>'
            f'<td class="edq-day-c" data-label="First answer">{first}</td>'
            f'<td class="edq-num{used_cls}" data-label="Restores">{used}/{PER_MONTH}</td></tr>')
    return '\n'.join(out)


def table(people, *, foot='', more=0):
    crop = f'<div class="mk-crop">… {more} more rows in the mockup sample</div>' if more else ''
    return f'''
      <div class="edq-rt-wrap"><table class="edq-rt edq-sk">
        <colgroup><col class="c-who"><col class="c-st"><col class="c-n"><col class="c-n"><col class="c-d"><col class="c-n"><col class="c-d"><col class="c-n"></colgroup>
        <thead><tr><th scope="col">Name</th><th scope="col">Status</th><th scope="col" class="edq-num">Streak</th><th scope="col" class="edq-num">Best</th><th scope="col">Last answered</th><th scope="col" class="edq-num">Answers</th><th scope="col">First answer</th><th scope="col" class="edq-num">Restores</th></tr></thead>
        <tbody>{rows_html(people)}</tbody>
      </table>{crop}</div>{foot}'''


def cards(picked):
    items = [('all', 'People', ''), ('done', 'Answered today', 'done'), ('todo', 'Not answered yet', 'todo'),
             ('restore', 'Can restore', 'restore'), ('lost', 'Streak lost', 'lost'), ('new', 'New (last 7 days)', 'new')]
    out = []
    for key, label, tone in items:
        on = key == picked
        dot = f'<span class="edq-sc-dot edq-sc-dot--{tone}"></span>' if tone else ''
        out.append(f'<button class="edq-sc{" is-on" if on else ""}" type="button" aria-pressed="{"true" if on else "false"}">'
                   f'<span class="edq-sc-l">{dot}{label}</span><b>{COUNTS[key]}</b></button>')
    return '<div class="edq-sc-row">' + ''.join(out) + '</div>'


def sheet(picked, people, *, total, more):
    foot = (f'<div class="edq-rt-foot"><span>50 of {total}</span>'
            '<button class="edq-tool edq-tool--sm" type="button">Show more</button></div>') if total > 50 else ''
    return f'''
    {cards(picked)}
    <section class="edq-sheet">
      <div class="edq-sheet-body">
        <div class="edq-sk-tools">
          <span class="edq-search edq-rt-search">{ICON_SEARCH}<input class="edq-input" type="text" placeholder="Search name or email" aria-label="Search name or email"></span>
        </div>
        {table(people, foot=foot, more=more)}
      </div>
    </section>'''


def header():
    tabs = ''.join(
        f'<button class="edq-tab{" is-on" if n == "Streaks" else ""}" type="button" role="tab" aria-selected="{"true" if n == "Streaks" else "false"}">{n}</button>'
        for n in ('Questions', 'Streaks', 'Settings'))
    return f'''
    <header class="edq-head">
      <div><div class="edq-eyebrow">EiFlix</div><h1 class="edq-title">Daily Question</h1></div>
      <div class="edq-tools">
        <label class="edq-master">Show in app <button class="edq-switch is-on" type="button" role="switch" aria-checked="true" aria-label="Show in app"></button></label>
        <span class="edq-pill edq-pill--mute">No changes</span>
        <button class="edq-primary" type="button" disabled>Save</button>
      </div>
    </header>
    <div class="edq-tabs" role="tablist">{tabs}</div>'''


def page(picked='all', people=None, total=186, more=None):
    people = P if people is None else people
    more = (min(total, 50) - len(people)) if more is None else more
    return f'''
<div class="edq-root"><div class="edq-page">
  {header()}
  {sheet(picked, people, total=total, more=max(more, 0))}
</div></div>'''


def bare(picked, people, total):
    return f'''<div class="edq-root mk-transparent"><div class="mk-pad">{sheet(picked, people, total=total, more=max(min(total, 50) - len(people), 0))}</div></div>'''


def states():
    def box(body):
        return f'<section class="edq-sheet">{body}</section>'
    loading = '<div class="edq-loading"><span class="edq-spin"></span>Loading…</div>'
    failed = (f'<div class="edq-msg"><span class="edq-msg-ic">{ICON_ALERT}</span>'
              '<h2 class="edq-msg-title">Could not load the daily question</h2>'
              '<button class="edq-tool edq-tool--sm" type="button">Try again</button></div>')
    empty = '<div class="edq-sheet-body"><div class="edq-rd-empty">No streaks yet</div></div>'
    return f'<div class="edq-root mk-transparent"><div class="mk-pad"><div class="mk-three">{box(loading)}{box(failed)}{box(empty)}</div></div></div>'


NEW_CSS = '''
/* ═════ NEW — Streaks tab ═════ */
.edq-sc-row { display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); gap:10px; margin-bottom:16px; }
.edq-sc { display:flex; flex-direction:column; gap:4px; padding:12px 14px; border:1px solid var(--border); border-radius:12px; background:var(--surface); box-shadow:var(--shadow-sheet); text-align:left; }
.edq-sc:hover { border-color:var(--border-strong); }
.edq-sc.is-on { border-color:var(--primary); box-shadow:inset 0 0 0 1px var(--primary),var(--shadow-sheet); background:var(--picked); }
.edq-sc-l { display:flex; align-items:center; gap:7px; font-size:12.5px; font-weight:600; color:var(--t2); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.edq-sc b { font:600 24px/1.1 'Playfair Display',Georgia,serif; color:var(--primary); }
.edq-sc-dot { flex:none; width:8px; height:8px; border-radius:50%; }
.edq-sc-dot--done { background:var(--live); }
.edq-sc-dot--todo { background:#d08a1c; }
.edq-sc-dot--restore { background:var(--danger); }
.edq-sc-dot--lost { background:#a3acba; }
.edq-sc-dot--new { background:var(--accent); }

.edq-sk-tools { display:flex; align-items:center; gap:12px; margin-bottom:12px; }
.edq-sk col.c-who { width:auto; } .edq-sk col.c-st { width:178px; } .edq-sk col.c-n { width:84px; } .edq-sk col.c-d { width:118px; }
.edq-sk .edq-num { text-align:right; font-variant-numeric:tabular-nums; }
.edq-sk td.edq-num, .edq-sk td.edq-day-c { padding-top:12px; }
.edq-sk .edq-streak { font-weight:700; color:var(--t1); }
.edq-sk .edq-streak.is-zero { color:var(--t3); font-weight:500; }
.edq-sk td.is-full { color:var(--danger); font-weight:600; }
.edq-sk tr.is-lost .edq-rt-who b { color:var(--t2); }
.edq-who-top { display:flex; align-items:center; gap:7px; min-width:0; }
.edq-who-top b { min-width:0; }
.edq-new { flex:none; display:inline-flex; align-items:center; height:18px; padding:0 7px; border:1px solid var(--accent-line); border-radius:999px; background:var(--accent-tint); color:var(--accent-ink); font-size:11px; font-weight:700; }
.edq-st { display:inline-flex; align-items:center; gap:6px; height:22px; padding:0 9px; border:1px solid; border-radius:999px; font-size:11.5px; font-weight:600; white-space:nowrap; }
.edq-st::before { content:""; width:6px; height:6px; border-radius:50%; background:currentColor; }
.edq-st--done { color:var(--live); background:var(--live-bg); border-color:var(--live-line); }
.edq-st--todo { color:var(--warn); background:var(--warn-bg); border-color:var(--warn-line); }
.edq-st--restore { color:var(--danger); background:var(--danger-bg); border-color:var(--danger-line); }
.edq-st--lost { color:var(--off); background:var(--off-bg); border-color:var(--off-line); }
.edq-st-sub { display:block; margin-top:5px; font-size:12px; color:var(--t3); }

@media (max-width:900px) {
  .edq-sc-row { grid-template-columns:repeat(3,minmax(0,1fr)); }
}
@media (max-width:640px) {
  .edq-sc-row { grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
  .edq-sc { padding:10px 12px; }
  .edq-sc b { font-size:20px; }
  .edq-sk-tools .edq-rt-search { max-width:none; }
  .edq-sk tr { display:flex; flex-wrap:wrap; align-items:center; gap:6px 14px; }
  .edq-sk td.edq-rt-who { flex:1 1 100%; }
  .edq-sk td.edq-st-cell { flex:1 1 100%; }
  .edq-st-sub { display:inline; margin:0 0 0 8px; }
  .edq-sk td.edq-num, .edq-sk td.edq-day-c { display:inline-flex; gap:4px; padding:0; font-size:12.5px; text-align:left; }
  .edq-sk td.edq-num::before, .edq-sk td.edq-day-c::before { content:attr(data-label); color:var(--t3); font-weight:500; }
  .edq-sk .edq-streak.is-zero { font-weight:500; }
}
'''

MK_CSS = '''
body { margin:0; background:#e7ebf0; color:#1a2535; font:400 14px/1.45 'DM Sans',system-ui,-apple-system,'Segoe UI',sans-serif; }
.mk-wrap { max-width:1328px; margin:0 auto; padding:24px 24px 64px; }
.mk-h { margin:0 0 6px; font:600 24px/1.2 'Playfair Display',Georgia,serif; color:#1a3c5e; }
.mk-label { font-size:11px; font-weight:700; letter-spacing:.12em; text-transform:uppercase; color:#617086; margin:34px 0 10px; }
.mk-frame { border:1px solid #d3d9e2; border-radius:14px; overflow:hidden; }
.mk-frame > .edq-root { min-height:0; }
.mk-pad { padding:20px 24px; background:#f4f6f9; }
.mk-three { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:16px; align-items:start; }
.mk-transparent { background:transparent; min-height:0; }
.mk-crop { padding:9px 12px; border-top:1px dashed #cfd6e0; background:repeating-linear-gradient(135deg,#fafbfc 0 8px,#f3f5f8 8px 16px); font-size:11.5px; font-style:italic; color:#8a98ac; text-align:center; }
.mk-phone-row { display:flex; gap:24px; align-items:flex-start; padding:24px; background:#f4f6f9; }
.mk-phone { flex:none; width:375px; height:1500px; border:1px solid #c4cdd9; border-radius:28px; background:#fff; box-shadow:0 20px 40px -24px rgba(26,37,53,.4); }
.mk-note { font-size:13px; color:#56647b; max-width:440px; line-height:1.55; }
.mk-note b { color:#1a2535; }
'''


def doc(body, extra_css=''):
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Daily Question — Streaks mockup</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@600;700&display=swap" rel="stylesheet">
<style>
/* Streaks mockup (2026-12-10) — StarLabs /eiflixdailyquestion. Static HTML + CSS, no scripts. Sample data only.
   The screen's own stylesheet is copied in unchanged; the NEW block is the only new styling. mk-* = mockup framing. */
{MK_CSS}
{screen_css}
{NEW_CSS}
{extra_css}
</style>
</head>
<body>{body}</body>
</html>
'''


todo = [p for p in P if p[2] == 'todo']
new = [p for p in P if p[10]]
phone_doc = doc(page(), 'body { background:#f4f6f9; } .mk-crop { display:none; }')

BODY = f'''
<div class="mk-wrap">
<h1 class="mk-h">Streaks — only the people with a streak record</h1>

<div class="mk-label">S1 · Streaks tab · everyone with a streak record (People) · status worked out for today, Thu 10 Dec · not answered yet first, then can restore, answered today, streak lost; longest streak first in each</div>
<div class="mk-frame">{page()}</div>

<div class="mk-label">S2 · "Not answered yet" picked — their streak is still on, but it ends if they skip today's question</div>
<div class="mk-frame">{bare('todo', todo, COUNTS['todo'])}</div>

<div class="mk-label">S3 · "New (last 7 days)" picked — first answer in the last 7 days, whatever their status today</div>
<div class="mk-frame">{bare('new', new, COUNTS['new'])}</div>

<div class="mk-label">S4 · Loading · could not load (the screen's own words) · nobody has answered yet</div>
<div class="mk-frame">{states()}</div>

<div class="mk-label">S5 · Phone, 375 px — the cards go two by two, each person stacks</div>
<div class="mk-frame"><div class="mk-phone-row"><iframe class="mk-phone" title="Streaks on a phone" srcdoc="{html.escape(phone_doc, quote=True)}"></iframe>
<div class="mk-note"><b>Phone:</b> the cards sit two by two and still filter the list. Each person shows name, status, then Streak, Best, Last answered and the rest on wrapping lines.</div></div></div>
</div>'''

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(doc(BODY))
print('wrote', OUT)
