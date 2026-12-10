import { SignupRow, periodRange, signupsKpi } from './eiflix-kpi.engine';
import { Series, areaBoxFor, areaGeometry, barBoxFor, barGeometry, niceMax, peakIndex, ringDash, signupSeries, tagWidth, tagsOverlap, thinLabels } from './eiflix-kpi.charts';

// 9 Dec 2026, 10:30 IST = 05:00 UTC.
const NOW = new Date(Date.UTC(2026, 11, 9, 5, 0));
const ist = (m: number, d: number, hh = 12, mm = 0) => new Date(Date.UTC(2026, m - 1, d, hh, mm) - 330 * 60_000);
const su = (id: string, created: Date): SignupRow => ({ id, created, surface: 'web' });
const finite = (s: string) => !/NaN|Infinity|undefined/.test(s);

describe('EiFlix KPI charts — sign-up series', () => {
  const rows: SignupRow[] = [
    su('a', ist(12, 3, 9)), su('b', ist(12, 7, 8)), su('c', ist(12, 7, 22)), su('d', ist(12, 9, 0, 0)),   // 00:00 IST 9 Dec
    su('e', ist(12, 9, 10, 15)), su('f', ist(12, 2, 23, 59)),                                             // 2 Dec: outside 7 days
    su('g', ist(11, 1, 0, 0)), su('h', ist(11, 30, 23, 59)), su('i', ist(10, 31, 23, 59)),                // custom-range edges
  ];

  it('Last 7 days: one point per India day; the points add up to the card total; the peak is marked', () => {
    const s = signupSeries(rows, '7d', NOW);
    expect(s.unit).toBe('day');
    expect(s.points.map(p => p.label)).toEqual(['Thu 3', 'Fri 4', 'Sat 5', 'Sun 6', 'Mon 7', 'Tue 8', 'Wed 9']);
    expect(s.points.map(p => p.value)).toEqual([1, 0, 0, 0, 2, 0, 2]);
    expect(s.total).toBe(signupsKpi(rows, periodRange('7d', NOW)).total);
    expect(s.points.reduce((a, p) => a + p.value, 0)).toBe(s.total);
    expect(s.peak).toBe(4);   // the first of the two highest days
  });

  it('Today: India hours from midnight up to now', () => {
    const s = signupSeries(rows, 'today', NOW);
    expect(s.unit).toBe('hour');
    expect(s.points.length).toBe(11);   // 00:00 … 10:00
    expect(s.points[0].label).toBe('00:00');
    expect(s.points[10].label).toBe('10:00');
    expect(s.points[0].value).toBe(1);
    expect(s.points[10].value).toBe(1);
    expect(s.total).toBe(signupsKpi(rows, periodRange('today', NOW)).total);
    expect(s.total).toBe(2);
  });

  it('a custom range: one point per day, its own edges in India time, long labels', () => {
    const s = signupSeries(rows, { from: '2026-11-01', to: '2026-11-30' }, NOW);
    expect(s.points.length).toBe(30);
    expect(s.points[0]).toEqual({ key: '2026-11-01', label: '1 Nov', value: 1 });
    expect(s.points[29].value).toBe(1);
    expect(s.total).toBe(2);   // 31 Oct 23:59 IST is outside
    expect(s.total).toBe(signupsKpi(rows, periodRange({ from: '2026-11-01', to: '2026-11-30' }, NOW)).total);
    const one = signupSeries(rows, { from: '2026-12-07', to: '2026-12-07' }, NOW);
    expect(one.points.map(p => p.value)).toEqual([2]);
    const long = signupSeries(rows, { from: '2026-09-09', to: '2026-12-09' }, NOW);
    expect(long.points.length).toBe(92);
    expect(long.total).toBe(signupsKpi(rows, periodRange({ from: '2026-09-09', to: '2026-12-09' }, NOW)).total);
  });

  it('peaks and axis labels', () => {
    expect(peakIndex([])).toBeNull();
    expect(peakIndex([0, 0])).toBeNull();
    expect(peakIndex([1, 3, 3])).toBe(1);
    expect(thinLabels(7).filter(Boolean).length).toBe(7);
    expect(thinLabels(92).filter(Boolean).length).toBeLessThanOrEqual(8);
    expect(thinLabels(30).filter(Boolean).length).toBeLessThanOrEqual(8);
    expect(thinLabels(0)).toEqual([]);
    expect(niceMax(15)).toBe(20);
    expect(niceMax(0)).toBe(2);
    expect(niceMax(84)).toBe(100);
    expect(niceMax(3)).toBe(4);
  });
});

