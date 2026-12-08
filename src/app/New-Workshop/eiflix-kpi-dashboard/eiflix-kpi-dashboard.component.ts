// EiFlix KPI dashboard — marketing's numbers (2026-12-07; plan specs/plans/2026-12-07-eiflix-kpi-dashboard.md, mockup
// specs/journals/2026-12-07-eiflix-kpi-dashboard/mockup.html). Totals only, no names, emails or phones.
// READ-ONLY: four reads on open (eiflix-kpi.data.ts; installs added 2026-12-08), each card fills in as soon as its own data is in; switching the
// period recomputes from memory (eiflix-kpi.engine.ts). Hook prefix: ekd.
import { Component, NgZone, OnDestroy, OnInit, PLATFORM_ID, inject } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Auth } from '@angular/fire/auth';
import { Firestore } from '@angular/fire/firestore';
import {
  Bucket, InstallDay, LoginRow, PERIOD_LABEL, Period, SURFACES, SURFACE_LABEL, SignupRow, Surface, WatchRow, VideoRow,
  avgWatchKpi, completionKpi, firstVideoKpi, formatCount, formatDayRange, formatHours, formatMinutes, formatPct,
  installsKpi, istDay, periodRange, phoneByProfile, readWindow, retentionKpi, signupsKpi, topVideos,
} from './eiflix-kpi.engine';
import { readAppLogins, readContext, readInstalls, readSignups, readWatches } from './eiflix-kpi.data';

type LoadState = 'loading' | 'ready' | 'failed';
type Source = 'signups' | 'watches' | 'logins' | 'installs';
type CardState = 'loading' | 'ready' | 'empty' | 'failed';

export interface SplitCell { surface: Surface; label: string; value: string; }
export interface CardVm {
  state: CardState;
  total: string;
  unit: string;
  what: string;
  extra: string;
  split: SplitCell[];
  unknown: string;
  empty: string;
  bar: { surface: Surface; width: number }[];
}
export interface TopVm { state: CardState; rows: Array<VideoRow & { watch: string; split: string; completionText: string }>; }

const blankCard = (state: CardState): CardVm => ({
  state, total: '', unit: '', what: '', extra: '', split: [], unknown: '', empty: '', bar: [],
});

/** What each card counts — the (i) panel, one line each (operator 2026-12-08: "add this explanation … all card tooltip"). */
export const CARD_INFO: Record<'signups' | 'firstvideo' | 'avgwatch' | 'completion' | 'retention' | 'installs' | 'top', string[]> = {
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
    'Median: half of all plays got at least this far into the video.',
    'Website, Android, iPhone and TV: where the video was played.',
  ],
  retention: [
    'The people who signed up in the same period, one week earlier. For Last 7 days: sign-ups from 13 to 7 days ago.',
    'Counted when they played a video 7 to 13 days after signing up.',
    'Website, Android, iPhone and TV: where they signed up.',
    'The newest of those sign-ups can still come back, so the number can still go up.',
  ],
  installs: [
    'New installs, from the Google Play and App Store reports (not from the app).',
    'Android: Google Play\'s new users, people who installed EiFlix while not having it on any device. Someone who deleted it and installed again counts too; installing on a second device does not.',
    'iPhone: first-time downloads by an Apple ID. Downloading it again is a re-download, not a new install.',
    'Total = Android + iPhone. TV (the Android TV app) is shown on its own. The website has no installs.',
    'The stores report late (Google Play about 4 days, Apple about 1), so the period is the same number of days, ending on the last day both have reported. Today shows that day.',
    'App updates are never counted.',
    'An install is not a sign-up: someone can install the app and never create an account.',
  ],
  top: [
    'The 10 videos with the most time played in the period.',
    'By completion: the 10 with the highest share of plays that reached 90%, among videos with at least 5 plays.',
    'Watch time is time actually played; the small line shows where it was played.',
    'Viewers: different people. Plays: viewings, so one person can play a video more than once.',
  ],
};

