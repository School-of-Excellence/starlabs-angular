import {
  LoginRow, SignupRow, WatchRow, avgWatchKpi, completionKpi, firstVideoKpi, formatMinutes, formatPct, istMidnight,
  parsePlayhead, periodRange, phoneByProfile, phoneOs, readWindow, retentionKpi, sessionBucket, signupSurface,
  signupsKpi, topVideos, watchKind,
} from './eiflix-kpi.engine';

const H = 3_600_000, D = 24 * H;
// 2026-12-07 10:00 IST = 04:30 UTC.
const NOW = new Date(Date.UTC(2026, 11, 7, 4, 30));
const ago = (ms: number) => new Date(NOW.getTime() - ms);

function watch(over: Partial<WatchRow>): WatchRow {
  return { profileid: 'p1', videoid: 'v1', videoname: 'Video One', seconds: 60, playhead: 0, runtime: 100, kind: 'web', at: ago(H), ...over };
}

describe('EiFlix KPI engine — periods and parsing', () => {
  it('periods are India calendar days ending now', () => {
    expect(istMidnight(NOW).toISOString()).toBe('2026-12-06T18:30:00.000Z');          // 7 Dec 00:00 IST
    expect(periodRange('today', NOW).start.toISOString()).toBe('2026-12-06T18:30:00.000Z');
    expect(periodRange('7d', NOW).start.toISOString()).toBe('2026-11-30T18:30:00.000Z');  // 1 Dec IST
    expect(periodRange('30d', NOW).start.toISOString()).toBe('2026-11-07T18:30:00.000Z'); // 8 Nov IST
    expect(periodRange('today', NOW).end).toBe(NOW);
    const w = readWindow(NOW);
    expect(w.signupFrom.getTime()).toBe(w.watchFrom.getTime() - 7 * D);
  });

  it('maps where a sign-up and a watch happened; other apps are not EiFlix', () => {
    expect(signupSurface('eiflixweb')).toBe('web');
    expect(signupSurface('EiflixAndroid')).toBe('android');
    expect(signupSurface('eiflixios')).toBe('ios');
    expect(signupSurface('')).toBeNull();
    expect(signupSurface('breakthroughs')).toBeNull();
    expect(watchKind('Eiflixweb')).toBe('web');
    expect(watchKind('eiflixapp')).toBe('app');
    expect(watchKind('Android TV')).toBe('tv');
    expect(watchKind('Breakthroughs')).toBeNull();
    expect(watchKind(undefined)).toBeNull();
    expect(phoneOs('Android 13')).toBe('android');
    expect(phoneOs('iOS 17.2')).toBe('ios');
    expect(phoneOs('iPadOS')).toBe('ios');
    expect(phoneOs('web')).toBeNull();
  });

  it('parses the Dart Duration playhead', () => {
    expect(parsePlayhead('0:01:30.500000')).toBe(90.5);
    expect(parsePlayhead('1:00:00.000000')).toBe(3600);
    expect(parsePlayhead(42)).toBe(42);
    expect(parsePlayhead('nonsense')).toBe(0);
    expect(parsePlayhead(null)).toBe(0);
  });

  it("the phone of an app watcher is their latest app login's; no login → unknown", () => {
    const logins: LoginRow[] = [
      { profileid: 'a', at: ago(5 * D), os: 'ios' },
      { profileid: 'a', at: ago(1 * D), os: 'android' },   // latest wins
      { profileid: 'b', at: ago(1 * D), os: null },        // no OS: ignored
    ];
    const phones = phoneByProfile(logins);
    expect(phones.get('a')).toBe('android');
    expect(phones.has('b')).toBeFalse();
    expect(sessionBucket(watch({ profileid: 'a', kind: 'app' }), phones)).toBe('android');
    expect(sessionBucket(watch({ profileid: 'b', kind: 'app' }), phones)).toBe('unknown');
    expect(sessionBucket(watch({ profileid: 'b', kind: 'web' }), phones)).toBe('web');
    expect(sessionBucket(watch({ profileid: 'b', kind: 'tv' }), phones)).toBe('tv');
  });
});

