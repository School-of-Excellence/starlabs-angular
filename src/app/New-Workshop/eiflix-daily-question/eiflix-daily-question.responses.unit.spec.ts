import { DailyQuestion, formatDayNoYear } from './eiflix-daily-question.model';
import {
  LONG_ANSWER_CHARS, ResponseRow, SOURCE_LABEL, canHaveAnswers, compareRows, countLabel, filterViews, formatAnswerTime,
  RESP_COLUMNS, RESP_DEFAULT_SORT, hasLaterMonth, isLongAnswer, listCountLabel, optionBars, parseResponse, parseResponses,
  personFrom, pickAfterLoad, responseList, responseRange, responseView, sortResponseViews, sourceOf, summarize, timeMillis,
  whoFor,
} from './eiflix-daily-question.responses';

const IST = 330;
/** ms of a wall-clock time in India (UTC+5:30). */
const ist = (y: number, mo: number, d: number, h: number, mi: number) => Date.UTC(y, mo - 1, d, h, mi) - IST * 60_000;
/** A Firestore Timestamp as the SDK hands it over (a class instance with toMillis). */
class FakeTimestamp {
  constructor(public seconds: number, public nanoseconds: number) {}
  toMillis(): number { return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6); }
}
const ts = (ms: number) => new FakeTimestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6);

const row = (profileId: string, extra: Partial<ResponseRow> = {}): ResponseRow => ({
  profileId, kind: 'choice', text: '', choices: [], restored: false, answeredOn: '2026-12-09', atMs: null, source: 'app', ...extra,
});
const q = (date: string): DailyQuestion => ({
  id: 'q1', date, enabled: true, question: 'Q', description: '', type: 'radio', options: [], maxlength: 500, required: true,
});

