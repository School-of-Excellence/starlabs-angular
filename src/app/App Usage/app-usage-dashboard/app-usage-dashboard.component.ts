import { Component, ElementRef, OnDestroy, OnInit, ViewChild, computed, effect, inject, signal } from '@angular/core';
import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { FirebaseApp } from '@angular/fire/app';
import { Auth } from '@angular/fire/auth';
import { getFunctions, httpsCallable } from '@angular/fire/functions';
import { AuthguardService } from '../../authguard.service';
import { AppUsageData, LP, Remark } from './app-usage.data';
import * as U from './app-usage.util';

/**
 * App Usage Dashboard — live, read-only (one approved write: notes → participant metadata.remarks).
 * Plan + calculation spec: specs/plans/2026-12-23-app-usage-dashboard.md. e2e hook prefix: `aud`.
 */
type View = 'week' | 'journeys' | 'people' | 'new' | 'report';
interface Query { v: View; j: string; s: string; l: string; q: string; pg: number; so: string; js: string; r: string; }
const BASE: Query = { v: 'week', j: '', s: '', l: 'used', q: '', pg: 1, so: '', js: 'not', r: '' };
const PAGE = 25;

/** Reply of the read-only Cloud Function `appUsageCrashStats` (Crashlytics, Android + iOS, last completed week). */
interface CrashStats {
  weekStart: string; weekEnd: string;
  android: { crashes: number | null; users: number | null; ok: boolean };
  ios: { crashes: number | null; users: number | null; ok: boolean };
  crashes: number | null; users: number | null;
}
interface JRow { j: string; all: number; used: number; month: number; silent: number; noapp: number; not: number; rate: number; [k: string]: number | string; }

@Component({
  selector: 'app-app-usage-dashboard',
  standalone: true,
  imports: [NgTemplateOutlet],
  templateUrl: './app-usage-dashboard.component.html',
  styleUrl: './app-usage-dashboard.component.css',
})
export class AppUsageDashboardComponent implements OnInit, OnDestroy {
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private doc = inject(DOCUMENT);
  private fbApp = inject(FirebaseApp);
  private auth = inject(Auth);
  private authSvc = inject(AuthguardService);
  readonly D = inject(AppUsageData);
  private sub?: Subscription;

  @ViewChild('drawer') drawer?: ElementRef<HTMLDialogElement>;
  @ViewChild('modal') modal?: ElementRef<HTMLDialogElement>;

  readonly U = U;
  readonly GK = U.GK;
  readonly GR = U.GR;
  readonly TARGET = U.TARGET;
  readonly ST = ['Active', 'Non active', 'Discontinued'] as const;
  readonly VIEWS: [View, string][] = [['week', 'This week'], ['journeys', 'Journeys'], ['people', 'People'], ['new', 'Recently onboarded'], ['report', 'Weekly report']];
  readonly JC: [string, string][] = [['all', 'Participants'], ['used', 'Used this week'], ['month', 'Used in 30 days, not this week'], ['silent', 'Registered, no use in 30 days'], ['noapp', 'No app'], ['not', 'Not using']];
  readonly JSORT: [string, string][] = [['not', 'Most people not using it'], ['rate', 'Lowest usage %'], ['noapp', 'Most without the app']];
  readonly RANGES: [string, string][] = [['1', 'This month'], ['3', 'Last 3 months'], ['6', 'Last 6 months'], ['12', 'Last 12 months']];
  readonly MONTHS = [...Array(12).keys()];
  readonly NEWH: [string, string][] = [['all', 'Onboarded'], ['used', 'Used this week'], ['not', 'Not using'], ['month', 'Used in 30 days, not this week'], ['silent', 'Registered, no use'], ['noapp', 'No app']];

  q = signal<Query>({ ...BASE });
  sel = signal<Set<string>>(new Set());
  depth = 0;
  cur = signal<LP | null>(null);
  curOnboarded = signal<number | null | undefined>(undefined);
  walk: string[] = [];
  modalKind = signal<'' | 'send' | 'crash'>('');
  toastMsg = signal('');
  copyLabel = signal('Copy report');
  noteBusy = signal(false);
  private toastT?: ReturnType<typeof setTimeout>;
  private searchT?: ReturnType<typeof setTimeout>;
  private me = '';

  /** people behind the current list (loaded on demand) */
  people = signal<LP[]>([]);
  peopleState = signal<'idle' | 'loading' | 'ready'>('idle');
  rangeState = signal<'idle' | 'loading' | 'ready'>('idle');
  private tick = signal(0); // bump after async look-ups mutate people (last opened)

