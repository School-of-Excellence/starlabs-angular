import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Auth, authState } from '@angular/fire/auth';
import { firstValueFrom } from 'rxjs';
import { take } from 'rxjs/operators';
import { AuthguardService } from '../../authguard.service';
import { OpportunitiesDataService, LoadedData } from './opportunities-data.service';
import { readSnapshot, writeSnapshot } from './opportunities.cache';
import {
  Index, buildIndex, expectedUpgrades, expectedDowngrades, goingQuiet, noEngagementPlanned, UpgradeResult,
  contactedRecently, nextScheduled, lastTouch, lastPlan, pathOf, upgradeFlows, suggestedAction, DAY, WINDOW_DAYS, PATTERN_DAYS, MATCH_THRESHOLD, PATTERN_MIN_SHARE,
  PATTERN_MIN_LIFT, KEY_TYPES,
} from './opportunities.engine';
import {
  Person, PersonStatus, STATUS_ORDER, JOURNEY_FILTERS, JourneyGroup, GroupMember, BoxKey, Touchpoint,
  FlowRow, LivePlay, ContactLog, PlanChange,
} from './opportunities.types';

interface BoxDef { key: BoxKey; label: string; tone: 'green' | 'red' | 'amber' | 'live'; }
interface PathRow { key: string; steps: string[]; n: number; pids: string[]; }
interface LiveRow {
  pid: string; live: boolean; mode: 'Watching' | 'Listening'; title: string; platform: string;
  since: number; last: number; box: BoxKey | null; boxLabel: string; action: string; priority: string; contacted: boolean;
}
interface MapNode {
  key: string; ts: number; title: string; sub: string; by?: string; chip: string; chipTone: string; dot: string; x: number; y: number; today?: boolean;
}

/**
 * Opportunities Dashboard — who is likely to upgrade, who is at risk of downgrading, who is going
 * quiet, who has nothing planned, and who is live right now; plus the patterns behind it. Every number
 * is a count over StarLabs data (see opportunities.engine.ts for the rules). Read-only except the
 * "New log" dialog's Save, which appends to `healthtracker_activity` like the Journey Coach Health screen.
 */
@Component({
  selector: 'app-opportunities-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './opportunities-dashboard.component.html',
  styleUrls: ['./opportunities-dashboard.component.css'],
})
export class OpportunitiesDashboardComponent implements OnInit {
  // ---- constants shown in "How this is worked out" ----
  readonly WINDOW_DAYS = WINDOW_DAYS;
  readonly PATTERN_DAYS = PATTERN_DAYS;
  readonly MATCH_PCT = Math.round(MATCH_THRESHOLD * 100);
  readonly MIN_SHARE_PCT = Math.round(PATTERN_MIN_SHARE * 100);
  readonly MIN_LIFT = PATTERN_MIN_LIFT;
  readonly Math = Math;
  readonly JOURNEYS = JOURNEY_FILTERS;
  readonly STATUSES = STATUS_ORDER;
  readonly QUIET_OPTIONS = [25, 35, 45, 60];
  readonly BOXES: BoxDef[] = [
    { key: 'up', label: 'Expected upgrades', tone: 'green' },
    { key: 'down', label: 'Expected downgrades', tone: 'red' },
    { key: 'quiet', label: 'Going quiet', tone: 'amber' },
    { key: 'noplan', label: 'No engagement planned', tone: 'amber' },
    { key: 'live', label: 'Live now', tone: 'live' },
  ];

  // ---- load state ----
  loading = true;
  /** Only the participants are in: the list shows, the counts still wait. */
  partial = false;
  /** Showing the copy saved in this browser while the live data loads. */
  refreshing = false;
  refreshFailed = false;
  progress = 0;
  progressLabel = 'Starting…';
  error = '';
  warnings: string[] = [];

