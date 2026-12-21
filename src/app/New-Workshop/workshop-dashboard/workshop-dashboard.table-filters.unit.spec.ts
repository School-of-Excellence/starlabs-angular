import {
  NO_JOURNEY, NO_TABLE_FILTERS, NO_TAG, TableRowLookups, applyTableFilters, progressDocSizes, tableChallengeOptions,
  tableFilterOptions, tableFiltersActive,
} from './workshop-dashboard.table-filters';

describe('Participant Progress Details — extra table filters', () => {
  const rows = [
    { profileid: 'a', currentChallengeIndex: 0, pct: 0 },
    { profileid: 'b', currentChallengeIndex: 1, pct: 40 },
    { profileid: 'c', currentChallengeIndex: 1, pct: 100 },
    { profileid: 'n', currentChallengeIndex: 0, pct: 10 },
  ];
  const people: Record<string, { isNew?: boolean; journey?: string; cs?: string; tags?: string[] }> = {
    a: { journey: 'j1', cs: 'Active', tags: ['VIP'] },
    b: { journey: 'j2', cs: 'Lapsed' },
    c: { journey: 'j1', cs: 'Active', tags: ['VIP', 'Batch 2'] },
    n: { isNew: true },
  };
  const look: TableRowLookups = {
    isNew: id => !!people[id]?.isNew,
    journeyOf: id => people[id]?.journey || '',
    customerStatusOf: id => people[id]?.cs || '',
    tagsOf: id => people[id]?.tags || [],
    progressOf: (r: any) => r.pct,
  };
  const ids = (f: Partial<typeof NO_TABLE_FILTERS>) => applyTableFilters(rows, { ...NO_TABLE_FILTERS, ...f }, look).map(r => r.profileid);

  it('no filter keeps every row (a copy)', () => {
    const out = applyTableFilters(rows, NO_TABLE_FILTERS, look);
    expect(out).toEqual(rows);
    expect(out).not.toBe(rows);
    expect(tableFiltersActive(NO_TABLE_FILTERS)).toBe(0);
  });

  it('new / existing users', () => {
    expect(ids({ people: 'new' })).toEqual(['n']);
    expect(ids({ people: 'existing' })).toEqual(['a', 'b', 'c']);
  });

  it('journey: any ticked journey; "No journey" matches people without one', () => {
    expect(ids({ journeys: ['j1'] })).toEqual(['a', 'c']);
    expect(ids({ journeys: ['j2', NO_JOURNEY] })).toEqual(['b', 'n']);
  });

  it('status from the progress the table shows', () => {
    expect(ids({ status: 'completed' })).toEqual(['c']);
    expect(ids({ status: 'active' })).toEqual(['b', 'n']);
    expect(ids({ status: 'notstarted' })).toEqual(['a']);
  });

  it('current challenge, customer status and tag', () => {
    expect(ids({ challenge: '1' })).toEqual(['b', 'c']);
    expect(ids({ customerStatuses: ['Lapsed'] })).toEqual(['b']);
    expect(ids({ tags: ['Batch 2'] })).toEqual(['c']);
    expect(ids({ tags: [NO_TAG] })).toEqual(['b', 'n']);
  });

  it('filters stack', () => {
    expect(ids({ people: 'existing', journeys: ['j1'], status: 'notstarted' })).toEqual(['a']);
    expect(tableFiltersActive({ ...NO_TABLE_FILTERS, people: 'new', tags: ['VIP'] })).toBe(2);
  });

  it('offers only values someone in the table has, sorted by name', () => {
    const names: Record<string, string> = { j1: 'Zeta Journey', j2: 'Alpha Journey' };
    const o = tableFilterOptions(rows, look, id => names[id]);
    expect(o.journeys).toEqual(['j2', 'j1']);
    expect(o.hasNoJourney).toBeTrue();
    expect(o.customerStatuses).toEqual(['Active', 'Lapsed']);
    expect(o.tags).toEqual(['Batch 2', 'VIP']);
    expect(o.hasNoTag).toBeTrue();
  });

  it('challenge choices are numbered from 1', () => {
    expect(tableChallengeOptions([
      { type: 'challenge', heading: 'Intro' },
      { type: 'zoomcall', heading: 'Live', subheading: 'Q&A' },
      { type: 'zoomcall' },
      {},
    ])).toEqual([
      { value: '0', label: '1. Intro' },
      { value: '1', label: '2. Live: Q&A' },
      { value: '2', label: '3. Zoom call' },
      { value: '3', label: '4. Challenge' },
    ]);
    expect(tableChallengeOptions(null)).toEqual([]);
  });
});

describe('progressDocSizes (load-time console line)', () => {
  it('splits the average progress doc into detail page, challenges and the rest; never throws', () => {
    const docs = Array.from({ length: 3 }, () => ({
      profileid: 'p', detailpage: { title: 'x'.repeat(4000) }, challenges: [{ heading: 'y'.repeat(2000) }],
      workshopref: { path: 'workshopconfiguration/w1', firestore: { circular: true } },
    }));
    (docs[0].workshopref.firestore as any).self = docs[0].workshopref;          // a real reference is circular
    const line = progressDocSizes(docs);
    expect(line).toMatch(/^progress doc ~6 KB \(detail page ~4 KB, challenges ~2 KB, rest ~0 KB\) ≈ 0\.0 MB for 3$/);
    expect(progressDocSizes([])).toBe('');
  });
});
