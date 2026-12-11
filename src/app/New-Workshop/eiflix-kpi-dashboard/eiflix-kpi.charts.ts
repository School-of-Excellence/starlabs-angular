// EiFlix KPI dashboard — the charts (2026-12-09, journal Round 8). Pure series + SVG geometry for the hand-rolled inline
// charts (no chart library: SSR-safe and pixel-faithful to the approved mockup). Every coordinate is a finite number,
// whatever the data: 0 points, 1 point, all zeros or 92 days.
// Not a component (no hooks).
import { Period, SignupRow, addDays, daysBetween, periodDays, periodRange, within } from './eiflix-kpi.engine';

const H = 3_600_000;
const DAY = 24 * H;
const IST_OFFSET = 330 * 60_000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Never more axis labels than this. */
export const MAX_LABELS = 8;

export interface SeriesPoint { key: string; label: string; value: number; }
export interface Series { unit: 'hour' | 'day'; points: SeriesPoint[]; total: number; peak: number | null; }

const pad = (n: number): string => String(n).padStart(2, '0');

/** Index of the largest value (the first one on a tie); null when every value is 0 or there are none. */
export function peakIndex(values: readonly number[]): number | null {
  let best = -1, at: number | null = null;
  values.forEach((v, i) => { if (v > 0 && v > best) { best = v; at = i; } });
  return at;
}

/** Which of `n` axis labels to show: every k-th, so at most `max` are shown. */
export function thinLabels(n: number, max = MAX_LABELS): boolean[] {
  const step = Math.max(1, Math.ceil(n / Math.max(1, max)));
  return Array.from({ length: Math.max(0, n) }, (_, i) => i % step === 0);
}

