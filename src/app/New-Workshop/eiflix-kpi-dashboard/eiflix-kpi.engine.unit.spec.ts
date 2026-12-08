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