  // ---- view state ----
  theme: 'dark' | 'light' = 'dark';
  journey: 'All' | JourneyGroup = 'All';
  quietDays = 25;
  openBox: BoxKey | null = null;
  /** The pattern row opened in the box: its people are listed under it. */
  openPath: string | null = null;
  tableLimit = 50;
  /** Status pill picked in the strip: the participant list shows only these. */
  statusFilter: PersonStatus | null = null;
  liveTab: 'All' | 'Watching' | 'Listening' = 'All';
  liveBox: 'all' | BoxKey | 'none' = 'all';
  flowSort: 'rate' | 'most' = 'rate';
  peopleList: { title: string; pids: string[] } | null = null;

  // ---- data ----
  private data: LoadedData | null = null;
  private savedLogs: ContactLog[] = [];     // logged on this page; kept when fresh data replaces the old
  ix: Index | null = null;
  private up: UpgradeResult | null = null;
  private members: Record<Exclude<BoxKey, 'live'>, Map<string, GroupMember>> = {
    up: new Map(), down: new Map(), quiet: new Map(), noplan: new Map(),
  };
  private referralCount = new Map<string, number>();
  private liveRowsAll: LiveRow[] = [];
  flows: FlowRow[] = [];
  flowAverage = 0;

  // ---- participant detail ----
  selected: Person | null = null;
  monthMode: 'all' | 'this' | 'pick' = 'all';
  pickFrom = '';
  pickTo = '';
  mapFilter: 'all' | 'planned' | 'interest' | 'ticket' | 'call' | 'plan' = 'all';
  showAllMap = false;
  products: Array<{ name: string; status: string; start: number | null; end: number | null }> = [];
  productsLoading = false;

  // ---- New log dialog ----
  dialogFor: Person | null = null;
  dialogTab: 'call' | 'schedule' | 'note' = 'call';
  dlg = { outcome: 'reached', note: '', nextDate: '', callFor: 'Upgrade conversation', when: '', who: '' };
  saving = false;
  saveError = '';
  private actor = { uid: null as string | null, name: '' };

  constructor(private svc: OpportunitiesDataService, private auth: Auth, private guard: AuthguardService) {}

  async ngOnInit(): Promise<void> {
    try {
      const t = localStorage.getItem('opd-theme');
      if (t === 'dark' || t === 'light') this.theme = t;
    } catch { /* private mode */ }
    try {
      const u = await firstValueFrom(authState(this.auth).pipe(take(1)));
      this.actor.uid = u?.uid ?? null;
    } catch { /* leave null */ }
    void this.resolveActor();
    const key = this.actor.uid ? `${this.auth.app.options.projectId}|${this.actor.uid}` : null;
    // Read both at once; whichever has something to show first shows it.
    const fresh = this.svc.load(
      (p, l) => { this.progress = Math.max(this.progress, p); this.progressLabel = l; },
      people => { if (!this.data) this.showPeople(people); });
    fresh.catch(() => { /* handled below */ });
    const snapshot = key ? await readSnapshot(key) : null;
    if (snapshot && (!this.data || this.partial)) {
      this.refreshing = true;
      this.apply(snapshot);
    }
    try {
      const data = await fresh;
      this.refreshing = false;
      this.apply(data);
      // a load with gaps must not replace a complete copy
      if (key && !data.warnings.length) void writeSnapshot(key, data);
    } catch (e: any) {
      console.error('[opportunities] load failed', e);
      if (this.refreshing) { this.refreshing = false; this.refreshFailed = true; }
      else {
        this.partial = false;
        this.error = 'Could not load the dashboard. Please check you are signed in. ' + (e?.message ?? '');
      }
    } finally {
      this.loading = false;
    }
  }

  /** When the data on screen was loaded. */
  get asOf(): number { return this.data?.now ?? 0; }

  private showPeople(people: Person[]): void {
    const now = Date.now();
    this.data = {
      now, people: [...people].sort((a, b) => a.name.localeCompare(b.name)), touchpoints: [], plans: [], contacts: [], live: [],
      plannedThisMonth: new Set(), referredBy: new Map(), salesperson: new Map(), coachNames: new Map(), warnings: [],
    };
    this.ix = buildIndex(now, this.data.people, [], [], []);
    this.partial = true;
    this.loading = false;
    this.refreshRows();
  }

