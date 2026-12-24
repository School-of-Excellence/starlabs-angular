import { Component, OnInit, OnDestroy } from '@angular/core';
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
  contactedRecently, nextScheduled, lastTouch, lastPlan, pathOf, suggestedAction, DAY, WINDOW_DAYS, PATTERN_DAYS, MATCH_THRESHOLD, PATTERN_MIN_SHARE,
  PATTERN_MIN_LIFT, KEY_TYPES, BONUS_MONTHS, quietBreakdown, QuietBreakdown, lastOwn, noPlanBreakdown, NoPlanBreakdown, lastPlanned, upgradeBreakdown, UpgradeBreakdown, downBreakdown, DownBreakdown, revivedBreakdown, RevivedBreakdown, downTickets, panelJourneyOf, endingBetween, bonusPitch, addonRequests, upgradeRequests, revived, namedSteps,
} from './opportunities.engine';
import {
  Person, PersonStatus, CustStatus, FinStatus, ProductLine, GroupMember, BoxKey, GroupKey, PanelJourney, Touchpoint,
  LivePlay, ContactLog, PlanChange, Extras, FormIncome,
} from './opportunities.types';

/** The four filters above the tiles. `coach`: 'all', 'none' (nobody assigned) or a coach's profile id. */
interface Filters { line: 'All' | Exclude<ProductLine, 'Other'>; cust: 'All' | CustStatus; fin: 'All' | FinStatus; coach: string; }
const NO_FILTER: Filters = { line: 'All', cust: 'All', fin: 'All', coach: 'all' };

interface BoxDef { key: BoxKey; label: string; tone: 'green' | 'red' | 'amber' | 'blue' | 'live'; }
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
export class OpportunitiesDashboardComponent implements OnInit, OnDestroy {
  /** Live now goes stale in under a minute (live = a heartbeat in the last 45 s), so only the play logs are re-read. */
  private liveTimer: ReturnType<typeof setInterval> | null = null;
  liveCheckedAt = 0;
  private liveBusy = false;
  // ---- constants shown in "How this is worked out" ----
  readonly WINDOW_DAYS = WINDOW_DAYS;
  readonly PATTERN_DAYS = PATTERN_DAYS;
  readonly MATCH_PCT = Math.round(MATCH_THRESHOLD * 100);
  readonly MIN_SHARE_PCT = Math.round(PATTERN_MIN_SHARE * 100);
  readonly MIN_LIFT = PATTERN_MIN_LIFT;
  readonly BONUS_MONTHS = BONUS_MONTHS;
  readonly Math = Math;
  readonly LINES: Array<Filters['line']> = ['All', 'Eco system', 'DFU', 'Installation Event'];
  readonly CUSTS: Array<Filters['cust']> = ['All', 'Active', 'Not active', 'Discontinued'];
  readonly FIN_PICKS: Array<Filters['fin']> = ['All', 'Clear', 'Locked', 'Defaulted'];
  /** Customer status × finance status, for the split inside a box. */
  readonly SEG_GROUPS: Array<{ cust: CustStatus; tone: string }> = [
    { cust: 'Active', tone: 'green' }, { cust: 'Not active', tone: 'amber' }, { cust: 'Discontinued', tone: 'grey' }, { cust: 'Other', tone: 'grey' },
  ];
  readonly FINS: FinStatus[] = ['Clear', 'Locked', 'Defaulted'];
  /** The tiles. Expected upgrades / downgrades hold several groups each, picked with chips in their panel. */
  readonly BOXES: BoxDef[] = [
    { key: 'upAll', label: 'Expected upgrades', tone: 'green' },
    { key: 'downAll', label: 'Expected downgrades', tone: 'red' },
    { key: 'calendar', label: 'Calendar requests', tone: 'blue' },
    { key: 'quiet', label: 'Going quiet', tone: 'amber' },
    { key: 'noplan', label: 'No engagement planned', tone: 'amber' },
    { key: 'live', label: 'Live now', tone: 'live' },
  ];

