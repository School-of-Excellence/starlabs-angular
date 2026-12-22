import { checkRange, daysInMonth, earliestDay, leftMonthFor, monthGrid, monthIndex, pickDay, quickPicks } from './eiflix-kpi.range';

// 9 Dec 2026, 10:00 IST = 04:30 UTC.
const NOW = new Date(Date.UTC(2026, 11, 9, 4, 30));
const ist = (y: number, m: number, d: number, hh = 10, mm = 0) => new Date(Date.UTC(y, m - 1, d, hh, mm) - 330 * 60_000);

describe('EiFlix KPI custom range — the allowed span', () => {
  it('the earliest day is the same calendar day 3 months back, in India', () => {
    expect(earliestDay(NOW)).toBe('2026-09-09');
    expect(earliestDay(ist(2026, 12, 9, 0, 30))).toBe('2026-09-09');            // 00:30 IST: already 9 Dec in India
    expect(earliestDay(new Date(Date.UTC(2026, 11, 8, 18, 0)))).toBe('2026-09-08'); // 23:30 IST on 8 Dec
  });

  it('a day the month does not have is clamped to its last day; the year wraps', () => {
    expect(earliestDay(ist(2026, 5, 31))).toBe('2026-02-28');
    expect(earliestDay(ist(2028, 5, 31))).toBe('2028-02-29');   // leap year
    expect(earliestDay(ist(2026, 12, 31))).toBe('2026-09-30');
    expect(earliestDay(ist(2027, 2, 15))).toBe('2026-11-15');
    expect(earliestDay(ist(2027, 1, 31))).toBe('2026-10-31');
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2026, 11)).toBe(30);
  });

  it('checks a range: a start before the earliest day says so; other problems only disable Apply', () => {
    const E = '2026-09-09', T = '2026-12-09';
    expect(checkRange('2026-11-01', '2026-11-30', E, T)).toEqual({ ok: true, fromBad: false, toBad: false, error: '' });
    expect(checkRange(E, T, E, T).ok).toBeTrue();                 // both ends inclusive
    expect(checkRange('2026-12-09', '2026-12-09', E, T).ok).toBeTrue();
    const early = checkRange('2026-09-02', '2026-09-30', E, T);
    expect(early).toEqual({ ok: false, fromBad: true, toBad: false, error: 'Pick a start on or after 9 Sep 2026.' });
    expect(checkRange('2026-11-30', '2026-11-01', E, T)).toEqual({ ok: false, fromBad: false, toBad: false, error: '' });
    expect(checkRange('2026-11-01', '2026-12-10', E, T)).toEqual({ ok: false, fromBad: false, toBad: true, error: '' });
    expect(checkRange('', '', E, T)).toEqual({ ok: false, fromBad: false, toBad: false, error: '' });
    expect(checkRange('2026-11-01', '', E, T).ok).toBeFalse();
    expect(checkRange('garbage', '2026-11-30', E, T).fromBad).toBeTrue();
  });

  it('quick picks as of 9 Dec 2026', () => {
    const q = quickPicks(NOW);
    expect(q.map(p => [p.key, p.label, p.from, p.to])).toEqual([
      ['14d', 'Last 14 days', '2026-11-26', '2026-12-09'],
      ['month', 'This month', '2026-12-01', '2026-12-09'],
      ['lastmonth', 'Last month', '2026-11-01', '2026-11-30'],
      ['3m', 'Last 3 months', '2026-09-09', '2026-12-09'],
    ]);
    const jan = quickPicks(ist(2027, 1, 10));
    expect([jan[2].from, jan[2].to]).toEqual(['2026-12-01', '2026-12-31']);
    // every quick pick is inside the allowed span
    for (const p of q) expect(checkRange(p.from, p.to, earliestDay(NOW), '2026-12-09').ok).withContext(p.key).toBeTrue();
  });
});

describe('EiFlix KPI custom range — the calendar', () => {
  it('is Monday first: November 2026 starts on a Sunday', () => {
    const m = monthGrid(2026, 11, '2026-09-09', '2026-12-09');
    expect(m.label).toBe('November 2026');
    expect(m.weeks[0].slice(0, 6)).toEqual([null, null, null, null, null, null]);
    expect(m.weeks[0][6]!.day).toBe('2026-11-01');
    expect(m.weeks.length).toBe(6);
    expect(m.weeks.every(w => w.length === 7)).toBeTrue();
    expect(m.weeks[1][0]!.date).toBe(2);    // 2 Nov is a Monday
    expect(m.weeks[5][0]!.date).toBe(30);   // 30 Nov is a Monday
    expect(m.weeks.flat().filter(c => c).length).toBe(30);
    expect(m.weeks.flat().some(c => c?.disabled)).toBeFalse();
  });

  it('days before the earliest and after today are disabled; today is marked', () => {
    const dec = monthGrid(2026, 12, '2026-09-09', '2026-12-09');
    expect(dec.weeks[0][0]).toBeNull();              // 1 Dec 2026 is a Tuesday
    const cells = dec.weeks.flat().filter(c => c)!;
    expect(cells.find(c => c!.date === 9)).toEqual(jasmine.objectContaining({ today: true, disabled: false }));
    expect(cells.find(c => c!.date === 10)!.disabled).toBeTrue();
    const sep = monthGrid(2026, 9, '2026-09-09', '2026-12-09').weeks.flat().filter(c => c);
    expect(sep.find(c => c!.date === 8)!.disabled).toBeTrue();
    expect(sep.find(c => c!.date === 9)!.disabled).toBeFalse();
  });

  it('months stay inside the allowed span', () => {
    const E = '2026-09-09', T = '2026-12-09';
    expect(leftMonthFor('2026-12-09', E, T)).toBe(monthIndex('2026-11-01'));   // Nov | Dec
    expect(leftMonthFor('2026-11-30', E, T)).toBe(monthIndex('2026-10-01'));   // Oct | Nov
    expect(leftMonthFor('2026-09-20', E, T)).toBe(monthIndex('2026-09-01'));   // never before Sep
    expect(leftMonthFor('2026-01-01', E, T)).toBe(monthIndex('2026-09-01'));
    expect(leftMonthFor('2026-11-01', E, T, 'left')).toBe(monthIndex('2026-11-01'));  // Last month opens on Nov | Dec
    expect(leftMonthFor('2026-12-03', E, T, 'left')).toBe(monthIndex('2026-11-01'));  // never past today's month
    expect(leftMonthFor('2026-09-02', E, T, 'left')).toBe(monthIndex('2026-09-01'));
  });

  it('first click sets From, second sets To; a second day before From swaps them', () => {
    let s = pickDay({ from: '2026-11-01', to: '2026-11-30', stage: 'from' }, '2026-11-10');
    expect(s).toEqual({ from: '2026-11-10', to: '', stage: 'to' });
    s = pickDay(s, '2026-11-20');
    expect(s).toEqual({ from: '2026-11-10', to: '2026-11-20', stage: 'from' });
    s = pickDay(pickDay(s, '2026-11-15'), '2026-11-02');
    expect(s).toEqual({ from: '2026-11-02', to: '2026-11-15', stage: 'from' });
    expect(pickDay(pickDay(s, '2026-11-05'), '2026-11-05')).toEqual({ from: '2026-11-05', to: '2026-11-05', stage: 'from' });
  });
});
