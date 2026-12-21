import { parseSettings } from './eiflix-daily-question.model';
import {
  GapDoc, PersonInfo, STREAK_COLUMNS, STREAK_DEFAULT_SORT, StreakCol, StreakQuestions, StreakRecord, StreakRules, StreakView,
  buildStreakViews, combinePerson, compareStreakViews, dayLabel, earliestLastAnswered, filterStreakViews, isStillNewUser,
  missedDaysFor, missedLabel, parseStreak, parseStreaks, restoreMonthStart, restoresUsedThisMonth, rulesFrom,
  sortStreakViews, streakCounts, streakQuestionsFrom, streakState, streakView,
} from './eiflix-daily-question.streaks';

const TODAY = '2026-12-10';
const rec = (profileId: string, extra: Partial<StreakRecord> = {}): StreakRecord => ({
  profileId, firstStreakDate: '2026-11-20', currentStreak: 5, longestStreak: 8, streakStartDate: '2026-12-05',
  lastAnsweredDate: '2026-12-09', totalAnswered: 12, restores: [], ...extra,
});
const rules = (extra: Partial<StreakRules> = {}): StreakRules => ({
  restoreEnabled: true, maxMissedDays: 2, restoresPerMonth: 5, anyDay: new Set<string>(), ...extra,
});
/** A question every day from 1 Dec to 10 Dec 2026. */
const EVERY_DAY = Array.from({ length: 10 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
/** Enabled, valid questions on these days (ids q0, q1, … in order) as the read gives them. */
const sq = (days: string[]): StreakQuestions => ({
  gap: days.map((d, i): GapDoc => ({ id: `q${String(i).padStart(2, '0')}`, rawDate: d, date: d, counts: true }))
    .sort((a, b) => (a.rawDate < b.rawDate ? -1 : a.rawDate > b.rawDate ? 1 : a.id < b.id ? -1 : 1)),
  todayHasQuestion: days.includes(TODAY),
});

describe('Daily question streaks — parsing (UserStreak.fromMap)', () => {
  it('reads every field the apps write', () => {
    expect(parseStreak('p1', {
      firststreakdate: '2026-11-18', currentstreak: 23, longeststreak: 23, streakstartdate: '2026-11-18',
      lastanswereddate: '2026-12-10', totalanswered: 23, restores: [{ on: '2026-12-02', days: ['2026-12-01'] }],
    })).toEqual({
      profileId: 'p1', firstStreakDate: '2026-11-18', currentStreak: 23, longestStreak: 23, streakStartDate: '2026-11-18',
      lastAnsweredDate: '2026-12-10', totalAnswered: 23, restores: [{ on: '2026-12-02', days: ['2026-12-01'] }],
    });
  });

  it('no lastanswereddate (or blank) → not a streak; missing first / start days fall back to the last answer', () => {
    expect(parseStreak('p1', { currentstreak: 3 })).toBeNull();
    expect(parseStreak('p1', { lastanswereddate: '  ' })).toBeNull();
    expect(parseStreak('p1', { lastanswereddate: '2026-12-09' })).toEqual(jasmine.objectContaining({
      firstStreakDate: '2026-12-09', streakStartDate: '2026-12-09', currentStreak: 0, longestStreak: 0, totalAnswered: 0, restores: [],
    }));
  });

  it('numbers like Dart _int (string digits parse, junk → 0); restores keep only map entries', () => {
    expect(parseStreak('p1', {
      lastanswereddate: '2026-12-09', currentstreak: '7', longeststreak: 9.8, totalanswered: 'x',
      restores: [{ on: '2026-12-03', days: ['2026-12-02', 5] }, 'junk', null, { on: '2026-12-04' }],
    })).toEqual(jasmine.objectContaining({
      currentStreak: 7, longestStreak: 9, totalAnswered: 0,
      restores: [{ on: '2026-12-03', days: ['2026-12-02', '5'] }, { on: '2026-12-04', days: [] }],
    }));
  });

  it('skips non-map data and empty ids', () => {
    expect(parseStreak('p1', null)).toBeNull();
    expect(parseStreak('', { lastanswereddate: '2026-12-09' })).toBeNull();
    expect(parseStreaks([{ id: 'a', data: { lastanswereddate: '2026-12-09' } }, { id: 'b', data: [] }]).map(s => s.profileId)).toEqual(['a']);
  });
});

describe('Daily question streaks — the restore month (restoreMonthStart)', () => {
  it('the latest day on or before today with the first streak day-of-month', () => {
    expect(restoreMonthStart('2026-11-23', '2026-12-10')).toBe('2026-11-23');
    expect(restoreMonthStart('2026-11-05', '2026-12-10')).toBe('2026-12-05');
    expect(restoreMonthStart('2026-11-10', '2026-12-10')).toBe('2026-12-10');
  });

  it('clamped to short months; January looks back to December; never before the first day', () => {
    expect(restoreMonthStart('2026-01-31', '2026-02-15')).toBe('2026-01-31');
    expect(restoreMonthStart('2026-01-31', '2026-03-01')).toBe('2026-02-28');
    expect(restoreMonthStart('2025-12-20', '2026-01-05')).toBe('2025-12-20');
    expect(restoreMonthStart('2026-12-08', '2026-12-10')).toBe('2026-12-08');
  });

  it('counts the restores made in the current restore month only', () => {
    const s = rec('p', { firstStreakDate: '2026-11-05', restores: [
      { on: '2026-12-04', days: [] }, { on: '2026-12-05', days: [] }, { on: '2026-12-09', days: [] }, { on: '2026-12-11', days: [] },
    ] });
    expect(restoresUsedThisMonth(s, TODAY)).toBe(2);   // 5 Dec and 9 Dec (4 Dec is last month, 11 Dec is after today)
  });
});

describe('Daily question streaks — the status for today (planDailyQuestion)', () => {
  it('answered today → Answered today, the current streak', () => {
    expect(streakState(rec('p', { lastAnsweredDate: TODAY, currentStreak: 23 }), rules(), TODAY, sq(EVERY_DAY)))
      .toEqual({ status: 'done', missed: 0, lastDay: false, shown: 23, used: 0 });
  });

  it('last answer on the previous question day → Not answered yet (streak still on)', () => {
    expect(streakState(rec('p'), rules(), TODAY, sq(EVERY_DAY))).toEqual({ status: 'todo', missed: 0, lastDay: false, shown: 5, used: 0 });
  });

  it('days with no question are never missed', () => {
    const days = ['2026-12-05', '2026-12-10'];   // nothing published 6..9 Dec
    expect(streakState(rec('p', { lastAnsweredDate: '2026-12-05' }), rules(), TODAY, sq(days)).status).toBe('todo');
  });

  it('missed 1..max with a restore left → Can restore; "last day" only at max and with a question today', () => {
    expect(streakState(rec('p', { lastAnsweredDate: '2026-12-08' }), rules(), TODAY, sq(EVERY_DAY)))
      .toEqual({ status: 'restore', missed: 1, lastDay: false, shown: 5, used: 0 });
    expect(streakState(rec('p', { lastAnsweredDate: '2026-12-07' }), rules(), TODAY, sq(EVERY_DAY)))
      .toEqual({ status: 'restore', missed: 2, lastDay: true, shown: 5, used: 0 });
    const noQuestionToday = EVERY_DAY.filter(d => d !== TODAY);
    expect(streakState(rec('p', { lastAnsweredDate: '2026-12-07' }), rules(), TODAY, sq(noQuestionToday)).lastDay).toBeFalse();
  });

  it('more than max missed → Streak lost, shown 0', () => {
    expect(streakState(rec('p', { lastAnsweredDate: '2026-12-06' }), rules(), TODAY, sq(EVERY_DAY)))
      .toEqual({ status: 'lost', missed: 3, lastDay: false, shown: 0, used: 0 });
  });

  it('restore switched off, or every restore of the month used → Streak lost', () => {
    expect(streakState(rec('p', { lastAnsweredDate: '2026-12-08' }), rules({ restoreEnabled: false }), TODAY, sq(EVERY_DAY)).status).toBe('lost');
    const usedUp = rec('p', { lastAnsweredDate: '2026-12-08', firstStreakDate: '2026-11-20', restores: [
      { on: '2026-11-25', days: [] }, { on: '2026-12-01', days: [] },
    ] });
    expect(streakState(usedUp, rules({ restoresPerMonth: 2 }), TODAY, sq(EVERY_DAY))).toEqual(
      jasmine.objectContaining({ status: 'lost', used: 2 }));
    expect(streakState(usedUp, rules({ restoresPerMonth: 3 }), TODAY, sq(EVERY_DAY)).status).toBe('restore');
  });

  it('restore-any-day people can restore any number of missed days, and never get "last day"', () => {
    const anyDay = rules({ anyDay: new Set(['vip']) });
    expect(streakState(rec('vip', { lastAnsweredDate: '2026-12-01' }), anyDay, TODAY, sq(EVERY_DAY)))
      .toEqual({ status: 'restore', missed: 8, lastDay: false, shown: 5, used: 0 });
    expect(streakState(rec('other', { lastAnsweredDate: '2026-12-01' }), anyDay, TODAY, sq(EVERY_DAY)).status).toBe('lost');
    expect(streakState(rec('vip', { lastAnsweredDate: '2026-12-08' }), rules({ anyDay: new Set(['vip']), maxMissedDays: 1 }), TODAY, sq(EVERY_DAY)).lastDay).toBeFalse();
  });

  it('a repeated question date counts once', () => {
    expect(streakState(rec('p', { lastAnsweredDate: '2026-12-08' }), rules({ maxMissedDays: 1 }), TODAY, sq([...EVERY_DAY, '2026-12-09'])))
      .toEqual(jasmine.objectContaining({ status: 'restore', missed: 1, lastDay: true }));
  });

  // The apps' own missed-day read (review 2026-12-10): ordered by the stored date then the doc id, the first
  // maxmisseddays + 1 (400 for any-day people), and only THEN the switched-off / invalid docs are dropped.
  const doc = (id: string, data: Record<string, unknown>) => ({ id, data: { question: `Q ${id}`, ...data } });

  it('a switched-off doc uses up a slot of the limit: an Off and an On on the same day (A)', () => {
    const qs = streakQuestionsFrom([
      doc('b1', { date: '2026-12-06' }), doc('a1', { date: '2026-12-06', enabled: false }),
      doc('c', { date: '2026-12-07' }), doc('d', { date: '2026-12-08' }), doc('t', { date: TODAY }),
    ], TODAY);
    const s = rec('p', { lastAnsweredDate: '2026-12-05', currentStreak: 7 });
    expect(missedDaysFor(s, rules(), TODAY, qs.gap)).toEqual(['2026-12-06', '2026-12-07']);   // a1, b1, c read (limit 3)
    expect(streakState(s, rules(), TODAY, qs)).toEqual({ status: 'restore', missed: 2, lastDay: true, shown: 7, used: 0 });
  });

  it('three switched-off days fill the read: nothing missed, the streak goes on (B)', () => {
    const qs = streakQuestionsFrom([
      doc('x6', { date: '2026-12-06', enabled: false }), doc('x7', { date: '2026-12-07', enabled: false }),
      doc('x8', { date: '2026-12-08', enabled: false }), doc('on9', { date: '2026-12-09' }), doc('t', { date: TODAY }),
    ], TODAY);
    expect(streakState(rec('p', { lastAnsweredDate: '2026-12-05', currentStreak: 7 }), rules(), TODAY, qs))
      .toEqual({ status: 'todo', missed: 0, lastDay: false, shown: 7, used: 0 });
  });

  it('a doc the apps reject (no question, choice without options) uses a slot too; any-day people read 400', () => {
    const qs = streakQuestionsFrom([
      { id: 'bad', data: { date: '2026-12-06' } }, doc('nochoice', { date: '2026-12-06', type: 'radio', options: [] }),
      doc('d7', { date: '2026-12-07' }), doc('d8', { date: '2026-12-08' }), doc('d9', { date: '2026-12-09' }),
    ], TODAY);
    expect(qs.gap.map(g => [g.id, g.counts])).toEqual([['bad', false], ['nochoice', false], ['d7', true], ['d8', true], ['d9', true]]);
    expect(missedDaysFor(rec('p', { lastAnsweredDate: '2026-12-05' }), rules(), TODAY, qs.gap)).toEqual(['2026-12-07']);
    expect(missedDaysFor(rec('vip', { lastAnsweredDate: '2026-12-05' }), rules({ anyDay: new Set(['vip']) }), TODAY, qs.gap))
      .toEqual(['2026-12-07', '2026-12-08', '2026-12-09']);
  });

  it('a stored date with a space at the end is in the apps\' range and counts (trimmed); never today\'s question', () => {
    const qs = streakQuestionsFrom([doc('sp', { date: '2026-12-07 ' }), doc('tsp', { date: `${TODAY} ` })], TODAY);
    expect(qs.gap.map(g => g.date)).toEqual(['2026-12-07', TODAY]);
    expect(missedDaysFor(rec('p', { lastAnsweredDate: '2026-12-05' }), rules(), TODAY, qs.gap)).toEqual(['2026-12-07']);
    expect(qs.todayHasQuestion).toBeFalse();   // '2026-12-10 ' is not == today, and it sorts after today
  });

  it('only string dates are read; today\'s question = the first 5 docs on today, one valid and on', () => {
    const qs = streakQuestionsFrom([{ id: 'n', data: { date: 20261207, question: 'x' } }, doc('t', { date: TODAY, enabled: false })], TODAY);
    expect(qs.gap.map(g => g.id)).toEqual(['t']);
    expect(qs.todayHasQuestion).toBeFalse();
    expect(streakQuestionsFrom([doc('t2', { date: TODAY }), doc('t1', { date: TODAY, enabled: false })], TODAY).todayHasQuestion).toBeTrue();
    const sixOff = ['a', 'b', 'c', 'd', 'e'].map(id => doc(id, { date: TODAY, enabled: false }));
    expect(streakQuestionsFrom([...sixOff, doc('z', { date: TODAY })], TODAY).todayHasQuestion).withContext('the 6th doc is never read').toBeFalse();
  });

  it('missed line: "Missed 1 day", "Missed 2 days · last day", nothing for other statuses', () => {
    expect(missedLabel({ status: 'restore', missed: 1, lastDay: false, shown: 1, used: 0 })).toBe('Missed 1 day');
    expect(missedLabel({ status: 'restore', missed: 2, lastDay: true, shown: 1, used: 0 })).toBe('Missed 2 days · last day');
    expect(missedLabel({ status: 'lost', missed: 4, lastDay: false, shown: 0, used: 0 })).toBe('');
  });

  it('rulesFrom uses the saved settings (the apps\' defaults when the doc has none)', () => {
    const r = rulesFrom(parseSettings({ restore: { enabled: true, maxmisseddays: 3, permonth: 4 }, restoreanydayusers: ['a'] }).form);
    expect(r.restoreEnabled).toBeTrue();
    expect(r.maxMissedDays).toBe(3);
    expect(r.restoresPerMonth).toBe(4);
    expect([...r.anyDay]).toEqual(['a']);
    expect(rulesFrom(parseSettings(null).form)).toEqual(jasmine.objectContaining({ restoreEnabled: false, maxMissedDays: 2, restoresPerMonth: 5 }));
  });
});

describe('Daily question streaks — New (the shared new-user rule) and names', () => {
  it('New = a new_user_data doc whose movedtoexist is not true', () => {
    expect(isStillNewUser({ name: 'A' })).toBeTrue();
    expect(isStillNewUser({ movedtoexist: false })).toBeTrue();
    expect(isStillNewUser({ movedtoexist: 'true' })).toBeTrue();
    expect(isStillNewUser({ movedtoexist: true })).toBeFalse();
    expect(isStillNewUser(undefined)).toBeFalse();
  });

  it('name and email: profile_data, then participant metadata, then new_user_data; New from new_user_data alone', () => {
    expect(combinePerson({ name: 'Profile', email: 'p@x.com' }, { name: 'PM' }, { name: 'NU' }))
      .toEqual({ name: 'Profile', email: 'p@x.com', isNew: true });
    expect(combinePerson(undefined, { name: 'PM', email: 'pm@x.com' }, { name: 'NU', movedtoexist: true }))
      .toEqual({ name: 'PM', email: 'pm@x.com', isNew: false });
    expect(combinePerson(undefined, undefined, { email: 'nu@x.com' })).toEqual({ name: '', email: 'nu@x.com', isNew: true });
    expect(combinePerson({ phone: '1' }, undefined, undefined)).toEqual({ name: '', email: '', isNew: false });
  });
});

describe('Daily question streaks — the list', () => {
  const people = new Map<string, PersonInfo>([
    ['a', { name: 'Arjun', email: 'arjun@x.com', isNew: false }],
    ['k', { name: 'Kavya', email: 'kavya@x.com', isNew: true }],
    ['s', { name: '', email: 'S.Krishnan@x.com', isNew: true }],
  ]);
  const streaks = [
    rec('lost1', { lastAnsweredDate: '2026-12-01', longestStreak: 4 }),
    rec('a', { currentStreak: 12 }),
    rec('done1', { lastAnsweredDate: TODAY, currentStreak: 23 }),
    rec('k', { currentStreak: 2, firstStreakDate: '2026-12-08' }),
    rec('r', { lastAnsweredDate: '2026-12-08', currentStreak: 7 }),
    rec('lost2', { lastAnsweredDate: '2026-11-29', longestStreak: 11 }),
    rec('s', { lastAnsweredDate: TODAY, currentStreak: 5 }),
  ];
  const views = buildStreakViews(streaks, people, rules(), TODAY, sq(EVERY_DAY));

  it('order: not answered yet, can restore, answered today, lost; then the shown streak, then the best', () => {
    expect(views.map(v => v.profileId)).toEqual(['a', 'k', 'r', 'done1', 's', 'lost2', 'lost1']);
  });

  it('rows carry the name (or email, or the id), New, the labels and the numbers', () => {
    const k = views.find(v => v.profileId === 'k')!;
    expect(k).toEqual(jasmine.objectContaining({
      main: 'Kavya', sub: 'kavya@x.com', isId: false, isNew: true, statusLabel: 'Not answered yet', missedText: '',
      shown: 2, best: 8, last: '9 Dec', answers: 12, first: '8 Dec', restores: '0/5', full: false,
    }));
    expect(views.find(v => v.profileId === 's')).toEqual(jasmine.objectContaining({ main: 'S.Krishnan@x.com', sub: '', isNew: true }));
    expect(views.find(v => v.profileId === 'lost1')).toEqual(jasmine.objectContaining({ main: 'lost1', isId: true, isNew: false, shown: 0 }));
    expect(views.find(v => v.profileId === 'r')!.missedText).toBe('Missed 1 day');
  });

  it('Restores shows used/per month and turns red when all are used', () => {
    const s = rec('x', { firstStreakDate: '2026-11-20', restores: [{ on: '2026-12-01', days: [] }, { on: '2026-12-02', days: [] }] });
    const v = streakView(s, streakState(s, rules({ restoresPerMonth: 2 }), TODAY, sq(EVERY_DAY)), undefined, rules({ restoresPerMonth: 2 }), TODAY);
    expect(v.restores).toBe('2/2');
    expect(v.full).toBeTrue();
  });

  it('cards count every status and New', () => {
    expect(streakCounts(views)).toEqual({ all: 7, todo: 2, restore: 1, done: 2, lost: 2, new: 2 });
  });

  it('a card filters; the search covers name, email and profile id', () => {
    expect(filterStreakViews(views, 'new', '').map(v => v.profileId)).toEqual(['k', 's']);
    expect(filterStreakViews(views, 'lost', '').map(v => v.profileId)).toEqual(['lost2', 'lost1']);
    expect(filterStreakViews(views, 'all', 'krish').map(v => v.profileId)).toEqual(['s']);
    expect(filterStreakViews(views, 'all', 'LOST2').map(v => v.profileId)).toEqual(['lost2']);
    expect(filterStreakViews(views, 'done', 'arjun')).toEqual([]);
  });

  it('ties fall back to the name, then the id', () => {
    const a = streakView(rec('2'), streakState(rec('2'), rules(), TODAY, sq(EVERY_DAY)), { name: 'b', email: '', isNew: false }, rules(), TODAY);
    const b = streakView(rec('1'), streakState(rec('1'), rules(), TODAY, sq(EVERY_DAY)), { name: 'B', email: '', isNew: false }, rules(), TODAY);
    expect(compareStreakViews(a, b)).toBeGreaterThan(0);
  });

  it('day labels: "9 Dec", the year when it is not this year, junk as stored', () => {
    expect(dayLabel('2026-12-09', TODAY)).toBe('9 Dec');
    expect(dayLabel('2025-12-31', TODAY)).toBe('31 Dec 2025');
    expect(dayLabel('someday', TODAY)).toBe('someday');
  });

  describe('sorting the table', () => {
    const ids = (col: StreakCol, dir: 'asc' | 'desc', from: StreakView[] = views) => sortStreakViews(from, { col, dir }).map(v => v.profileId);

    it('the columns: Name / Status first-click A→Z, numbers and days largest / latest first', () => {
      expect(STREAK_COLUMNS.map(c => `${c.label}:${c.first}`)).toEqual([
        'Name:asc', 'Status:asc', 'Streak:desc', 'Best:desc', 'Last answered:desc', 'Answers:desc', 'First answer:desc', 'Restores:desc',
      ]);
    });

    it('opens as before: Status order, then compareStreakViews', () => {
      expect(STREAK_DEFAULT_SORT).toEqual({ col: 'status', dir: 'asc' });
      expect(ids('status', 'asc')).toEqual(views.map(v => v.profileId));
      expect(ids('status', 'desc')).withContext('lost first; inside a status the usual order')
        .toEqual(['lost2', 'lost1', 'done1', 's', 'r', 'a', 'k']);
    });

    it('Streak (the number the app shows): ties by the usual order', () => {
      expect(ids('streak', 'desc')).toEqual(['done1', 'a', 'r', 's', 'k', 'lost2', 'lost1']);
      expect(ids('streak', 'asc')).toEqual(['lost2', 'lost1', 'k', 's', 'r', 'a', 'done1']);
    });

    it('Name: names and email-only rows A→Z (case-insensitive), rows showing a profile id last', () => {
      expect(ids('name', 'asc')).toEqual(['a', 'k', 's', 'r', 'done1', 'lost2', 'lost1']);
      expect(ids('name', 'desc')).toEqual(['s', 'k', 'a', 'r', 'done1', 'lost2', 'lost1']);
    });

    it('Last answered by the stored day; a day that is not a real day is last either way', () => {
      expect(ids('last', 'desc')).toEqual(['done1', 's', 'a', 'k', 'r', 'lost1', 'lost2']);
      expect(ids('last', 'asc')).toEqual(['lost2', 'lost1', 'r', 'a', 'k', 'done1', 's']);
      const junk = streakView(rec('j', { lastAnsweredDate: 'junk', firstStreakDate: '' }), streakState(rec('j'), rules(), TODAY, sq(EVERY_DAY)), undefined, rules(), TODAY);
      expect(junk.lastDay).toBe('');
      expect(junk.firstDay).toBe('');
      expect(ids('last', 'asc', [junk, ...views])[7]).toBe('j');
      expect(ids('last', 'desc', [junk, ...views])[7]).toBe('j');
      expect(ids('first', 'desc', [junk, ...views])[7]).toBe('j');
    });

    it('rows carry the raw days and the restores used for sorting', () => {
      expect(views.find(v => v.profileId === 'k')).toEqual(jasmine.objectContaining({ lastDay: '2026-12-09', firstDay: '2026-12-08', used: 0 }));
      const x = rec('x', { firstStreakDate: '2026-11-20', restores: [{ on: '2026-12-01', days: [] }, { on: '2026-12-02', days: [] }] });
      const vx = streakView(x, streakState(x, rules(), TODAY, sq(EVERY_DAY)), undefined, rules(), TODAY);
      expect(vx.used).toBe(2);
      expect(ids('restores', 'desc', [...views, vx])[0]).toBe('x');
    });

    it('Best and Answers: by the number', () => {
      expect(ids('best', 'desc').slice(0, 1)).toEqual(['lost2']);
      expect(ids('best', 'asc').slice(0, 1)).toEqual(['lost1']);
      const more = streakView(rec('m', { totalAnswered: 40 }), streakState(rec('m'), rules(), TODAY, sq(EVERY_DAY)), undefined, rules(), TODAY);
      expect(ids('answers', 'desc', [...views, more])[0]).toBe('m');
    });
  });

  it('the question read starts at the earliest real last answer', () => {
    expect(earliestLastAnswered([rec('a', { lastAnsweredDate: '2026-12-09' }), rec('b', { lastAnsweredDate: '2026-11-29' }), rec('c', { lastAnsweredDate: 'junk' })]))
      .toBe('2026-11-29');
    expect(earliestLastAnswered([])).toBe('');
  });
});
