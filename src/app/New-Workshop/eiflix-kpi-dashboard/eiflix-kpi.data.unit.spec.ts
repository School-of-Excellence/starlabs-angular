import { LOGINS, RawDoc, WATCHES, parseRows, rangeQuery, slices, toAppLogin, toSignup, toWatch } from './eiflix-kpi.data';

const doc = (id: string, fields: Record<string, any>) => ({
  document: { name: `projects/p/databases/(default)/documents/c/${id}`, fields },
});
const raw = (body: unknown): RawDoc[] => parseRows(body);

describe('EiFlix KPI reads — queries and row mapping', () => {
  it('asks for a date range with a field mask, ordered for paging', () => {
    const q = rangeQuery(WATCHES, new Date('2026-11-08T00:00:00Z'), new Date('2026-12-07T00:00:00Z'), null, 10).structuredQuery;
    expect(q.from).toEqual([{ collectionId: 'content analytics' }]);
    expect(q.select.fields.map((f: any) => f.fieldPath)).toContain('lastwatchedtime');
    expect(q.where.compositeFilter.filters.map((f: any) => f.fieldFilter.op)).toEqual(['GREATER_THAN_OR_EQUAL', 'LESS_THAN']);
    expect(q.orderBy.map((o: any) => o.field.fieldPath)).toEqual(['logdate', '__name__']);
    expect(q.limit).toBe(10);
    const next = rangeQuery(LOGINS, new Date(0), new Date(1), { value: { timestampValue: 'x' }, name: 'n' }).structuredQuery;
    expect(next.startAt).toEqual({ values: [{ timestampValue: 'x' }, { referenceValue: 'n' }], before: false });
  });

  it('cuts a window into slices that cover it exactly', () => {
    const s = slices(new Date(0), new Date(1000), 3);
    expect(s.length).toBe(3);
    expect(s[0][0].getTime()).toBe(0);
    expect(s[2][1].getTime()).toBe(1000);
    expect(s[1][0].getTime()).toBe(s[0][1].getTime());
  });

  it('throws on an error row', () => {
    expect(() => parseRows([{ error: { message: 'PERMISSION_DENIED' } }])).toThrowError(/PERMISSION_DENIED/);
  });

  it('maps sign-ups; a doc without a created time is skipped', () => {
    const [a, b] = raw([
      doc('p1', { created: { timestampValue: '2026-12-01T10:00:00Z' }, platform_name: { stringValue: 'eiflixandroid' } }),
      doc('p2', { platform_name: { stringValue: 'eiflixweb' } }),
    ]);
    expect(toSignup(a)).toEqual({ id: 'p1', created: new Date('2026-12-01T10:00:00Z'), surface: 'android' });
    expect(toSignup(b)).toBeNull();
  });

  it('maps EiFlix watch sessions and drops other apps and rows without a platform', () => {
    const rows = raw([
      doc('w1', {
        profileid: { stringValue: 'p1' }, videoid: { stringValue: 'v1' }, videoname: { stringValue: 'One' },
        totaltimespend: { integerValue: '120' }, lastwatchedtime: { stringValue: '0:01:30.000000' },
        totalruntime: { doubleValue: 100 }, platform_name: { stringValue: 'eiflixapp' }, logdate: { timestampValue: '2026-12-06T10:00:00Z' },
      }),
      doc('w2', { platform_name: { stringValue: 'Breakthroughs' }, logdate: { timestampValue: '2026-12-06T10:00:00Z' } }),
      doc('w3', { logdate: { timestampValue: '2026-12-06T10:00:00Z' } }),
    ]);
    expect(toWatch(rows[0])).toEqual({
      profileid: 'p1', videoid: 'v1', videoname: 'One', seconds: 120, playhead: 90, runtime: 100, kind: 'app',
      at: new Date('2026-12-06T10:00:00Z'),
    });
    expect(toWatch(rows[1])).toBeNull();
    expect(toWatch(rows[2])).toBeNull();
  });

  it('keeps EiFlix app logins with a person; web and other apps are left out', () => {
    const rows = raw([
      doc('l1', { app: { stringValue: 'EiFlix' }, device_os: { stringValue: 'iOS 17' }, profileid: { stringValue: 'p1' }, date: { timestampValue: '2026-12-06T10:00:00Z' } }),
      doc('l2', { app: { stringValue: 'EiFlix Web' }, profileid: { stringValue: 'p1' }, date: { timestampValue: '2026-12-06T10:00:00Z' } }),
      doc('l3', { app: { stringValue: 'EiFlix' }, eiflixweb: { booleanValue: true }, profileid: { stringValue: 'p1' }, date: { timestampValue: '2026-12-06T10:00:00Z' } }),
      doc('l4', { app: { stringValue: 'EiFlix' }, profileid: { stringValue: '' }, date: { timestampValue: '2026-12-06T10:00:00Z' } }),
      doc('l5', { device_os: { stringValue: 'Android 13' }, profileid: { stringValue: 'p2' }, date: { timestampValue: '2026-12-06T10:00:00Z' } }),
    ]);
    expect(toAppLogin(rows[0])).toEqual({ profileid: 'p1', at: new Date('2026-12-06T10:00:00Z'), os: 'ios' });
    expect(rows.slice(1).map(toAppLogin)).toEqual([null, null, null, null]);
  });
});

// ─────────────────────────── KPI 1: installs (2026-12-08) ───────────────────────────
import { INSTALLS_SELECT, installsQuery, toInstallDay } from './eiflix-kpi.data';

describe('EiFlix KPI reads — installs', () => {
  it('asks eiflixinstalls for the days from a date on, only the numbers the card shows', () => {
    const q = installsQuery('2026-10-28').structuredQuery;
    expect(q.from).toEqual([{ collectionId: 'eiflixinstalls' }]);
    expect(q.select.fields.map((f: any) => f.fieldPath)).toEqual(INSTALLS_SELECT);
    expect(INSTALLS_SELECT).toEqual(['date', 'android.newusers', 'ios.firsttimedownloads', 'androidtv.newusers']);
    expect(q.where.fieldFilter).toEqual({ field: { fieldPath: 'date' }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: '2026-10-28' } });
    expect(q.orderBy).toEqual([{ field: { fieldPath: 'date' }, direction: 'ASCENDING' }]);
  });

  it('maps nested store numbers; a store that has not reported is null', () => {
    const m = (fields: Record<string, any>) => ({ mapValue: { fields } });
    const rows = raw([
      doc('2026-12-03', { date: { stringValue: '2026-12-03' }, android: m({ newusers: { integerValue: '9' } }), ios: m({ firsttimedownloads: { integerValue: '2' } }), androidtv: m({ newusers: { integerValue: '0' } }) }),
      doc('2026-12-06', { date: { stringValue: '2026-12-06' }, ios: m({ firsttimedownloads: { integerValue: '4' } }) }),
      doc('bad', { date: { stringValue: 'yesterday' } }),
      doc('nodate', { android: m({ newusers: { integerValue: '1' } }) }),
    ]);
    expect(toInstallDay(rows[0])).toEqual({ date: '2026-12-03', android: 9, ios: 2, tv: 0 });
    expect(toInstallDay(rows[1])).toEqual({ date: '2026-12-06', android: null, ios: 4, tv: null });
    expect(rows.slice(2).map(toInstallDay)).toEqual([null, null]);
  });
});