  constructor() {
    // load the list behind the current People view
    effect(() => {
      const q = this.q(); this.D.ver();
      if (q.v !== 'people' || this.D.state() !== 'ready') return;
      const key = `${q.l}|${q.j}|${q.s}|${q.r}`;
      if (this.listKey === key) return;
      this.listKey = key;
      this.peopleState.set('loading');
      this.D.list(q.l, q.j, q.s, q.r).then(ps => { if (this.listKey === key) { this.people.set(ps); this.peopleState.set('ready'); } });
    });
    // last opened for the 25 rows on the page
    effect(() => {
      const v = this.page().v;
      if (v.some(p => p.last == null && !(p as any)._looked)) this.D.fillLastOpened(v).then(() => this.tick.update(t => t + 1));
    });
    // onboarding range (box 10): current month first, other ranges on demand
    effect(() => {
      const q = this.q();
      const r = q.v === 'new' ? q.r || '1' : q.r;
      if (!r || this.D.state() !== 'ready' || this.D.range?.r === r) return;
      this.rangeState.set('loading');
      this.D.loadRange(r).then(() => this.rangeState.set('ready'));
    });
  }
  private listKey = '';

  // ---------------------------------------------------------------- lifecycle
  ngOnInit(): void {
    this.loadFonts();
    this.D.load();
    this.loadCrashes();
    this.sub = this.route.queryParamMap.subscribe(m => {
      const prev = this.q().v, next = this.parse(m);
      if (prev !== 'people' || next.v !== 'people') this.sel.set(new Set());
      this.q.set(next);
    });
  }
  ngOnDestroy(): void { this.sub?.unsubscribe(); }

  private loadFonts(): void {
    const id = 'aud-fonts';
    if (this.doc.getElementById(id)) return;
    const l = this.doc.createElement('link');
    l.id = id; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700;12..96,800&family=Figtree:wght@400;500;600;700&display=swap';
    this.doc.head.appendChild(l);
  }

  // ---------------------------------------------------------------- crashes (box 4)
  crash = signal<{ state: 'loading' | 'ok' | 'na'; data?: CrashStats; why?: string }>({ state: 'loading' });
  private async loadCrashes(): Promise<void> {
    try {
      const call = httpsCallable<{ weeksAgo: number }, CrashStats>(getFunctions(this.fbApp, 'us-central1'), 'appUsageCrashStats');
      const { data } = await call({ weeksAgo: 0 });
      this.crash.set(data.crashes == null ? { state: 'na', data, why: 'Crashlytics did not answer' } : { state: 'ok', data });
    } catch (e: any) {
      this.crash.set({ state: 'na', why: e?.code === 'functions/permission-denied' ? 'Admins only' : 'Not available on this project yet' });
    }
  }

  // ---------------------------------------------------------------- routing state
  private parse(m: ParamMap): Query {
    const o: Query = { ...BASE };
    (Object.keys(BASE) as (keyof Query)[]).forEach(k => { const v = m.get(k); if (v != null) (o as any)[k] = v; });
    o.pg = Math.max(1, +o.pg || 1);
    if (!U.LIST[o.l]) o.l = 'used';
    if (!this.VIEWS.some(v => v[0] === o.v)) o.v = 'week';
    if (!/^(1|3|6|12|M\d|M1[01])$/.test(o.r)) o.r = '';
    if (!(this.ST as readonly string[]).includes(o.s)) o.s = '';
    return o;
  }
  go(patch: Partial<Query>, replace = false): void {
    const next = { ...this.q(), ...patch };
    const params: Record<string, string | number> = {};
    (Object.keys(next) as (keyof Query)[]).forEach(k => { const v = next[k]; if (v !== '' && String(v) !== String(BASE[k])) params[k] = v as string | number; });
    if (!replace) this.depth++;
    this.router.navigate([], { relativeTo: this.route, queryParams: params, replaceUrl: replace });
    if (!replace) window.scrollTo(0, 0);
  }