describe('EiFlix KPI charts — SVG geometry never breaks', () => {
  const series = (values: number[]): Series => ({
    unit: 'day', total: values.reduce((a, b) => a + b, 0), peak: peakIndex(values),
    points: values.map((value, i) => ({ key: 'k' + i, label: 'L' + i, value })),
  });

  for (const [name, values] of [['0 points', []], ['1 point', [5]], ['all zeros', [0, 0, 0, 0]], ['92 points', Array.from({ length: 92 }, (_, i) => (i * 7) % 13)]] as const) {
    it(`area chart, ${name}: finite, non-empty paths`, () => {
      const g = areaGeometry(series([...values]));
      expect(g.line).toMatch(/^M/);
      expect(g.area).toMatch(/Z$/);
      expect(finite(g.line) && finite(g.area)).withContext(g.line).toBeTrue();
      expect(finite(JSON.stringify(g))).toBeTrue();
      expect(g.labels.length).toBeLessThanOrEqual(8);
      expect(g.ticks.length).toBe(3);
    });
  }

  it('area chart marks the peak with its value; no peak when all zeros', () => {
    expect(areaGeometry(series([1, 15, 4])).peak!.text).toBe('15');
    expect(areaGeometry(series([0, 0])).peak).toBeNull();
    expect(areaGeometry(series([])).peak).toBeNull();
  });

  it('hover (2026-12-09): one strip and one tag per point, strips side by side with no gap, tags inside the box', () => {
    for (const values of [[], [5], [0, 0, 0, 0], [1, 15, 4, 0, 2, 3, 7], Array.from({ length: 92 }, (_, i) => (i * 7) % 13)]) {
      const box = areaBoxFor(547);
      const g = areaGeometry(series(values), box);
      expect(g.hits.length).withContext(`${values.length} points`).toBe(values.length);
      expect(g.hovers.map(h => h.key)).toEqual(g.hits.map(t => t.key));
      expect(g.hovers.map(h => h.value)).toEqual(values.map(String));
      expect(finite(JSON.stringify(g))).toBeTrue();
      for (const t of g.hits) expect(+t.h).toBe(box.h);
      for (let i = 1; i < g.hits.length; i++) {
        expect(+g.hits[i].x).withContext(`strip ${i} starts where ${i - 1} ends`).toBeCloseTo(+g.hits[i - 1].x + +g.hits[i - 1].w, 0);
      }
      for (const h of g.hovers) {
        expect(+h.tagX - +h.tagW / 2).toBeGreaterThanOrEqual(0);
        expect(+h.tagX + +h.tagW / 2).toBeLessThanOrEqual(box.w);
        expect(+h.tagL).toBeCloseTo(-(+h.tagW) / 2, 1);
        expect(+h.tagY - 20).withContext('inside the 10px top padding').toBeGreaterThanOrEqual(-10);
        expect(+h.tagY + 2).withContext('the tag ends above the 5px hover dot').toBeLessThanOrEqual(+h.y - 7);
      }
      if (values.length) {
        expect(+g.hits[0].x).toBeLessThanOrEqual(box.left);
        const last = g.hits[g.hits.length - 1];
        expect(+last.x + +last.w).toBeGreaterThanOrEqual(box.right);
      }
    }
    const one = areaGeometry(series([1, 15, 4]));
    expect(one.hovers[1]).toEqual(jasmine.objectContaining({ label: 'L1', value: '15', x: one.peak!.x, y: one.peak!.y }));
    expect(tagsOverlap(one.hovers[1], one.peak!)).withContext('hovering the peak covers its tag').toBeTrue();
    const far = areaGeometry(series([0, 0, 0, 0, 0, 0, 9]), areaBoxFor(800));
    expect(tagsOverlap(far.hovers[0], far.peak!)).withContext('a far, low point leaves the peak tag alone').toBeFalse();
    expect(tagWidth('Sun 6 · 2')).toBe(83);
    expect(tagWidth('1')).toBe(44);
  });

  it('installs bars: one stacked bar per day, finite for 0, all zeros and 92 days', () => {
    expect(barGeometry([])).toEqual({ bars: [], labels: [] });
    const zeros = barGeometry([{ date: '2026-12-01', android: 0, ios: 0 }, { date: '2026-12-02', android: 0, ios: 0 }]);
    expect(zeros.bars.length).toBe(2);
    expect(zeros.bars.every(b => b.android === null && b.ios === null)).toBeTrue();
    const week = barGeometry([{ date: '2026-12-01', android: 10, ios: 2 }, { date: '2026-12-02', android: 0, ios: 4 }]);
    // the tallest day (12) fills the height (92) less the 2-unit gap: Android 75, iPhone 15, its top at the box top (8)
    expect(week.bars[0].android).toEqual({ y: '25.0', h: '75.0' });
    expect(week.bars[0].ios).toEqual({ y: '8.0', h: '15.0' });
    expect(week.bars[1].android).toBeNull();
    const days = Array.from({ length: 92 }, (_, i) => ({ date: `2026-10-${String((i % 28) + 1).padStart(2, '0')}`, android: i % 5, ios: i % 3 }));
    const many = barGeometry(days);
    expect(many.bars.length).toBe(92);
    expect(many.labels.length).toBeLessThanOrEqual(8);
    expect(finite(JSON.stringify(many))).toBeTrue();
  });

  it('charts drawn at their real width (review fix): text stays 11px, long bar ranges get month labels', () => {
    expect(areaBoxFor(547)).toEqual({ w: 547, h: 200, left: 28, right: 519, top: 28, bottom: 172 });
    expect(areaBoxFor(NaN).w).toBe(720);
    expect(areaBoxFor(10).w).toBe(240);
    expect(barBoxFor(432)).toEqual({ w: 432, h: 140, left: 4, right: 428, top: 8, bottom: 118 });
    const wide = areaGeometry(series([3, 9, 1]), areaBoxFor(547));
    expect(wide.labels[2].x).toBe('519.0');
    expect(finite(JSON.stringify(wide))).toBeTrue();
    const week = barGeometry([{ date: '2026-12-01', android: 1, ios: 0 }, { date: '2026-12-02', android: 2, ios: 1 }], barBoxFor(432));
    expect(week.labels.map(l => l.text)).toEqual(['1', '2']);
    const days = Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, android: 1, ios: 1 }));
    expect(barGeometry(days, barBoxFor(432)).labels[0].text).toBe('1 Nov');
  });

  it('rings: clamped, null is empty', () => {
    const c = (2 * Math.PI * 48).toFixed(1);
    expect(ringDash(null, 48)).toBe(`0.0 ${c}`);
    expect(ringDash(0, 48)).toBe(`0.0 ${c}`);
    expect(ringDash(100, 48)).toBe(`${c} ${c}`);
    expect(ringDash(150, 48)).toBe(`${c} ${c}`);
    expect(ringDash(11.9, 48)).toBe('35.9 301.6');   // the mockup's 11.9%
  });
});