  readonly FAMILY: Partial<Record<BoxKey, GroupKey[]>> = { upAll: ['up', 'bulk', 'addon', 'upreq'], downAll: ['down', 'revived'] };
  /** Group names: `label` stands alone (live tags, the journey header), `chip` is its name inside its tile. */
  readonly GROUPS: Record<GroupKey, { label: string; chip: string }> = {
    up: { label: 'Expected upgrade', chip: 'Pattern match' },
    bulk: { label: 'Pitch 2-year bonus', chip: 'Pitch 2-year bonus' },
    addon: { label: 'Add-on request', chip: 'Add-on requests' },
    upreq: { label: 'Upgrade request', chip: 'Upgrade requests' },
    down: { label: 'Expected downgrade', chip: 'From tickets' },
    revived: { label: 'Successfully revived', chip: 'Successfully revived' },
    quiet: { label: 'Going quiet', chip: 'Going quiet' },
    noplan: { label: 'No engagement planned', chip: 'No engagement planned' },
  };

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
  quietDays = 25;
  openBox: BoxKey | null = null;
  /** The pattern row opened in the box: its people are listed under it. */
  openPath: string | null = null;
  tableLimit = 50;
  /** The whole dashboard shows only who matches these. Opens on the people to work with: active and clear. */
  filters: Filters = { ...NO_FILTER, cust: 'Active', fin: 'Clear' };
  /** The coach list with how many people each has under the other filters. */
  coachOptions: Array<{ id: string; name: string; n: number }> = [];
  noCoachCount = 0;
  /** A list opened inside a box panel (a quiet band, a reason, a last activity…). */
  panelList: { title: string; pids: string[] } | null = null;
  liveTab: 'All' | 'Watching' | 'Listening' = 'All';
  /** 'all' or the tag shown at the end of a live row. */
  liveBox = 'all';
  peopleList: { title: string; pids: string[] } | null = null;
  /** Live now / live in the last 12 hours, opened from a box panel. */
  boxLive: 'now' | '12h' | null = null;
  showAllPaths = false;
  /** Open on load: the page starts by listing Active · Clear participants. */
  showAllList = true;

  // ---- data ----
  private data: LoadedData | null = null;
  private savedLogs: ContactLog[] = [];     // logged on this page; kept when fresh data replaces the old
  ix: Index | null = null;
  private up: UpgradeResult | null = null;
  private members: Record<GroupKey, Map<string, GroupMember>> = {
    up: new Map(), down: new Map(), bulk: new Map(), addon: new Map(), upreq: new Map(), revived: new Map(), quiet: new Map(), noplan: new Map(),
  };
  /** Income, bulk payments and event requests: read after the rest, so they arrive a little later. */
  extras: Extras | null = null;
  private extrasStarted = false;
  private referralCount = new Map<string, number>();
  private liveRowsAll: LiveRow[] = [];

  // ---- participant detail ----
  selected: Person | null = null;
  monthMode: 'all' | 'this' | 'pick' = 'all';
  pickFrom = '';
  pickTo = '';
  mapFilter: 'all' | 'planned' | 'interest' | 'event' | 'ticket' | 'call' | 'plan' = 'all';
  showAllMap = false;
  products: Array<{ name: string; status: string; start: number | null; end: number | null }> = [];
  productsLoading = false;
  productsOpen = false;
  formIncome: FormIncome[] = [];
  formIncomeLoading = false;

  // ---- New log dialog ----
  dialogFor: Person | null = null;
  dialogTab: 'call' | 'schedule' | 'note' = 'call';
  dlg = { outcome: 'reached', note: '', nextDate: '', callFor: 'Upgrade conversation', when: '', who: '' };
  saving = false;
  saveError = '';
  private actor = { uid: null as string | null, name: '' };

  constructor(private svc: OpportunitiesDataService, private auth: Auth, private guard: AuthguardService) {}

  ngOnDestroy(): void { if (this.liveTimer) clearInterval(this.liveTimer); }

  /** Re-reads the last 12 hours of plays; skipped while the tab is hidden or a full load is running. */
  async refreshLive(): Promise<void> {
    if (!this.data || !this.ix || this.liveBusy || this.refreshing || document.hidden) return;
    this.liveBusy = true;
    try {
      const plays = await this.svc.livePlays(new Set(this.data.people.map(p => p.pid)));
      this.data = { ...this.data, live: plays };
      this.liveCheckedAt = Date.now();
      this.buildLive();
    } catch { /* keep the last list; the next tick tries again */ }
    finally { this.liveBusy = false; }
  }

  async ngOnInit(): Promise<void> {
    this.liveTimer = setInterval(() => this.refreshLive(), 60_000);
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
      now, people: [...people].sort((a, b) => a.name.localeCompare(b.name)), touchpoints: [], plans: [], contacts: [], live: [], otherSales: [], onHold: new Set(),
      plannedThisMonth: new Set(), referredBy: new Map(), salesperson: new Map(), coachNames: new Map(), coaches: [], warnings: [],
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
    this.warnings = [...data.warnings, ...(this.extras?.warnings ?? [])];
    this.compute();
    this.tableLimit = limit;
    if (this.selected) this.selected = this.ix!.people.get(this.selected.pid) ?? null;
    this.partial = false;
    this.loading = false;
    if (!this.extrasStarted) {
      this.extrasStarted = true;
      this.svc.loadExtras(data.people.map(p => p.pid), data.now)
        .then(x => { this.extras = x; this.computeExtras(); })
        .catch(e => console.warn('[opportunities] extras failed', e));
    }
  }