  // ---------------------------------------------------------------- counts
  ready(): boolean { return this.D.state() === 'ready'; }
  journeys(): string[] { this.D.ver(); return this.D.journeys; }
  /** count of list l; j/s default to the current filters */
  c(l: string, j?: string, s?: string, r = ''): number {
    this.D.ver();
    const q = this.q();
    return this.D.count(l, j ?? q.j, s ?? q.s, r);
  }
  f = U.f; pct = U.pct; pc1 = U.pc1; rName = U.rName; mon = U.mon; ago = U.ago; day = U.day;
  label(l: string): string { return U.LIST[l]; }
  scope(): string { const q = this.q(); return q.j || q.s ? `${q.j || 'All journeys'}${q.s ? ', ' + q.s + ' customers' : ''}` : 'all participants'; }
  isoWhen(iso: string): string { return U.when(Date.parse(iso)); }
  weekText(): string { const w = this.D.week; return `${U.when(w.S)} to ${U.when(w.E)} IST`; }

  // Box 1–3
  week = computed(() => {
    const q = this.q(); this.D.ver();
    const fl = !!(q.j || q.s);
    const T = this.c('all'), G = Object.fromEntries(U.GK.map(g => [g, this.c(g)])) as Record<U.Group, number>;
    const gap = U.TARGET - G.used, as = q.s || 'Active';
    const aw = ({ Active: 'Active customers', 'Non active': 'Non active customers', Discontinued: 'Discontinued customers' } as Record<string, string>)[as];
    const acts = ([
      ['month', `${aw} slipped this week`, fl || gap <= 0 ? 'They used the app in the last 30 days, so they are the easiest to bring back.' : `They used the app in the last 30 days. If ${gap} of them come back, you reach ${U.TARGET}.`],
      ['silent', `${aw} with no app use in 30 days`, 'They are registered but stopped opening the app. Give a strong reason, or call.'],
      ['noapp', `${aw} without the app`, 'Push cannot reach them. Use WhatsApp or a call.'],
    ] as [U.Group, string, string][]).filter(x => this.c(x[0], q.j, as));
    return { fl, T, G, gap, as, acts };
  });
  // Box 6: journeys with the most people not using the app (count, with %)
  notUsing = computed(() => {
    this.q(); this.D.ver();
    const r = this.journeys().map(j => { const N = this.c('all', j), u = this.c('used', j); return { j, N, not: N - u, p: N ? (N - u) / N : 0 }; })
      .filter(x => x.not > 0).sort((a, b) => b.not - a.not || b.N - a.N).slice(0, 7);
    const m = Math.max(1, ...r.map(x => x.not));
    return r.map(x => ({ ...x, w: x.not / m }));
  });

  // Box 7: journeys table (all journeys, nothing hidden)
  journeyRows = computed(() => {
    const q = this.q(); this.D.ver();
    const r: JRow[] = this.journeys().map(j => {
      const o = { j } as JRow;
      ['all', ...U.GK].forEach(k => (o[k] = this.c(k, j)));
      o.not = o.all - o.used; o.rate = o.all ? o.used / o.all : 0;
      return o;
    }).filter(o => o.all && (!q.j || o.j === q.j));
    const low = q.js === 'rate', key = this.JC.some(x => x[0] === q.js) || low ? q.js : 'not';
    r.sort((a, b) => (low ? a.rate - b.rate : (b[key] as number) - (a[key] as number)));
    return { rows: r, key };
  });
  segTitle(o: JRow): string { return U.GK.map(g => U.GR[g][0] + ': ' + U.pct(o[g] as number, o.all)).join('\n'); }

  // Box 8: people
  rows = computed(() => {
    const q = this.q(), qq = q.q.trim().toLowerCase(); this.tick();
    const list = this.people().filter(p => !qq || p.n.toLowerCase().includes(qq) || p.email.toLowerCase().includes(qq));
    const k = (q.so || (this.isNot() || ['used', 'month', 'd30', 'h24', 'new'].includes(q.l) ? 'd' : 'n')).replace('-', ''), m = q.so.startsWith('-') ? -1 : 1;
    const by: Record<string, (p: LP) => string | number> = { n: p => p.n.toLowerCase(), j: p => p.j, s: p => this.ST.indexOf(p.s), d: p => -(p.last ?? -1), ob: p => -(p.ob ?? 0) };
    const g = by[k] || by['n'];
    return [...list].sort((a, b) => { const x = g(a), y = g(b); return (x < y ? -1 : x > y ? 1 : a.n.localeCompare(b.n)) * m; });
  });
  page = computed(() => {
    const r = this.rows(), pages = Math.max(1, Math.ceil(r.length / PAGE)), pg = Math.min(this.q().pg, pages);
    return { pg, pages, v: r.slice((pg - 1) * PAGE, pg * PAGE), from: (pg - 1) * PAGE + 1, to: Math.min(pg * PAGE, r.length) };
  });
  isNot(): boolean { return ['not', 'month', 'silent', 'noapp'].includes(this.q().l); }
  sortOn(k: string): boolean { return (this.q().so || '').replace('-', '') === k; }
  sortDir(): string { return this.q().so.startsWith('-') ? 'descending' : 'ascending'; }
  allSel(): boolean { const v = this.page().v, s = this.sel(); return !!v.length && v.every(p => s.has(p.id)); }

