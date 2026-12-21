// EiFlix KPI dashboard — the custom date range (2026-12-09, journal Round 8). Pure: the allowed span, the checks, the
// quick picks and the calendar grid. Every day is an India calendar day as yyyy-MM-dd (string order = date order).
// Not a component (no hooks).
import { addDays, formatDayLong, istDay } from './eiflix-kpi.engine';

const pad = (n: number): string => String(n).padStart(2, '0');
export const ymd = (y: number, m: number, d: number): string => `${y}-${pad(m)}-${pad(d)}`;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (v: unknown): v is string => typeof v === 'string' && DAY_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** Days in month `m` (1–12) of year `y`. */
export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * The earliest day a custom range may start: the same calendar day 3 months before today in India
 * (9 Dec 2026 → 9 Sep 2026). A day the month doesn't have is clamped to its last day (31 May → 28/29 Feb).
 */
export function earliestDay(now: Date): string {
  const today = istDay(now);
  let y = +today.slice(0, 4), m = +today.slice(5, 7) - 3;
  const d = +today.slice(8, 10);
  if (m < 1) { m += 12; y -= 1; }
  return ymd(y, m, Math.min(d, daysInMonth(y, m)));
}

export interface RangeCheck { ok: boolean; fromBad: boolean; toBad: boolean; error: string; }

/**
 * Can [from, to] be applied? A start before the earliest day says so ("Pick a start on or after …"); a day after today
 * or From after To only disables Apply (operator decision 2: no new sentence for those).
 */
export function checkRange(from: string, to: string, earliest: string, today: string): RangeCheck {
  const fromOk = isDay(from), toOk = isDay(to);
  const fromBad = !!from && (!fromOk || from < earliest || from > today);
  const toBad = !!to && (!toOk || to < earliest || to > today);
  const error = fromOk && from < earliest ? `Pick a start on or after ${formatDayLong(earliest)}.` : '';
  return { ok: fromOk && toOk && !fromBad && !toBad && from <= to, fromBad, toBad, error };
}

export type QuickKey = '14d' | 'month' | 'lastmonth' | '3m';
export interface QuickPick { key: QuickKey; label: string; from: string; to: string; }

/** Last 14 days · This month · Last month · Last 3 months (= the whole allowed span), as of `now` in India. */
export function quickPicks(now: Date): QuickPick[] {
  const today = istDay(now);
  const y = +today.slice(0, 4), m = +today.slice(5, 7);
  const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
  return [
    { key: '14d', label: 'Last 14 days', from: addDays(today, -13), to: today },
    { key: 'month', label: 'This month', from: ymd(y, m, 1), to: today },
    { key: 'lastmonth', label: 'Last month', from: ymd(py, pm, 1), to: ymd(py, pm, daysInMonth(py, pm)) },
    { key: '3m', label: 'Last 3 months', from: earliestDay(now), to: today },
  ];
}

// ─────────────────────────── the calendar ───────────────────────────

export interface CalDay { day: string; date: number; disabled: boolean; today: boolean; }
export interface CalMonth { year: number; month: number; label: string; weeks: Array<Array<CalDay | null>>; }

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function monthLabel(year: number, month: number): string { return `${MONTH_NAMES[month - 1]} ${year}`; }

/** One month, Monday first, in rows of 7 (blank cells are null). Days outside [earliest, today] are disabled. */
export function monthGrid(year: number, month: number, earliest: string, today: string): CalMonth {
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;   // Mon = 0 … Sun = 6
  const cells: Array<CalDay | null> = Array.from({ length: lead }, () => null);
  for (let d = 1, n = daysInMonth(year, month); d <= n; d++) {
    const day = ymd(year, month, d);
    cells.push({ day, date: d, disabled: day < earliest || day > today, today: day === today });
  }
  while (cells.length % 7) cells.push(null);
  const weeks: Array<Array<CalDay | null>> = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return { year, month, label: monthLabel(year, month), weeks };
}

/** Months as a single number (year * 12 + month − 1), so they can be compared and stepped. */
export const monthIndex = (day: string): number => +day.slice(0, 4) * 12 + (+day.slice(5, 7) - 1);
export const fromMonthIndex = (i: number): { year: number; month: number } => ({ year: Math.floor(i / 12), month: (i % 12) + 1 });

/**
 * The left month of the two shown, so `focusDay` is in the right one (or, with side 'left', in the left one), kept
 * inside the allowed span: the left month is never before the earliest day's month and the right one never after today's.
 */
export function leftMonthFor(focusDay: string, earliest: string, today: string, side: 'left' | 'right' = 'right'): number {
  const lo = monthIndex(earliest), hi = Math.max(lo, monthIndex(today) - 1);
  return Math.min(hi, Math.max(lo, monthIndex(focusDay) - (side === 'right' ? 1 : 0)));
}

/** The calendar's first click sets From; the second sets To (swapped when it is before From). */
export function pickDay(state: { from: string; to: string; stage: 'from' | 'to' }, day: string): { from: string; to: string; stage: 'from' | 'to' } {
  if (state.stage === 'from' || !state.from) return { from: day, to: '', stage: 'to' };
  return day < state.from ? { from: day, to: state.from, stage: 'from' } : { from: state.from, to: day, stage: 'from' };
}