  private async resolveActor(): Promise<void> {
    try {
      const p: any = this.actor.uid ? await this.guard.username(this.actor.uid) : null;
      this.actor.name = p?.['name'] ?? '';
    } catch { /* leave blank; the dialog lets them type it */ }
    if (!this.dlg.who) this.dlg.who = this.actor.name;
  }

  /** Build the index and every box / pattern once; the filters only narrow what is shown. */
  private compute(): void {
    const d = this.data!;
    this.ix = buildIndex(d.now, d.people, d.touchpoints, d.plans, d.contacts);
    const everyone = d.people;
    this.up = expectedUpgrades(this.ix, everyone);
    this.members.up = new Map(this.up.members.map(m => [m.pid, m]));
    this.members.down = new Map(expectedDowngrades(this.ix, everyone).map(m => [m.pid, m]));
    this.members.noplan = new Map(noEngagementPlanned(this.ix, everyone, d.plannedThisMonth).map(m => [m.pid, m]));
    this.members.revived = new Map(revived(this.ix, everyone, d.otherSales).map(m => [m.pid, m]));
    this.computeExtras(false);
    this.computeQuiet();
    this.referralCount = new Map();
    d.referredBy.forEach(by => this.referralCount.set(by, (this.referralCount.get(by) ?? 0) + 1));
    this.buildLive();
    this.refreshRows();
  }