describe('Daily question answers — parsing (the apps\' _answerData)', () => {
  it('reads a text answer as the web and mobile apps write it', () => {
    const r = parseResponse('p1', {
      profileid: 'p1', uid: 'u1', questionid: 'q1', date: '2026-12-04', answeredon: '2026-12-04', restored: false,
      type: 'text', answertext: 'Rest has to be earned.', platform_name: 'eiflixweb', createdat: ts(ist(2026, 12, 4, 8, 44)),
    }, 'text');
    expect(r).toEqual({
      profileId: 'p1', kind: 'text', text: 'Rest has to be earned.', choices: [], restored: false, answeredOn: '2026-12-04',
      atMs: ist(2026, 12, 4, 8, 44), source: 'web',
    });
  });

  it('reads single choice (answer) and multiple choice (answers)', () => {
    expect(parseResponse('p1', { answer: 'Yes', type: 'radio' }, 'radio')?.choices).toEqual(['Yes']);
    expect(parseResponse('p1', { answer: 'Yes', type: 'radio' }, 'radio')?.kind).toBe('choice');
    expect(parseResponse('p2', { answers: ['Walk', 'Meditation'], type: 'checkbox' }, 'checkbox')?.choices).toEqual(['Walk', 'Meditation']);
  });

  it('an empty answer (question not required) has no choices and no text', () => {
    expect(parseResponse('p1', { answer: '' }, 'radio')).toEqual(jasmine.objectContaining({ kind: 'choice', choices: [] }));
    expect(parseResponse('p1', { answers: [] }, 'checkbox')).toEqual(jasmine.objectContaining({ kind: 'choice', choices: [] }));
    expect(parseResponse('p1', { answertext: '' }, 'text')).toEqual(jasmine.objectContaining({ kind: 'text', text: '' }));
  });

  it('drops blanks, nulls, objects and repeats from a choice list (each wording once, in order)', () => {
    expect(parseResponse('p1', { answers: ['Walk', '', null, ' ', { a: 1 }, 'Walk', 'Yoga', 3] }, 'checkbox')?.choices)
      .toEqual(['Walk', 'Yoga', '3']);
  });

  it('without an answer field the doc type decides, then the question type', () => {
    expect(parseResponse('p1', { type: 'text' }, 'radio')?.kind).toBe('text');
    expect(parseResponse('p1', { type: 'checkbox' }, 'text')?.kind).toBe('choice');
    expect(parseResponse('p1', {}, 'text')?.kind).toBe('text');
    expect(parseResponse('p1', { type: 'weird' }, 'radio')?.kind).toBe('choice');
  });

  it('the answer field wins over the doc type (a question whose type changed after it was answered)', () => {
    expect(parseResponse('p1', { type: 'text', answers: ['A'] }, 'text')?.kind).toBe('choice');
    expect(parseResponse('p1', { type: 'radio', answertext: 'hi' }, 'radio')).toEqual(jasmine.objectContaining({ kind: 'text', text: 'hi' }));
  });

  it('restored only when the flag is exactly true; answeredon only when it is a real day', () => {
    expect(parseResponse('p1', { restored: 'true', answeredon: '2026-02-30' }, 'text')).toEqual(
      jasmine.objectContaining({ restored: false, answeredOn: '' }));
    expect(parseResponse('p1', { restored: true, answeredon: '2026-12-10' }, 'text')).toEqual(
      jasmine.objectContaining({ restored: true, answeredOn: '2026-12-10' }));
  });

  it('skips data that is not a plain map, and an empty id', () => {
    expect(parseResponse('p1', null, 'text')).toBeNull();
    expect(parseResponse('p1', ['a'], 'text')).toBeNull();
    expect(parseResponse('p1', new FakeTimestamp(1, 0), 'text')).toBeNull();
    expect(parseResponse('', { answertext: 'x' }, 'text')).toBeNull();
  });

  it('From: the widget wins over platform_name; web; app; anything else is —', () => {
    expect(sourceOf({ platform_name: 'eiflixapp', answeredfrom: 'eiflixappwidget' })).toBe('widget');
    expect(sourceOf({ platform_name: 'eiflixweb' })).toBe('web');
    expect(sourceOf({ platform_name: 'eiflixapp' })).toBe('app');
    expect(sourceOf({ platform_name: 'eiflixios' })).toBe('other');
    expect(sourceOf({})).toBe('other');
    expect(SOURCE_LABEL).toEqual({ web: 'Web', app: 'App', widget: 'Widget', other: '—' });
  });

  it('timeMillis takes a Timestamp, a {seconds, nanoseconds} map, a Date or ms; anything else is null', () => {
    expect(timeMillis(new FakeTimestamp(10, 500_000_000))).toBe(10_500);
    expect(timeMillis({ seconds: 10, nanoseconds: 2_000_000 })).toBe(10_002);
    expect(timeMillis(new Date(1234))).toBe(1234);
    expect(timeMillis(99)).toBe(99);
    expect(timeMillis(null)).toBeNull();
    expect(timeMillis(undefined)).toBeNull();
    expect(timeMillis('2026-12-10')).toBeNull();
    expect(timeMillis(NaN)).toBeNull();
    expect(timeMillis(new Date('nope'))).toBeNull();
  });

  it('rows come earliest first, untimed last, ties by profile id; invalid docs are skipped', () => {
    const rows = parseResponses([
      { id: 'late', data: { answer: 'A', createdat: ts(3000) } },
      { id: 'b', data: { answer: 'A' } },
      { id: 'bad', data: null },
      { id: 'early', data: { answer: 'A', createdat: ts(1000) } },
      { id: 'a', data: { answer: 'A' } },
      { id: 'mid2', data: { answer: 'A', createdat: ts(2000) } },
      { id: 'mid1', data: { answer: 'A', createdat: ts(2000) } },
    ], 'radio');
    expect(rows.map(r => r.profileId)).toEqual(['early', 'mid1', 'mid2', 'late', 'a', 'b']);
    expect(compareRows(row('x', { atMs: 5 }), row('x', { atMs: 5 }))).toBe(0);
  });
});