  // Box 10: recently onboarded
  onboarded = computed(() => {
    const q = this.q(); this.D.ver();
    const r = q.r || '1', loaded = this.D.range?.r === r;
    const G = Object.fromEntries(U.GK.map(g => [g, loaded ? this.c(g, q.j, q.s, r) : 0])) as Record<U.Group, number>;
    const T = loaded ? this.c('all', q.j, q.s, r) : 0;
    const span = r[0] === 'M' ? [+r.slice(1)] : this.MONTHS.slice(0, +r);
    const months = span.map(n => {
      const ps = loaded ? this.D.range!.people.filter(p => p.mo === n && (!q.j || p.j === q.j) && (!q.s || p.s === q.s)) : [];
      const o: Record<string, number> = { all: ps.length, used: ps.filter(p => p.g === 'used').length };
      o['not'] = o['all'] - o['used']; U.GK.forEach(g => (o[g] = ps.filter(p => p.g === g).length));
      return { n, m: 'M' + n, o };
    });
    return { r, G, T, one: r[0] === 'M' ? r : '', months, loaded };
  });

  // Weekly report (automatic)
  prio = computed(() => {
    this.D.ver();
    const r = this.journeys().map(j => ({ j, a: this.c('all', j, ''), u: this.c('used', j, ''), x: this.c('noapp', j, ''), n: this.c('not', j, '') })).filter(o => o.a >= 50);
    const t: { j: string; s: string }[] = [];
    const add = (o: { j: string } | undefined, s: string) => { if (o && !t.some(x => x.j === o.j)) t.push({ j: o.j, s }); };
    const m = [...r].sort((a, b) => b.x - a.x)[0];
    if (m) add(m, `${U.f(m.x)} do not have the app, the most of any journey. ${U.f(m.n)} did not use it this week.`);
    [...r].filter(o => o.a > o.x).sort((a, b) => a.u / a.a - b.u / b.a).forEach(o => { if (t.length < 3) add(o, `${o.u ? 'Only ' + o.u : 'None'} of ${o.a} used it this week (${U.pct(o.u, o.a)}).`); });
    return t;
  });
  qa = computed((): [string, string][] => {
    this.D.ver(); this.crash();
    const c = (l: string) => this.c(l, '', ''), st = (l: string) => this.ST.map(s => `${s} ${U.f(this.c(l, '', s))}`).join(', '), T = c('all');
    const most = [...this.journeys()].sort((a, b) => this.c('noapp', b, '') - this.c('noapp', a, ''))[0];
    const cr = this.crash();
    return [
      ['Is the app live and accessible?', `Yes. ${U.f(c('h24'))} opened it in the last 24 hours (${U.pc1(c('h24'), T)}): ${st('h24')}.`],
      ['How many unique users this week?', `${U.f(c('used'))} (${U.pc1(c('used'), T)}): ${st('used')}.`],
      ['How many used it in the last 30 days?', `${U.f(c('d30'))} (${U.pc1(c('d30'), T)}): ${st('d30')}.`],
      ['How many new users joined?', this.D.newState() === 'ok' ? `${c('new')} this week (${st('new')}).` : 'Not available yet.'],
      ['How many still do not have the app?', `${U.f(c('noapp'))} (${U.pc1(c('noapp'), T)}): ${st('noapp')}.${most ? ` Most are in ${most} (${U.f(this.c('noapp', most, ''))}).` : ''}`],
      ['Is the app stable?', cr.state === 'ok' ? `${U.f(cr.data!.crashes!)} crashes affecting ${U.f(cr.data!.users!)} users (${U.pc1(cr.data!.users!, c('used'))} of active users).` : 'Crash numbers not available.'],
    ];
  });
  channel = computed(() => {
    const ul = (l: string[]) => `<ul>${l.map(x => `<li>${x}</li>`).join('')}</ul>`;
    const T = this.c('all', '', '');
    return `<p><b>Weekly App Usability Report, ${U.esc(this.weekText())}</b></p>` +
      ul([`<b>Total participants:</b> ${U.f(T)} (${this.ST.map(s => s + ' ' + U.f(this.c('all', '', s))).join(', ')})`, ...this.qa().map(([q, x]) => `<b>${q}</b> ${U.esc(x)}`)]) +
      (this.prio().length ? `<p><b>Priority journeys</b></p>` + ul(this.prio().map(x => `<b>${U.esc(x.j)}:</b> ${U.esc(x.s)}`)) : '');
  });