  /** The groups that need the extras. Before they arrive they are empty, and their counts show "…". */
  private computeExtras(rebuildLive = true): void {
    if (!this.ix || !this.data) return;
    const x = this.extras, everyone = this.data.people;
    this.members.bulk = new Map(x ? bonusPitch(this.ix, everyone, x.bulk).map(m => [m.pid, m]) : []);
    this.members.addon = new Map(addonRequests(this.ix, everyone, this.data.otherSales, x?.requests ?? []).map(m => [m.pid, m]));
    this.members.upreq = new Map(x ? upgradeRequests(this.ix, everyone, x.requests).map(m => [m.pid, m]) : []);
    if (x) this.warnings = [...this.data.warnings, ...x.warnings];
    if (rebuildLive) this.buildLive();
  }
  /** A group whose numbers still wait for the extras. */
  waiting(key: BoxKey): boolean {
    return !this.extras && (key === 'calendar' || key === 'bulk' || key === 'upreq' || key === 'addon' || key === 'upAll');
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
        boxLabel: box ? this.GROUPS[box].label : person?.cust === 'Active' ? 'Nothing urgent' : person ? `${this.statusText(person.cust)} · ${person.fin}` : 'Unknown participant',
        action: sa.text, priority: sa.priority, contacted: contactedRecently(this.ix!, pid),
      });
    });
    this.liveRowsAll = rows.sort((a, b) => Number(b.live) - Number(a.live) || Number(a.contacted) - Number(b.contacted) || b.last - a.last);
  }

  /** The box that tags a live row, most urgent first. Revived is left out: there is nothing to do about it. */
  boxOf(pid: string): GroupKey | null {
    for (const k of ['down', 'upreq', 'addon', 'up', 'bulk', 'quiet', 'noplan'] as const) if (this.members[k].has(pid)) return k;
    return null;
  }

  // ───────────────────────── scope ─────────────────────────

  get everyone(): Person[] { return this.data?.people ?? []; }
  /** Who the whole dashboard shows. */
  get scope(): Person[] { return this.everyone.filter(p => this.matches(p)); }
  private matches(p: Person, f: Filters = this.filters): boolean {
    return (f.line === 'All' || p.line === f.line) && (f.cust === 'All' || p.cust === f.cust) && (f.fin === 'All' || p.fin === f.fin)
      && (f.coach === 'all' || (f.coach === 'none' ? !p.coachIds.length : p.coachIds.includes(f.coach)));
  }
  private inScope(pid: string): boolean {
    const p = this.ix?.people.get(pid);
    return !!p && this.matches(p);
  }

  // ───────────────────────── filters ─────────────────────────

  /** How many people picking this would show, with the other filters as they are. */
  countWith(pick: Partial<Filters>): number {
    const f = { ...this.filters, ...pick };
    return this.everyone.filter(p => this.matches(p, f)).length;
  }
  get filtered(): boolean { return (Object.keys(NO_FILTER) as Array<keyof Filters>).some(k => this.filters[k] !== NO_FILTER[k]); }
  /** Picking a filter lists whoever it leaves; with nothing picked the list closes. */
  setFilter(pick: Partial<Filters>): void {
    this.filters = { ...this.filters, ...pick };
    this.openPath = null;
    this.panelList = null;
    this.peopleList = null;
    this.refreshRows();
    this.showAllList = this.filtered;
  }
  clearFilters(): void { this.setFilter(NO_FILTER); }
  get coachText(): string {
    const c = this.filters.coach;
    return c === 'all' ? 'All coaches' : c === 'none' ? 'No coach' : this.data?.coaches.find(x => x.id === c)?.name ?? 'Coach';
  }
  /** "Active · Clear · Eco system · No coach". */
  get filterText(): string {
    const f = this.filters;
    return [f.cust === 'All' ? '' : this.statusText(f.cust), f.fin === 'All' ? '' : f.fin, f.line === 'All' ? '' : f.line, f.coach === 'all' ? '' : this.coachText]
      .filter(Boolean).join(' · ');
  }
  statusText(s: string): string { return s === 'Not active' ? 'Non-active' : s; }
  finTone(f: string): string { return f === 'Clear' ? 'green' : f === 'Locked' ? 'pink' : 'red'; }
  private countCoaches(): void {
    const n = new Map<string, number>();
    let none = 0;
    const f = { ...this.filters, coach: 'all' };
    for (const p of this.everyone) if (this.matches(p, f)) {
      if (!p.coachIds.length) none++;
      for (const id of new Set(p.coachIds)) n.set(id, (n.get(id) ?? 0) + 1);
    }
    this.noCoachCount = none;
    this.coachOptions = (this.data?.coaches ?? []).map(c => ({ ...c, n: n.get(c.id) ?? 0 }));
  }

  // ───────────────────────── going quiet ─────────────────────────

  quietParts(): QuietBreakdown { return quietBreakdown(this.ix!, this.boxMembers('quiet')); }
  pct0(n: number, of: number): string { return of ? Math.round(100 * n / of) + '%' : '0%'; }
  /** Opens a list inside the panel; the same one again closes it. */
  openPanelList(title: string, pids: string[]): void {
    this.panelList = this.panelList?.title === title ? null : { title, pids };
    if (this.panelList) setTimeout(() => document.getElementById('opd-panel-list')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 0);
  }
  asPeopleOf(pids: string[]): Person[] { return pids.map(pid => this.ix!.people.get(pid)!).filter(Boolean); }

  boxMembers(key: BoxKey): string[] {
    if (key === 'live') return this.liveRows('All', 'all').filter(r => r.live).map(r => r.pid);
    if (key === 'calendar') return this.calendarPids().filter(pid => this.inScope(pid));
    const fam = this.FAMILY[key];
    if (fam) return [...new Set(fam.flatMap(k => [...this.members[k].keys()]))].filter(pid => this.inScope(pid));
    return [...this.members[key as GroupKey].keys()].filter(pid => this.inScope(pid));
  }
  /** Asked to join an event that needs an add-on or an upgrade, and still in one of those two groups. */
  private calendarPids(): string[] {
    return [...new Set((this.extras?.requests ?? []).map(r => r.pid))].filter(pid => this.members.upreq.has(pid) || this.members.addon.has(pid));
  }

  // ───────────────────────── Expected upgrades: journey group and end dates ─────────────────────────

  readonly PANEL_JOURNEYS: PanelJourney[] = ['All', 'uP!', 'CPM', 'FTM', 'B!G', 'Other'];
  /** Narrows the open Expected upgrades panel only; the tiles keep their totals. */
  panelJourney: PanelJourney = 'All';
  rangeOpen = false;
  rangeFrom = '';
  rangeTo = '';
  /** Who the open panel is about: the box, narrowed by the journey group in Expected upgrades. */
  panelMembers(key: BoxKey): string[] {
    const all = this.boxMembers(key);
    return !this.isUpBox(key) || this.panelJourney === 'All' ? all : all.filter(pid => panelJourneyOf(this.ix!.people.get(pid)!) === this.panelJourney);
  }
  panelJourneyCount(j: PanelJourney): number {
    const all = this.boxMembers(this.openBox!);
    return j === 'All' ? all.length : all.filter(pid => panelJourneyOf(this.ix!.people.get(pid)!) === j).length;
  }
  pickPanelJourney(j: PanelJourney): void {
    this.panelJourney = j;
    this.openPath = null;
    this.panelList = null;
    this.boxLive = null;
    this.applyRange();
  }
  get rangeText(): string {
    const d = (v: string) => this.fmtDay(new Date(v + 'T00:00').getTime());
    return this.rangeFrom && this.rangeTo ? `${d(this.rangeFrom)} – ${d(this.rangeTo)}` : 'Start date – End date';
  }
  get rangeWrong(): boolean { return !!this.rangeFrom && !!this.rangeTo && this.rangeFrom > this.rangeTo; }
  /** Both dates picked: list whose journey ends between them. */
  applyRange(): void {
    if (!this.rangeFrom || !this.rangeTo || this.rangeWrong || !this.openBox) {
      if (this.panelList?.title.startsWith('Journey ends from ')) this.panelList = null;
      return;
    }
    const at = (v: string) => new Date(v + 'T00:00').getTime();
    this.panelList = {
      title: `Journey ends from ${this.rangeText}`,
      pids: endingBetween(this.ix!, this.panelMembers(this.openBox), at(this.rangeFrom), at(this.rangeTo)),
    };
  }
  clearRange(): void { this.rangeFrom = ''; this.rangeTo = ''; this.rangeOpen = false; this.applyRange(); }

  boxCount(key: BoxKey): number { return this.boxMembers(key).length; }
  liveIn(key: BoxKey, live = true): number {
    const set = new Set(this.boxMembers(key));
    return this.liveRowsAll.filter(r => (live ? r.live : true) && set.has(r.pid)).length;
  }

  liveInPanel(key: BoxKey, live = true): number { return this.liveList(key, live).length; }

  /** Tile name, or "tile · chip" for a group inside a tile. */
  boxLabel(key: BoxKey): string {
    const tile = this.BOXES.find(b => b.key === key || this.FAMILY[b.key]?.includes(key as GroupKey));
    if (!tile) return '';
    return tile.key === key ? tile.label : `${tile.label} · ${this.GROUPS[key as GroupKey].chip}`;
  }
  /** The tile a box belongs to: itself, or upAll / downAll for the groups inside them. */
  tileOf(key: BoxKey | null): BoxKey | null {
    if (!key) return null;
    return this.BOXES.find(b => b.key === key || this.FAMILY[b.key]?.includes(key as GroupKey))?.key ?? null;
  }
  /** Chips of the open tile: everyone, then each group with its count. */
  boxChips(key: BoxKey): Array<{ key: BoxKey; label: string; n: number }> {
    const tile = this.tileOf(key);
    const fam = tile ? this.FAMILY[tile] : undefined;
    if (!tile || !fam) return [];
    return [{ key: tile, label: 'Everyone', n: this.panelMembers(tile).length }, ...fam.map(k => ({ key: k as BoxKey, label: this.GROUPS[k].chip, n: this.panelMembers(k).length }))];
  }
  pickChip(key: BoxKey): void { this.openBox = key; this.openPath = null; this.boxLive = null; this.showAllPaths = false; this.panelList = null; this.applyRange(); }

  statusCount(s: PersonStatus): number { return this.scope.filter(p => p.status === s).length; }

  toggleBox(key: BoxKey): void {
    this.openBox = this.tileOf(this.openBox) === key ? null : key;
    this.openPath = null;
    this.peopleList = null;
    this.boxLive = null;
    this.askedOpen = key === 'calendar';     // there it is the point of the panel
    this.panelJourney = 'All';
    this.clearRange();
    this.showAllPaths = false;
    this.panelList = null;
  }

  setTheme(t: 'dark' | 'light'): void {
    this.theme = t;
    try { localStorage.setItem('opd-theme', t); } catch { /* ignore */ }
  }

  // ───────────────────────── tables ─────────────────────────

  /** Participants in scope (and with the picked status), most recent touchpoint first. Cached: rebuilt on load and on filter change. */
  allRows: Person[] = [];
  refreshRows(): void {
    this.countCoaches();
    if (!this.ix) { this.allRows = []; return; }
    const ix = this.ix;
    const last = new Map(this.scope.map(p => [p.pid, lastTouch(ix, p.pid)?.ts ?? 0]));
    this.allRows = this.scope.sort((a, b) => last.get(b.pid)! - last.get(a.pid)!);
    this.tableLimit = 50;
  }
  /** Shows or hides the list of everyone the dashboard is showing. */
  toggleAllList(): void {
    this.showAllList = !this.showAllList;
    if (this.showAllList) setTimeout(() => document.getElementById('opd-all')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  }
  boxBreakdown(key: BoxKey): Array<{ label: string; n: number; pct: number; tone: string }> {
    const pids = this.panelMembers(key);
    const n = pids.length || 1;
    const out: Array<{ label: string; n: number; pct: number; tone: string }> = [];
    for (const g of this.SEG_GROUPS) for (const f of this.FINS) {
      const c = pids.filter(pid => { const p = this.ix!.people.get(pid); return p?.cust === g.cust && p.fin === f; }).length;
      if (c) out.push({ label: `${this.statusText(g.cust)} · ${f}`, n: c, pct: c / n, tone: f === 'Clear' ? g.tone : this.finTone(f) });
    }
    return out;
  }

  boxPaths(key: BoxKey): PathRow[] {
    const agg = new Map<string, PathRow>();
    for (const pid of this.panelMembers(key)) {
      const m = this.member(key, pid);     // revived: only what they did between going down and coming back
      const steps = pathOf(this.ix!, pid, m?.until, m?.from).slice(-3).map(s => s.type);
      const k = steps.join('›');
      const a = agg.get(k) ?? { key: k, steps, n: 0, pids: [] };
      a.n++;
      a.pids.push(pid);
      agg.set(k, a);
    }
    return [...agg.values()].sort((a, b) => b.n - a.n);
  }
  /** Five patterns until "Show all" is picked, so every person in the box can be reached. */
  shownPaths(key: BoxKey): PathRow[] { const all = this.boxPaths(key); return this.showAllPaths ? all : all.slice(0, 5); }
  /** People in the box who are live now, or who played something in the last 12 hours. */
  liveList(key: BoxKey, live: boolean): Person[] {
    const set = new Set(this.panelMembers(key));
    return [...new Set(this.liveRowsAll.filter(r => (live ? r.live : true) && set.has(r.pid)).map(r => r.pid))]
      .map(pid => this.ix!.people.get(pid)!).filter(Boolean);
  }
  toggleBoxLive(which: 'now' | '12h'): void {
    this.boxLive = this.boxLive === which ? null : which;
    if (this.boxLive) setTimeout(() => document.getElementById('opd-box-live')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 0);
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
  /** Which event, workshop, video… is behind each step of the opened pattern for this person. */
  stepsOf(pid: string, box: BoxKey | null, steps: string[]): Array<{ type: string; names: string; more: number }> {
    const m = this.member(box, pid);
    return this.ix ? namedSteps(this.ix, pid, steps, m?.from, m?.until) : [];
  }
  readonly UP_KEYS: BoxKey[] = ['upAll', 'up', 'bulk', 'addon', 'upreq'];
  isUpBox(k: BoxKey | null): boolean { return !!k && this.UP_KEYS.includes(k); }
  upParts(): UpgradeBreakdown {
    const k = this.openBox!;
    const kinds: Array<'upgrade' | 'addon'> = k === 'addon' ? ['addon'] : k === 'upreq' ? ['upgrade'] : ['upgrade', 'addon'];
    return upgradeBreakdown(this.ix!, this.panelMembers(k), this.extras?.requests ?? [], kinds);
  }
  /** The first few lines of who asked for what; the rest behind "Show all". */
  showAllAsked = false;
  /** "What they asked to join": open in Calendar requests, folded in Expected upgrades until its heading is clicked. */
  askedOpen = false;
  toggleAsked(): void {
    this.askedOpen = !this.askedOpen;
    // folding it also closes a list opened from it
    if (!this.askedOpen && (this.panelList?.title.startsWith('Asked: ') || this.panelList?.title === 'No event request')) this.panelList = null;
  }
  downParts(): DownBreakdown { return downBreakdown(this.ix!, this.boxMembers(this.openBox === 'down' ? 'down' : 'downAll').filter(pid => this.members.down.has(pid))); }
  revivedParts(): RevivedBreakdown { return revivedBreakdown(this.boxMembers('revived').map(pid => this.members.revived.get(pid)!).filter(Boolean)); }
  /** Expected downgrades → the newest ticket that put them here. */
  ticketOf(pid: string): { title: string; when: string; days: number; text: string } | null {
    const l = this.ix ? downTickets(this.ix, pid) : [];
    const t = l[l.length - 1];
    if (!t) return null;
    return { title: t.label, when: this.fmtDay(t.ts), days: Math.floor((this.ix!.now - t.ts) / 86400000), text: (t.detail ?? '').slice(0, 160) };
  }
  noPlanParts(): NoPlanBreakdown { return noPlanBreakdown(this.ix!, this.boxMembers('noplan'), this.quietDays); }
  /** No engagement planned → the last thing set up for them, when, and whether they came. */
  lastPlannedOf(pid: string): { name: string; when: string; days: number; status: string } | null {
    const t = this.ix ? lastPlanned(this.ix, pid) : null;
    if (!t) return null;
    const status = t.status === 'done' ? 'Attended' : t.status === 'missed' ? (t.detail === 'Cancelled' ? 'Cancelled' : 'Did not attend') : '';
    return { name: t.label || t.type, when: this.fmtDay(t.ts), days: Math.floor((this.ix!.now - t.ts) / 86400000), status };
  }
  /** Going quiet → last thing they did: which event / workshop / video it was, when, and how long ago. */
  lastDidOf(pid: string): { name: string; when: string; days: number } | null {
    const t = this.ix ? lastOwn(this.ix, pid) : null;
    if (!t) return null;
    return { name: t.label + (t.stage ? ` (${t.stage})` : ''), when: this.fmtDay(t.ts), days: Math.floor((this.ix!.now - t.ts) / 86400000) };
  }
  private fmtDay(ms: number): string { return new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); }
  /** Bulk payers too, but the journey ends before the pitch window opens. */
  endingSooner(): string[] {
    const now = this.ix!.now, limit = new Date(now).setMonth(new Date(now).getMonth() + BONUS_MONTHS[0]);
    return this.scope.filter(p => p.status === 'Active' && !!this.extras?.bulk.has(p.pid) && p.ends != null && p.ends >= now && p.ends < limit).map(p => p.pid);
  }
  maxPath(key: BoxKey): number { return Math.max(1, ...this.boxPaths(key).map(p => p.n)); }

  notContacted(key: BoxKey): Person[] {
    return this.panelMembers(key).filter(pid => !contactedRecently(this.ix!, pid))
      .map(pid => this.ix!.people.get(pid)!).filter(Boolean);
  }

  member(key: BoxKey | null, pid: string): GroupMember | undefined {
    if (!key || key === 'live') return undefined;
    if (key === 'calendar') {
      const asked = (this.extras?.requests ?? []).filter(r => r.pid === pid).sort((x, y) => y.ts - x.ts);
      return asked.length ? { pid, score: 0, reason: 'Asked to join ' + asked.map(r => `${r.event} (needs an ${r.kind === 'addon' ? 'add-on' : 'upgrade'})`).join(', ') } : undefined;
    }
    const fam = this.FAMILY[key];
    if (fam) for (const k of fam) { const m = this.members[k].get(pid); if (m) return m; }
    return fam ? undefined : this.members[key as GroupKey].get(pid);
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
      && (box === 'all' || r.boxLabel === box));
  }
  liveCount(tab: 'All' | 'Watching' | 'Listening'): number { return this.liveRows(tab, 'all').filter(r => r.live).length; }
  /** Every tag in the live list with its counts, so the chips always add up to the rows below. */
  liveTags(): Array<{ label: string; live: number; all: number }> {
    const m = new Map<string, { label: string; live: number; all: number }>();
    for (const r of this.liveRows(this.liveTab, 'all')) {
      const t = m.get(r.boxLabel) ?? { label: r.boxLabel, live: 0, all: 0 };
      t.all++;
      if (r.live) t.live++;
      m.set(r.boxLabel, t);
    }
    return [...m.values()].sort((a, b) => b.live - a.live || b.all - a.all);
  }
  liveNowRows(): LiveRow[] { return this.liveRows().filter(r => r.live); }
  liveEarlierRows(): LiveRow[] { return this.liveRows().filter(r => !r.live).sort((a, b) => b.last - a.last); }

  // ───────────────────────── patterns ─────────────────────────

  get patternTypes(): string[] { return this.up?.patternTypes ?? []; }
  get upgraderCount(): number { return this.up?.upgraders.length ?? 0; }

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
    this.productsOpen = false;
    this.productsLoading = true;
    this.formIncome = [];
    this.formIncomeLoading = true;
    this.svc.formIncomeOf(person.pid)
      .then(f => { if (this.selected?.pid === person.pid) this.formIncome = f; })
      .catch(e => console.warn('[opportunities] form income failed', e))
      .finally(() => { if (this.selected?.pid === person.pid) this.formIncomeLoading = false; });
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
    const addons: Touchpoint[] = (this.data?.otherSales ?? []).filter(s => s.pid === this.selected!.pid && s.kind !== 'new').map(s => ({
      pid: s.pid, ts: s.ts, type: s.kind === 'addon-bought' ? 'Add-on bought' : 'Add-on requested', own: true,
      status: s.kind === 'addon-bought' ? 'done' : 'interest', bucket: 'plan', label: s.label, source: 'salesleads',
    } as Touchpoint));
    return [...(this.ix.byPid.get(this.selected.pid) ?? []), ...plans, ...addons]
      .filter(t => t.ts >= a && t.ts < b).sort((x, y) => y.ts - x.ts);
  }

  mapCount(f: string): number {
    const l = this.selectedTps;
    return f === 'all' ? l.length : l.filter(t => this.inMapFilter(t, f)).length;
  }

  /** Events = every event, uP! Live or workshop session they asked for, were booked on, attended or missed. */
  private inMapFilter(t: Touchpoint, f: string): boolean {
    if (f === 'event') return t.source === 'event participation request';
    return t.bucket === f || (f === 'planned' && t.status === 'planned');
  }

  get mapNodes(): MapNode[] {
    if (!this.selected || !this.ix) return [];
    const now = this.ix.now;
    let l = this.selectedTps.filter(t => this.mapFilter === 'all' || this.inMapFilter(t, this.mapFilter));
    const future = l.filter(t => t.ts > now).sort((a, b) => a.ts - b.ts);
    const past = l.filter(t => t.ts <= now);
    const lt = lastTouch(this.ix, this.selected.pid);
    const items: Array<Partial<MapNode>> = [{
      key: 'today', ts: now, title: 'Today', today: true, dot: 'now', chip: '', chipTone: '',
      sub: `${this.statusText(this.selected.status)} · last touchpoint ${lt ? this.daysAgo(lt.ts) + ' days ago' : '—'}`,
    }];
    for (const t of [...future, ...past]) {
      // 'Planned' only on what is still to come; a past one says whether it happened
      const chip = t.status === 'planned' ? 'Planned' : t.status === 'missed' ? 'Missed' : t.bucket === 'interest' ? 'Shown interest' : t.bucket === 'ticket' ? 'Ticket raised'
        : t.jp ? 'Call · JP' : t.type.startsWith('Add-on') ? 'Add-on' : t.bucket === 'plan' ? 'Plan change' : '';
      const heading = this.headingOf(t);
      items.push({
        key: `${t.source}|${t.ts}|${t.type}|${items.length}`, ts: t.ts,
        title: t.label.toLowerCase().startsWith(heading.toLowerCase()) ? t.label : `${heading} · ${t.label}`,
        sub: t.detail ?? '', by: t.caller ? `Called by ${t.caller} · ${t.team || 'No team set'}` : '', chip, chipTone: chip === 'Missed' || chip === 'Ticket raised' || chip === 'Plan change' && t.status === 'problem' ? 'red' : chip === 'Shown interest' || chip === 'Add-on' ? 'green' : 'blue',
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
  /** "Event attended", "Workshop attended", "Event missed"…: what it was and whether it happened. */
  private headingOf(t: Touchpoint): string {
    if (t.type !== 'Event attended' && t.type !== 'uP! Live') return t.status === 'missed' ? `${t.type} missed` : t.type;
    const what = t.type === 'uP! Live' ? 'uP! Live' : t.kind === 'workshop' ? 'Workshop' : 'Event';
    return `${what} ${t.status === 'missed' ? 'missed' : t.status === 'planned' ? 'planned' : 'attended'}`;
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
      ['Journey ends', this.fmt(p.ends)],
      ['Paid so far', this.money(p.paid)],
      ['Purchase value', p.value ? `${this.money(p.value)}${p.paid >= p.value ? ' · paid in full' : ` · ${this.money(p.value - p.paid)} to come`}` : '—'],
      ['Add-ons bought', this.addonsOf(p.pid) || '—'],
      ['Sales person', this.data?.salesperson.get(p.pid) ?? '—'],
      ['Coach', p.coachIds.map(id => this.data?.coachNames.get(id)).filter(Boolean).join(', ') || (p.coachIds.length ? '—' : 'No coach')],
      ['Journey', p.journeyName || '—'],
      ['Age', age != null && age > 0 && age < 120 ? String(age) : '—'],
      ['Plan change', pc ? `${this.cap(pc.kind)} ${this.fmt(pc.ts)}` : 'None in the last 180 days'],
      ['Last touchpoint', lt ? `${this.daysAgo(lt.ts)} days ago · ${lt.type}` : '—'],
      ['Planned touchpoints', `${planned.filter(t => t.status === 'done').length} done of ${planned.length}`],
      ['Shown interest', `${tps.filter(t => t.own && t.bucket === 'interest').length} times on their own`],
    ];
  }
  addonsOf(pid: string): string {
    return [...new Set((this.data?.otherSales ?? []).filter(s => s.pid === pid && s.kind === 'addon-bought').map(s => s.label))].join(', ');
  }
  isHeld(pid: string): boolean { return this.data?.onHold.has(pid) ?? false; }
  /** Paid so far by everyone in a box. */
  boxIncome(key: BoxKey): number { return this.panelMembers(key).reduce((a, pid) => a + (this.ix!.people.get(pid)?.paid ?? 0), 0); }
  money(v: number): string { return v ? '₹' + Math.round(v).toLocaleString('en-IN') : '—'; }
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
    return (['up', 'upreq', 'addon', 'bulk', 'down', 'revived', 'quiet', 'noplan'] as const).filter(k => this.members[k].has(pid))
      .map(k => this.GROUPS[k].label);
  }
  /** Income as told to Sales CRM; "In a form" when it is only in a StarLabs form; … while still loading. */
  incomeText(pid: string): string {
    if (!this.extras) return '…';
    return this.extras.income.get(pid)?.band ?? (this.extras.inForms.has(pid) ? 'In a form' : '—');
  }
  crmIncome(pid: string): { band: string; updated: number | null } | undefined { return this.extras?.income.get(pid); }
  bulkOf(pid: string): { last: number; total: number; count: number } | undefined { return this.extras?.bulk.get(pid); }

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