describe('Daily question answers — totals and bars', () => {
  it('Answers / On time / Restored come from the restored flag only', () => {
    expect(summarize([row('a'), row('b', { restored: true }), row('c')])).toEqual({ total: 3, onTime: 2, restored: 1 });
    expect(summarize([])).toEqual({ total: 0, onTime: 0, restored: 0 });
  });

  it('one bar per option in the question\'s order, 0 included, % of ALL answers (empty ones too)', () => {
    const rows = [row('a', { choices: ['Walk', 'Yoga'] }), row('b', { choices: ['Walk'] }), row('c'), row('d', { choices: ['Walk'] })];
    expect(optionBars(['Yoga', 'Walk', 'Swim'], rows)).toEqual([
      { label: 'Yoga', count: 1, pct: 25, extra: false },
      { label: 'Walk', count: 3, pct: 75, extra: false },
      { label: 'Swim', count: 0, pct: 0, extra: false },
    ]);
  });

  it('a wording that is no longer an option keeps its own bar after the options, most picked first (never dropped)', () => {
    const rows = [row('a', { choices: ['Old B'] }), row('b', { choices: ['Old A'] }), row('c', { choices: ['Old B'] }), row('d', { choices: ['New'] })];
    expect(optionBars(['New'], rows)).toEqual([
      { label: 'New', count: 1, pct: 25, extra: false },
      { label: 'Old B', count: 2, pct: 50, extra: true },
      { label: 'Old A', count: 1, pct: 25, extra: true },
    ]);
  });

  it('extras with the same count are in wording order; blank and repeated options are listed once', () => {
    const rows = [row('a', { choices: ['Z'] }), row('b', { choices: ['M'] })];
    expect(optionBars(['', 'A', 'A'], rows).map(b => b.label)).toEqual(['A', 'M', 'Z']);
  });

  it('matching is on the exact wording', () => {
    expect(optionBars(['Walk'], [row('a', { choices: ['walk '] })]).map(b => [b.label, b.count, b.extra]))
      .toEqual([['Walk', 0, false], ['walk ', 1, true]]);
  });

  it('no answers: every option at 0 and 0%', () => {
    expect(optionBars(['A'], [])).toEqual([{ label: 'A', count: 0, pct: 0, extra: false }]);
  });
});

describe('Daily question answers — the Answered column (settings zone)', () => {
  it('the time alone on the question\'s day, in the settings zone (not the browser\'s)', () => {
    expect(formatAnswerTime(ist(2026, 12, 9, 6, 12), '2026-12-09', IST)).toBe('6:12 am');
    expect(formatAnswerTime(ist(2026, 12, 9, 0, 5), '2026-12-09', IST)).toBe('12:05 am');
    expect(formatAnswerTime(ist(2026, 12, 9, 12, 0), '2026-12-09', IST)).toBe('12:00 pm');
    expect(formatAnswerTime(ist(2026, 12, 9, 22, 2), '2026-12-09', IST)).toBe('10:02 pm');
  });

  it('the day in front when it is another day (a restore); the year too when that differs', () => {
    expect(formatAnswerTime(ist(2026, 12, 10, 20, 10), '2026-12-09', IST)).toBe('10 Dec, 8:10 pm');
    expect(formatAnswerTime(ist(2027, 1, 2, 9, 0), '2026-12-31', IST)).toBe('2 Jan 2027, 9:00 am');
  });

  it('India 00:30 is still the 9th in UTC: the zone decides the day', () => {
    const t = ist(2026, 12, 10, 0, 30);
    expect(formatAnswerTime(t, '2026-12-10', IST)).toBe('12:30 am');
    expect(formatAnswerTime(t, '2026-12-10', 0)).toBe('9 Dec, 7:00 pm');
  });

  it('no time → —', () => {
    expect(formatAnswerTime(null, '2026-12-09', IST)).toBe('—');
  });
});