describe('EiFlix KPI engine — the KPIs', () => {
  const today = periodRange('today', NOW);
  const signups: SignupRow[] = [
    { id: 's1', created: ago(2 * H), surface: 'web' },
    { id: 's2', created: ago(3 * H), surface: 'android' },
    { id: 's3', created: ago(4 * H), surface: null },
    { id: 'old', created: ago(3 * D), surface: 'web' },     // outside Today
  ];

  it('sign-ups count the period only, split by where the account was made', () => {
    const k = signupsKpi(signups, today);
    expect(k.total).toBe(3);
    expect(k.by.web).toBe(1);
    expect(k.by.android).toBe(1);
    expect(k.by.unknown).toBe(1);
    expect(signupsKpi(signups, periodRange('7d', NOW)).total).toBe(4);
  });

  it('first video within 24 h: a play after signing up, not one later than a day, not one with no time played', () => {
    const watches: WatchRow[] = [
      watch({ profileid: 's1', at: ago(1 * H) }),                 // within a day → yes
      watch({ profileid: 's2', at: ago(1 * H), seconds: 0 }),     // nothing played → no
      watch({ profileid: 'old', at: ago(1 * H) }),                // signed up 3 days ago → over 24 h
    ];
    const k = firstVideoKpi(signups, watches, today);
    expect(k.den).toBe(3);
    expect(k.num).toBe(1);
    expect(k.by.web).toEqual({ num: 1, den: 1, pct: 100 });
    expect(k.by.android).toEqual({ num: 0, den: 1, pct: 0 });
    // 'old' is in the 7-day period: their play 3 days later is past 24 h.
    const week = firstVideoKpi(signups, watches, periodRange('7d', NOW));
    expect(week.den).toBe(4);
    expect(week.num).toBe(1);
  });

  it('avg watch time divides time played by the people who watched, per surface', () => {
    const phones = new Map<string, 'android' | 'ios'>([['p2', 'ios']]);
    const watches: WatchRow[] = [
      watch({ profileid: 'p1', seconds: 600, kind: 'web' }),
      watch({ profileid: 'p1', seconds: 600, kind: 'web' }),
      watch({ profileid: 'p2', seconds: 300, kind: 'app' }),
      watch({ profileid: 'p3', seconds: 300, kind: 'app' }),      // no app login → unknown
      watch({ profileid: '', seconds: 999 }),                     // no person → left out
      watch({ profileid: 'p4', seconds: 999, at: ago(3 * D) }),   // outside Today
    ];
    const k = avgWatchKpi(watches, phones, today);
    expect(k.users).toBe(3);
    expect(k.seconds).toBe(1800);
    expect(k.avgSeconds).toBe(600);
    expect(k.by.web).toEqual({ users: 1, seconds: 1200, avgSeconds: 1200 });
    expect(k.by.ios).toEqual({ users: 1, seconds: 300, avgSeconds: 300 });
    expect(k.by.unknown.users).toBe(1);
    expect(k.by.android.avgSeconds).toBeNull();
  });

  it('completion: a play that reached 90% is finished; plays with no length or no time are not counted', () => {
    const watches: WatchRow[] = [
      watch({ playhead: 95, runtime: 100 }),
      watch({ playhead: 90, runtime: 100 }),
      watch({ playhead: 50, runtime: 100 }),
      watch({ playhead: 10, runtime: 100, kind: 'tv' }),
      watch({ playhead: 99, runtime: 0 }),        // length unknown
      watch({ playhead: 99, seconds: 0 }),        // nothing played
    ];
    const k = completionKpi(watches, new Map(), today);
    expect(k.den).toBe(4);
    expect(k.num).toBe(2);
    expect(k.pct).toBe(50);
    expect(k.median).toBeCloseTo(70, 6);
    expect(k.by.tv).toEqual({ num: 0, den: 1, pct: 0 });
  });

  it('top videos: by watch time; by completion only with enough plays', () => {
    const many = Array.from({ length: 5 }, () => watch({ videoid: 'v2', videoname: 'Two', seconds: 10, playhead: 100, runtime: 100 }));
    const watches: WatchRow[] = [
      watch({ videoid: 'v1', videoname: 'One', seconds: 5000, playhead: 10 }),
      ...many,
      watch({ videoid: 'v3', videoname: 'Three', seconds: 20, playhead: 100 }),   // 1 play at 100%
    ];
    const byWatch = topVideos(watches, new Map(), today, 'watch');
    expect(byWatch.map(v => v.videoid)).toEqual(['v1', 'v2', 'v3']);
    expect(byWatch[1]).toEqual(jasmine.objectContaining({ name: 'Two', plays: 5, viewers: 1, completion: 100 }));
    const byDone = topVideos(watches, new Map(), today, 'completion');
    expect(byDone.map(v => v.videoid)).toEqual(['v2']);   // v3 has 1 play, v1 0% — both below the bar or last
  });

  it('day-7 retention: the cohort is a week before the period; back = watched on days 7–13', () => {
    const r = periodRange('7d', NOW);
    const cohortSignups: SignupRow[] = [
      { id: 'c1', created: ago(10 * D), surface: 'web' },   // in the cohort, watched on day 8 → back
      { id: 'c2', created: ago(12 * D), surface: 'ios' },   // in the cohort, watched on day 2 only → not back
      { id: 'c3', created: ago(2 * D), surface: 'web' },    // signed up inside the period → not in the cohort
    ];
    const watches: WatchRow[] = [
      watch({ profileid: 'c1', at: ago(2 * D) }),
      watch({ profileid: 'c2', at: ago(10 * D) }),
      watch({ profileid: 'c3', at: ago(1 * D) }),
    ];
    const k = retentionKpi(cohortSignups, watches, r);
    expect(k.den).toBe(2);
    expect(k.num).toBe(1);
    expect(k.by.web).toEqual({ num: 1, den: 1, pct: 100 });
    expect(k.by.ios).toEqual({ num: 0, den: 1, pct: 0 });
  });

  it('formats', () => {
    expect(formatPct(10.4)).toBe('10.4%');
    expect(formatPct(37)).toBe('37%');
    expect(formatPct(null)).toBe('—');
    expect(formatMinutes(3720)).toBe('62 min');
    expect(formatMinutes(1800)).toBe('30 min');
    expect(formatMinutes(600 * 60)).toBe('10 h');
    expect(formatMinutes(630 * 60)).toBe('10 h 30 min');
    expect(formatMinutes(null)).toBe('—');
  });
});

