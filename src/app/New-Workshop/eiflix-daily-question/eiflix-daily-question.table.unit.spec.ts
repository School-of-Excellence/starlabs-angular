import {
  DEFAULT_PAGE_SIZE, PAGE_SIZES, SortColumn, clampPage, compareKeys, flipSort, isFirstPage, isLastPage, movePage, nextSort,
  pageCount, pageSizeOf, pageSlice, rangeLabel, showsPager, sortBy, sortOf, sortRows,
} from './eiflix-daily-question.table';

type C = 'name' | 'when' | 'count';
const COLS: readonly SortColumn<C>[] = [
  { col: 'name', label: 'Name', first: 'asc' },
  { col: 'when', label: 'When', first: 'desc' },
  { col: 'count', label: 'Count', first: 'desc' },
];

describe('Daily question tables — sorting', () => {
  it('a head click: the sorted column flips, another column starts the way its first click goes', () => {
    expect(nextSort<C>({ col: 'name', dir: 'asc' }, 'name', COLS)).withContext('same column flips').toEqual({ col: 'name', dir: 'desc' });
    expect(nextSort<C>({ col: 'name', dir: 'desc' }, 'name', COLS)).withContext('and back').toEqual({ col: 'name', dir: 'asc' });
    expect(nextSort<C>({ col: 'name', dir: 'asc' }, 'when', COLS)).withContext('a date: latest first').toEqual({ col: 'when', dir: 'desc' });
    expect(nextSort<C>({ col: 'when', dir: 'asc' }, 'name', COLS)).withContext('a name: A→Z').toEqual({ col: 'name', dir: 'asc' });
  });

  it('the Sort by menu takes the first-click direction; the direction button flips', () => {
    expect(sortBy<C>('count', COLS)).toEqual({ col: 'count', dir: 'desc' });
    expect(flipSort<C>({ col: 'count', dir: 'desc' })).toEqual({ col: 'count', dir: 'asc' });
  });

  it('the heads know which one is sorted', () => {
    expect(sortOf<C>({ col: 'when', dir: 'desc' }, 'when')).toBe('desc');
    expect(sortOf<C>({ col: 'when', dir: 'desc' }, 'name')).toBeNull();
  });

  it('keys: numbers by value, text case-insensitively, empty keys last in both directions', () => {
    expect(compareKeys(2, 10, 'asc')).withContext('numbers are not compared as text').toBeLessThan(0);
    expect(compareKeys(2, 10, 'desc')).toBeGreaterThan(0);
    expect(compareKeys('arjun', 'Priya', 'asc')).withContext('case-insensitive').toBeLessThan(0);
    expect(compareKeys('Arjun', 'arjun', 'asc')).toBe(0);
    expect(compareKeys(null, 1, 'asc')).toBeGreaterThan(0);
    expect(compareKeys(null, 1, 'desc')).withContext('empty stays last when flipped').toBeGreaterThan(0);
    expect(compareKeys('', 'a', 'desc')).toBeGreaterThan(0);
    expect(compareKeys(null, '', 'asc')).withContext('two empties tie').toBe(0);
  });

  it('sortRows: a sorted copy, ties by the table order, the input untouched', () => {
    type R = { id: string; n: number | null };
    const rows: R[] = [{ id: 'c', n: 1 }, { id: 'a', n: 2 }, { id: 'b', n: 1 }, { id: 'd', n: null }];
    const tie = (x: R, y: R) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
    expect(sortRows(rows, r => r.n, 'asc', tie).map(r => r.id)).toEqual(['b', 'c', 'a', 'd']);
    expect(sortRows(rows, r => r.n, 'desc', tie).map(r => r.id)).withContext('ties keep the table order when flipped').toEqual(['a', 'b', 'c', 'd']);
    expect(rows.map(r => r.id)).withContext('not sorted in place').toEqual(['c', 'a', 'b', 'd']);
  });
});

describe('Daily question tables — pages', () => {
  it('sizes 25 / 50 / 100, 50 to start; anything else is the default', () => {
    expect(PAGE_SIZES).toEqual([25, 50, 100]);
    expect(DEFAULT_PAGE_SIZE).toBe(50);
    expect(pageSizeOf(100)).toBe(100);
    expect(pageSizeOf('25')).withContext('a select value').toBe(25);
    expect(pageSizeOf(7)).toBe(50);
    expect(pageSizeOf(undefined)).toBe(50);
  });

  it('the pager shows once the rows do not fit the smallest page', () => {
    expect(showsPager(25)).toBeFalse();
    expect(showsPager(26)).toBeTrue();
    expect(showsPager(0)).toBeFalse();
  });

  it('page counts and clamping (a page past the end shows the last one)', () => {
    expect(pageCount(0, 50)).toBe(1);
    expect(pageCount(50, 50)).toBe(1);
    expect(pageCount(51, 50)).toBe(2);
    expect(clampPage(9, 61, 50)).toBe(1);
    expect(clampPage(-2, 61, 50)).toBe(0);
    expect(clampPage(NaN, 61, 50)).toBe(0);
  });

  it('a page of rows', () => {
    const rows = Array.from({ length: 61 }, (_, i) => i);
    expect(pageSlice(rows, 0, 50).length).toBe(50);
    expect(pageSlice(rows, 1, 50)).toEqual(rows.slice(50));
    expect(pageSlice(rows, 5, 50)).withContext('past the end → the last page').toEqual(rows.slice(50));
    expect(pageSlice(rows, 2, 25)).toEqual(rows.slice(50, 61));
  });

  it('first / previous / next / last never leave the pages there are', () => {
    expect(movePage('next', 0, 186, 50)).toBe(1);
    expect(movePage('last', 0, 186, 50)).toBe(3);
    expect(movePage('next', 3, 186, 50)).toBe(3);
    expect(movePage('prev', 0, 186, 50)).toBe(0);
    expect(movePage('first', 3, 186, 50)).toBe(0);
    expect(movePage('prev', 9, 186, 50)).withContext('from a page past the end (rows went away)').toBe(2);
  });

  it('first / last page (the buttons switch off there)', () => {
    expect(isFirstPage(0, 186, 50)).toBeTrue();
    expect(isLastPage(0, 186, 50)).toBeFalse();
    expect(isLastPage(3, 186, 50)).toBeTrue();
    expect(isFirstPage(0, 30, 50) && isLastPage(0, 30, 50)).withContext('one page: both off').toBeTrue();
  });

  it('the range in mat-paginator\'s words', () => {
    expect(rangeLabel(0, 50, 186)).toBe('1 – 50 of 186');
    expect(rangeLabel(3, 50, 186)).toBe('151 – 186 of 186');
    expect(rangeLabel(1, 50, 61)).toBe('51 – 61 of 61');
    expect(rangeLabel(7, 50, 61)).withContext('past the end → the last page').toBe('51 – 61 of 61');
    expect(rangeLabel(0, 50, 0)).toBe('0 of 0');
  });
});