@Component({
  selector: 'app-eiflix-kpi-dashboard',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './eiflix-kpi-dashboard.component.html',
  styleUrl: './eiflix-kpi-dashboard.component.css',
})
export class EiflixKpiDashboardComponent implements OnInit, OnDestroy {
  private readonly auth = inject(Auth);
  private readonly firestore = inject(Firestore);
  private readonly zone = inject(NgZone);
  private readonly platformId = inject(PLATFORM_ID);

  readonly periods: Period[] = ['today', '7d', '30d'];
  readonly periodLabel = PERIOD_LABEL;
  readonly surfaces = SURFACES;
  readonly surfaceLabel = SURFACE_LABEL;
  readonly info = CARD_INFO;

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
  state: Record<Source, LoadState> = { signups: 'loading', watches: 'loading', logins: 'loading', installs: 'loading' };
  private loadToken = 0;
  private destroyed = false;

  cards: Record<'signups' | 'firstvideo' | 'avgwatch' | 'completion' | 'retention' | 'installs', CardVm> = {
    signups: blankCard('loading'), firstvideo: blankCard('loading'), avgwatch: blankCard('loading'),
    completion: blankCard('loading'), retention: blankCard('loading'), installs: blankCard('loading'),
  };
  top: TopVm = { state: 'loading', rows: [] };

  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    void this.load();
  }
  ngOnDestroy(): void { this.destroyed = true; }

  get periodText(): string { return this.periodLabel[this.period]; }

  setPeriod(p: Period): void {
    if (this.period === p) return;
    this.period = p;
    this.recompute();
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

  private async load(onlyFailed = false): Promise<void> {
    const token = ++this.loadToken;
    const which: Source[] = (['signups', 'watches', 'logins', 'installs'] as Source[]).filter(s => !onlyFailed || this.state[s] === 'failed');
    if (!onlyFailed) this.now = new Date();
    which.forEach(s => (this.state[s] = 'loading'));
    this.recompute();
    let ctx;
    try {
      await this.authReady();
      const idToken = await this.auth.currentUser?.getIdToken();
      ctx = readContext(this.firestore.app, idToken || '');
    } catch (err) {
      console.error('EiFlix KPIs: could not start the reads:', err);
      which.forEach(s => (this.state[s] = 'failed'));
      this.recompute();
      return;
    }
    const { watchFrom, signupFrom } = readWindow(this.now);
    const to = new Date(this.now.getTime() + 60_000);   // a session flushed while the page opened still counts
    const run = <T>(s: Source, read: () => Promise<T[]>, keep: (rows: T[]) => void) => read().then(
      rows => this.zone.run(() => {
        if (token !== this.loadToken || this.destroyed) return;
        keep(rows);
        this.state[s] = 'ready';
        this.updatedAt = new Date();
        this.recompute();
      }),
      err => this.zone.run(() => {
        if (token !== this.loadToken || this.destroyed) return;
        console.error(`EiFlix KPIs: the ${s} read failed:`, err);
        this.state[s] = 'failed';
        this.recompute();
      }),
    );
    const jobs: Promise<unknown>[] = [];
    if (which.includes('signups')) jobs.push(run('signups', () => readSignups(ctx!, signupFrom, to), r => (this.signups = r)));
    if (which.includes('watches')) jobs.push(run('watches', () => readWatches(ctx!, watchFrom, to), r => (this.watches = r)));
    if (which.includes('logins')) jobs.push(run('logins', () => readAppLogins(ctx!, watchFrom, to), r => (this.logins = r)));
    // Installs: 40 days back covers 30 days ending on the stores' latest day (they report 1–4 days late).
    if (which.includes('installs')) jobs.push(run('installs', () => readInstalls(ctx!, istDay(this.now, 40)), r => (this.installs = r)));
    await Promise.all(jobs);
  }

  private authReady(): Promise<void> {
    const a: any = this.auth;
    return typeof a?.authStateReady === 'function' ? a.authStateReady() : Promise.resolve();
  }

  // ─────────────────────────── view model ───────────────────────────

  /** Needs every source in `needs` read; `soft` sources may fail without failing the card (their part goes unknown). */
  private stateFor(needs: Source[], soft: Source[] = []): CardState {
    if (needs.some(s => this.state[s] === 'failed')) return 'failed';
    if ([...needs, ...soft].some(s => this.state[s] === 'loading')) return 'loading';
    return 'ready';
  }

  get anyFailed(): boolean { return (Object.keys(this.state) as Source[]).some(s => this.state[s] === 'failed'); }

  private recompute(): void {
    const r = periodRange(this.period, this.now);
    const phones = phoneByProfile(this.state.logins === 'ready' ? this.logins : []);
    const cell = (surface: Surface, value: string): SplitCell => ({ surface, label: SURFACE_LABEL[surface], value });

    // KPI 2 — sign-ups
    {
      const st = this.stateFor(['signups']);
      if (st !== 'ready') this.cards.signups = blankCard(st);
      else {
        const k = signupsKpi(this.signups, r);
        this.cards.signups = {
          ...blankCard('ready'),
          total: formatCount(k.total),
          what: `New accounts · ${this.periodText.toLowerCase()}`,
          split: SURFACES.map(s => cell(s, formatCount(k.by[s]))),
          unknown: k.by.unknown ? `${formatCount(k.by.unknown)} without a recorded platform` : '',
          bar: k.total ? SURFACES.map(s => ({ surface: s, width: (k.by[s] / k.total) * 100 })) : [],
        };
      }
    }
    // KPI 3 — first video within 24 h
    {
      const st = this.stateFor(['signups', 'watches']);
      if (st !== 'ready') this.cards.firstvideo = blankCard(st);
      else {
        const k = firstVideoKpi(this.signups, this.watches, r);
        this.cards.firstvideo = k.den === 0
          ? { ...blankCard('empty'), empty: 'No sign-ups in this period yet.' }
          : {
              ...blankCard('ready'),
              total: formatPct(k.pct).replace('%', ''), unit: '%',
              what: `${formatCount(k.num)} of ${formatCount(k.den)} sign-ups watched within a day`,
              split: SURFACES.map(s => cell(s, k.by[s].den ? formatPct(k.by[s].pct) : '—')),
              unknown: k.by.unknown.den ? `${formatCount(k.by.unknown.den)} sign-ups without a recorded platform` : '',
            };
      }
    }
    // KPI 4 — avg watch time per active user
    {
      const st = this.stateFor(['watches'], ['logins']);
      if (st !== 'ready') this.cards.avgwatch = blankCard(st);
      else {
        const k = avgWatchKpi(this.watches, phones, r);
        this.cards.avgwatch = k.users === 0
          ? { ...blankCard('empty'), empty: 'Nobody watched a video in this period yet.' }
          : {
              ...blankCard('ready'),
              total: formatMinutes(k.avgSeconds).replace(/ min$/, ''), unit: / min$/.test(formatMinutes(k.avgSeconds)) ? 'min' : '',
              extra: `${formatCount(k.users)} active users · watched at least one video`,
              split: SURFACES.map(s => cell(s, k.by[s].users ? `${formatMinutes(k.by[s].avgSeconds)} · ${formatCount(k.by[s].users)} users` : '—')),
              unknown: k.by.unknown.users ? this.phoneUnknownText(k.by.unknown.users, 'app watcher') : '',
            };
      }
    }
    // KPI 5 — completion
    {
      const st = this.stateFor(['watches'], ['logins']);
      if (st !== 'ready') this.cards.completion = blankCard(st);
      else {
        const k = completionKpi(this.watches, phones, r);
        this.cards.completion = k.den === 0
          ? { ...blankCard('empty'), empty: 'No plays in this period yet.' }
          : {
              ...blankCard('ready'),
              total: formatPct(k.pct).replace('%', ''), unit: '%',
              what: `of ${formatCount(k.den)} plays reached 90% of the video · median ${formatPct(k.median)}`,
              split: SURFACES.map(s => cell(s, k.by[s].den ? formatPct(k.by[s].pct) : '—')),
              unknown: k.by.unknown.den ? this.phoneUnknownText(k.by.unknown.den, 'app play') : '',
            };
      }
    }
    // KPI 8 — Day-7 retention
    {
      const st = this.stateFor(['signups', 'watches']);
      if (st !== 'ready') this.cards.retention = blankCard(st);
      else {
        const k = retentionKpi(this.signups, this.watches, r);
        this.cards.retention = k.den === 0
          ? { ...blankCard('empty'), empty: 'Nobody signed up in the week before this period.' }
          : {
              ...blankCard('ready'),
              total: formatPct(k.pct).replace('%', ''), unit: '%',
              what: `came back and watched 7–13 days after signing up · ${formatCount(k.num)} of ${formatCount(k.den)}`,
              split: SURFACES.map(s => cell(s, k.by[s].den ? formatPct(k.by[s].pct) : '—')),
              unknown: k.by.unknown.den ? `${formatCount(k.by.unknown.den)} sign-ups without a recorded platform` : '',
            };
      }
    }
    // KPI 1 — installs (store reports; the period ends on the latest day both stores have reported)
    {
      const st = this.stateFor(['installs']);
      if (st !== 'ready') this.cards.installs = blankCard(st);
      else {
        const k = installsKpi(this.installs, this.period, this.now);
        this.cards.installs = !k
          ? { ...blankCard('empty'), empty: 'No store numbers yet.' }
          : {
              ...blankCard('ready'),
              total: formatCount(k.total),
              what: `Android + iPhone · ${formatDayRange(k.from, k.through)}`,
              split: [cell('web', '—'), cell('android', formatCount(k.android)), cell('ios', formatCount(k.ios)), cell('tv', formatCount(k.tv))],
              bar: k.total ? [{ surface: 'android', width: (k.android / k.total) * 100 }, { surface: 'ios', width: (k.ios / k.total) * 100 }] : [],
            };
      }
    }
    // KPI 6 — top videos
    {
      const st = this.stateFor(['watches'], ['logins']);
      if (st !== 'ready') this.top = { state: st, rows: [] };
      else {
        const rows = topVideos(this.watches, phones, r, this.topBy);
        this.top = {
          state: rows.length ? 'ready' : 'empty',
          rows: rows.map(v => ({
            ...v,
            watch: formatHours(v.seconds),
            split: (Object.keys(v.bySeconds) as Bucket[])
              .filter(b => v.bySeconds[b] > 0)
              .map(b => `${b === 'unknown' ? 'Phone not known' : SURFACE_LABEL[b]} ${formatHours(v.bySeconds[b])}`)
              .join(' · '),
            completionText: formatPct(v.completion),
          })),
        };
      }
    }
  }

  private phoneUnknownText(n: number, what: string): string {
    const noun = n === 1 ? what : what + 's';
    return this.state.logins === 'failed'
      ? `Android / iPhone not split: the app login read failed (${formatCount(n)} ${noun})`
      : `${formatCount(n)} ${noun} with no app login on record: phone not known`;
  }

  /** Esc closes an (i) panel (it is shown while its button has focus or the pointer is over it). */
  closeInfo(e: Event): void { (e.target as HTMLElement | null)?.blur?.(); }

  trackSurface = (_: number, c: SplitCell) => c.surface;
  trackVideo = (i: number, v: VideoRow) => v.videoid || v.name || i;
  barWidth(width: number): string { return `${width.toFixed(2)}%`; }
}
