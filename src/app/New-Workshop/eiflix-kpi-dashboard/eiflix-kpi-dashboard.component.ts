// EiFlix KPI dashboard — marketing's numbers (2026-12-07; plan specs/plans/2026-12-07-eiflix-kpi-dashboard.md).
// Redesigned 2026-12-09 (journal Round 8) to the approved mockup specs/journals/2026-12-09-eiflix-kpi-redesign/
// mockup-approved.html: a Sign-ups hero with an area chart, Installs bars, ring cards, a custom date range.
// Totals only, no names, emails or phones.
// READ-ONLY: six small reads on open (eiflix-kpi.data.ts), each card fills in as soon as its own data is in; switching the
// period recomputes from memory (eiflix-kpi.engine.ts). A custom range older than what is in memory reads only the
// missing days, once (cached), and only the cards waiting for them show Loading. Hook prefix: ekd.
import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, OnInit, PLATFORM_ID, Renderer2, ViewChild, inject } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Auth } from '@angular/fire/auth';
import { Firestore } from '@angular/fire/firestore';
import {
  Bucket, CustomPeriod, InstallDay, LoginRow, PERIOD_LABEL, PaidRow, PaymentRow, Period, PresetPeriod, SURFACES, SURFACE_LABEL, SignupRow,
  Surface, VideoRow, WatchRow, addDays, avgWatchKpi, completionKpi, firstVideoKpi, formatChange, formatCount, formatDayRange,
  formatHours, formatDayLong, formatLength, formatMinutes, formatPct, formatRangeTitle, installsChange, installsDaily, installsKpi,
  installsNeed, installsPrevious, installsSignupRate, installsWindow, isCustom, isTodayOnly, istDay, istDayStart, masterclassKpi, paidKpi,
  periodDays, periodRange, phoneByProfile, readNeeds, readSpans, readWindow, retentionKpi, signupsKpi, topVideos,
} from './eiflix-kpi.engine';
import {
  Chunk, OPEN_END, ReadContext, Span, coverageState, missingSpans, readAppLogins, readContext, readInstalls, readPaid,
  readPayments, readSignups, readWatches,
} from './eiflix-kpi.data';
import {
  CalDay, QuickKey, QuickPick, checkRange, daysInMonth, earliestDay, fromMonthIndex, isDay, leftMonthFor, monthGrid, monthIndex,
  pickDay, quickPicks, ymd,
} from './eiflix-kpi.range';
import {
  AREA_BOX, AreaBox, AreaGeometry, AreaHover, BarBox, tagsOverlap, BarGeometry, Series, areaBoxFor, areaGeometry, barBoxFor, barGeometry, ringDash,
  signupSeries,
} from './eiflix-kpi.charts';

type LoadState = 'loading' | 'ready' | 'failed';
type Source = 'signups' | 'watches' | 'logins' | 'installs' | 'paid' | 'payments';
type CardState = 'loading' | 'ready' | 'empty' | 'failed';
const SOURCES: Source[] = ['signups', 'watches', 'logins', 'installs', 'paid', 'payments'];

/** A sentence with one bold part: pre <b>b</b> post. */
export interface Line { pre: string; b: string; post: string; }
/** One platform's value: a legend entry, a chip or a bar row. */
export interface Cell { surface: Bucket; label: string; value: string; sub: string; width: number; }
export interface CardVm {
  state: CardState;
  total: string;
  unit: string;
  line: Line | null;
  extra: Line | null;
  cells: Cell[];
  /** What the cells split by, said before them; '' = the card says it already. */
  cellsLabel: string;
  tv: Cell | null;
  unknown: string;
  empty: string;
  /** What stands in for the number when there is none: "—", or "n/a" when the period can't have one. */
  none: string;
  ring: string;
  /** Installs only (2026-12-16): against the days before, and how many became accounts. Null until (or unless) known. */
  change: { dir: 'up' | 'down' | 'same'; text: string; vs: string } | null;
  rate: Line | null;
}
export interface TopRowVm extends VideoRow {
  watch: string;
  split: string;
  completionText: string;
  /** The video's length ("12 min"), '' when no play recorded it. */
  lengthText: string;
  /** One bar piece per platform; hovering a piece shows "<label> · <time>" above it (2026-12-09). */
  segs: Array<{ surface: Bucket; width: string; label: string; time: string }>;
  ring: string;
  thumb: number;
}
export interface TopVm { state: CardState; rows: TopRowVm[]; }
export interface CalCellVm extends CalDay { from: boolean; to: boolean; inside: boolean; band: boolean; aria: string; tab: number; }
export interface CalMonthVm { key: string; label: string; weeks: Array<Array<CalCellVm | null>>; }

const RING_R = 48;
const MINI_RING_R = 14;
const blankCard = (state: CardState): CardVm => ({
  state, total: '', unit: '', line: null, extra: null, cells: [], cellsLabel: '', tv: null, unknown: '', empty: '', none: '—', ring: ringDash(0, RING_R),
  change: null, rate: null,
});
const line = (pre: string, b: string, post: string): Line => ({ pre, b, post });