describe('Daily question answers — names, rows, search', () => {
  it('personFrom: name (or fullname) and email; null when neither', () => {
    expect(personFrom({ name: ' Priya Raman ', email: ' p@x.com ' })).toEqual({ name: 'Priya Raman', email: 'p@x.com' });
    expect(personFrom({ fullname: 'Full', email: '' })).toEqual({ name: 'Full', email: '' });
    expect(personFrom({ email: 'only@x.com' })).toEqual({ name: '', email: 'only@x.com' });
    expect(personFrom({ phone: '1' })).toBeNull();
    expect(personFrom(null)).toBeNull();
  });

  it('whoFor: name over email; email alone; the profile id when found nowhere', () => {
    expect(whoFor('p1', { name: 'A', email: 'a@x.com' })).toEqual({ main: 'A', sub: 'a@x.com', isId: false });
    expect(whoFor('p1', { name: '', email: 'a@x.com' })).toEqual({ main: 'a@x.com', sub: '', isId: false });
    expect(whoFor('p1', null)).toEqual({ main: 'p1', sub: '', isId: true });
    expect(whoFor('p1', undefined)).toEqual({ main: 'p1', sub: '', isId: true });
  });

  it('a long text answer folds (by length or by lines); a choice answer never does', () => {
    expect(isLongAnswer('x'.repeat(LONG_ANSWER_CHARS))).toBeFalse();
    expect(isLongAnswer('x'.repeat(LONG_ANSWER_CHARS + 1))).toBeTrue();
    expect(isLongAnswer('a\nb\nc\nd')).toBeFalse();
    expect(isLongAnswer('a\nb\nc\nd\ne')).toBeTrue();
    const v = responseView(row('p1', { kind: 'text', text: 'x'.repeat(300), atMs: ist(2026, 12, 9, 7, 5), source: 'widget' }),
      { name: 'L', email: 'l@x.com' }, '2026-12-09', IST);
    expect(v).toEqual(jasmine.objectContaining({ main: 'L', sub: 'l@x.com', isId: false, time: '7:05 am', from: 'Widget', long: true }));
    expect(responseView(row('p1', { choices: ['x'.repeat(300)] }), null, '2026-12-09', IST).long).toBeFalse();
  });

  it('the New tag: only a person read as new (new_user_data not moved to existing)', () => {
    expect(responseView(row('p1'), { name: 'A', email: '', isNew: true }, '2026-12-09', IST).isNew).toBeTrue();
    expect(responseView(row('p1'), { name: 'A', email: '', isNew: false }, '2026-12-09', IST).isNew).toBeFalse();
    expect(responseView(row('p1'), { name: 'A', email: '' }, '2026-12-09', IST).isNew).toBeFalse();
    expect(responseView(row('p1'), null, '2026-12-09', IST).isNew).toBeFalse();
  });

  it('the search covers name, email and profile id, case-insensitive; empty keeps every row', () => {
    const views = [
      responseView(row('id-1'), { name: 'Priya Raman', email: 'priya@x.com' }, '2026-12-09', IST),
      responseView(row('id-2'), { name: '', email: 'S.Krishnan@x.com' }, '2026-12-09', IST),
      responseView(row('8fK2pQx7'), null, '2026-12-09', IST),
    ];
    expect(filterViews(views, '  ')).toBe(views);
    expect(filterViews(views, 'RAMAN').map(v => v.profileId)).toEqual(['id-1']);
    expect(filterViews(views, 'krish').map(v => v.profileId)).toEqual(['id-2']);
    expect(filterViews(views, 'priya@').map(v => v.profileId)).toEqual(['id-1']);
    expect(filterViews(views, '8fk2').map(v => v.profileId)).toEqual(['8fK2pQx7']);
    expect(filterViews(views, 'nobody')).toEqual([]);
  });
});