  /** Put a full data set on screen, keeping what the person has open. */
  private apply(data: LoadedData): void {
    const limit = this.tableLimit;
    data.contacts.push(...this.savedLogs.filter(c => c.ts >= data.now));
    this.data = data;
    this.warnings = data.warnings;
    this.compute();
    this.tableLimit = limit;
    if (this.selected) this.selected = this.ix!.people.get(this.selected.pid) ?? null;
    this.partial = false;
    this.loading = false;
  }

  private async resolveActor(): Promise<void> {
    try {
      const p: any = this.actor.uid ? await this.guard.username(this.actor.uid) : null;
      this.actor.name = p?.['name'] ?? '';
    } catch { /* leave blank; the dialog lets them type it */ }
    if (!this.dlg.who) this.dlg.who = this.actor.name;
  }

  /** Build the index and every box / pattern once; the journey filter only narrows what is shown. */
  private compute(): void {
    const d = this.data!;
    this.ix = buildIndex(d.now, d.people, d.touchpoints, d.plans, d.contacts);
    const everyone = d.people;
    this.up = expectedUpgrades(this.ix, everyone);
    this.members.up = new Map(this.up.members.map(m => [m.pid, m]));
    this.members.down = new Map(expectedDowngrades(this.ix, everyone).map(m => [m.pid, m]));
    this.members.noplan = new Map(noEngagementPlanned(this.ix, everyone, d.plannedThisMonth).map(m => [m.pid, m]));
    this.computeQuiet();
    this.referralCount = new Map();
    d.referredBy.forEach(by => this.referralCount.set(by, (this.referralCount.get(by) ?? 0) + 1));
    const f = upgradeFlows(this.ix);
    this.flows = f.rows;
    this.flowAverage = f.average;
    this.buildLive();
    this.refreshRows();
  }

  computeQuiet(): void {
    if (!this.ix || !this.data) return;
    this.members.quiet = new Map(goingQuiet(this.ix, this.data.people, this.quietDays).map(m => [m.pid, m]));
    this.buildLive();
  }

  private buildLive(): void {
    if (!this.ix || !this.data) return;
    const byPid = new Map<string, LivePlay[]>();
    for (const p of this.data.live) {
      if (!byPid.has(p.pid)) byPid.set(p.pid, []);
      byPid.get(p.pid)!.push(p);
    }
    const rows: LiveRow[] = [];
    byPid.forEach((plays, pid) => {
      plays.sort((a, b) => a.ts - b.ts);
      const last = plays[plays.length - 1];
      const box = this.boxOf(pid);
      const person = this.ix!.people.get(pid);
      const sa = suggestedAction(box ?? 'live', box ? this.members[box].get(pid) : undefined, person);
      rows.push({
        pid, live: plays.some(p => p.live), mode: last.mode, title: last.title, platform: last.platform,
        since: plays.filter(p => last.ts - p.ts < 3 * 3600e3)[0].ts, last: last.ts, box,
        boxLabel: box ? this.BOXES.find(b => b.key === box)!.label.replace(/s$/, '') : person?.status === 'Active' ? 'Nothing urgent' : person?.status ?? 'Unknown participant',
        action: sa.text, priority: sa.priority, contacted: contactedRecently(this.ix!, pid),
      });
    });
    this.liveRowsAll = rows.sort((a, b) => Number(b.live) - Number(a.live) || Number(a.contacted) - Number(b.contacted) || b.last - a.last);
  }

  /** The first box a person belongs to, in tile order (used to tag live rows). */
  boxOf(pid: string): Exclude<BoxKey, 'live'> | null {
    for (const k of ['down', 'up', 'quiet', 'noplan'] as const) if (this.members[k].has(pid)) return k;
    return null;
  }