  // ---------------------------------------------------------------- actions
  tab(v: View): void { this.go({ ...BASE, v, j: v === 'report' ? '' : this.q().j, s: v === 'report' ? '' : this.q().s }); }
  list(l: string, j?: string, s?: string, r = ''): void {
    const q = this.q();
    this.go({ v: 'people', l, j: j ?? q.j, s: s ?? q.s, r, q: '', pg: 1, so: '' });
  }
  openJourney(j: string): void { this.go({ v: 'week', j }); }
  setFilter(k: 'j' | 's' | 'r', v: string): void { this.sel.set(new Set()); this.go({ [k]: v, pg: 1 } as Partial<Query>, true); }
  clear(): void { this.go({ j: '', s: '', pg: 1 }, true); }
  clearPeople(): void { this.go({ j: '', s: '', q: '', pg: 1 }, true); }
  setRange(k: string): void { this.sel.set(new Set()); this.go({ r: k, pg: 1 }, true); }
  setJSort(k: string): void { this.go({ js: k }, true); }
  setList(k: string): void { this.sel.set(new Set()); this.go({ l: k, pg: 1 }, true); }
  sortBy(k: string): void { const so = this.q().so; this.go({ so: so === k ? '-' + k : k, pg: 1 }, true); }
  toPage(pg: number): void { this.go({ pg }, true); window.scrollTo(0, 0); }
  back(): void { this.depth = Math.max(0, this.depth - 1); history.back(); }
  search(v: string): void { clearTimeout(this.searchT); this.searchT = setTimeout(() => { this.sel.set(new Set()); this.go({ q: v, pg: 1 }, true); }, 150); }

  toggleOne(id: string, on: boolean): void { const s = new Set(this.sel()); on ? s.add(id) : s.delete(id); this.sel.set(s); }
  togglePage(on: boolean): void { const s = new Set(this.sel()); this.page().v.forEach(p => (on ? s.add(p.id) : s.delete(p.id))); this.sel.set(s); }
  selectAll(): void { this.sel.set(new Set(this.rows().map(p => p.id))); }
  selectNone(): void { this.sel.set(new Set()); }

  // Box 9: person drawer
  openProfile(id: string): void { this.walk = this.rows().map(p => p.id); this.showPerson(id); }
  showPerson(id: string): void {
    const p = this.rows().find(x => x.id === id) || this.people().find(x => x.id === id);
    if (!p) return;
    this.cur.set(p);
    this.curOnboarded.set(p.ob ?? undefined);
    if (p.ob == null) this.D.onboardedOf(p.id).then(t => { if (this.cur()?.id === id) this.curOnboarded.set(t); });
    if (p.last == null && !(p as any)._looked) this.D.fillLastOpened([p]).then(() => this.tick.update(t => t + 1));
    if (p.remarks === undefined) this.D.loadRemarks(p).then(() => this.tick.update(t => t + 1), e => { console.error('Notes not loaded', e); p.remarks = []; this.tick.update(t => t + 1); });
    const d = this.drawer?.nativeElement;
    if (d && !d.open) d.showModal();
    if (d) d.scrollTop = 0;
  }
  walkIdx(): number { const c = this.cur(); return c ? this.walk.indexOf(c.id) : -1; }
  step(k: number): void { const i = this.walkIdx(); if (i >= 0) this.showPerson(this.walk[i + k]); }
  closeAll(): void { this.drawer?.nativeElement.close(); this.modal?.nativeElement.close(); }
  backdrop(e: MouseEvent): void { if ((e.target as HTMLElement).tagName === 'DIALOG') (e.target as HTMLDialogElement).close(); }

  /** the one approved write: adds a remark, same shape as Participant Intelligence */
  async addNote(ta: HTMLTextAreaElement): Promise<void> {
    const p = this.cur(), note = ta.value.trim();
    if (!p || !note || this.noteBusy()) return;
    this.noteBusy.set(true);
    try {
      if (!this.me) { const uid = this.auth.currentUser?.uid; this.me = uid ? ((await this.authSvc.username(uid)) as any)?.['profileid'] || uid : ''; }
      const r: Remark = await this.D.addNote(p.id, note, this.me);
      p.remarks = [r, ...(p.remarks || [])];
      ta.value = '';
      this.tick.update(t => t + 1);
      this.toast('Note saved');
    } catch (e) {
      console.error('Note not saved', e);
      this.toast('Note not saved. Try again.');
    } finally { this.noteBusy.set(false); }
  }