/** What each card counts — the (i) panel, one line each (operator 2026-12-08: "add this explanation … all card tooltip"). */
export const CARD_INFO: Record<'signups' | 'firstvideo' | 'avgwatch' | 'completion' | 'retention' | 'installs' | 'paid' | 'masterclass' | 'top', string[]> = {
  signups: [
    'New EiFlix accounts created in the period.',
    'Website, Android, iPhone and TV: where the account was created.',
    '"Without a recorded platform": the sign-up did not save where it came from.',
    'Today counts from midnight (India time). Last 7 and Last 30 days include today.',
  ],
  firstvideo: [
    'Of the people who signed up in the period, the share who played a video within 24 hours of signing up.',
    'Any EiFlix video counts: Library, Home or workshop.',
    'Website, Android, iPhone and TV: where they signed up, not where they watched.',
    'People who signed up in the last 24 hours still have time left, so the number can still go up.',
  ],
  avgwatch: [
    'Total time played in the period, divided by the people who played at least one video in it.',
    'Only time actually played counts, not time the page was open.',
    'Website, Android, iPhone and TV: where the video was played. Someone who watched in two places counts in both.',
    'Android or iPhone comes from the person\'s latest EiFlix app sign-in, because the app records both phones the same way.',
  ],
  completion: [
    'The share of plays that reached 90% or more of the video.',
    'A play is one viewing of a video. Videos whose length is not known are left out.',
    'Average watched: how far into the video a play got, averaged over all plays. Jumping ahead counts as getting there.',
    'Median: half of all plays got at least this far into the video.',
    'Website, Android, iPhone and TV: where the video was played.',
  ],
  retention: [
    'The people who signed up in the same period, one week earlier. For Last 7 days: sign-ups from 13 to 7 days ago.',
    'Counted when they played a video 7 to 13 days after signing up.',
    'Website, Android, iPhone and TV: where they signed up.',
    'The newest of those sign-ups can still come back, so the number can still go up.',
    'Today shows n/a: the people it would count have only just reached day 7.',
  ],
  installs: [
    'New installs, from the Google Play and App Store reports (not from the app).',
    'Android: Google Play\'s new users, people who installed EiFlix while not having it on any device. Someone who deleted it and installed again counts too; installing on a second device does not.',
    'iPhone: first-time downloads by an Apple ID. Downloading it again is a re-download, not a new install.',
    'Total = Android + iPhone. TV (the Android TV app) is shown on its own. The website has no installs.',
    'The stores report late (Google Play about 4 days, Apple about 1), so the period is the same number of days, ending on the last day both have reported. Today shows that day. A custom range keeps its start day and stops on that last day.',
    'Change: against the same number of days just before. It shows only when both stores have reported all of those days.',
    'Signed up: accounts created in the Android and iPhone apps on these days, divided by these installs. Website sign-ups are left out, because the website has no install. It compares two counts, not the same people.',
    'App updates are never counted.',
    'An install is not a sign-up: someone can install the app and never create an account.',
  ],
  paid: [
    'New users who moved to paid in the period, divided by the people who signed up in the same period.',
    'Moved to paid: they bought a journey and were moved to a participant profile. It is the "New Users to Paid" number of the EiFlix operations dashboard, counted on the day they were moved.',
    'It compares two counts, not the same people: someone who moved this week may have signed up months ago.',
    'Website, Android, iPhone and TV: where those paid users had signed up.',
    'The operations dashboard\'s 7D and 30D buttons count one day more than Last 7 and Last 30 days here, so they can show a few more. The same dates give the same number.',
  ],
  masterclass: [
    'Master Class payments that went through in the period. Failed or unfinished payments are not counted.',
    'It is the "Master Class Purchase" number of the EiFlix operations dashboard, with the total amount paid.',
    'Buyers: different people. One person can buy more than one Master Class.',
    'New and existing users both count.',
    'The operations dashboard\'s 7D and 30D buttons count one day more than Last 7 and Last 30 days here, so they can show a few more. The same dates give the same number.',
  ],
  top: [
    'The 10 videos with the most time played in the period.',
    'By completion: the 10 with the highest share of plays that reached 90%, among videos with at least 5 plays.',
    'Watch time is time actually played; the small line shows where it was played.',
    'Viewers: different people. Plays: viewings, so one person can play a video more than once.',
    'The time under a video\'s name is how long the video is.',
  ],
};

/** One collection: the open-time read, then every span in memory, being read or failed (the base read is the first). */
interface SourceState { base: LoadState; chunks: Chunk[]; }
const freshSource = (): SourceState => ({ base: 'loading', chunks: [] });