  // ───────────────────────── scope ─────────────────────────

  get scope(): Person[] {
    if (!this.data) return [];
    return this.journey === 'All' ? this.data.people : this.data.people.filter(p => p.journey === this.journey);
  }
  private inScope(pid: string): boolean {
    const p = this.ix?.people.get(pid);
    return !!p && (this.journey === 'All' || p.journey === this.journey);
  }

  boxMembers(key: BoxKey): string[] {
    if (key === 'live') return this.liveRows('All', 'all').filter(r => r.live).map(r => r.pid);
    return [...this.members[key].keys()].filter(pid => this.inScope(pid));
  }
  boxCount(key: BoxKey): number { return this.boxMembers(key).length; }
  liveIn(key: BoxKey, live = true): number {
    const set = new Set(this.boxMembers(key));
    return this.liveRowsAll.filter(r => (live ? r.live : true) && set.has(r.pid)).length;
  }

  boxLabel(key: BoxKey): string { return this.BOXES.find(b => b.key === key)?.label ?? ''; }

  statusCount(s: PersonStatus): number { return this.scope.filter(p => p.status === s).length; }

  toggleBox(key: BoxKey): void {
    this.openBox = this.openBox === key ? null : key;
    this.openPath = null;
    this.peopleList = null;
  }

  setTheme(t: 'dark' | 'light'): void {
    this.theme = t;
    try { localStorage.setItem('opd-theme', t); } catch { /* ignore */ }
  }

  // ───────────────────────── tables ─────────────────────────

