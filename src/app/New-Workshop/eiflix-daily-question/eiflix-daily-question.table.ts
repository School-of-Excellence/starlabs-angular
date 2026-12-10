/**
 * Daily Question — sorting and pages for the Responses and Streaks tables (2026-12-10, Option A of the approved mockup
 * specs/journals/2026-12-10-eiflix-daily-question-tables/mockup.html). Pure rules only; the columns of each table live
 * with that table (eiflix-daily-question.responses.ts / .streaks.ts).
 *
 * - A column head sorts; the same head again flips it. The first click goes the useful way for that column (names and
 *   words A→Z, numbers largest first, dates latest first). Rows with no value (no time, no date, no name) are last in
 *   either direction; ties keep the table's own order.
 * - Pages in the words of the other StarLabs tables (mat-paginator): Items per page 25 / 50 / 100 (50 to start),
 *   `1 – 50 of 186`, first / previous / next / last. The pager shows once the rows do not fit the smallest page.
 */

export type SortDir = 'asc' | 'desc';

export interface SortState<C extends string> {
  col: C;
  dir: SortDir;
}

/** One sortable column: its key, its head (also the narrow screens' Sort by menu) and the way its first click goes. */
export interface SortColumn<C extends string> {
  col: C;
  label: string;
  first: SortDir;
}

/** A sort key; null or '' = no value (always last). */
export type SortKey = string | number | null;

export const PAGE_SIZES: readonly number[] = [25, 50, 100];
export const DEFAULT_PAGE_SIZE = 50;

/** A head click: the sorted column flips; another column starts the way its first click goes. */
export function nextSort<C extends string>(cur: SortState<C>, col: C, columns: readonly SortColumn<C>[]): SortState<C> {
  if (cur.col === col) return { col, dir: cur.dir === 'asc' ? 'desc' : 'asc' };
  return { col, dir: columns.find(c => c.col === col)?.first ?? 'asc' };
}

/** The Sort by menu: the column picked, the way its first click goes. */
export function sortBy<C extends string>(col: C, columns: readonly SortColumn<C>[]): SortState<C> {
  return { col, dir: columns.find(c => c.col === col)?.first ?? 'asc' };
}

export const flipSort = <C extends string>(s: SortState<C>): SortState<C> => ({ col: s.col, dir: s.dir === 'asc' ? 'desc' : 'asc' });

/** For the heads: the direction of this column when it is the sorted one, else null. */
export const sortOf = <C extends string>(s: SortState<C>, col: C): SortDir | null => (s.col === col ? s.dir : null);

const isEmptyKey = (k: SortKey): boolean => k === null || k === '';

/** Two keys in the direction asked; an empty key is last either way. Text is compared case-insensitively. */
export function compareKeys(a: SortKey, b: SortKey, dir: SortDir): number {
  const ae = isEmptyKey(a);
  const be = isEmptyKey(b);
  if (ae || be) return ae === be ? 0 : ae ? 1 : -1;
  const c = typeof a === 'number' && typeof b === 'number'
    ? a - b
    : String(a).toLowerCase().localeCompare(String(b).toLowerCase());
  return dir === 'asc' ? c : -c;
}

/** A sorted copy: the key in the direction asked, ties by the table's own order. */
export function sortRows<T>(rows: readonly T[], key: (row: T) => SortKey, dir: SortDir, tie: (a: T, b: T) => number): T[] {
  return rows
    .map(row => ({ row, k: key(row) }))
    .sort((a, b) => compareKeys(a.k, b.k, dir) || tie(a.row, b.row))
    .map(x => x.row);
}

/** The pager shows once the rows do not fit the smallest page. */
export const showsPager = (total: number): boolean => total > PAGE_SIZES[0];

/** A page size the menu offers (anything else → the default). */
export const pageSizeOf = (n: unknown): number => (PAGE_SIZES.includes(Number(n)) ? Number(n) : DEFAULT_PAGE_SIZE);

export const pageCount = (total: number, size: number): number => Math.max(1, Math.ceil(Math.max(0, total) / size));

/** A page index (0-based) that exists for these rows. */
export const clampPage = (page: number, total: number, size: number): number =>
  Math.min(Math.max(0, Math.floor(Number.isFinite(page) ? page : 0)), pageCount(total, size) - 1);

export function pageSlice<T>(rows: readonly T[], page: number, size: number): T[] {
  const p = clampPage(page, rows.length, size);
  return rows.slice(p * size, p * size + size);
}

export type PageMove = 'first' | 'prev' | 'next' | 'last';

export function movePage(move: PageMove, page: number, total: number, size: number): number {
  const p = clampPage(page, total, size);
  const last = pageCount(total, size) - 1;
  switch (move) {
    case 'first': return 0;
    case 'prev': return Math.max(0, p - 1);
    case 'next': return Math.min(last, p + 1);
    case 'last': return last;
  }
}

export const isFirstPage = (page: number, total: number, size: number): boolean => clampPage(page, total, size) === 0;
export const isLastPage = (page: number, total: number, size: number): boolean =>
  clampPage(page, total, size) === pageCount(total, size) - 1;

/** `1 – 50 of 186` (mat-paginator's words); `0 of 0` with no rows. */
export function rangeLabel(page: number, size: number, total: number): string {
  if (total <= 0) return '0 of 0';
  const p = clampPage(page, total, size);
  return `${p * size + 1} – ${Math.min(total, (p + 1) * size)} of ${total}`;
}
