import { ChangeDetectionStrategy, Component, ElementRef, HostListener, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import * as XLSX from 'xlsx';
import { MonthlyMovementService } from './monthly-movement.service';
import {
  MM_METRICS, MmCategory, MmFilter, MmMetric, MmRange, MmRow, mmDay, mmFormat, mmIsGood, mmLastMonths,
  MM_COMPARE_ONLY, MM_PEOPLE_METRICS, mmStatusAt, mmCategory, mmExtendedRows, mmMonths, mmPerson, mmPrevious, mmPurchaseOn, mmRangeLabel, mmRows, mmSalesRows
} from './monthly-movement.engine';
import { expandJourneyPicks, journeyGroupOptions } from '../journeycoach-dashboard/journeycoach.engine';

type Tab = 'all' | 'Ecosystem' | 'DFU' | 'cmp';
type FilterId = 'category' | 'journey' | 'metric';
type PickerId = 'main' | 'A' | 'B';
interface Option { id: string; label: string; }
interface Cell { count: number; prev: number; arrow: '' | 'up' | 'down'; good: boolean; }
interface Column { title: string; sub: string; range: MmRange; }
interface DrillColumn { header: string; value: (r: MmRow) => string; sort?: (r: MmRow) => number; kind?: 'name' | 'pill'; }

/** Monthly Movement (Ecosystem and DFU): month-wise sales and status counts, plus a two-range comparison. */
@Component({
  selector: 'app-monthly-movement',
  imports: [CommonModule],
  providers: [MonthlyMovementService],
  templateUrl: './monthly-movement.component.html',
  styleUrl: './monthly-movement.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class MonthlyMovementComponent {
  /** participant metadata docs, and journey id → name / type, all already loaded by the host dashboard. */
  participants = input<any[]>([]);
  journeyNames = input<Record<string, string>>({});
  journeyTypes = input<Record<string, string>>({});

  private data = inject(MonthlyMovementService);
  readonly today = mmDay(new Date());
  private readonly defaultRange = mmLastMonths(6, this.today);
  /** Comparison opens on the last 7 days (B) against the 7 days before (A). */
  private readonly defaultCompare: { A: MmRange | null; B: MmRange | null } =
    { A: { from: this.daysAgo(13), to: this.daysAgo(7) }, B: { from: this.daysAgo(6), to: this.today } };

  // ── Panel state ──
  tab = signal<Tab>('all');
  range = signal<MmRange>(this.defaultRange);
  compare = signal(this.defaultCompare);
  picked = signal<Record<FilterId, string[]>>({ category: [], journey: [], metric: [] });
  openFilter = signal<FilterId | null>(null);
  filterSearch = signal('');
  loading = signal(false);
  failed = signal(false);
  private loadedAt = signal(0);
  private loadRun = 0;

  /** A status journey missing from the journey list is dropped, as Customer Status drops it. */
  private people = computed(() => {
    const names = this.journeyNames();
    return this.participants().filter(m => !!m?.['profileid']).map(mmPerson)
      .map(p => p.liveJourneyId && !names[p.liveJourneyId] ? { ...p, liveJourneyId: null } : p);
  });
  private sales = computed(() => {
    this.loadedAt();
    const people = new Map(this.people().map(p => [p.profileid, p]));
    return [...mmSalesRows(this.data.sales, this.data.linked, people), ...mmExtendedRows(this.data.extensions, people)];
  });

  /** The categories in force: the Ecosystem / DFU tab, or the Category filter on Comparison. */
  private categories = computed<MmCategory[]>(() =>
    (this.tab() === 'all' ? [] : this.tab() === 'cmp' ? this.picked().category : [this.tab()]) as MmCategory[]);

  options = computed<Record<FilterId, Option[]>>(() => {
    const ids = new Set<string>(), names = this.journeyNames(), cats = this.categories(), types = this.journeyTypes();
    [...this.people(), ...this.sales()].forEach(r => {
      if (r.journeyId) ids.add(r.journeyId);
      if (r.prevJourneyId) ids.add(r.prevJourneyId);
      if (r.liveJourneyId) ids.add(r.liveJourneyId);
    });
    return {
      category: [{ id: 'Ecosystem', label: 'Ecosystem' }, { id: 'DFU', label: 'DFU' }],
      // Grouped like Customer Status: picking uP! also picks uP! Continuity and uP! Lite. Only the journeys
      // of the category in force are offered.
      journey: journeyGroupOptions([...ids].filter(id => !cats.length || cats.includes(mmCategory(id, types))), names),
      metric: this.metrics().map(m => ({ id: m, label: m }))
    };
  });
  visibleOptions = computed(() => {
    const id = this.openFilter(), q = this.filterSearch().trim().toLowerCase();
    return id ? this.options()[id].filter(o => o.label.toLowerCase().includes(q)) : [];
  });
  allVisiblePicked = computed(() => {
    const id = this.openFilter();
    return !!id && this.visibleOptions().length > 0 && this.visibleOptions().every(o => this.picked()[id].includes(o.id));
  });

  private filter = computed<MmFilter>(() => ({
    categories: this.categories(),
    journeyIds: expandJourneyPicks(this.picked().journey, this.journeyNames()),
    types: this.journeyTypes(),
    // Status rows: each column's last day, as Customer Status with the top date filter.
    names: this.journeyNames()
  }));

  columns = computed<Column[]>(() => {
    if (this.tab() !== 'cmp') return mmMonths(this.range()).map(m => ({ title: m.label, sub: '', range: m }));
    const c = this.compare();
    return (['A', 'B'] as const).filter(k => c[k]).map(k => ({ title: `Range ${k}`, sub: mmRangeLabel(c[k]!), range: c[k]! }));
  });
  /** Subscription Extended is a Comparison-only row. */
  private metrics = computed(() => this.tab() === 'cmp' ? MM_METRICS : MM_METRICS.filter(m => !MM_COMPARE_ONLY.includes(m)));
  table = computed(() => {
    const cols = this.columns(), picked = this.picked().metric;
    return this.metrics().filter(m => !picked.length || picked.includes(m)).map(metric => {
      const cells = cols.map(c => this.cell(metric, c.range));
      const delta = this.tab() === 'cmp' && cells.length === 2 ? cells[1].count - cells[0].count : null;
      return { metric, cells, delta, deltaGood: delta !== null && mmIsGood(delta, metric) };
    });
  });
  hasFilters = computed(() => {
    const p = this.picked(), c = this.compare(), d = this.defaultCompare;
    const same = (a: MmRange | null, b: MmRange | null) => a?.from.getTime() === b?.from.getTime() && a?.to.getTime() === b?.to.getTime();
    return !!(p.category.length || p.journey.length || p.metric.length)
      || !same(c.A, d.A) || !same(c.B, d.B) || !same(this.range(), this.defaultRange);
  });

  // A real modal dialog: the host card's finished animation keeps a transform, which would trap a fixed overlay inside it.
  private dialog = viewChild<ElementRef<HTMLDialogElement>>('dlg');

  constructor() {
    effect(() => { const d = this.dialog()?.nativeElement; if (d && !d.open) d.showModal(); });
    // A journey picked under another category stays picked only while the category in force offers it.
    effect(() => {
      const offered = new Set(this.options().journey.map(o => o.id)), picked = this.picked();
      const keep = picked.journey.filter(id => offered.has(id));
      if (keep.length !== picked.journey.length) untracked(() => this.picked.set({ ...picked, journey: keep }));
    });
    // Read the sales behind the visible columns, and of the month before each (the arrows need it).
    effect(() => {
      const cols = this.columns();
      untracked(() => this.loadFor(cols));
    });
  }

  private async loadFor(cols: Column[]): Promise<void> {
    const run = ++this.loadRun;
    this.failed.set(false);
    this.loading.set(cols.length > 0);
    if (!cols.length) return;
    let ok = true;
    try {
      if (this.tab() === 'cmp') await this.data.loadExtensions();
      if (this.tab() === 'cmp') for (const c of cols) await this.data.load(mmPrevious(c.range).from, c.range.to);
      else await this.data.load(mmPrevious(cols[cols.length - 1].range).from, cols[0].range.to);
    } catch (e) {
      console.error('Monthly Movement: sales could not be loaded', e);
      ok = false;
    }
    if (run !== this.loadRun) return;
    this.failed.set(!ok);
    this.loadedAt.update(n => n + 1);
    this.loading.set(false);
  }
  retry(): void { this.loadFor(this.columns()); }

  private rowsFor(metric: MmMetric, r: MmRange): MmRow[] {
    return mmRows(metric, r, this.sales(), this.people(), this.filter(), this.today);
  }
  private cell(metric: MmMetric, r: MmRange): Cell {
    const count = this.rowsFor(metric, r).length, prev = this.rowsFor(metric, mmPrevious(r)).length;
    return { count, prev, arrow: count === prev ? '' : count > prev ? 'up' : 'down', good: mmIsGood(count - prev, metric) };
  }

  // ── Tabs and filters ──
  setTab(t: Tab): void { this.tab.set(t); this.closePopovers(); }
  toggleFilter(id: FilterId): void {
    const open = this.openFilter() === id;
    this.closePopovers();
    this.filterSearch.set('');
    if (!open) this.openFilter.set(id);
  }
  toggleOption(id: string): void {
    const f = this.openFilter(); if (!f) return;
    this.picked.update(p => ({ ...p, [f]: p[f].includes(id) ? p[f].filter(x => x !== id) : [...p[f], id] }));
  }
  toggleAllVisible(): void {
    const f = this.openFilter(); if (!f) return;
    const ids = this.visibleOptions().map(o => o.id), on = this.allVisiblePicked();
    this.picked.update(p => ({ ...p, [f]: on ? p[f].filter(x => !ids.includes(x)) : [...new Set([...p[f], ...ids])] }));
  }
  clearOpenFilter(): void {
    const f = this.openFilter();
    if (f) this.picked.update(p => ({ ...p, [f]: [] }));
  }
  clearAll(): void {
    this.picked.set({ category: [], journey: [], metric: [] });
    this.compare.set(this.defaultCompare);
    this.range.set(this.defaultRange);
    this.closePopovers();
  }
  filterLabel(id: FilterId): string {
    const n = this.picked()[id].length, name = { category: 'Category', journey: 'Journey', metric: 'Metrics' }[id];
    return n ? `${name} (${n})` : `${name}: All`;
  }

  // ── Range calendar: first click = start, second = end, same day twice = one day ──
  picker = signal<PickerId | null>(null);
  calMonth = signal(new Date(this.today.getFullYear(), this.today.getMonth(), 1));
  firstPick = signal<Date | null>(null);
  readonly weekdays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  readonly presets = ['Last 7 days', 'Last 30 days', 'This month', 'Last month'];
  calDays = computed(() => {
    const m = this.calMonth(), r = this.rangeOf(this.picker()), a = this.firstPick() ?? r?.from, b = this.firstPick() ?? r?.to;
    const days = Array.from({ length: new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate() }, (_, i) => {
      const date = new Date(m.getFullYear(), m.getMonth(), i + 1), t = date.getTime();
      return {
        date, day: i + 1, disabled: date > this.today, today: t === this.today.getTime(),
        edge: t === a?.getTime() || t === b?.getTime(), inside: !!a && !!b && date >= a && date <= b
      };
    });
    return { blanks: Array(m.getDay()).fill(0), days };
  });
  rangeOf(id: PickerId | null): MmRange | null { return id === 'main' ? this.range() : id ? this.compare()[id] : null; }
  rangeText(id: PickerId): string { const r = this.rangeOf(id); return r ? mmRangeLabel(r) : 'Select date range'; }
  openPicker(id: PickerId): void {
    const open = this.picker() === id;
    this.closePopovers();
    if (open) return;
    const to = this.rangeOf(id)?.to ?? this.today;
    this.calMonth.set(new Date(to.getFullYear(), to.getMonth(), 1));
    this.picker.set(id);
  }
  stepCal(n: number): void { const m = this.calMonth(); this.calMonth.set(new Date(m.getFullYear(), m.getMonth() + n, 1)); }
  pickDay(d: Date): void {
    const a = this.firstPick();
    if (!a) this.firstPick.set(d);
    else this.applyRange(a < d ? { from: a, to: d } : { from: d, to: a });
  }
  applyPreset(p: string): void {
    const t = this.today, y = t.getFullYear(), m = t.getMonth();
    const ranges: Record<string, MmRange> = {
      'Last 7 days': { from: this.daysAgo(6), to: t }, 'Last 30 days': { from: this.daysAgo(29), to: t },
      'This month': mmLastMonths(1, t), 'Last month': { from: new Date(y, m - 1, 1), to: new Date(y, m, 0) }
    };
    this.applyRange(ranges[p]);
  }
  private daysAgo(n: number): Date { return new Date(this.today.getFullYear(), this.today.getMonth(), this.today.getDate() - n); }
  private applyRange(r: MmRange): void {
    const id = this.picker(); if (!id) return;
    if (id === 'main') this.range.set(r); else this.compare.update(c => ({ ...c, [id]: r }));
    this.closePopovers();
  }
  /** Removing A moves B into its place. */
  removeRange(id: 'A' | 'B'): void {
    this.compare.update(c => id === 'A' ? { A: c.B, B: null } : { ...c, B: null });
    this.closePopovers();
  }

  // ── Participant list behind a number ──
  readonly pageSize = 50;
  drill = signal<{ metric: MmMetric; title: string; rows: MmRow[] } | null>(null);
  drillLoading = signal(false);
  drillFailed = signal(false);
  private drillRun = 0;
  colFilters = signal<Record<number, string[]>>({});
  sort = signal<{ col: number; dir: 1 | -1 } | null>(null);
  page = signal(0);
  openCol = signal<{ col: number; left: number; top: number } | null>(null);
  colSearch = signal('');

  drillColumns = computed<DrillColumn[]>(() => {
    const m = this.drill()?.metric; if (!m) return [];
    const journey = (id: string | null) => id ? (this.journeyNames()[id] || 'Unknown journey') : 'Unassigned';
    const date = (header: string, f: (r: MmRow) => Date | null): DrillColumn => ({ header, value: r => mmFormat(f(r)), sort: r => f(r)?.getTime() ?? 0 });
    const current = (header: string): DrillColumn => ({ header, value: r => journey(r.journeyId) });
    const name: DrillColumn = { header: 'Name', value: r => r.name, kind: 'name' };
    const previous: DrillColumn = { header: 'Previous Journey', value: r => journey(r.prevJourneyId) };
    const tail = (finance: string, when = 'Purchase Date'): DrillColumn[] => [
      date(when, r => r.date),
      date('Subscription Start Date', r => r.start), date('Subscription End Date', r => r.end),
      { header: finance, value: r => r.finance || '—', kind: 'pill' }
    ];
    switch (m) {
      case 'Upgrades': return [name, previous, current('Current Journey'), ...tail('Finance Status')];
      case 'Downgrades': return [name, previous, current('Current Journey'), ...tail('Finance Status', 'Downgrade Date'),
        { header: 'Current Journey Type', value: r => r.toNewPurchase ? 'New' : 'Old' }];
      case 'Cancellation': return [name, current('Journey'), ...tail('Last Finance Status', 'Cancellation Date')];
      case 'Non Active': return [name, current('Last Completed Journey'), ...tail('Last Finance Status')];
      case 'Discontinued': return [name, current('Last Journey'), ...tail('Last Finance Status')];
      case 'Subscription Extended': return [name, current('Journey'),
        { header: 'Extended On', value: r => r.dated === 'extended' ? mmFormat(r.date) : 'Not recorded', sort: r => r.dated === 'extended' ? r.date!.getTime() : 0 },
        date('Original End Date', r => r.prevEnd ?? null), date('New End Date', r => r.end),
        { header: 'Reason', value: r => r.reason || '—' }, { header: 'Finance Status', value: r => r.finance || '—', kind: 'pill' }];
      case 'Referral': return [name, { header: 'Referred By', value: r => r.referredBy || '—' }, current('Current Journey'), ...tail('Finance Status')];
      default: return [name, current('Current Journey'), ...tail('Finance Status')];
    }
  });
  drillRows = computed(() => {
    const d = this.drill(); if (!d) return [];
    const cols = this.drillColumns(), f = this.colFilters(), s = this.sort();
    const rows = d.rows.filter(r => cols.every((c, i) => !f[i] || f[i].includes(c.value(r))));
    if (!s) return rows;
    const c = cols[s.col];
    return rows.sort((a, b) => (c.sort ? c.sort(a) - c.sort(b) : c.value(a).localeCompare(c.value(b))) * s.dir);
  });
  pages = computed(() => Math.max(1, Math.ceil(this.drillRows().length / this.pageSize)));
  pageRows = computed(() => this.drillRows().slice(this.page() * this.pageSize, (this.page() + 1) * this.pageSize));
  hasColFilters = computed(() => Object.keys(this.colFilters()).length > 0);
  private colValues = computed(() => {
    const o = this.openCol(), d = this.drill(); if (!o || !d) return [];
    const c = this.drillColumns()[o.col], seen = new Map<string, number>();
    d.rows.forEach(r => seen.set(c.value(r), c.sort ? c.sort(r) : 0));
    return [...seen].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(x => x[0]);
  });
  visibleColValues = computed(() => {
    const q = this.colSearch().trim().toLowerCase();
    return this.colValues().filter(v => v.toLowerCase().includes(q));
  });
  allColValuesOn = computed(() => this.visibleColValues().every(v => this.colValueOn(v)));

  async openDrill(metric: MmMetric, c: Column): Promise<void> {
    const run = ++this.drillRun, cats = this.filter().categories;
    // Status rows follow Customer Status, so their list shows the journey that status is counted under.
    const status = MM_PEOPLE_METRICS.includes(metric);
    const rows = this.rowsFor(metric, c.range).map(r => status ? { ...r, journeyId: mmStatusAt(r, c.range.to, this.today)?.journeyId ?? null } : r);
    this.closePopovers();
    this.clearColFilters();
    this.sort.set(null);
    const d = { metric, title: `${metric} · ${c.title} · ${cats.length ? cats.join(' + ') : 'All categories'}`, rows };
    this.drill.set(d);
    this.drillFailed.set(false);
    this.drillLoading.set(true);
    const read = async <T>(p: Promise<T>, none: T): Promise<T> => {
      try { return await p; }
      catch (e) {
        console.error('Monthly Movement: list details could not be loaded', e);
        if (run === this.drillRun) this.drillFailed.set(true);
        return none;
      }
    };
    const people = MM_PEOPLE_METRICS.includes(metric), profileIds = rows.map(r => r.profileid);
    const names = new Map(this.people().map(p => [p.profileid, p.name]));
    const [dates, bought, referrers, newEnds] = await Promise.all([
      read(this.data.subscriptionDates(rows.map(r => r.saleId).filter((x): x is string => !!x)), new Map()),
      people ? read(this.data.purchases(profileIds), new Map<string, any[]>()) : new Map<string, any[]>(),
      metric === 'Referral' ? read(this.data.referrers(profileIds, id => names.get(id)), new Map<string, string>()) : new Map<string, string>(),
      // Older log entries have no new end date: read the purchase's end now.
      metric === 'Subscription Extended'
        ? read(this.data.productEnds(rows.filter(r => !r.end && r.productId).map(r => r.productId!)), new Map<string, Date | null>())
        : new Map<string, Date | null>()
    ]);
    if (run !== this.drillRun) return;
    // A sale shows its own subscription dates; the person's (already filled in) when it has none.
    this.drill.set({ ...d, rows: rows.map(r => ({
      ...r, ...(dates.get(r.saleId!) ?? {}),
      date: people ? mmPurchaseOn(bought.get(r.profileid) ?? [], c.range.to) : r.date,
      referredBy: referrers.get(r.profileid) ?? '',
      end: r.end ?? (r.productId ? newEnds.get(r.productId) ?? null : null)
    })) });
    this.drillLoading.set(false);
  }
  closeDrill(): void { this.drillRun++; this.drill.set(null); this.openCol.set(null); }
  sortBy(col: number): void {
    const s = this.sort();
    this.sort.set(s?.col !== col ? { col, dir: 1 } : s.dir === 1 ? { col, dir: -1 } : null);
    this.page.set(0);
  }
  toggleCol(col: number, e: Event): void {
    e.stopPropagation();
    if (this.openCol()?.col === col) { this.openCol.set(null); return; }
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
    this.colSearch.set('');
    this.openCol.set({ col, left: Math.max(8, Math.min(b.left, window.innerWidth - 240)), top: Math.max(8, Math.min(b.bottom + 4, window.innerHeight - 250)) });
  }
  colValueOn(v: string): boolean {
    const o = this.openCol();
    return !!o && (!this.colFilters()[o.col] || this.colFilters()[o.col].includes(v));
  }
  toggleColValue(v: string): void { this.setColValues([v], !this.colValueOn(v)); }
  toggleAllColValues(): void { this.setColValues(this.visibleColValues(), !this.allColValuesOn()); }
  private setColValues(vals: string[], on: boolean): void {
    const o = this.openCol(); if (!o) return;
    const cur = new Set(this.colFilters()[o.col] ?? this.colValues());
    vals.forEach(v => on ? cur.add(v) : cur.delete(v));
    this.replaceColFilter(o.col, cur.size === this.colValues().length ? null : [...cur]);
  }
  clearCol(): void { const o = this.openCol(); if (o) this.replaceColFilter(o.col, null); }
  private replaceColFilter(col: number, vals: string[] | null): void {
    this.colFilters.update(f => { const n = { ...f }; if (vals) n[col] = vals; else delete n[col]; return n; });
    this.page.set(0);
  }
  clearColFilters(): void { this.colFilters.set({}); this.openCol.set(null); this.page.set(0); }
  openProfile(id: string): void { if (id) window.open(`userprofile/${id}`, '_blank'); }
  exportDrill(): void {
    const d = this.drill(); if (!d) return;
    const rest = this.drillColumns().slice(1);
    const rows = this.drillRows().map(r => [r.name, r.mobile, r.email, ...rest.map(c => c.value(r))]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Name', 'Mobile', 'Email', ...rest.map(c => c.header)], ...rows]), 'Participants');
    XLSX.writeFile(wb, `${d.title.replace(/[^\w]+/g, '_')}.xlsx`);
  }

  // ── Closing ──
  closePopovers(): void { this.openFilter.set(null); this.picker.set(null); this.firstPick.set(null); }
  @HostListener('document:click') onOutsideClick(): void { this.closePopovers(); this.openCol.set(null); }
  @HostListener('document:keydown.escape') onEscape(): void { if (!this.drill()) this.closePopovers(); }
  /** Escape inside the dialog: close an open column filter first, then the dialog. */
  onDialogEscape(e: Event): void {
    if (!this.openCol()) return;
    e.preventDefault();
    this.openCol.set(null);
  }
}