  openModal(k: 'send' | 'crash'): void { this.modalKind.set(k); this.copyLabel.set('Copy report'); const m = this.modal?.nativeElement; if (m && !m.open) m.showModal(); }

  async copy(rt: HTMLElement): Promise<void> {
    const h = this.channel();
    const text = h.replace(/<li>/g, '• ').replace(/<\/(li|p)>/g, '\n').replace(/<p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
    let ok = false;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([h], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
      ok = true;
    } catch {
      const s = getSelection(), g = document.createRange();
      g.selectNodeContents(rt); s?.removeAllRanges(); s?.addRange(g);
      try { ok = document.execCommand('copy'); } catch { /* ignore */ }
      if (ok) s?.removeAllRanges();
    }
    this.copyLabel.set(ok ? 'Copied. Paste it in the channel' : 'Text selected. Press Cmd or Ctrl + C');
    setTimeout(() => this.copyLabel.set('Copy report'), 4000);
  }
  print(): void { window.print(); }
  downloadWord(): void {
    const t = (h: string[], b: (string | number)[][]) => `<table border="1" cellspacing="0" cellpadding="5" style="border-collapse:collapse;width:100%"><tr>${h.map(x => `<th align="left">${x}</th>`).join('')}</tr>${b.map(x => `<tr>${x.map(y => `<td>${y}</td>`).join('')}</tr>`).join('')}</table>`;
    const line = (j: string, s: string) => { const c = (l: string) => this.c(l, j, s), T = c('all'), z = (l: string) => `${U.f(c(l))} (${U.pct(c(l), T)})`; return [U.f(T), z('used'), z('month'), z('silent'), z('noapp')]; };
    const H = ['Participants', 'Used this week', 'Used in 30 days, not this week', 'Registered, no use in 30 days', 'No app'];
    const html = `<html><head><meta charset="utf-8"><style>body{font-family:Calibri,sans-serif;font-size:11pt}th{background:#DCEFFB}</style></head><body><h1>Weekly App Usability Report</h1><p>Week: ${U.esc(this.weekText())}. Mobile app only.</p><h2>Summary</h2><p>Total participants: ${U.f(this.c('all', '', ''))}</p><ul>${this.qa().map(x => `<li><b>${x[0]}</b> ${U.esc(x[1])}</li>`).join('')}</ul><h2>By customer status</h2>${t(['Customer status', ...H], [...this.ST, ''].map(s => [s || 'Total', ...line('', s)]))}<h2>By journey</h2>${t(['Journey', ...H], [...this.journeys(), ''].map(j => [U.esc(j) || 'Total', ...line(j, '')]))}<h2>Priority journeys</h2>${t(['Priority', 'Journey', 'What the numbers show'], this.prio().map((x, i) => [i + 1, U.esc(x.j), U.esc(x.s)]))}</body></html>`;
    this.download(`Weekly App Usability Report ${U.day(this.D.week.E)}.doc`, '\ufeff' + html, 'application/msword');
    this.toast('Report downloaded');
  }
  async exportRows(ps: LP[]): Promise<void> {
    this.toast('Preparing export…');
    await this.D.fillLastOpened(ps);
    const head = ['Name', 'Email', 'Phone', 'Journey', 'Customer status', 'This week', 'Last opened'];
    const body = ps.map(p => [p.n, p.email, p.phone, p.j, p.s, U.GR[p.g][0], p.last == null ? '' : U.day(p.last)]);
    this.download('app-usage-people.csv', '\ufeff' + [head, ...body].map(r => r.map(U.csvCell).join(',')).join('\r\n'), 'text/csv');
    this.toast(`Exported ${U.pl(ps.length, 'row')}`);
  }
  exportSelected(): void { const s = this.sel(); this.exportRows(this.people().filter(p => s.has(p.id))); }
  private download(name: string, body: string, type: string): void {
    const u = URL.createObjectURL(new Blob([body], { type })), a = this.doc.createElement('a');
    a.href = u; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(u), 2000);
  }
  toast(t: string): void { this.toastMsg.set(t); clearTimeout(this.toastT); this.toastT = setTimeout(() => this.toastMsg.set(''), 3600); }
}