describe('Daily question answers — sorting the table', () => {
  const v = (id: string, p: { name: string; email: string } | null, extra: Partial<ResponseRow>) =>
    responseView(row(id, extra), p, '2026-12-09', IST);
  const views = [
    v('p-meera', { name: 'Meera Nair', email: 'm@x.com' }, { kind: 'text', text: 'Rest has to be earned.', atMs: ist(2026, 12, 9, 8, 44), source: 'app' }),
    v('p-arjun', { name: 'arjun Mehta', email: 'a@x.com' }, { kind: 'text', text: 'I am not good with money.', atMs: ist(2026, 12, 9, 6, 31), source: 'web' }),
    v('8fK2pQx7', null, { kind: 'text', text: '', atMs: ist(2026, 12, 9, 7, 12), source: 'widget' }),
    v('p-priya', { name: 'Priya Raman', email: 'p@x.com' }, { kind: 'text', text: '  that I have to be perfect.', atMs: null, source: 'other' }),
    v('p-zed', { name: '', email: 'zed@x.com' }, { kind: 'text', text: 'Everyone else has it figured out.', atMs: ist(2026, 12, 9, 6, 31), source: 'app' }),
  ];
  const ids = (col: (typeof RESP_COLUMNS)[number]['col'], dir: 'asc' | 'desc') => sortResponseViews(views, { col, dir }).map(x => x.profileId);

  it('the columns: Name / Answer A→Z first, Answered latest first, From A→Z', () => {
    expect(RESP_COLUMNS.map(c => `${c.label}:${c.first}`)).toEqual(['Name:asc', 'Answer:asc', 'Answered:desc', 'From:asc']);
  });

  it('opens as before: Answered, earliest first, no time last, ties by profile id (compareRows)', () => {
    expect(RESP_DEFAULT_SORT).toEqual({ col: 'answered', dir: 'asc' });
    expect(ids('answered', 'asc')).toEqual(['p-arjun', 'p-zed', '8fK2pQx7', 'p-meera', 'p-priya']);
    expect(ids('answered', 'desc')).withContext('no time stays last').toEqual(['p-meera', '8fK2pQx7', 'p-arjun', 'p-zed', 'p-priya']);
  });

  it('Name: case-insensitive, an email-only row by its email, a profile-id row last', () => {
    expect(ids('name', 'asc')).toEqual(['p-arjun', 'p-meera', 'p-priya', 'p-zed', '8fK2pQx7']);
    expect(ids('name', 'desc')).toEqual(['p-zed', 'p-priya', 'p-meera', 'p-arjun', '8fK2pQx7']);
  });

  it('Answer: the text (leading spaces ignored), no answer last; choices by their wordings', () => {
    expect(ids('answer', 'asc')).toEqual(['p-zed', 'p-arjun', 'p-meera', 'p-priya', '8fK2pQx7']);
    const chosen = [
      v('c1', null, { choices: ['Walking', 'Breathing'] }),
      v('c2', null, { choices: ['Breathing'] }),
      v('c3', null, { choices: [] }),
    ];
    expect(sortResponseViews(chosen, { col: 'answer', dir: 'asc' }).map(x => x.profileId)).toEqual(['c2', 'c1', 'c3']);
  });

  it('From: App / Web / Widget A→Z, "—" last; ties by answer time', () => {
    expect(ids('from', 'asc')).toEqual(['p-zed', 'p-meera', 'p-arjun', '8fK2pQx7', 'p-priya']);
  });

  it('a sorted copy: the rows handed in keep their order', () => {
    const before = views.map(x => x.profileId);
    sortResponseViews(views, { col: 'name', dir: 'asc' });
    expect(views.map(x => x.profileId)).toEqual(before);
  });
});

