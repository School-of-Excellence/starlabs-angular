import {
  calendarDays, completedWithin, dateRangeLabel, filterWorkshops, isEndedNotCompleted, isLiveInTestMode, isRunningToday, needsCloseout,
  isStartingSoon, liveSpotlight, matchesSearch, workshopEndMs, workshopOverview, workshopProgress,
} from './workshops.rules';

describe('workshops rules (redesign)', () => {
  // A fixed "now": 01 Dec 2026, 10:00 local.
  const now = new Date(2026, 11, 1, 10, 0).getTime();
  const d = (y: number, m: number, day: number, h = 0, min = 0) => ({ toDate: () => new Date(y, m - 1, day, h, min) });
  const w = (title: string, extra: any = {}) => ({
    detailpage: { title, workshopStartDate: d(2026, 11, 19, 9), workshopEndDate: d(2026, 12, 3) },
    workshopcompleted: false, workshoptype: 'liveworkshop', ...extra,
  });
  /** Same workshop, other dates — keeps its title. */
  const at = (base: any, s: any, e: any) => ({ ...base, detailpage: { ...base.detailpage, workshopStartDate: s, workshopEndDate: e } });
  const dates = (s: any, e: any) => ({ detailpage: { title: 'x', workshopStartDate: s, workshopEndDate: e } });

  it('an end saved with no time counts the whole end day', () => {
    expect(workshopEndMs(w('a'))).toBe(new Date(2026, 11, 3, 23, 59, 59, 999).getTime());
    expect(workshopEndMs(w('a', { detailpage: { workshopEndDate: d(2026, 12, 3, 18) } }))).toBe(new Date(2026, 11, 3, 18).getTime());
  });

  it('running today, starting soon, ended-not-completed', () => {
    expect(isRunningToday(w('run'), now)).toBeTrue();
    expect(isRunningToday({ ...w('done'), workshopcompleted: true }, now)).toBeFalse();
    expect(isRunningToday({ ...w('ever'), workshoptype: 'evergreenworkshop' }, now)).toBeFalse();
    const soon = { ...w('soon'), ...dates(d(2026, 12, 13, 9), d(2027, 1, 2)) };
    const far = { ...w('far'), ...dates(d(2026, 12, 20, 9), d(2027, 1, 2)) };
    expect(isStartingSoon(soon, now)).toBeTrue();
    expect(isStartingSoon(far, now)).toBeFalse();
    const ended = { ...w('ended'), ...dates(d(2026, 11, 2), d(2026, 11, 30)) };
    expect(isEndedNotCompleted(ended, now)).toBeTrue();
    expect(isEndedNotCompleted({ ...ended, workshopcompleted: true }, now)).toBeFalse();
    expect(isEndedNotCompleted(w('run'), now)).toBeFalse();
  });

  it('live in test mode needs both', () => {
    expect(isLiveInTestMode(w('a', { active: true, testmode: true }))).toBeTrue();
    expect(isLiveInTestMode(w('a', { active: false, testmode: true }))).toBeFalse();
    expect(isLiveInTestMode(w('a', { active: true }))).toBeFalse();
  });

  it('completed within 30 days uses the completion date', () => {
    expect(completedWithin({ workshopcompleted: true, workshopcompletedat: d(2026, 11, 20) }, now)).toBeTrue();
    expect(completedWithin({ workshopcompleted: true, workshopcompletedat: d(2026, 9, 20) }, now)).toBeFalse();
    expect(completedWithin({ workshopcompleted: true }, now)).toBeFalse();
  });

  it('the overview counts each card once', () => {
    const list = [
      w('live', { active: true }),
      w('liveTest', { webactive: true, testmode: true }),
      w('off'),
      { ...w('endedTest', { testmode: true }), ...dates(d(2026, 11, 2), d(2026, 11, 30)) },
      { ...w('endedReal'), ...dates(d(2026, 11, 2), d(2026, 11, 30)) },
      w('done', { workshopcompleted: true, active: true, workshopcompletedat: d(2026, 11, 25) }),
    ];
    expect(workshopOverview(list, now)).toEqual({
      total: 6, live: 2, inactive: 3, completed: 1, completedRecent: 1, testmode: 2, running: 3, soon: 0, ended: 1,
    });
  });

  it('Needs attention leaves test workshops out', () => {
    const real = at(w('Real Ended'), d(2026, 11, 2), d(2026, 11, 30));
    const test = at(w('Test Ended', { testmode: true }), d(2026, 11, 2), d(2026, 11, 30));
    expect(isEndedNotCompleted(test, now)).withContext('still ended by the dates').toBeTrue();
    expect(needsCloseout(test, now)).withContext('but not flagged: a test workshop').toBeFalse();
    expect(needsCloseout(real, now)).toBeTrue();
    expect(filterWorkshops([real, test], 'all', 'all', { focus: 'ended', now }).map(x => x.detailpage.title)).toEqual(['Real Ended']);
  });

  it('a focus replaces the status; search needs every word of the title', () => {
    const list = [w('Winning Heart', { active: true }), at(w('CTD Old'), d(2026, 10, 1), d(2026, 10, 20))];
    expect(filterWorkshops(list, 'active', 'all', { focus: 'ended', now }).map(x => x.detailpage.title)).toEqual(['CTD Old']);
    expect(filterWorkshops(list, 'all', 'all', { query: 'heart WINNING', now }).length).toBe(1);
    expect(matchesSearch(w('Winning Heart'), 'heart mastermind')).toBeFalse();
    expect(matchesSearch(w('Winning Heart'), '  ')).toBeTrue();
  });

  it('Live now: active only, the most recent start first', () => {
    const a = at(w('older', { active: true }), d(2026, 11, 1), d(2026, 12, 20));
    const b = at(w('newer', { active: true }), d(2026, 12, 13), d(2027, 1, 2));
    const off = w('off');
    expect(liveSpotlight([a, off, b]).map(x => x.detailpage.title)).toEqual(['newer', 'older']);
  });

  it('where a workshop is in its run', () => {
    expect(workshopProgress(w('run'), now)).toEqual({ kind: 'running', pct: 87, label: 'Day 13 of 15', sub: 'Ends in 2 days' });
    expect(workshopProgress({ ...w('up'), ...dates(d(2026, 12, 13, 9), d(2027, 1, 2)) }, now).label).toBe('Starts in 12 days');
    expect(workshopProgress({ ...w('end'), ...dates(d(2026, 11, 2), d(2026, 11, 30)) }, now).label).toBe('Ended yesterday');
    expect(workshopProgress({ ...w('ever'), workshoptype: 'evergreenworkshop', evergreenWorkshopMeta: { workshopDays: 21 } }, now))
      .toEqual({ kind: 'evergreen', pct: 100, label: 'Always open', sub: '21 days per participant' });
    expect(workshopProgress({ workshopcompleted: true }, now).kind).toBe('completed');
    expect(workshopProgress({ detailpage: {} }, now).label).toBe('Dates not set');
  });

  it('date range labels', () => {
    expect(dateRangeLabel(w('a'))).toBe('19 Nov – 03 Dec 2026');
    expect(dateRangeLabel(dates(d(2026, 12, 13), d(2027, 1, 2)))).toBe('13 Dec 2026 – 02 Jan 2027');
    expect(dateRangeLabel({ detailpage: {} })).toBe('Dates not set');
    expect(calendarDays(new Date(2026, 11, 1, 23).getTime(), new Date(2026, 11, 2, 1).getTime())).toBe(1);
  });
});