/** A day's axis label: "Thu 3" for a week or less, "3 Nov" for longer ranges. */
export function dayLabel(day: string, long: boolean): string {
  const d = new Date(`${day}T00:00:00Z`);
  return long ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()}`;
}

/**
 * Sign-ups over the period. Today: one bucket per India hour, from midnight up to now's hour. Any other period: one per
 * India calendar day. Only sign-ups inside the period count, so the points add up to the card's total.
 */
export function signupSeries(signups: readonly SignupRow[], period: Period, now: Date): Series {
  const r = periodRange(period, now);
  const hourly = period === 'today';
  const size = hourly ? H : DAY;
  const { from, to } = periodDays(period, now);
  const n = hourly ? Math.max(1, Math.floor((now.getTime() - r.start.getTime()) / H) + 1) : Math.max(1, daysBetween(from, to) + 1);
  const values = new Array<number>(n).fill(0);
  let total = 0;
  for (const s of signups) {
    if (!within(s.created, r)) continue;
    const i = Math.min(n - 1, Math.max(0, Math.floor((s.created.getTime() - r.start.getTime()) / size)));
    values[i]++;
    total++;
  }
  const long = n > 8;
  const points = values.map((value, i) => {
    if (hourly) {
      const hour = new Date(r.start.getTime() + i * H + IST_OFFSET).getUTCHours();
      return { key: `h${pad(hour)}`, label: `${pad(hour)}:00`, value };
    }
    const day = addDays(from, i);
    return { key: day, label: dayLabel(day, long), value };
  });
  return { unit: hourly ? 'hour' : 'day', points, total, peak: peakIndex(values) };
}

/** A round axis top with two equal steps (0 · step · 2·step) that fits `max`: 15 → 20, 0 → 2, 84 → 100. */
export function niceMax(max: number): number {
  const half = Math.max(1, (Number.isFinite(max) ? max : 0) / 2);
  const mag = Math.pow(10, Math.floor(Math.log10(half)));
  const step = [1, 2, 5, 10].map(f => f * mag).find(s => s >= half) ?? 10 * mag;
  return 2 * step;
}

const f1 = (v: number): string => (Number.isFinite(v) ? v : 0).toFixed(1);

export interface AreaBox { w: number; h: number; left: number; right: number; top: number; bottom: number; }
/** The Sign-ups chart's viewBox (the approved mockup's 720 × 200). */
export const AREA_BOX: AreaBox = { w: 720, h: 200, left: 28, right: 692, top: 28, bottom: 172 };
/**
 * The Sign-ups viewBox for a chart drawn `width` px wide (review fix 2026-12-09): one viewBox unit = one pixel, so the
 * 11px axis text stays 11px at any card width. The chart is 200 px tall, as in the mockup.
 */
export function areaBoxFor(width: number): AreaBox {
  const w = Math.max(240, Math.round(Number.isFinite(width) ? width : AREA_BOX.w));
  return { ...AREA_BOX, w, right: w - 28 };
}

export interface AreaGeometry {
  line: string;
  area: string;
  dots: Array<{ x: string; y: string; key: string }>;
  ticks: Array<{ y: string; ty: string; label: string }>;
  labels: Array<{ x: string; text: string; key: string }>;
  peak: { x: string; y: string; tagX: string; tagY: string; text: string } | null;
  /** One invisible hover strip per point (2026-12-09): from half-way to the previous point to half-way to the next. */
  hits: Array<{ key: string; x: string; w: string; h: string }>;
  /** What a hovered point shows: its dot, a guide down to the base line and a "Sun 6 · 2" tag above it. */
  hovers: AreaHover[];
}

export interface AreaHover { key: string; x: string; y: string; bottom: string; tagX: string; tagY: string; tagW: string; tagL: string; label: string; value: string; }

/** True when the hover tag would cover the peak's 44-wide tag (then the peak's tag steps aside while hovering). */
export function tagsOverlap(h: AreaHover, peak: { tagX: string; tagY: string }): boolean {
  return Math.abs(+h.tagX - +peak.tagX) < +h.tagW / 2 + 22 + 4 && Math.abs(+h.tagY - +peak.tagY) < 24;
}

/** The hover tag's width for `text` at 12px bold (about 7 units a character, plus the pill's padding). */
export function tagWidth(text: string): number {
  return Math.max(44, Math.round(text.length * 7 + 20));
}

/**
 * The smooth area chart: a cubic through every point (control points at the half-way x, so it never overshoots
 * between two points), the area under it, three gridlines, thinned x labels and the peak marked.
 * 0 points → a flat baseline; 1 point → a flat line across at its height.
 */
export function areaGeometry(series: Series, box: AreaBox = AREA_BOX): AreaGeometry {
  const pts = series.points;
  const n = pts.length;
  const top = niceMax(Math.max(0, ...pts.map(p => p.value)));
  const span = box.bottom - box.top;
  const yOf = (v: number) => box.bottom - (Math.max(0, v) / top) * span;
  const xOf = (i: number) => (n <= 1 ? (box.left + box.right) / 2 : box.left + (i * (box.right - box.left)) / (n - 1));
  let line: string;
  let area: string;
  if (n <= 1) {
    const y = n ? yOf(pts[0].value) : box.bottom;
    line = `M${f1(box.left)},${f1(y)} L${f1(box.right)},${f1(y)}`;
    area = `${line} L${f1(box.right)},${f1(box.bottom)} L${f1(box.left)},${f1(box.bottom)} Z`;
  } else {
    const xy = pts.map((p, i) => [xOf(i), yOf(p.value)] as const);
    line = `M${f1(xy[0][0])},${f1(xy[0][1])}`;
    for (let i = 1; i < n; i++) {
      const mx = (xy[i - 1][0] + xy[i][0]) / 2;
      line += ` C${f1(mx)},${f1(xy[i - 1][1])} ${f1(mx)},${f1(xy[i][1])} ${f1(xy[i][0])},${f1(xy[i][1])}`;
    }
    area = `${line} L${f1(xy[n - 1][0])},${f1(box.bottom)} L${f1(xy[0][0])},${f1(box.bottom)} Z`;
  }
  const dots = n <= 31 ? pts.map((p, i) => ({ x: f1(xOf(i)), y: f1(yOf(p.value)), key: p.key })) : [];
  const ticks = [0, top / 2, top].map(v => ({ y: f1(yOf(v)), ty: f1(yOf(v) + 4), label: String(v) }));
  const show = thinLabels(n);
  const labels = pts.map((p, i) => ({ x: f1(xOf(i)), text: p.label, key: p.key })).filter((_, i) => show[i]);
  let peak: AreaGeometry['peak'] = null;
  if (series.peak !== null && series.peak < n) {
    const x = xOf(series.peak), y = yOf(pts[series.peak].value);
    peak = { x: f1(x), y: f1(y), tagX: f1(Math.min(box.right - 22, Math.max(box.left + 22, x))), tagY: f1(Math.max(22, y - 16)), text: String(pts[series.peak].value) };
  }
  const step = n > 1 ? (box.right - box.left) / (n - 1) : box.right - box.left;
  const edge = Math.min(step / 2, 24);
  const hits: AreaGeometry['hits'] = [];
  const hovers: AreaHover[] = [];
  pts.forEach((p, i) => {
    const x = xOf(i), y = yOf(p.value);
    const x0 = n <= 1 ? box.left - edge : i === 0 ? box.left - edge : (xOf(i - 1) + x) / 2;
    const x1 = n <= 1 ? box.right + edge : i === n - 1 ? box.right + edge : (x + xOf(i + 1)) / 2;
    const lo = Math.max(0, x0), hi = Math.min(box.w, x1);
    hits.push({ key: p.key, x: f1(lo), w: f1(Math.max(1, hi - lo)), h: f1(box.h) });   // full height: the day labels too
    const value = String(p.value);
    const w = tagWidth(`${p.label} · ${value}`);
    hovers.push({
      key: p.key, x: f1(x), y: f1(y), bottom: f1(box.bottom),
      // a point on the top gridline: the tag may rise into the svg's 10px top padding rather than cover the dot
      tagX: f1(Math.min(box.w - w / 2 - 2, Math.max(w / 2 + 2, x))), tagY: f1(Math.max(12, y - 16)), tagW: f1(w), tagL: f1(-w / 2),
      label: p.label, value,
    });
  });
  return { line, area, dots, ticks, labels, peak, hits, hovers };
}

// ─────────────────────────── installs bars ───────────────────────────

export interface BarBox { w: number; h: number; left: number; right: number; top: number; bottom: number; }
/** The Installs chart's viewBox (the approved mockup's 300 × 120). */
export const BAR_BOX: BarBox = { w: 300, h: 120, left: 4, right: 296, top: 8, bottom: 100 };
/** The Installs viewBox for a chart drawn `width` px wide: one unit = one pixel, 140 px tall (the mockup's height). */
export function barBoxFor(width: number): BarBox {
  const w = Math.max(200, Math.round(Number.isFinite(width) ? width : BAR_BOX.w));
  return { w, h: 140, left: 4, right: w - 4, top: 8, bottom: 118 };
}

export interface BarGeometry {
  bars: Array<{ key: string; x: string; w: string; rx: string; android: { y: string; h: string } | null; ios: { y: string; h: string } | null; title: string }>;
  labels: Array<{ x: string; text: string; key: string }>;
}

/** One stacked bar per day: Android at the bottom, iPhone on top, a 2-unit gap between them when both are there. */
export function barGeometry(days: ReadonlyArray<{ date: string; android: number; ios: number }>, box: BarBox = BAR_BOX): BarGeometry {
  const n = days.length;
  if (!n) return { bars: [], labels: [] };
  const slot = (box.right - box.left) / n;
  const bw = Math.min(22, slot * 0.62);
  const rx = Math.min(3, bw / 2);
  const max = Math.max(0, ...days.map(d => Math.max(0, d.android) + Math.max(0, d.ios)));
  const span = box.bottom - box.top;
  const show = thinLabels(n);
  const bars: BarGeometry['bars'] = [];
  const labels: BarGeometry['labels'] = [];
  days.forEach((d, i) => {
    const x = box.left + i * slot + (slot - bw) / 2;
    const a = Math.max(0, d.android), s = Math.max(0, d.ios);
    const both = a > 0 && s > 0;
    const usable = span - (both ? 2 : 0);
    const ha = max ? (a / max) * usable : 0, hs = max ? (s / max) * usable : 0;
    bars.push({
      key: d.date, x: f1(x), w: f1(bw), rx: f1(rx),
      android: ha > 0 ? { y: f1(box.bottom - ha), h: f1(ha) } : null,
      ios: hs > 0 ? { y: f1(box.bottom - ha - (both ? 2 : 0) - hs), h: f1(hs) } : null,
      title: `${dayLabel(d.date, true)}: Android ${a} · iPhone ${s}`,
    });
    // a week or less: the day of the month; longer: "21 Sep", like the Sign-ups chart (review fix 2026-12-09)
    if (show[i]) labels.push({ x: f1(x + bw / 2), text: n > 8 ? dayLabel(d.date, true) : String(+d.date.slice(8, 10)), key: d.date });
  });
  return { bars, labels };
}

// ─────────────────────────── rings ───────────────────────────

/** stroke-dasharray for a ring of radius `r` filled to `pct` (null → empty; clamped to 0–100). */
export function ringDash(pct: number | null, r: number): string {
  const c = 2 * Math.PI * r;
  const p = pct === null || !Number.isFinite(pct) ? 0 : Math.min(100, Math.max(0, pct));
  return `${f1((p / 100) * c)} ${f1(c)}`;
}