// ─────────────────────────── KPI 1: installs (2026-12-08) ───────────────────────────
import { InstallDay, formatDayRange, installsKpi, istDay } from './eiflix-kpi.engine';

describe('EiFlix KPI engine — installs (store reports)', () => {
  // NOW = 7 Dec 2026, 10:00 IST. Both stores reported up to 3 Dec; Apple alone 4–6 Dec (Play is ~4 days late).
  const day = (date: string, android: number | null, ios: number | null, tv: number | null = 0): InstallDay => ({ date, android, ios, tv });
  const DAYS: InstallDay[] = [
    day('2026-11-03', 100, 100, 100),                       // 34 days back: outside even Last 30 days
    day('2026-11-04', 1, 2, 0),                             // the first day of Last 30 days (4 Nov – 3 Dec)
    day('2026-11-27', 8, 7), day('2026-11-28', 5, 6, 1), day('2026-11-29', 9, 8), day('2026-11-30', 9, 8),
    day('2026-12-01', 4, 4, 2), day('2026-12-02', 6, 4), day('2026-12-03', 9, 2),
    day('2026-12-04', null, 2, null), day('2026-12-05', null, 2, null), day('2026-12-06', null, 4, null),
    day('2026-12-07', 50, 50, 50),                          // "today": never counted, even if a doc exists
  ];

  it('istDay is the India calendar date', () => {
    expect(istDay(NOW)).toBe('2026-12-07');
    expect(istDay(NOW, 40)).toBe('2026-10-28');
    expect(istDay(new Date(Date.UTC(2026, 11, 7, 19, 0)))).toBe('2026-12-08');   // 00:30 IST next day
  });

  it('a period ends on the latest day BOTH stores reported; Android + iPhone, TV apart', () => {
    const w = installsKpi(DAYS, '7d', NOW)!;
    expect([w.from, w.through]).toEqual(['2026-11-27', '2026-12-03']);
    expect(w).toEqual({ from: '2026-11-27', through: '2026-12-03', android: 50, ios: 39, total: 89, tv: 3 });
    const t = installsKpi(DAYS, 'today', NOW)!;
    expect(t).toEqual({ from: '2026-12-03', through: '2026-12-03', android: 9, ios: 2, total: 11, tv: 0 });
    const m = installsKpi(DAYS, '30d', NOW)!;
    expect([m.from, m.through]).toEqual(['2026-11-04', '2026-12-03']);
    expect(m.total).toBe(3 + 89);                           // 3 Nov's 200 is outside; Apple-only 4–6 Dec never added
  });

  it('nothing reported by both stores yet → null; a zero day is a real 0', () => {
    expect(installsKpi([], '7d', NOW)).toBeNull();
    expect(installsKpi([day('2026-12-06', null, 4)], '7d', NOW)).toBeNull();
    expect(installsKpi([day('2026-12-07', 1, 1)], '7d', NOW)).toBeNull();   // today only
    expect(installsKpi([day('2026-12-05', 0, 0, 0)], 'today', NOW)).toEqual({ from: '2026-12-05', through: '2026-12-05', android: 0, ios: 0, total: 0, tv: 0 });
  });

  it('formats the covered days', () => {
    expect(formatDayRange('2026-12-03', '2026-12-03')).toBe('3 Dec');
    expect(formatDayRange('2026-11-27', '2026-12-03')).toBe('27 Nov – 3 Dec');
    expect(formatDayRange('2026-12-29', '2027-01-04')).toBe('29 Dec 2026 – 4 Jan 2027');
  });
});