@Component({
  selector: 'app-eiflix-kpi-dashboard',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './eiflix-kpi-dashboard.component.html',
  styleUrl: './eiflix-kpi-dashboard.component.css',
})
export class EiflixKpiDashboardComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly auth = inject(Auth);
  private readonly firestore = inject(Firestore);
  private readonly zone = inject(NgZone);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly renderer = inject(Renderer2);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  readonly periodLabel = PERIOD_LABEL;
  readonly surfaces = SURFACES;
  readonly surfaceLabel = SURFACE_LABEL;
  readonly info = CARD_INFO;
  readonly ringR = RING_R;
  readonly miniRingR = MINI_RING_R;
  readonly weekdays = [
    { s: 'M', l: 'Monday' }, { s: 'T', l: 'Tuesday' }, { s: 'W', l: 'Wednesday' }, { s: 'T', l: 'Thursday' },
    { s: 'F', l: 'Friday' }, { s: 'S', l: 'Saturday' }, { s: 'S', l: 'Sunday' },
  ];

  /** Opens on Last 7 days (operator 2026-12-07). */
  period: Period = '7d';
  topBy: 'watch' | 'completion' = 'watch';
  /** The moment the data was read: every period ends here, so the numbers match what was read. */
  now = new Date();
  updatedAt: Date | null = null;

  private signups: SignupRow[] = [];
  private watches: WatchRow[] = [];
  private logins: LoginRow[] = [];
  private installs: InstallDay[] = [];
  private paid: PaidRow[] = [];
  private payments: PaymentRow[] = [];
  private src: Record<Source, SourceState> = {
    signups: freshSource(), watches: freshSource(), logins: freshSource(), installs: freshSource(), paid: freshSource(), payments: freshSource(),
  };
  /** Bumped by every full read (open / Refresh): a read that lands after a newer one started is dropped. */
  private gen = 0;
  private destroyed = false;

  cards: Record<'signups' | 'firstvideo' | 'avgwatch' | 'completion' | 'retention' | 'installs' | 'paid' | 'masterclass', CardVm> = {
    signups: blankCard('loading'), firstvideo: blankCard('loading'), avgwatch: blankCard('loading'),
    completion: blankCard('loading'), retention: blankCard('loading'), installs: blankCard('loading'),
    paid: blankCard('loading'), masterclass: blankCard('loading'),
  };
  top: TopVm = { state: 'loading', rows: [] };
  signupChart: AreaGeometry | null = null;
  /** The Sign-ups point under the pointer (its key), or null (2026-12-09: hover shows that day's / hour's count). */
  hoverKey: string | null = null;
  installsChart: BarGeometry | null = null;
  /** The charts' viewBoxes, sized to the cards' real width in the browser so chart text is never scaled (review fix). */
  areaBox: AreaBox = AREA_BOX;
  barBox: BarBox = barBoxFor(300);
  private signupData: Series | null = null;
  private installsData: Array<{ date: string; android: number; ios: number }> | null = null;
  @ViewChild('heroCard') private heroCard?: ElementRef<HTMLElement>;
  @ViewChild('instCard') private instCard?: ElementRef<HTMLElement>;
  private resizeObs: ResizeObserver | null = null;
  rangeTitle = '';
  rangeShort = '';

  // custom range popover
  @ViewChild('customBtn') private customBtn?: ElementRef<HTMLButtonElement>;
  @ViewChild('rangePop') private rangePop?: ElementRef<HTMLElement>;
  rangeOpen = false;
  draftFrom = '';
  draftTo = '';
  private stage: 'from' | 'to' = 'from';
  private leftMonth = 0;
  /** The calendar day that holds the one Tab stop (roving tabindex; arrows move it). */
  private focusDay = '';
  earliest = '';
  earliestText = '';
  today = '';
  picks: Record<QuickKey, QuickPick> | null = null;
  calMonths: CalMonthVm[] = [];
  canPrev = false;
  canNext = false;
  private unlisten: Array<() => void> = [];

  ngOnInit(): void {
    this.updateRangeText();
    if (!this.isBrowser) return;
    void this.load();
  }
  ngAfterViewInit(): void {
    if (!this.isBrowser || typeof ResizeObserver === 'undefined') return;
    this.zone.runOutsideAngular(() => {
      this.resizeObs = new ResizeObserver(entries => {
        let changed = false;
        for (const e of entries) {
          const w = Math.round(e.contentRect.width);
          if (!w) continue;
          if (e.target === this.heroCard?.nativeElement && Math.abs(w - this.areaBox.w) > 1) { this.areaBox = areaBoxFor(w); changed = true; }
          if (e.target === this.instCard?.nativeElement && Math.abs(w - this.barBox.w) > 1) { this.barBox = barBoxFor(w); changed = true; }
        }
        if (changed) this.zone.run(() => this.drawCharts());
      });
      if (this.heroCard) this.resizeObs.observe(this.heroCard.nativeElement);
      if (this.instCard) this.resizeObs.observe(this.instCard.nativeElement);
    });
  }
  ngOnDestroy(): void {
    this.destroyed = true;
    this.stopListening();
    this.resizeObs?.disconnect();
    this.resizeObs = null;
  }

  private drawCharts(): void {
    this.signupChart = this.signupData ? areaGeometry(this.signupData, this.areaBox) : null;
    // the chart leaves the page while it reloads (Refresh) and a removed svg never gets mouseleave
    if (!this.signupChart) this.hoverKey = null;
    this.installsChart = this.installsData ? barGeometry(this.installsData, this.barBox) : null;
  }

  get isCustomPeriod(): boolean { return isCustom(this.period); }
  isPreset(p: PresetPeriod): boolean { return this.period === p; }

  setPeriod(p: PresetPeriod): void {
    if (this.rangeOpen) this.closeRange(false);
    if (this.period === p) return;
    this.period = p;
    this.periodChanged();
  }
  setTopBy(by: 'watch' | 'completion'): void {
    if (this.topBy === by) return;
    this.topBy = by;
    this.recompute();
  }

  /** Read everything again (new "now"). */
  refresh(): void { void this.load(); }

  /** Read again only what failed. */
  retry(): void { void this.load(true); }

  private periodChanged(): void {
    this.hoverKey = null;
    this.updateRangeText();
    this.ensureOlderDays();
    this.recompute();
  }

  private updateRangeText(): void {
    const d = periodDays(this.period, this.now);
    this.rangeTitle = formatRangeTitle(d.from, d.to);
    this.rangeShort = formatDayRange(d.from, d.to);
  }

  // ─────────────────────────── reads ───────────────────────────

  private async context(): Promise<ReadContext> {
    await this.authReady();
    const idToken = await this.auth.currentUser?.getIdToken();
    return readContext(this.firestore.app, idToken || '');
  }

  private async load(onlyFailed = false): Promise<void> {
    if (!onlyFailed) {
      this.gen++;
      this.now = new Date();
      SOURCES.forEach(s => (this.src[s] = freshSource()));
      // A custom range keeps its days; "today" moves with the new read moment (a range ending today still ends now).
      this.updateRangeText();
    }
    const g = this.gen;
    const which = SOURCES.filter(s => !onlyFailed || this.src[s].base === 'failed');
    const failedChunks = onlyFailed
      ? SOURCES.flatMap(s => this.src[s].chunks.filter(c => c.state === 'failed').map(c => ({ s, c })))
      : [];
    which.forEach(s => (this.src[s].base = 'loading'));
    failedChunks.forEach(({ c }) => (c.state = 'loading'));
    this.recompute();
    let ctx: ReadContext;
    try {
      ctx = await this.context();
    } catch (err) {
      console.error('EiFlix KPIs: could not start the reads:', err);
      if (g !== this.gen) return;
      which.forEach(s => (this.src[s].base = 'failed'));
      failedChunks.forEach(({ c }) => (c.state = 'failed'));
      this.recompute();
      return;
    }
    const { watchFrom, signupFrom } = readWindow(this.now);
    const to = new Date(this.now.getTime() + 60_000);   // a session flushed while the page opened still counts
    // Installs: 40 days back covers 30 days ending on the stores' latest day (they report 1–4 days late).
    const installsFrom = istDayStart(istDay(this.now, 40));
    const baseFrom: Record<Source, Date> = { signups: signupFrom, watches: watchFrom, logins: watchFrom, installs: installsFrom, paid: watchFrom, payments: watchFrom };
    const read: Record<Source, () => Promise<unknown[]>> = {
      signups: () => readSignups(ctx, signupFrom, to),
      watches: () => readWatches(ctx, watchFrom, to),
      logins: () => readAppLogins(ctx, watchFrom, to),
      installs: () => readInstalls(ctx, istDay(this.now, 40)),
      paid: () => readPaid(ctx, watchFrom, to),
      payments: () => readPayments(ctx, watchFrom, to),
    };
    const jobs: Promise<unknown>[] = which.map(s => read[s]().then(
      rows => this.zone.run(() => {
        if (g !== this.gen || this.destroyed) return;
        this.setRows(s, rows, false);
        const st = this.src[s];
        st.base = 'ready';
        st.chunks.unshift({ from: baseFrom[s], to: OPEN_END, state: 'ready' });   // the base read reaches up to now
        this.updatedAt = new Date();
        this.ensureOlderDays();
        this.recompute();
      }),
      err => this.zone.run(() => {
        if (g !== this.gen || this.destroyed) return;
        console.error(`EiFlix KPIs: the ${s} read failed:`, err);
        this.src[s].base = 'failed';
        this.recompute();
      }),
    ));
    failedChunks.forEach(({ s, c }) => jobs.push(this.readChunk(s, c, g, ctx)));
    await Promise.all(jobs);
  }

  private setRows(s: Source, rows: unknown[], append: boolean): void {
    if (s === 'signups') this.signups = append ? this.signups.concat(rows as SignupRow[]) : rows as SignupRow[];
    if (s === 'watches') this.watches = append ? this.watches.concat(rows as WatchRow[]) : rows as WatchRow[];
    if (s === 'logins') this.logins = append ? this.logins.concat(rows as LoginRow[]) : rows as LoginRow[];
    if (s === 'installs') this.installs = append ? this.installs.concat(rows as InstallDay[]) : rows as InstallDay[];
    if (s === 'paid') this.paid = append ? this.paid.concat(rows as PaidRow[]) : rows as PaidRow[];
    if (s === 'payments') this.payments = append ? this.payments.concat(rows as PaymentRow[]) : rows as PaymentRow[];
  }

  /** The span of source `s` the current period's cards use (null: not known yet). */
  private needFor(s: Source): Span | null {
    if (s === 'installs') {
      if (this.src.installs.base !== 'ready') return null;
      const day = installsNeed(this.installs, this.period, this.now);
      return day ? { from: istDayStart(day), to: OPEN_END } : null;
    }
    return readSpans(this.period, this.now, OPEN_END)[s];
  }

  /**
   * Days only the two extra Installs lines use (2026-12-16): the days before the installs window, and the sign-ups on the
   * window's own days. They are read like any older days, but no card waits for them or fails with them: until they are in,
   * the line is simply not there.
   */
  private extraNeeds(s: Source): Span[] {
    if (this.src.installs.base !== 'ready' || (s !== 'installs' && s !== 'signups')) return [];
    const w = installsWindow(this.installs, this.period, this.now);
    if (!w) return [];
    return s === 'installs'
      ? [{ from: istDayStart(installsPrevious(w).from), to: istDayStart(w.from) }]
      : [{ from: istDayStart(w.from), to: istDayStart(addDays(w.through, 1)) }];
  }
  private extraReady(s: Source): boolean {
    return this.src[s].base === 'ready' && this.extraNeeds(s).every(n => coverageState(n, this.src[s].chunks) === 'ready');
  }

  /** Start reading the days the current period needs that are neither in memory nor already being read. */
  private ensureOlderDays(): void {
    if (!this.isBrowser || this.destroyed) return;
    for (const s of SOURCES) {
      const st = this.src[s];
      if (st.base !== 'ready') continue;
      const need = this.needFor(s);
      for (const n of [...(need ? [need] : []), ...this.extraNeeds(s)]) {
        for (const span of missingSpans(n, st.chunks)) {
          const chunk: Chunk = { from: span.from, to: span.to, state: 'loading' };
          st.chunks.push(chunk);
          void this.readChunk(s, chunk, this.gen);
        }
      }
    }
  }

  private async readChunk(s: Source, chunk: Chunk, g: number, ctx?: ReadContext): Promise<void> {
    const stale = () => g !== this.gen || this.destroyed || !this.src[s].chunks.includes(chunk);
    try {
      const c = ctx ?? await this.context();
      const rows: unknown[] =
        s === 'signups' ? await readSignups(c, chunk.from, chunk.to)
        : s === 'watches' ? await readWatches(c, chunk.from, chunk.to)
        : s === 'logins' ? await readAppLogins(c, chunk.from, chunk.to)
        : s === 'paid' ? await readPaid(c, chunk.from, chunk.to)
        : s === 'payments' ? await readPayments(c, chunk.from, chunk.to)
        : await readInstalls(c, istDay(chunk.from), istDay(chunk.to));
      this.zone.run(() => {
        if (stale()) return;
        this.setRows(s, rows, true);
        chunk.state = 'ready';
        this.ensureOlderDays();
        this.recompute();
      });
    } catch (err) {
      this.zone.run(() => {
        if (stale()) return;
        console.error(`EiFlix KPIs: the older ${s} read failed:`, err);
        // A read the current cards wait for failed: they say so, with Try again. One they don't use (an extra line's days,
        // or a period already left) is forgotten instead, so a later period that needs those days reads them.
        const need = this.needFor(s);
        if (need && need.from.getTime() < chunk.to.getTime() && chunk.from.getTime() < need.to.getTime()) chunk.state = 'failed';
        else this.src[s].chunks = this.src[s].chunks.filter(c => c !== chunk);
        this.recompute();
      });
    }
  }

  private authReady(): Promise<void> {
    const a: any = this.auth;
    return typeof a?.authStateReady === 'function' ? a.authStateReady() : Promise.resolve();
  }

  // ─────────────────────────── view model ───────────────────────────

  /** Source `s` for the current period: in memory, still being read, or failed. */
  private srcState(s: Source): LoadState {
    const st = this.src[s];
    if (st.base !== 'ready') return st.base;
    const need = this.needFor(s);
    if (!need) return 'ready';
    return coverageState(need, st.chunks);
  }

  /** Needs every source in `needs` read; `soft` sources may fail without failing the card (their part goes unknown). */
  private stateFor(needs: Source[], soft: Source[] = []): CardState {
    if (needs.some(s => this.srcState(s) === 'failed')) return 'failed';
    if ([...needs, ...soft].some(s => this.srcState(s) === 'loading')) return 'loading';
    return 'ready';
  }

  get anyFailed(): boolean { return SOURCES.some(s => this.srcState(s) === 'failed'); }

  private recompute(): void {
    const r = periodRange(this.period, this.now);
    const floor = readNeeds(this.period, this.now).watches.getTime();
    // Rows older than the period's floor are left out, so a preset never changes because older days are in memory.
    const loginsReady = this.srcState('logins') === 'ready';
    const phones = phoneByProfile(loginsReady ? this.logins.filter(l => l.at.getTime() >= floor) : []);
    const watches = this.watches.filter(w => w.at.getTime() >= floor);
    const cell = (surface: Bucket, value: string, sub = '', width = 0): Cell =>
      ({ surface, label: surface === 'unknown' ? 'Phone not known' : SURFACE_LABEL[surface], value, sub, width });

    // KPI 2 — sign-ups (the hero: total, platform legend, the area chart)
    {
      const st = this.stateFor(['signups']);
      if (st !== 'ready') { this.cards.signups = blankCard(st); this.signupData = null; }
      else {
        const k = signupsKpi(this.signups, r);
        const shown: Surface[] = k.by.tv ? ['web', 'android', 'ios', 'tv'] : ['web', 'android', 'ios'];
        this.cards.signups = {
          ...blankCard('ready'),
          total: formatCount(k.total),
          unit: 'new accounts',
          cells: shown.map(s => cell(s, formatCount(k.by[s]))),
          unknown: k.by.unknown ? `${formatCount(k.by.unknown)} without a recorded platform` : '',
        };
        this.signupData = signupSeries(this.signups, this.period, this.now);
      }
    }
    // KPI 3 — first video within 24 h
    {
      const st = this.stateFor(['signups', 'watches']);
      if (st !== 'ready') this.cards.firstvideo = blankCard(st);
      else {
        const k = firstVideoKpi(this.signups, watches, r);
        this.cards.firstvideo = k.den === 0
          ? { ...blankCard('empty'), empty: 'No sign-ups in this period yet.' }
          : {
              ...blankCard('ready'),
              total: formatPct(k.pct).replace('%', ''), unit: '%', ring: ringDash(k.pct, RING_R),
              line: line('', `${formatCount(k.num)} of ${formatCount(k.den)}`, ' sign-ups watched within a day'),
              cells: SURFACES.filter(s => k.by[s].den).map(s => cell(s, formatPct(k.by[s].pct))),
              unknown: k.by.unknown.den ? `${formatCount(k.by.unknown.den)} sign-ups without a recorded platform` : '',
            };
      }
    }
    // KPI 4 — avg watch time per active user
    {
      const st = this.stateFor(['watches'], ['logins']);
      if (st !== 'ready') this.cards.avgwatch = blankCard(st);
      else {
        const k = avgWatchKpi(watches, phones, r);
        const shown = SURFACES.filter(s => k.by[s].users);
        const top = Math.max(0, ...shown.map(s => k.by[s].avgSeconds ?? 0));
        const avg = formatMinutes(k.avgSeconds);
        this.cards.avgwatch = k.users === 0
          ? { ...blankCard('empty'), empty: 'Nobody watched a video in this period yet.' }
          : {
              ...blankCard('ready'),
              total: avg.replace(/ min$/, ''), unit: / min$/.test(avg) ? 'min' : '',
              extra: line('across ', `${formatCount(k.users)} active users`, ' (watched at least one video)'),
              cells: shown.map(s => cell(s, formatMinutes(k.by[s].avgSeconds), `${formatCount(k.by[s].users)} ${k.by[s].users === 1 ? 'user' : 'users'}`,
                top ? ((k.by[s].avgSeconds ?? 0) / top) * 90 : 0)),
              unknown: k.by.unknown.users ? this.phoneUnknownText(k.by.unknown.users, 'app watcher') : '',
            };
      }
    }
    // KPI 5 — completion
    {
      const st = this.stateFor(['watches'], ['logins']);
      if (st !== 'ready') this.cards.completion = blankCard(st);
      else {
        const k = completionKpi(watches, phones, r);
        this.cards.completion = k.den === 0
          ? { ...blankCard('empty'), empty: 'No plays in this period yet.' }
          : {
              ...blankCard('ready'),
              total: formatPct(k.pct).replace('%', ''), unit: '%', ring: ringDash(k.pct, RING_R),
              line: line('of ', `${formatCount(k.den)} plays`, ` reached 90% · median ${formatPct(k.median)}`),
              extra: line('Average watched: ', formatPct(k.average), ' of a video'),
              cells: SURFACES.filter(s => k.by[s].den).map(s => cell(s, formatPct(k.by[s].pct))),
              unknown: k.by.unknown.den ? this.phoneUnknownText(k.by.unknown.den, 'app play') : '',
            };
      }
    }
    // KPI 8 — Day-7 retention
    {
      const st = this.stateFor(['signups', 'watches']);
      if (isTodayOnly(this.period, this.now)) {
        this.cards.retention = { ...blankCard('empty'), none: 'n/a', empty: 'Too soon to tell for Today. Pick Last 7 days or Last 30 days.' };
      }
      else if (st !== 'ready') this.cards.retention = blankCard(st);
      else {
        const k = retentionKpi(this.signups, watches, r);
        const joined = formatDayRange(istDay(k.cohort.start), istDay(k.cohort.end));
        this.cards.retention = k.den === 0
          ? { ...blankCard('empty'), empty: 'Nobody signed up in the week before this period.' }
          : {
              ...blankCard('ready'),
              total: formatPct(k.pct).replace('%', ''), unit: '%', ring: ringDash(k.pct, RING_R),
              line: line('', `${formatCount(k.num)} of ${formatCount(k.den)}`, ` who joined ${joined} came back on days 7–13`),
              cells: SURFACES.filter(s => k.by[s].den).map(s => cell(s, formatPct(k.by[s].pct))),
              unknown: k.by.unknown.den ? `${formatCount(k.by.unknown.den)} sign-ups without a recorded platform` : '',
            };
      }
    }
    // KPI 1 — installs (store reports; the window ends on the latest day both stores have reported)
    {
      const st = this.stateFor(['installs']);
      if (st !== 'ready') { this.cards.installs = blankCard(st); this.installsData = null; }
      else {
        const k = installsKpi(this.installs, this.period, this.now);
        if (!k) { this.cards.installs = { ...blankCard('empty'), empty: 'No store numbers yet.' }; this.installsData = null; }
        else {
          const shifted = k.through !== periodDays(this.period, this.now).to;
          const change = this.extraReady('installs') ? installsChange(this.installs, k) : null;
          const rate = this.extraReady('signups') ? installsSignupRate(this.signups, k) : null;
          this.cards.installs = {
            ...blankCard('ready'),
            total: formatCount(k.total),
            line: line('Play Store + App Store · ', formatDayRange(k.from, k.through),
              shifted ? (k.from === k.through ? ', the latest day both reported' : ', to the latest day both reported') : ''),
            cells: [cell('android', formatCount(k.android)), cell('ios', formatCount(k.ios))],
            tv: cell('tv', formatCount(k.tv)),
            change: change && { ...formatChange(change.pct), vs: change.days === 1 ? 'vs the day before' : `vs previous ${change.days} days` },
            rate: rate && line('', formatPct(rate.pct), ` of installs signed up · ${formatCount(rate.signups)} app ${rate.signups === 1 ? 'sign-up' : 'sign-ups'}`),
          };
          this.installsData = installsDaily(this.installs, k);
        }
      }
    }
    // Free → Paid conversion (the operations dashboard's "New Users to Paid" ÷ the period's sign-ups)
    {
      const st = this.stateFor(['paid', 'signups']);
      if (st !== 'ready') this.cards.paid = blankCard(st);
      else {
        const k = paidKpi(this.paid, this.signups, r);
        const shown: Surface[] = k.by.tv ? ['web', 'android', 'ios', 'tv'] : ['web', 'android', 'ios'];
        this.cards.paid = !k.paid && !k.signups
          ? { ...blankCard('empty'), empty: 'No sign-ups, and nobody moved to paid, in this period yet.' }
          : {
              ...blankCard('ready'),
              total: formatPct(k.pct).replace('%', ''), unit: k.pct === null ? '' : '%',
              line: line('', `${formatCount(k.paid)} new ${k.paid === 1 ? 'user' : 'users'}`,
                ` moved to paid · ${k.signups ? formatCount(k.signups) : 'no'} ${k.signups === 1 ? 'sign-up' : 'sign-ups'} in the same period`),
              cells: k.paid ? shown.map(s => cell(s, formatCount(k.by[s]))) : [], cellsLabel: 'Where they signed up:',
              unknown: k.by.unknown ? `${formatCount(k.by.unknown)} without a recorded platform` : '',
            };
      }
    }
    // Master Class purchases (the operations dashboard's captured payments)
    {
      const st = this.stateFor(['payments']);
      if (st !== 'ready') this.cards.masterclass = blankCard(st);
      else {
        const k = masterclassKpi(this.payments, r);
        this.cards.masterclass = !k.purchases
          ? { ...blankCard('empty'), empty: 'No Master Class purchases in this period yet.' }
          : {
              ...blankCard('ready'),
              total: formatCount(k.purchases), unit: k.purchases === 1 ? 'purchase' : 'purchases',
              // paise kept, exactly as the operations card shows them
              line: line('', '₹' + k.rupees.toLocaleString('en-IN'), ` in total · ${formatCount(k.buyers)} ${k.buyers === 1 ? 'buyer' : 'buyers'}`),
            };
      }
    }
    // KPI 6 — top videos
    {
      const st = this.stateFor(['watches'], ['logins']);
      if (st !== 'ready') this.top = { state: st, rows: [] };
      else {
        const rows = topVideos(watches, phones, r, this.topBy);
        const max = Math.max(0, ...rows.map(v => v.seconds));
        const order: Bucket[] = ['web', 'android', 'ios', 'tv', 'unknown'];
        const name = (b: Bucket) => (b === 'unknown' ? 'Phone not known' : SURFACE_LABEL[b]);
        this.top = {
          state: rows.length ? 'ready' : 'empty',
          rows: rows.map((v, i) => ({
            ...v,
            watch: formatHours(v.seconds),
            split: order.filter(b => v.bySeconds[b] > 0).map(b => `${name(b)} ${formatHours(v.bySeconds[b])}`).join(' · '),
            segs: order.filter(b => v.bySeconds[b] > 0).map(b => ({
              surface: b,
              width: `${(max ? (v.bySeconds[b] / max) * 100 : 0).toFixed(2)}%`,
              label: name(b),
              time: formatHours(v.bySeconds[b]),
            })),
            completionText: formatPct(v.completion),
            lengthText: v.length === null ? '' : formatLength(v.length),
            ring: ringDash(v.completion, MINI_RING_R),
            thumb: i % 5,
          })),
        };
      }
    }
    this.drawCharts();
  }

  private phoneUnknownText(n: number, what: string): string {
    const noun = n === 1 ? what : what + 's';
    return this.srcState('logins') === 'failed'
      ? `Android / iPhone not split: the app login read failed (${formatCount(n)} ${noun})`
      : `${formatCount(n)} ${noun} with no app login on record: phone not known`;
  }

  get topSub(): string {
    return `${this.rangeShort} · top 10${this.topBy === 'completion' ? ' · at least 5 plays' : ''}`;
  }

  // ─────────────────────────── custom range ───────────────────────────

  get rangeCheck() { return checkRange(this.draftFrom, this.draftTo, this.earliest, this.today); }

  toggleRange(): void {
    if (this.rangeOpen) { this.closeRange(true); return; }
    this.today = istDay(this.now);
    this.earliest = earliestDay(this.now);
    this.earliestText = formatDayLong(this.earliest);
    const qp = quickPicks(this.now);
    this.picks = { '14d': qp[0], month: qp[1], lastmonth: qp[2], '3m': qp[3] };
    const d = periodDays(this.period, this.now);
    this.draftFrom = d.from < this.earliest ? this.earliest : d.from;
    this.draftTo = d.to;
    this.stage = 'from';
    this.focusDay = this.draftFrom;
    this.leftMonth = leftMonthFor(this.draftFrom, this.earliest, this.today, 'left');
    this.buildCalendar();
    this.rangeOpen = true;
    if (!this.isBrowser) return;
    this.stopListening();
    this.unlisten.push(
      this.renderer.listen('document', 'mousedown', (e: MouseEvent) => {
        const t = e.target as Node | null;
        if (!t || this.rangePop?.nativeElement.contains(t) || this.customBtn?.nativeElement.contains(t)) return;
        this.zone.run(() => this.closeRange(false));
      }),
      this.renderer.listen('document', 'keydown', (e: KeyboardEvent) => {
        if (e.key === 'Escape') this.zone.run(() => this.closeRange(true));
      }),
      // Tabbing out of the dialog closes it, so focus never sits on a control hidden under it (review fix).
      this.renderer.listen('document', 'focusin', (e: FocusEvent) => {
        const t = e.target as Node | null;
        if (!t || this.rangePop?.nativeElement.contains(t) || this.customBtn?.nativeElement.contains(t)) return;
        this.zone.run(() => this.closeRange(false));
      }),
    );
    setTimeout(() => this.rangePop?.nativeElement.querySelector<HTMLElement>('button:not([disabled])')?.focus());
  }

  closeRange(returnFocus = true): void {
    if (!this.rangeOpen) return;
    this.rangeOpen = false;
    this.stopListening();
    if (returnFocus && this.isBrowser) setTimeout(() => this.customBtn?.nativeElement.focus());
  }

  private stopListening(): void {
    this.unlisten.forEach(u => u());
    this.unlisten = [];
  }

  applyRange(): void {
    if (!this.rangeCheck.ok) return;
    const next: CustomPeriod = { from: this.draftFrom, to: this.draftTo };
    this.closeRange(true);
    const cur = this.period;
    if (isCustom(cur) && cur.from === next.from && cur.to === next.to) return;
    this.period = next;
    this.periodChanged();
  }

  quick(key: QuickKey): void {
    const p = this.picks?.[key];
    if (!p) return;
    this.draftFrom = p.from;
    this.draftTo = p.to;
    this.stage = 'from';
    this.focusDay = p.from;
    this.leftMonth = leftMonthFor(p.from, this.earliest, this.today, 'left');
    this.buildCalendar();
  }
  isQuick(key: QuickKey): boolean {
    const p = this.picks?.[key];
    return !!p && p.from === this.draftFrom && p.to === this.draftTo;
  }

  pick(day: string): void {
    const next = pickDay({ from: this.draftFrom, to: this.draftTo, stage: this.stage }, day);
    this.draftFrom = next.from;
    this.draftTo = next.to;
    this.stage = next.stage;
    this.focusDay = day;
    this.buildCalendar();
  }

  /** Arrow keys, Home / End (week) and Page Up / Down (month) move the calendar's focus, within the allowed span. */
  onCalKey(e: KeyboardEvent, day: string): void {
    const wd = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;   // Mon = 0
    const month = (n: number): string => {
      const i = monthIndex(day) + n;
      const { year, month: m } = fromMonthIndex(i);
      return ymd(year, m, Math.min(+day.slice(8, 10), daysInMonth(year, m)));
    };
    const moves: Record<string, () => string> = {
      ArrowLeft: () => addDays(day, -1), ArrowRight: () => addDays(day, 1),
      ArrowUp: () => addDays(day, -7), ArrowDown: () => addDays(day, 7),
      Home: () => addDays(day, -wd), End: () => addDays(day, 6 - wd),
      PageUp: () => month(-1), PageDown: () => month(1),
    };
    const move = moves[e.key];
    if (!move) return;
    e.preventDefault();
    let next = move();
    if (next < this.earliest) next = this.earliest;
    if (next > this.today) next = this.today;
    this.focusDay = next;
    const mi = monthIndex(next);
    if (mi < this.leftMonth || mi > this.leftMonth + 1) {
      this.leftMonth = leftMonthFor(next, this.earliest, this.today, mi < this.leftMonth ? 'left' : 'right');
    }
    this.buildCalendar();
    this.focusInPop(`[data-testid="ekd-cal-day"][data-day="${next}"]`);
  }

  private focusInPop(selector: string): void {
    if (!this.isBrowser) return;
    setTimeout(() => this.rangePop?.nativeElement.querySelector<HTMLElement>(selector)?.focus());
  }

  onFromInput(v: string): void {
    this.draftFrom = v || '';
    this.stage = 'to';
    if (isDay(v)) this.leftMonth = leftMonthFor(v, this.earliest, this.today, 'left');
    this.buildCalendar();
  }
  onToInput(v: string): void {
    this.draftTo = v || '';
    this.stage = 'from';
    if (isDay(v)) this.leftMonth = leftMonthFor(v, this.earliest, this.today);
    this.buildCalendar();
  }

  stepMonth(n: number): void {
    const lo = leftMonthFor(this.earliest, this.earliest, this.today);
    const hi = leftMonthFor(this.today, this.earliest, this.today);
    this.leftMonth = Math.min(hi, Math.max(lo, this.leftMonth + n));
    this.buildCalendar();
    // At the edge of the span the pressed button turns disabled: keep focus in the dialog on the other one.
    if (n < 0 && !this.canPrev) this.focusInPop('[data-testid="ekd-cal-next"]');
    if (n > 0 && !this.canNext) this.focusInPop('[data-testid="ekd-cal-prev"]');
  }

  private buildCalendar(): void {
    const lo = leftMonthFor(this.earliest, this.earliest, this.today);
    const hi = leftMonthFor(this.today, this.earliest, this.today);
    this.canPrev = this.leftMonth > lo;
    this.canNext = this.leftMonth < hi;
    const from = this.draftFrom, to = this.draftTo;
    // The band is drawn only for a range that can be applied (an out-of-span day is shown in its field, not here).
    const ranged = checkRange(from, to, this.earliest, this.today).ok;
    const grids = [this.leftMonth, this.leftMonth + 1].map(i => {
      const { year, month } = fromMonthIndex(i);
      return { key: `${year}-${month}`, m: monthGrid(year, month, this.earliest, this.today) };
    });
    // The one Tab stop: the focused day if it is shown, else From, else the first day that can be picked.
    const shown = grids.flatMap(g => g.m.weeks.flat()).filter((c): c is CalDay => !!c && !c.disabled).map(c => c.day);
    const tabDay = [this.focusDay, from, to].find(d => !!d && shown.includes(d)) ?? shown[0] ?? '';
    this.calMonths = grids.map(({ key, m }) => {
      return {
        key,
        label: m.label,
        weeks: m.weeks.map(w => w.map(c => c && {
          ...c,
          // a day outside the span (typed into a field) is shown struck, never as selected (review fix)
          from: !c.disabled && c.day === from,
          to: !c.disabled && !!to && c.day === to,
          tab: c.day === tabDay ? 0 : -1,
          inside: ranged && c.day > from && c.day < to,
          band: ranged && from < to && (c.day === from || c.day === to),
          aria: `${c.date} ${m.label}`,
        })),
      };
    });
  }

  // ─────────────────────────── template helpers ───────────────────────────

  /** Esc closes an (i) panel (it is shown while its button has focus or the pointer is over it). */
  closeInfo(e: Event): void { (e.target as HTMLElement | null)?.blur?.(); }

  trackCell = (_: number, c: Cell) => c.surface;
  trackVideo = (i: number, v: VideoRow) => v.videoid || v.name || i;
  trackKey = (_: number, x: { key: string }) => x.key;
  trackIndex = (i: number) => i;
  /** The hovered Sign-ups point's tag, or null when nothing (or a point no longer drawn) is hovered. */
  hoverOf(g: AreaGeometry): AreaHover | null {
    return this.hoverKey === null ? null : g.hovers.find(h => h.key === this.hoverKey) ?? null;
  }
  /** The peak's tag hides only while a hover tag would sit on top of it. */
  peakTagHidden(g: AreaGeometry): boolean {
    const h = this.hoverOf(g);
    return !!h && !!g.peak && tagsOverlap(h, g.peak);
  }
  /** A ring at 0% (or with no value) draws nothing: a round line cap would otherwise leave a dot at the top (e2e review 2026-12-09). */
  isZeroRing(dash: string): boolean { return !(parseFloat(dash) > 0); }
  pctWidth(width: number): string { return `${Math.max(0, Math.min(100, width)).toFixed(2)}%`; }
}