describe('Daily question answers — the calendar count', () => {
  it('only questions dated today or before can have answers', () => {
    expect(canHaveAnswers(q('2026-12-10'), '2026-12-10')).toBeTrue();
    expect(canHaveAnswers(q('2026-12-09'), '2026-12-10')).toBeTrue();
    expect(canHaveAnswers(q('2026-12-11'), '2026-12-10')).toBeFalse();
    expect(canHaveAnswers(q('2026-02-30'), '2026-12-10')).toBeFalse();
  });

  it('the number when there are answers; — when the count failed (never 0); nothing for 0 or not counted yet', () => {
    expect(countLabel({ ok: true, count: 42 })).toBe('42');
    expect(countLabel({ ok: false })).toBe('—');
    expect(countLabel({ ok: true, count: 0 })).toBe('');
    expect(countLabel(undefined)).toBe('');
  });
});

describe('Daily question answers — the Responses tab (Option A)', () => {
  const dq = (id: string, date: string, enabled = true): DailyQuestion => ({ ...q(date), id, enabled });

  it('lists the month\'s questions dated today or before, newest day first; in a day enabled first, then the id', () => {
    const list = responseList([
      dq('a', '2026-12-01'), dq('later', '2026-12-11'), dq('z-on', '2026-12-08'), dq('b-off', '2026-12-08', false),
      dq('a-on', '2026-12-08'), dq('today', '2026-12-10'), dq('bad', '2026-02-30'), dq('a', '2026-12-01'),
    ], '2026-12-10');
    expect(list.map(x => x.id)).withContext('no later question, no invalid date, a duplicate id once')
      .toEqual(['today', 'a-on', 'z-on', 'b-off', 'a']);
    expect(responseList([], '2026-12-10')).toEqual([]);
  });

  it('reads a month up to today at most; nothing for a month after today\'s', () => {
    expect(responseRange({ year: 2026, month: 12 }, '2026-12-10')).toEqual({ from: '2026-12-01', to: '2026-12-10' });
    expect(responseRange({ year: 2026, month: 11 }, '2026-12-10')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(responseRange({ year: 2024, month: 2 }, '2026-12-10')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    expect(responseRange({ year: 2027, month: 1 }, '2026-12-10')).toBeNull();
    expect(responseRange({ year: 2026, month: 12 }, '')).toBeNull();
  });

  it('opens the next month only while it starts on or before today', () => {
    expect(hasLaterMonth({ year: 2026, month: 12 }, '2026-12-10')).toBeFalse();
    expect(hasLaterMonth({ year: 2026, month: 11 }, '2026-12-10')).toBeTrue();
    expect(hasLaterMonth({ year: 2026, month: 11 }, '2026-12-01')).toBeTrue();
    expect(hasLaterMonth({ year: 2026, month: 12 }, '2026-12-31')).toBeFalse();
    expect(hasLaterMonth({ year: 2026, month: 12 }, '2027-01-01')).toBeTrue();
  });

  it('keeps the picked question while it is listed, else picks the newest', () => {
    const list = [dq('new', '2026-12-10'), dq('old', '2026-12-09')];
    expect(pickAfterLoad(list, 'old')?.id).toBe('old');
    expect(pickAfterLoad(list, 'gone')?.id).toBe('new');
    expect(pickAfterLoad(list, null)?.id).toBe('new');
    expect(pickAfterLoad([], 'old')).toBeNull();
  });

  it('the list shows every count, 0 too; — when the count failed; nothing until known', () => {
    expect(listCountLabel({ ok: true, count: 42 })).toBe('42');
    expect(listCountLabel({ ok: true, count: 0 })).toBe('0');
    expect(listCountLabel({ ok: false })).toBe('—');
    expect(listCountLabel(undefined)).toBe('');
  });

  it('dates a row without the year', () => {
    expect(formatDayNoYear('2026-12-09')).toBe('Wed, 9 Dec');
    expect(formatDayNoYear('2026-02-30')).toBe('');
  });
});