  /** Participants in scope (and with the picked status), most recent touchpoint first. Cached: rebuilt on load and on journey change. */
  allRows: Person[] = [];
  refreshRows(): void {
    if (!this.ix) { this.allRows = []; return; }
    const ix = this.ix;
    const last = new Map(this.scope.map(p => [p.pid, lastTouch(ix, p.pid)?.ts ?? 0]));
    this.allRows = this.scope.filter(p => !this.statusFilter || p.status === this.statusFilter).sort((a, b) => last.get(b.pid)! - last.get(a.pid)!);
    this.tableLimit = 50;
  }
  /** Tapping the picked status again shows everyone. */
  setStatus(s: PersonStatus | null): void {
    this.statusFilter = this.statusFilter === s ? null : s;
    this.refreshRows();
    setTimeout(() => document.getElementById('opd-all')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  }
  setJourney(j: 'All' | JourneyGroup): void {
    this.journey = j;
    this.refreshRows();
  }

  boxBreakdown(key: BoxKey): Array<{ label: string; n: number; pct: number; tone: string }> {
    const pids = this.boxMembers(key);
    const n = pids.length || 1;
    const by = (s: PersonStatus) => pids.filter(pid => this.ix!.people.get(pid)?.status === s).length;
    const out = [{ label: 'Focus', n: by('Active'), pct: by('Active') / n, tone: 'blue' }];
    for (const s of STATUS_ORDER) { const c = by(s); if (c) out.push({ label: s, n: c, pct: c / n, tone: this.statusTone(s) }); }
    return out;
  }

  boxPaths(key: BoxKey): PathRow[] {
    const agg = new Map<string, PathRow>();
    for (const pid of this.boxMembers(key)) {
      const steps = pathOf(this.ix!, pid).slice(-3).map(s => s.type);
      const k = steps.join('›');
      const a = agg.get(k) ?? { key: k, steps, n: 0, pids: [] };
      a.n++;
      a.pids.push(pid);
      agg.set(k, a);
    }
    return [...agg.values()].sort((a, b) => b.n - a.n).slice(0, 5);
  }
  togglePath(k: string): void {
    this.openPath = this.openPath === k ? null : k;
    if (this.openPath != null) setTimeout(() => document.getElementById('opd-path-people')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 0);
  }
  /** The opened pattern row with its people, or null when none is open or it is no longer in the list. */
  openedPath(key: BoxKey): { row: PathRow; people: Person[] } | null {
    const row = this.openPath == null ? undefined : this.boxPaths(key).find(p => p.key === this.openPath);
    return row ? { row, people: row.pids.map(pid => this.ix!.people.get(pid)!).filter(Boolean) } : null;
  }
  maxPath(key: BoxKey): number { return Math.max(1, ...this.boxPaths(key).map(p => p.n)); }

  notContacted(key: BoxKey): Person[] {
    return this.boxMembers(key).filter(pid => !contactedRecently(this.ix!, pid))
      .map(pid => this.ix!.people.get(pid)!).filter(Boolean);
  }

  member(key: BoxKey | null, pid: string): GroupMember | undefined {
    return key && key !== 'live' ? this.members[key].get(pid) : undefined;
  }

  daysAgo(ts: number | null | undefined): number | null {
    return ts == null || !this.ix ? null : Math.max(0, Math.floor((this.ix.now - ts) / DAY));
  }

  thenText(p: Person, inBox: boolean): string {
    const lt = lastTouch(this.ix!, p.pid);
    const d = this.daysAgo(lt?.ts);
    if (inBox) {
      const pc = lastPlan(this.ix!, p.pid, undefined, PATTERN_DAYS);
      return pc ? `${this.cap(pc.kind)} ${this.daysAgo(pc.ts)} days ago` : `No change yet · ${d == null ? '—' : d + ' days ago'}`;
    }
    return d == null ? `No touchpoint in ${WINDOW_DAYS} days` : `Last touchpoint ${d} days ago`;
  }

  scheduled(pid: string): ContactLog | null { return this.ix ? nextScheduled(this.ix, pid) : null; }
  referrals(pid: string): number { return this.referralCount.get(pid) ?? 0; }
  liveBadge(pid: string): string {
    const r = this.liveRowsAll.find(x => x.pid === pid && x.live);
    return r ? (r.mode === 'Listening' ? 'In Solar Voice now' : 'Watching now') : '';
  }

  // ───────────────────────── live panel ─────────────────────────

  liveRows(tab = this.liveTab, box = this.liveBox): LiveRow[] {
    return this.liveRowsAll.filter(r => this.inScope(r.pid)
      && (tab === 'All' || r.mode === tab)
      && (box === 'all' || (box === 'none' ? !r.box : r.box === box)));
  }
  liveCount(tab: 'All' | 'Watching' | 'Listening'): number { return this.liveRows(tab, 'all').filter(r => r.live).length; }
  liveBoxCount(box: 'all' | BoxKey | 'none'): number { return this.liveRows(this.liveTab, box).filter(r => r.live).length; }
  liveNowRows(): LiveRow[] { return this.liveRows().filter(r => r.live); }
  liveEarlierRows(): LiveRow[] { return this.liveRows().filter(r => !r.live).sort((a, b) => b.last - a.last); }

  // ───────────────────────── patterns ─────────────────────────

  get sortedFlows(): FlowRow[] {
    const f = [...this.flows];
    return this.flowSort === 'rate' ? f.sort((a, b) => b.rate - a.rate || b.followed - a.followed).slice(0, 12)
      : f.sort((a, b) => b.upgraded - a.upgraded || b.rate - a.rate).slice(0, 12);
  }
  get bestFlow(): FlowRow | null { return [...this.flows].sort((a, b) => b.rate - a.rate)[0] ?? null; }
  get patternTypes(): string[] { return this.up?.patternTypes ?? []; }
  get upgraderCount(): number { return this.up?.upgraders.length ?? 0; }
  hereNow(row: { hereNow?: string[]; onItNow?: string[]; atNow?: string[] }): string[] {
    return (row.hereNow ?? row.onItNow ?? row.atNow ?? []).filter(pid => this.inScope(pid));
  }

  openList(title: string, pids: string[] | null | undefined): void {
    this.peopleList = { title, pids: (pids ?? []).filter(pid => this.inScope(pid)) };
  }

  // ───────────────────────── participant detail ─────────────────────────

  async select(p: Person | string): Promise<void> {
    const person = typeof p === 'string' ? this.ix?.people.get(p) ?? null : p;
    if (!person) return;
    this.selected = person;
    this.mapFilter = 'all';
    this.showAllMap = false;
    this.products = [];
    this.productsLoading = true;
    setTimeout(() => document.getElementById('opd-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
    try { this.products = await this.svc.productsOf(person.pid); } finally { this.productsLoading = false; }
  }

  private range(): [number, number] {
    const now = this.ix!.now;
    if (this.monthMode === 'this') { const d = new Date(now); return [new Date(d.getFullYear(), d.getMonth(), 1).getTime(), new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime()]; }
    if (this.monthMode === 'pick') {
      const a = this.pickFrom ? new Date(this.pickFrom).getTime() : 0;
      const b = this.pickTo ? new Date(this.pickTo).getTime() + DAY : Infinity;
      return [a, b];
    }
    return [0, Infinity];
  }

  /** Touchpoints + plan changes of the selected person inside the month filter (newest first). */
  get selectedTps(): Touchpoint[] {
    if (!this.selected || !this.ix) return [];
    const [a, b] = this.range();
    const plans: Touchpoint[] = (this.ix.plans.get(this.selected.pid) ?? []).map((p: PlanChange) => ({
      pid: p.pid, ts: p.ts, type: this.cap(p.kind === 'cancelled' ? 'cancelled' : p.kind + 'd'), own: false,
      status: p.kind === 'upgrade' ? 'done' : 'problem', bucket: 'plan', label: p.label || this.cap(p.kind),
      detail: p.salesperson ? `Sale by ${p.salesperson}` : undefined, source: 'salesleads',
    } as Touchpoint));
    return [...(this.ix.byPid.get(this.selected.pid) ?? []), ...plans]
      .filter(t => t.ts >= a && t.ts < b).sort((x, y) => y.ts - x.ts);
  }

  mapCount(f: string): number {
    const l = this.selectedTps;
    return f === 'all' ? l.length : l.filter(t => t.bucket === f || (f === 'planned' && t.status === 'planned')).length;
  }

  get mapNodes(): MapNode[] {
    if (!this.selected || !this.ix) return [];
    const now = this.ix.now;
    let l = this.selectedTps.filter(t => this.mapFilter === 'all' || t.bucket === this.mapFilter || (this.mapFilter === 'planned' && t.status === 'planned'));
    const future = l.filter(t => t.ts > now).sort((a, b) => a.ts - b.ts);
    const past = l.filter(t => t.ts <= now);
    const lt = lastTouch(this.ix, this.selected.pid);
    const items: Array<Partial<MapNode>> = [{
      key: 'today', ts: now, title: 'Today', today: true, dot: 'now', chip: '', chipTone: '',
      sub: `${this.selected.status} · last touchpoint ${lt ? this.daysAgo(lt.ts) + ' days ago' : '—'}`,
    }];
    for (const t of [...future, ...past]) {
      const chip = t.status === 'planned' ? 'Planned' : t.bucket === 'interest' ? 'Shown interest' : t.bucket === 'ticket' ? 'Ticket raised'
        : t.jp ? 'Call · JP' : t.bucket === 'plan' ? 'Plan change' : t.bucket === 'planned' ? 'Planned' : '';
      items.push({
        key: t.source + t.ts + t.type, ts: t.ts,
        title: t.label.toLowerCase().startsWith(t.type.toLowerCase()) ? t.label : `${t.type} · ${t.label}`,
        sub: t.detail ?? '', by: t.caller ? `Called by ${t.caller} · ${t.team || 'No team set'}` : '', chip, chipTone: chip === 'Ticket raised' || chip === 'Plan change' && t.status === 'problem' ? 'red' : chip === 'Shown interest' ? 'green' : 'blue',
        dot: t.status === 'planned' ? 'planned' : t.status === 'missed' ? 'missed' : t.status === 'problem' ? 'problem' : 'done',
      });
    }
    const shown = this.showAllMap ? items : items.slice(0, 12);
    const cols = 4;
    return shown.map((it, i) => {
      const r = Math.floor(i / cols), c = i % cols;
      const col = r % 2 === 0 ? c : cols - 1 - c;
      return { ...(it as MapNode), x: 12.5 + col * 25, y: 34 + r * 118 };
    });
  }
  get mapTotal(): number { return this.selectedTps.length + 1; }
  get mapHeight(): number { const n = this.mapNodes.length; return Math.max(1, Math.ceil(n / 4)) * 118 + 40; }
  /** Serpentine track through the rows (viewBox 1000 × mapHeight). */
  get mapPath(): string {
    const rows = Math.max(1, Math.ceil(this.mapNodes.length / 4));
    let d = '';
    for (let r = 0; r < rows; r++) {
      const y = 34 + r * 118;
      const [x0, x1] = r % 2 === 0 ? [125, 875] : [875, 125];
      d += r === 0 ? `M ${x0} ${y} L ${x1} ${y}` : ` L ${x1} ${y}`;
      if (r < rows - 1) d += ` A 59 59 0 0 ${r % 2 === 0 ? 1 : 0} ${x1} ${y + 118}`;
    }
    return d;
  }

  get kpiPlanned(): { done: number; total: number; upcoming: number; interest: number } {
    const now = this.ix?.now ?? Date.now();
    const l = this.selectedTps;
    const planned = l.filter(t => (t.bucket === 'planned' || t.source === 'appointments') && t.ts <= now && (t.status === 'done' || t.status === 'missed'));
    return {
      done: planned.filter(t => t.status === 'done').length, total: planned.length,
      upcoming: l.filter(t => t.status === 'planned' && t.ts - now < 40 * DAY).length,
      interest: l.filter(t => t.own && t.bucket === 'interest').length,
    };
  }

  about(p: Person): Array<[string, string]> {
    const ix = this.ix!;
    const tps = ix.byPid.get(p.pid) ?? [];
    const pc = lastPlan(ix, p.pid);
    const lt = lastTouch(ix, p.pid);
    const planned = tps.filter(t => (t.bucket === 'planned' || t.source === 'appointments') && t.ts <= ix.now && t.status !== 'planned');
    const age = p.dob ? Math.floor((ix.now - p.dob) / (365.25 * DAY)) : null;
    return [
      ['Current plan since', this.fmt(p.entered)],
      ['Sales person', this.data?.salesperson.get(p.pid) ?? '—'],
      ['Coach', p.coachIds.map(id => this.data?.coachNames.get(id)).filter(Boolean).join(', ') || '—'],
      ['Journey', p.journeyName || '—'],
      ['Age', age != null && age > 0 && age < 120 ? String(age) : '—'],
      ['Plan change', pc ? `${this.cap(pc.kind)} ${this.fmt(pc.ts)}` : 'None in the last 180 days'],
      ['Last touchpoint', lt ? `${this.daysAgo(lt.ts)} days ago · ${lt.type}` : '—'],
      ['Planned touchpoints', `${planned.filter(t => t.status === 'done').length} done of ${planned.length}`],
      ['Shown interest', `${tps.filter(t => t.own && t.bucket === 'interest').length} times on their own`],
    ];
  }
  ticketsOf(pid: string): number { return (this.ix?.byPid.get(pid) ?? []).filter(t => t.type === 'Ticket').length; }
  callsOf(pid: string): number { return (this.ix?.byPid.get(pid) ?? []).filter(t => t.jp).length; }
  referredByOf(pid: string): Person | null {
    const by = this.data?.referredBy.get(pid);
    return by ? this.ix?.people.get(by) ?? null : null;
  }
  referredPeople(pid: string): Person[] {
    const out: Person[] = [];
    this.data?.referredBy.forEach((by, who) => { if (by === pid) { const p = this.ix?.people.get(who); if (p) out.push(p); } });
    return out;
  }
  boxesOf(pid: string): string[] {
    return (['up', 'down', 'quiet', 'noplan'] as const).filter(k => this.members[k].has(pid))
      .map(k => this.BOXES.find(b => b.key === k)!.label.replace(/s$/, ''));
  }

  // ───────────────────────── New log dialog ─────────────────────────

  openDialog(p: Person, ev?: Event): void {
    ev?.stopPropagation();
    this.dialogFor = p;
    this.dialogTab = 'call';
    this.saveError = '';
    this.dlg = { outcome: 'reached', note: '', nextDate: '', callFor: 'Upgrade conversation', when: '', who: this.actor.name };
  }

  async saveDialog(): Promise<void> {
    if (!this.dialogFor || !this.data) return;
    const p = this.dialogFor;
    let payload: Record<string, any>;
    if (this.dialogTab === 'call') {
      payload = { outcome: this.dlg.outcome, note: this.dlg.note.trim(), nextactiondate: this.dlg.nextDate ? new Date(this.dlg.nextDate) : null };
    } else if (this.dialogTab === 'schedule') {
      if (!this.dlg.when) { this.saveError = 'Pick a date and time for the call.'; return; }
      payload = { dueDate: new Date(this.dlg.when), callFor: this.dlg.callFor, callWho: this.dlg.who.trim(), note: this.dlg.note.trim() };
    } else {
      if (!this.dlg.note.trim()) { this.saveError = 'Write the note first.'; return; }
      payload = { note: this.dlg.note.trim() };
    }
    this.saving = true;
    this.saveError = '';
    try {
      await this.svc.addLog(p.pid, this.dialogTab, payload, this.actor);
      const log: ContactLog = {
        pid: p.pid, ts: Date.now(), type: this.dialogTab, dueTs: payload['dueDate']?.getTime?.() ?? payload['nextactiondate']?.getTime?.() ?? null,
        note: payload['note'] ?? '', who: payload['callWho'] ?? '', callFor: payload['callFor'] ?? '', actor: this.actor.name,
      };
      this.savedLogs.push(log);
      this.data.contacts.push(log);
      const ix = this.ix!;
      ix.contacts.set(p.pid, this.data.contacts.filter(c => c.pid === p.pid));
      this.buildLive();
      this.dialogFor = null;
    } catch (e: any) {
      this.saveError = 'Could not save: ' + (e?.code ?? e?.message ?? 'error');
    } finally {
      this.saving = false;
    }
  }

  // ───────────────────────── formatting ─────────────────────────

  statusTone(s: PersonStatus | string): string {
    return s === 'Active' ? 'green' : s === 'Not active' ? 'amber' : s === 'Locked' ? 'maroon' : s === 'Defaulted' ? 'red' : 'grey';
  }
  name(pid: string): string { return this.ix?.people.get(pid)?.name ?? pid; }
  person(pid: string): Person | undefined { return this.ix?.people.get(pid); }
  cap(s: string): string { return s ? s[0].toUpperCase() + s.slice(1) : s; }
  pct(v: number | null | undefined, digits = 1): string {
    if (v == null || isNaN(v)) return '—';
    const x = v * 100;
    return (Math.round(x * 10 ** digits) / 10 ** digits) + '%';
  }
  fmt(ts: number | null | undefined): string {
    return ts ? new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
  }
  fmtTime(ts: number): string { return new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }); }
  fmtDateTime(ts: number | null): string {
    return ts ? new Date(ts).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  }

  keyTypeTone(t: string): string {
    const i = KEY_TYPES.indexOf(t);
    return ['teal', 'amber', 'amber', 'violet', 'green', 'blue', 'pink', 'red'][i] ?? 'grey';
  }
  /** Types the shared participant-table template's context. */
  asPeople(v: unknown): Person[] { return (v as Person[]) ?? []; }
  trackPid = (_: number, p: Person | string) => typeof p === 'string' ? p : p.pid;
}