// ─────────────────────────── custom range (2026-12-09, Round 8) ───────────────────────────
import {
  addDays, daysBetween, formatDayLong, formatRangeTitle, installsDaily, installsWindow, istDayStart, periodDays, readNeeds,
  readSpans,
} from './eiflix-kpi.engine';

describe('EiFlix KPI engine — custom ranges', () => {
  // 9 Dec 2026, 10:00 IST = 04:30 UTC.
  const N = new Date(Date.UTC(2026, 11, 9, 4, 30));
  const istAt = (m: number, d: number, hh: number, mm = 0, ss = 0, ms = 0) => new Date(Date.UTC(2026, m - 1, d, hh, mm, ss, ms) - 330 * 60_000);
  const NOV = { from: '2026-11-01', to: '2026-11-30' };

  it('a past range covers its India days exactly; one ending today runs to the read moment', () => {
    const r = periodRange(NOV, N);
    expect(r.start.toISOString()).toBe('2026-10-31T18:30:00.000Z');   // 1 Nov 00:00 IST
    expect(r.end.toISOString()).toBe('2026-11-30T18:29:59.999Z');     // 30 Nov 23:59:59.999 IST
    expect(periodRange({ from: '2026-11-26', to: '2026-12-09' }, N).end).toBe(N);
    expect(istDayStart('2026-12-09').toISOString()).toBe('2026-12-08T18:30:00.000Z');
    expect(periodDays('7d', N)).toEqual({ from: '2026-12-03', to: '2026-12-09' });
    expect(periodDays('today', N)).toEqual({ from: '2026-12-09', to: '2026-12-09' });
    expect(periodDays(NOV, N)).toEqual(NOV);
    expect(daysBetween('2026-11-01', '2026-11-30')).toBe(29);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('India day boundaries decide what is in the range', () => {
    const rows: SignupRow[] = [
      { id: 'a', created: istAt(11, 1, 0, 0), surface: 'web' },               // first instant: in
      { id: 'b', created: istAt(10, 31, 23, 59, 59, 999), surface: 'web' },   // the instant before: out
      { id: 'c', created: istAt(11, 30, 23, 59, 59, 999), surface: 'ios' },   // last instant: in
      { id: 'd', created: istAt(12, 1, 0, 0), surface: 'ios' },               // next day: out
    ];
    const k = signupsKpi(rows, periodRange(NOV, N));
    expect(k.total).toBe(2);
    expect(k.by.web).toBe(1);
    expect(k.by.ios).toBe(1);
  });

  it('a custom range equal to a preset gives the same numbers (presets are unchanged)', () => {
    const custom = { from: '2026-12-03', to: '2026-12-09' };
    expect(periodRange(custom, N)).toEqual(periodRange('7d', N));
    expect(periodRange({ from: '2026-12-09', to: '2026-12-09' }, N)).toEqual(periodRange('today', N));
    expect(periodRange({ from: '2026-11-10', to: '2026-12-09' }, N)).toEqual(periodRange('30d', N));
  });

  it('reads: the presets need only the open-time window; an older range needs its first day (sign-ups 7 days more)', () => {
    const base = readWindow(N);
    for (const p of ['today', '7d', '30d'] as const) {
      expect(readNeeds(p, N)).withContext(p).toEqual({ signups: base.signupFrom, watches: base.watchFrom, logins: base.watchFrom });
    }
    expect(readNeeds({ from: '2026-11-26', to: '2026-12-09' }, N).watches).toEqual(base.watchFrom);   // inside 30 days
    const old = readNeeds({ from: '2026-09-09', to: '2026-10-15' }, N);
    expect(old.watches.toISOString()).toBe('2026-09-08T18:30:00.000Z');
    expect(old.logins).toEqual(old.watches);
    expect(old.signups.toISOString()).toBe('2026-09-01T18:30:00.000Z');   // the retention cohort: 7 days before
  });

  it('reads: an old range needs only its own span (review fix): sign-ups to its end, watches 7 days past it, logins to now', () => {
    const OPEN = new Date(8.64e15);
    const s = readSpans({ from: '2026-09-09', to: '2026-09-15' }, N, OPEN);
    expect(s.signups.from.toISOString()).toBe('2026-09-01T18:30:00.000Z');   // 2 Sep: the cohort's first day
    expect(s.signups.to.toISOString()).toBe('2026-09-15T18:30:00.000Z');     // up to the end of 15 Sep
    expect(s.watches.from.toISOString()).toBe('2026-09-08T18:30:00.000Z');   // 9 Sep
    expect(s.watches.to.toISOString()).toBe('2026-09-22T18:30:00.000Z');     // + 7 days: the cohort's last comeback day
    expect(s.logins).toEqual({ from: s.watches.from, to: OPEN });
    // a range ending today reaches up to the read moment
    expect(readSpans('7d', N, OPEN).signups.to.getTime()).toBe(N.getTime() + 1);
  });

  it('Day-7 retention for a custom range: the cohort is the range shifted back a week', () => {
    const signups: SignupRow[] = [
      { id: 'out-early', created: istAt(10, 24, 23), surface: 'web' },   // 24 Oct: before the cohort
      { id: 'first', created: istAt(10, 25, 0, 30), surface: 'web' },    // 25 Oct: first cohort day; back on day 9
      { id: 'last', created: istAt(11, 23, 22), surface: 'android' },    // 23 Nov: last cohort day; watched on day 2 only
      { id: 'out-late', created: istAt(11, 24, 1), surface: 'web' },     // 24 Nov: after the cohort
    ];
    const watches: WatchRow[] = [
      watch({ profileid: 'first', at: istAt(11, 3, 12) }),
      watch({ profileid: 'last', at: istAt(11, 25, 12) }),
      watch({ profileid: 'out-late', at: istAt(12, 2, 12) }),
    ];
    const k = retentionKpi(signups, watches, periodRange(NOV, N));
    expect(istDay(k.cohort.start)).toBe('2026-10-25');
    expect(istDay(k.cohort.end)).toBe('2026-11-23');
    expect(k.den).toBe(2);
    expect(k.num).toBe(1);
    expect(k.by.web).toEqual({ num: 1, den: 1, pct: 100 });
    expect(k.by.android).toEqual({ num: 0, den: 1, pct: 0 });
  });

  it('formats the header line and the earliest day', () => {
    expect(formatRangeTitle('2026-12-03', '2026-12-09')).toBe('3 Dec – 9 Dec 2026');
    expect(formatRangeTitle('2026-12-09', '2026-12-09')).toBe('9 Dec 2026');
    expect(formatRangeTitle('2026-12-29', '2027-01-04')).toBe('29 Dec 2026 – 4 Jan 2027');
    expect(formatDayLong('2026-09-09')).toBe('9 Sep 2026');
  });
});

describe('EiFlix KPI engine — installs for a custom range', () => {
  // NOW = 7 Dec 2026 10:00 IST; both stores reported up to 3 Dec (the DAYS of the installs block above).
  const day = (date: string, android: number | null, ios: number | null, tv: number | null = 0): InstallDay => ({ date, android, ios, tv });
  const DAYS: InstallDay[] = [
    day('2026-11-27', 8, 7), day('2026-11-28', 5, 6, 1), day('2026-11-29', 9, 8), day('2026-11-30', 9, 8),
    day('2026-12-01', 4, 4, 2), day('2026-12-02', 6, 4), day('2026-12-03', 9, 2),
    day('2026-12-04', null, 2, null), day('2026-12-05', null, 2, null), day('2026-12-06', null, 4, null),
  ];

  it('a fully reported past range uses exactly its days', () => {
    const p = { from: '2026-11-28', to: '2026-12-01' };
    expect(installsWindow(DAYS, p, NOW)).toEqual({ from: '2026-11-28', through: '2026-12-01' });
    expect(installsKpi(DAYS, p, NOW)).toEqual({ from: '2026-11-28', through: '2026-12-01', android: 27, ios: 26, total: 53, tv: 3 });
    expect(installsWindow(DAYS, { from: '2026-12-03', to: '2026-12-03' }, NOW)).toEqual({ from: '2026-12-03', through: '2026-12-03' });
  });

  it('a range ending after the latest reported day keeps its start and stops on that day (operator 2026-12-09)', () => {
    expect(installsWindow(DAYS, { from: '2026-11-28', to: '2026-12-07' }, NOW)).toEqual({ from: '2026-11-28', through: '2026-12-03' });
    expect(installsWindow(DAYS, { from: '2026-12-01', to: '2026-12-05' }, NOW)).toEqual({ from: '2026-12-01', through: '2026-12-03' });
    expect(installsKpi(DAYS, { from: '2026-11-28', to: '2026-12-07' }, NOW)).toEqual({ from: '2026-11-28', through: '2026-12-03', android: 50 - 8, ios: 39 - 7, total: 89 - 15, tv: 3 });
    // wholly after the latest reported day: nothing to show yet (the card says "No store numbers yet.")
    expect(installsWindow(DAYS, { from: '2026-12-04', to: '2026-12-07' }, NOW)).toBeNull();
    expect(installsKpi(DAYS, { from: '2026-12-07', to: '2026-12-07' }, NOW)).toBeNull();
    // the presets are unchanged
    expect(installsWindow(DAYS, '7d', NOW)).toEqual({ from: '2026-11-27', through: '2026-12-03' });
    expect(installsWindow(DAYS, 'today', NOW)).toEqual({ from: '2026-12-03', through: '2026-12-03' });
  });

  it('one bar per day of the window; the bars add up to the card', () => {
    const w = installsWindow(DAYS, '7d', NOW)!;
    const daily = installsDaily(DAYS, w);
    expect(daily.length).toBe(7);
    expect(daily[0]).toEqual({ date: '2026-11-27', android: 8, ios: 7 });
    const k = installsKpi(DAYS, '7d', NOW)!;
    expect(daily.reduce((a, d) => a + d.android + d.ios, 0)).toBe(k.total);
    expect(installsDaily(DAYS, { from: '2026-11-25', through: '2026-11-27' }).map(d => d.android)).toEqual([0, 0, 8]);   // a missing day is 0
  });
});

// ─────────────────────────── the five additions from marketing's page (2026-12-16) ───────────────────────────
import { formatChange, formatLength, installsChange, installsPrevious, installsSignupRate, isTodayOnly } from './eiflix-kpi.engine';

describe('EiFlix KPI engine — installs change and sign-up rate', () => {
  const day = (date: string, android: number | null, ios: number | null, tv: number | null = 0): InstallDay => ({ date, android, ios, tv });
  // Fourteen whole days: 20–26 Nov (10 a day) and 27 Nov – 3 Dec (12 a day); 4 Dec has the App Store only.
  const DAYS: InstallDay[] = [
    ...Array.from({ length: 7 }, (_, i) => day(addDays('2026-11-20', i), 6, 4, 50)),
    ...Array.from({ length: 7 }, (_, i) => day(addDays('2026-11-27', i), 7, 5, 99)),
    day('2026-12-04', null, 500, null),
  ];
  const WEEK = { from: '2026-11-27', through: '2026-12-03' };

  it('the earlier days are the same number, right before the window', () => {
    expect(installsPrevious(WEEK)).toEqual({ from: '2026-11-20', through: '2026-11-26', days: 7 });
    expect(installsPrevious({ from: '2026-12-03', through: '2026-12-03' })).toEqual({ from: '2026-12-02', through: '2026-12-02', days: 1 });
    expect(installsPrevious({ from: '2026-03-01', through: '2026-03-31' })).toEqual({ from: '2026-01-29', through: '2026-02-28', days: 31 });
  });

  it('the change is Android + iPhone against those days; TV is not in it', () => {
    const c = installsChange(DAYS, WEEK)!;
    expect(c.days).toBe(7);
    expect(c.pct).toBeCloseTo(20, 9);   // 84 against 70
    expect(installsChange(DAYS, { from: '2026-11-27', through: '2026-11-27' })).toEqual({ pct: 20, days: 1 });
    expect(installsChange(DAYS.map(d => ({ ...d, android: d.date < '2026-11-27' ? 14 : d.android })), WEEK)!.pct).toBeCloseTo(-33.333, 2);
  });

  it('no change is shown when a store misses a day on either side, or the earlier days had no installs', () => {
    expect(installsChange(DAYS.filter(d => d.date !== '2026-11-22'), WEEK)).withContext('an earlier day has no doc').toBeNull();
    expect(installsChange(DAYS.map(d => (d.date === '2026-11-22' ? { ...d, ios: null } : d)), WEEK)).withContext('an earlier day lacks a store').toBeNull();
    expect(installsChange(DAYS.map(d => (d.date === '2026-11-30' ? { ...d, android: null } : d)), WEEK)).withContext('a day of the window lacks a store').toBeNull();
    expect(installsChange(DAYS.map(d => (d.date < '2026-11-27' ? { ...d, android: 0, ios: 0 } : d)), WEEK)).withContext('nothing to compare with').toBeNull();
    expect(installsChange(DAYS, { from: '2026-11-20', through: '2026-11-26' })).withContext('before the history').toBeNull();
    // a real fall to zero is a change
    expect(installsChange(DAYS.map(d => (d.date >= '2026-11-27' ? { ...d, android: 0, ios: 0 } : d)), WEEK)).toEqual({ pct: -100, days: 7 });
  });

  it('the sign-up rate counts app accounts made on the window\'s India days only', () => {
    const at = (iso: string) => new Date(iso);
    const signups: SignupRow[] = [
      { id: 'first', created: at('2026-11-26T18:30:00.000Z'), surface: 'android' },   // 27 Nov 00:00 IST: in
      { id: 'last', created: at('2026-12-03T18:29:59.999Z'), surface: 'ios' },        // 3 Dec 23:59:59.999 IST: in
      { id: 'early', created: at('2026-11-26T18:29:59.999Z'), surface: 'android' },   // 26 Nov: out
      { id: 'late', created: at('2026-12-03T18:30:00.000Z'), surface: 'ios' },        // 4 Dec: out
      { id: 'web', created: at('2026-11-30T06:00:00.000Z'), surface: 'web' },         // no install
      { id: 'tv', created: at('2026-11-30T06:00:00.000Z'), surface: 'tv' },           // TV is not in the total
      { id: 'none', created: at('2026-11-30T06:00:00.000Z'), surface: null },         // not known to be the app
    ];
    expect(installsSignupRate(signups, { ...WEEK, total: 84 })).toEqual({ signups: 2, pct: (2 / 84) * 100 });
    expect(installsSignupRate([], { ...WEEK, total: 84 })).toEqual({ signups: 0, pct: 0 });
    expect(installsSignupRate(signups, { ...WEEK, total: 0 })).toBeNull();
  });
});

describe('EiFlix KPI engine — average watched, video length, retention for Today', () => {
  const today = periodRange('today', NOW);

  it('the average is over every counted play, each capped at 100%', () => {
    const watches: WatchRow[] = [
      watch({ playhead: 100, runtime: 100 }), watch({ playhead: 20, runtime: 100 }), watch({ playhead: 0, runtime: 100 }),
      watch({ playhead: 400, runtime: 100 }),     // past the end: 100%, not 400%
      watch({ playhead: 99, runtime: 0 }),        // length unknown: not counted
      watch({ playhead: 99, seconds: 0 }),        // nothing played: not counted
    ];
    const k = completionKpi(watches, new Map(), today);
    expect(k.average).toBeCloseTo(55, 9);         // (100 + 20 + 0 + 100) / 4
    expect(k.median).toBeCloseTo(60, 9);
    expect(completionKpi([], new Map(), today).average).toBeNull();
  });

  it("a video's length is its plays' median, so one odd play can't change it; unknown stays unknown", () => {
    const rows = topVideos([
      watch({ videoid: 'a', runtime: 720 }), watch({ videoid: 'a', runtime: 721 }), watch({ videoid: 'a', runtime: 12 }),
      watch({ videoid: 'a', runtime: 0 }),        // not recorded: ignored
      watch({ videoid: 'b', runtime: 0, seconds: 5 }),
    ], new Map(), today, 'watch');
    expect(rows.map(v => [v.videoid, v.length])).toEqual([['a', 720], ['b', null]]);
    expect(rows[0].plays).toBe(4);
  });

  it('Day-7 retention is n/a for today alone, however it was chosen', () => {
    expect(isTodayOnly('today', NOW)).toBeTrue();
    expect(isTodayOnly({ from: '2026-12-07', to: '2026-12-07' }, NOW)).toBeTrue();
    expect(isTodayOnly('7d', NOW)).toBeFalse();
    expect(isTodayOnly('30d', NOW)).toBeFalse();
    expect(isTodayOnly({ from: '2026-12-06', to: '2026-12-07' }, NOW)).toBeFalse();
    expect(isTodayOnly({ from: '2026-11-20', to: '2026-11-20' }, NOW)).toBeFalse();   // one past day: its people had their week
  });

  it('formats a length and a change', () => {
    expect(formatLength(45)).toBe('45 sec');
    expect(formatLength(59.6)).toBe('1 min');
    expect(formatLength(720)).toBe('12 min');
    expect(formatLength(3599)).toBe('1 h');
    expect(formatLength(3900)).toBe('1 h 5 min');
    expect(formatChange(12.06)).toEqual({ dir: 'up', text: '+12.1%' });
    expect(formatChange(-8)).toEqual({ dir: 'down', text: '−8%' });
    expect(formatChange(0.04)).toEqual({ dir: 'same', text: 'No change' });
    expect(formatChange(-0.04)).toEqual({ dir: 'same', text: 'No change' });
  });
});

import { PaidRow, PaymentRow, masterclassKpi, paidKpi } from './eiflix-kpi.engine';

describe('EiFlix KPI engine — Free → Paid conversion and Master Class purchases', () => {
  const week = periodRange({ from: '2026-11-27', to: '2026-12-03' }, NOW);
  const at = (iso: string) => new Date(iso);
  const signup = (id: string, iso: string): SignupRow => ({ id, created: at(iso), surface: 'web' });

  it('counts people on the India day they were moved, over the sign-ups of the same days', () => {
    const paid: PaidRow[] = [
      { at: at('2026-11-26T18:30:00.000Z'), surface: 'web' },       // 27 Nov 00:00 IST: in
      { at: at('2026-12-03T18:29:59.999Z'), surface: 'android' },   // 3 Dec 23:59:59.999 IST: in
      { at: at('2026-11-30T06:00:00.000Z'), surface: null },        // no platform: in, "unknown"
      { at: at('2026-11-26T18:29:59.999Z'), surface: 'ios' },       // 26 Nov: out
      { at: at('2026-12-03T18:30:00.000Z'), surface: 'ios' },       // 4 Dec: out
    ];
    const signups = [...Array(8)].map((_, i) => signup('s' + i, '2026-12-01T06:00:00.000Z')).concat(signup('old', '2026-11-20T06:00:00.000Z'));
    const k = paidKpi(paid, signups, week);
    expect([k.paid, k.signups, k.pct]).toEqual([3, 8, 37.5]);
    expect(k.by).toEqual({ web: 1, android: 1, ios: 0, tv: 0, unknown: 1 });
  });

  it('has no % without sign-ups, 0% without moves, and can pass 100% (two counts, not the same people)', () => {
    const one: PaidRow = { at: at('2026-12-01T06:00:00.000Z'), surface: 'web' };
    expect(paidKpi([one], [], week).pct).toBeNull();
    expect(paidKpi([one], [], week).paid).toBe(1);
    expect(paidKpi([], [signup('a', '2026-12-01T06:00:00.000Z')], week).pct).toBe(0);
    expect(paidKpi([one, one], [signup('a', '2026-12-01T06:00:00.000Z')], week).pct).toBe(200);
  });

  it('adds up the payments of the period; a person who bought twice is one buyer', () => {
    const pay = (iso: string, rupees: number, profileid: string): PaymentRow => ({ at: at(iso), rupees, profileid });
    const rows = [
      pay('2026-11-26T18:30:00.000Z', 4999, 'a'), pay('2026-12-01T06:00:00.000Z', 999.5, 'a'), pay('2026-12-03T18:29:59.999Z', 1500, 'b'),
      pay('2026-12-02T06:00:00.000Z', 100, ''),       // a payment without a person: a purchase, but no buyer to name
      pay('2026-11-26T18:29:59.999Z', 70000, 'c'), pay('2026-12-03T18:30:00.000Z', 70000, 'd'),   // out
    ];
    expect(masterclassKpi(rows, week)).toEqual({ purchases: 4, rupees: 7598.5, buyers: 2 });
    expect(masterclassKpi([], week)).toEqual({ purchases: 0, rupees: 0, buyers: 0 });
  });

  it('an older range reads only its own days of both; the presets stay inside the open-time read', () => {
    const open = new Date(8.64e15);
    const s = readSpans({ from: '2026-09-09', to: '2026-09-15' }, NOW, open);
    const own = { from: new Date('2026-09-08T18:30:00.000Z'), to: new Date('2026-09-15T18:30:00.000Z') };
    expect(s.paid).toEqual(own);
    expect(s.payments).toEqual(own);
    expect(readSpans('30d', NOW, open).paid.from).toEqual(readWindow(NOW).watchFrom);
    expect(readSpans('7d', NOW, open).payments.from).toEqual(readWindow(NOW).watchFrom);
  });
});
