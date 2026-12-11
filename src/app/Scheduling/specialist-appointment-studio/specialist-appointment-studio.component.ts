import { Component, NgZone, OnDestroy, OnInit, TemplateRef, ViewChild, ViewEncapsulation } from '@angular/core';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Firestore, collection, doc, deleteDoc, writeBatch, runTransaction, updateDoc } from '@angular/fire/firestore';
import { Router } from '@angular/router';
import { NgxMatSelectSearchModule } from 'ngx-mat-select-search';
import { firstValueFrom, take } from 'rxjs';
import { AuthguardService } from '../../authguard.service';
import { AppointmentDetailComponent } from '../appointment-detail/appointment-detail.component';
import { BookAppointmentComponent } from '../book-appointment/book-appointment.component';
import {
  AppointmentBookingService, Bookable, BookSlot, EisSlot, RolePlan, TypeRoles, slotGapMessage,
} from '../book-appointment/appointment-booking.service';
import {
  SpecialistAppointmentService, ApptRow, Specialist, Team, TypeOption, ProductBreakdown, TypeBreakdown,
  FilterProduct, FilterType, QueueHold, CancelRequest,
  SpecialistGroup,
} from './specialist-appointment.service';
import {
  ViewRole, VIEW_LABEL, ownsProduct, AvailWindow, AvailStatus, Hours, Interval, Period, PeriodMode, ApptStatus,
  WindowState, WindowStatus, WINDOW_STATUSES, SasFilter, NO_FILTER, DayColumn, DayEntry, SlotGrouping, Appt,
  apptStatus, availStatus, hoursSummary, fmtHours, periodOf, shiftPeriod, sameDay, mondayOf, openMinutes, windowState,
  windowStatus, scopeWindow, apptMatches, windowMatchesBooked, dayColumns, groupColumns, joinOpen, JOIN_LEAD_MIN,
  daysBetween, overlapsAny, previewSlots, JointIndex, JointType, collapseJoint,
  CalStatus, CAL_STATUSES, SummaryHours, summaryHours, sessionCal, windowCal, windowShown, cancelLabel, isNoShow,
  CancelKind, CANCEL_LATE_MIN, isLateCancel,
} from './sas-logic';

/* Specialist Appointment Studio: centralised appointments for CW specialists, mentor specialists and the
   A&H team, as ONE component (operator, 2026-10-05: no sub-components). Each tab's logic is a plain class
   below; the shared pieces (period bar, filter bar, person picker, loader) and the dialogs are
   <ng-template>s in the one template — MatDialog opens a TemplateRef as well as a component.
   Pure rules live in sas-logic.ts; Firestore reads in SpecialistAppointmentService; the booking write in
   AppointmentBookingService (shared with Book Appointment).
   Plans: specs/plans/2026-09-29-centralised-appointments.md, 2026-10-01-…-round1.md, 2026-10-05-…-round2.md.
   Hook prefix: sas */

export type SasTab = 'home' | 'team' | 'overview' | 'avail' | 'mentors' | 'util' | 'book' | 'settings';
interface NavItem { tab: SasTab; label: string; icon: string; }

/* The left nav belongs to this screen only. "View as" lists every view the user holds a role for
   (Mentor, A&H, CW); it opens on the highest usable one. */
export const NAV: Record<Exclude<ViewRole, null>, NavItem[]> = {
  cw: [{ tab: 'home', label: 'Home', icon: 'home' }],
  mentor: [{ tab: 'home', label: 'Home', icon: 'home' }, { tab: 'team', label: 'My Team', icon: 'group' }],
  ah: [
    { tab: 'overview', label: 'Overview', icon: 'dashboard' },
    // Design round 4 (operator 2026-12-11): Specialist Availability → Specialist Calendar (with its own Book session
    // button); Utilisation → Specialists (Hours). Load is held, so Specialists shows Hours only.
    { tab: 'avail', label: 'Specialist Calendar', icon: 'event_note' },
    { tab: 'mentors', label: 'Mentors', icon: 'supervisor_account' },
    { tab: 'util', label: 'Specialists', icon: 'insights' },
    { tab: 'book', label: 'Book Session', icon: 'event_available' },
    { tab: 'settings', label: 'Delivery Type Details', icon: 'tune' },
  ],
};

const APPT_PILL: Record<ApptStatus, string> = {
  Completed: 'is-success', Cancelled: 'is-danger', 'In session': 'is-solid', Pending: 'is-warning', Booked: '',
};
const APPT_CHIP: Record<ApptStatus, string> = {
  Completed: 'st-done', Cancelled: 'st-cancel', 'In session': 'st-live', Pending: 'st-warn', Booked: 'st-booked',
};
const WINDOW_PILL: Record<WindowStatus, string> = {
  'Open for booking': 'is-success', 'Partly booked': 'is-success', 'Fully booked': '', 'To close': 'is-warning',
  Completed: 'is-success', Cancelled: 'is-neutral', Unused: 'is-neutral',
};
const STATE_DOT: Record<WindowState, string> = { open: 'var(--bt-success)', full: 'var(--bt-primary)', ended: 'var(--bt-ink-25)', unused: 'var(--bt-ink-25)' };
const byStart = (a: ApptRow, b: ApptRow) => a.appt.start.getTime() - b.appt.start.getTime();
const emptyCalCounts = (): Record<CalStatus, number> => ({ open: 0, booked: 0, live: 0, done: 0, pending: 0, cancel: 0, unused: 0 });
const roleLabel = (s: Specialist) => (s.role === 'mentor' ? 'Mentor' : 'CW');

/* ======================================================================================
   Shared pieces (rendered by <ng-template>s: #periodBarTpl, #filterBarTpl, #personTpl)
   ====================================================================================== */

/* Day / Week / Month · previous / next · Today. Day only where allowDay (the calendar screens); there
   Today opens today's Day view. */
export class PeriodBar {
  constructor(public period: Period, private changed: (p: Period) => void, public allowDay = false, public allowMonth = true) {}
  emit(p: Period) { this.period = p; this.changed(p); }
  shift(dir: 1 | -1) { this.emit(shiftPeriod(this.period, dir)); }
  today() { this.emit(periodOf(this.allowDay ? 'day' : this.period.mode, new Date())); }
  setMode(m: PeriodMode) { if (m !== this.period.mode) this.emit(periodOf(m, this.period.from)); }
}

/* A searchable person dropdown (ngx-mat-select-search). allLabel adds a first option with value ''. */
export interface PersonOption { id: string; name: string; sub?: string; }
export class PersonPicker {
  q = '';
  disabled = false;
  constructor(public people: PersonOption[], public value: string | null, private picked: (v: string | null) => void,
    public placeholder: string, public label: string, public allLabel: string | null = null) {}
  get shown(): PersonOption[] {
    const q = this.q.trim().toLowerCase();
    return q ? this.people.filter(p => p.name.toLowerCase().includes(q)) : this.people;
  }
  pick(v: string | null) {
    if (v === undefined) return;          // the search row is an option without a value
    this.value = v;
    this.picked(v);
  }
}

/* Product · Delivery types · (Booked / Not booked). Picking a product limits the type list to that
   product's delivery-sequence types (sequence order), all ticked (operator, 2026-10-05). Options per
   scope: SpecialistAppointmentService.filterOptions. The Booked / Not booked toggle was removed: the calendar's
   status filter covers it (operator, 2026-11-23), so the bar always emits booked: 'all'. */
export class FilterBar {
  loading = true;
  products: FilterProduct[] = [];
  types: FilterType[] = [];
  productId: string | null = null;
  typeIds: string[] = [];
  qp = '';           // search text in the product dropdown
  qt = '';           // search text in the delivery-type dropdown
  readonly ready: Promise<void>;

  constructor(svc: SpecialistAppointmentService, scope: 'all' | 'mentor' | 'cw', profileId: string,
    private changed: (f: SasFilter) => void) {
    this.ready = svc.filterOptions(scope, profileId)
      .then(o => { this.products = o.products; this.types = o.types; })
      .catch(e => console.error('Specialist appointment studio: filter options failed', e))
      .then(() => { this.loading = false; });
  }

  /* The type list: the picked product's types in delivery-sequence order, else every option. */
  get shownTypes(): FilterType[] {
    const p = this.products.find(x => x.id === this.productId);
    if (!p) return this.types;
    return p.typeIds.map(id => this.types.find(t => t.id === id)).filter((t): t is FilterType => !!t);
  }
  get active() { return !!this.productId || this.typeIds.length > 0; }

  hit(q: string, label: string) { return !q.trim() || label.toLowerCase().includes(q.trim().toLowerCase()); }
  /* undefined = the search row was clicked, not an option. */
  pickProduct(v: string | null | undefined) { if (v === undefined) return; this.productId = v; this.onProduct(); }
  pickTypes(v: (string | undefined)[]) { this.typeIds = (v ?? []).filter((x): x is string => !!x); this.emit(); }

  onProduct() {
    const p = this.products.find(x => x.id === this.productId);
    this.typeIds = p ? [...p.typeIds] : [];
    this.emit();
  }
  clear() { this.productId = null; this.typeIds = []; this.emit(); }

  /* No type ticked: with a product, its own types (possibly none, which matches nothing); without one,
     no type filter. */
  emit() {
    const p = this.products.find(x => x.id === this.productId);
    const typeIds = this.typeIds.length ? [...this.typeIds] : p ? [...p.typeIds] : null;
    this.changed({ productId: this.productId, typeIds, booked: 'all' });
  }
}

/* ======================================================================================
   Participant lookup (operator, 2026-10-07): search a participant of the product picked in the filter and
   see each appointment step of that product — booked or not — plus every booking in the selected period.
   On Home, Overview and Book Session.
   ====================================================================================== */
export type StepState = 'Completed' | 'In session' | 'Booked' | 'Pending' | 'Not booked';
export interface StepRow { typeId: string; stepStatus: string | null; state: StepState; appt: ApptRow | null; }
const STEP_PILL: Record<StepState, string> = { Completed: 'is-success', 'In session': 'is-solid', Booked: '', Pending: 'is-warning', 'Not booked': 'is-neutral' };

export class ParticipantLookup {
  productId: string | null = null;
  picker: PersonPicker | null = null;
  loadingList = false;
  participantId: string | null = null;
  loading = false;
  steps: StepRow[] = [];
  history: ApptRow[] = [];
  private all: ApptRow[] = [];
  private listRun = 0;
  private run = 0;

  constructor(private h: SpecialistAppointmentStudioComponent, private period: () => Period, public canBook: boolean) {}

  async setProduct(productId: string | null) {
    if (productId === this.productId) return;
    const run = ++this.listRun;
    this.productId = productId; this.picker = null; this.clear();
    if (!productId) return;
    this.loadingList = true;
    try {
      const list = await this.h.svc.participantsOf(productId);
      if (run !== this.listRun) return;
      this.picker = new PersonPicker(list.map(p => ({ id: p.id, name: this.h.svc.name(p.id), sub: p.status ?? 'not started' })), null,
        v => this.pick(v), 'Search participant', 'Participant');
    } catch (e) {
      console.error('Specialist appointment studio: participants failed', e);
      this.h.snack.open('Could not load participants. Try again.', 'OK', { duration: 5000 });
    }
    if (run === this.listRun) this.loadingList = false;
  }

  private clear() { this.participantId = null; this.steps = []; this.history = []; this.all = []; ++this.run; }

  async pick(pid: string | null) {
    this.clear();
    const run = this.run, productId = this.productId;
    this.participantId = pid;
    if (!pid || !productId) return;
    this.loading = true;
    try {
      const [steps, bookings] = await Promise.all([this.h.svc.participantSteps(pid, productId), this.h.svc.participantBookings(pid)]);
      if (run !== this.run) return;
      // A quarter of appointments carry no productid: those count when their type is one of the product's steps.
      const types = new Set(steps.map(s => s.typeId));
      this.all = bookings.filter(r => r.appt.productId === productId || (!r.appt.productId && !!r.appt.typeId && types.has(r.appt.typeId)));
      const now = new Date();
      this.steps = steps.map(s => {
        const latest = this.all.find(r => r.appt.typeId === s.typeId && !r.appt.cancelled) ?? null;   // newest first
        const st = latest ? apptStatus(latest.appt, now) : null;
        const state: StepState = !st ? 'Not booked' : st === 'Completed' || st === 'In session' || st === 'Pending' ? st : 'Booked';
        return { typeId: s.typeId, stepStatus: s.status, state, appt: latest };
      });
      this.applyPeriod();
    } catch (e) {
      console.error('Specialist appointment studio: participant failed', e);
      this.h.snack.open('Could not load this participant. Try again.', 'OK', { duration: 5000 });
    }
    if (run === this.run) this.loading = false;
  }

  /* Every booking of the product in the selected Day / Week / Month, cancelled ones too. */
  applyPeriod() {
    const p = this.period();
    this.history = this.all.filter(r => r.appt.start >= p.from && r.appt.start < p.to).sort(byStart);
  }

  reload() { const pid = this.participantId; if (pid) this.pick(pid); }
  pill(s: StepRow) { return STEP_PILL[s.state]; }
  note(s: StepRow): string {
    if (s.state !== 'Not booked') return '';
    return s.stepStatus === 'ready' ? 'Ready to book' : s.stepStatus === 'completed' ? 'Step completed' : 'Not ready yet (earlier steps first)';
  }
  canBookStep(s: StepRow) { return this.canBook && s.state === 'Not booked' && s.stepStatus === 'ready'; }
  historyStatus(r: ApptRow) { const st = apptStatus(r.appt, new Date()); return st === 'Pending' ? 'To close' : st; }
  historyPill(r: ApptRow) { return APPT_PILL[apptStatus(r.appt, new Date())]; }
}

/* ======================================================================================
   Home (CW / Mentor: mode 'self') and Overview (A&H: mode 'all')
   ====================================================================================== */
/* Past sessions (Muskan's review, 2026-11-23): the sessions that ended in the period picked at the top (Day /
   Week / Month), with status buttons and their counts. '' = All. A no-show counts under Cancelled. */
type PastFilter = '' | 'completed' | 'cancelled' | 'pending';
const PAST_MAX = 3000;         // sessions read for one range; above it the counts cover the latest 3000

/* sessions = every session in the window (its status counts them all); cards = the ones drawn under it — in the
   all-specialists view a joint session is drawn once, under its first host's window (operator, 2026-10-05). */
/* shown = the window gets its own card (windowShown and the status filter); cards and loose are already
   narrowed to the status filter. */
type CalWin = { w: AvailWindow; state: WindowState; label: string; sessions: ApptRow[]; cards: ApptRow[]; open: number; joint: string | null; shown: boolean };
/* items: windows and loose sessions in one time order, so a session with no window of its own sits at its time,
   not after every window (round-3 test run). */
interface CalDay { date: Date; windows: CalWin[]; loose: ApptRow[]; items?: { key: string; x?: CalWin; r?: ApptRow }[]; }
/* joint: "2 bookable · 1 booked" for the day's joint delivery types, or null when it has none.
   ink = a session count line (e.g. "1 cancelled"), drawn bold in its status colour. */
interface MonthCell {
  date: Date; out: boolean; lines: { label: string; color: string; ink?: string }[]; more: number; joint: string | null;
  /* One dot per session (design round 4): at most MONTH_DOTS, then "+N". rows = the day's sessions in time order. */
  dots: MonthDot[]; moreDots: number; rows: ApptRow[];
}
interface MonthDot { key: string; color: string; title: string; }
const MONTH_DOTS = 12;
/* Dot colour per session status; a no-show is grey, not red (write-up, 8–9 Dec). */
const DOT_ORDER: CalStatus[] = ['done', 'live', 'booked', 'pending', 'cancel'];
const NO_SHOW_DOT = 'var(--bt-ink-45)';
export class HomeTab {
  readonly bar: PeriodBar;
  readonly filterBar: FilterBar;
  readonly lookup: ParticipantLookup;
  picker: PersonPicker | null = null;
  specialists: Specialist[] = [];
  specialistId = '';          // mode 'all': '' = everyone

  loading = true;
  greeting = '';
  subtitle = '';
  /* The summary cards: Total = Booked + Not booked + Delivered + Cancelled (summaryHours). */
  summary: SummaryHours | null = null;
  /* Not booked split in two that add up to it (operator, 2026-11-24): still open to book (future free start times)
     and the rest — time that passed with no booking, or future gaps no start time fits. A cancelled slot that is
     open again counts in Cancelled too, so the open part is capped at Not booked. */
  get notBookedSplit(): { open: number; rest: number } {
    const nb = this.summary?.notBookedMin ?? 0, open = Math.min(this.openMin, nb);
    return { open, rest: nb - open };
  }
  openMin = 0;
  days: CalDay[] = [];
  month: MonthCell[] = [];
  /* Day view: one column per delivery type (operator, 2026-10-01), or one time-ordered list. */
  dayCols: DayColumn[] = [];
  /* Any filter on → Week lists slots instead of windows, so a slot is booked or not booked, never both
     (operator, 2026-10-05). Month shows open / booked counts. */
  slotMode = false;
  slotDays: { date: Date; cols: DayColumn[] }[] = [];
  groupBy: SlotGrouping = 'type';
  /* Week "Show by" (design round 3, operator 2026-12-04): Availability = one card per window (today's view);
     Time slots / Delivery activities = the slots inside, in time order or per activity. A product / type filter
     always shows slots. */
  showBy: 'avail' | 'time' | 'type' = 'avail';
  /* Product · types · booked filter. Product and types apply everywhere; booked only to the calendar. */
  filter: SasFilter = NO_FILTER;
  /* Status filter on the plain Week and Month calendar ('' = all), with the period's count per status. */
  calF: CalStatus[] = [];        // empty = every status; a summary card can set several (operator, 2026-11-24)
  calCounts: Record<CalStatus, number> = emptyCalCounts();
  readonly CAL_STATUSES = CAL_STATUSES;
  /* Bulk delete: the period's windows (filtered by product and types), future + unbooked selectable. */
  availList: AvailWindow[] = [];
  selected = new Set<string>();
  deleting = false;
  upcoming: ApptRow[] = [];
  /* Past sessions: every session that ended in the period is read at once (pastRows), so each status button
     can show its count; the product / type filter above and the status narrow it in memory. */
  pastRows: ApptRow[] = [];
  pastFilter: PastFilter = '';
  pastCounts: Record<PastFilter, number> = { '': 0, completed: 0, cancelled: 0, pending: 0 };
  past: ApptRow[] = [];        // after product, type and status
  pastLoading = false;
  pastCapped = false;
  now = new Date();
  private pastRun = 0;
  private loadRun = 0;
  private raw: { wins: AvailWindow[]; appts: ApptRow[]; up: ApptRow[] } = { wins: [], appts: [], up: [] };
  /* Queue planner reservations not booked yet, by availability window id (operator, 2026-11-27). The planner
     never marks the availability slot, so without these a reserved window looked free and could be deleted. */
  private holds = new Map<string, QueueHold[]>();
  /* Sessions booked through the Queue Planner, by appointment id: no cancel or reschedule here (operator, 2026-12-04). */
  private queueAppts = new Map<string, QueueHold>();
  /* Joint delivery types: who could take a slot with whom. Partners' windows are read too, but never shown. */
  joint = new JointIndex(new Map(), [], new Date());
  private jointTypes = new Map<string, JointType>();
  private partnerWins: AvailWindow[] = [];

  /* mode: 'self' = Home (CW / Mentor), 'all' = Overview (A&H, everyone or one), 'one' = Specialist Availability
     (A&H, one specialist at a time — design round 3, operator 2026-12-04). */
  constructor(private h: SpecialistAppointmentStudioComponent, public mode: 'self' | 'all' | 'one') {
    this.bar = new PeriodBar(periodOf('week', new Date()), () => this.load(), true);
    const scope = mode !== 'self' ? 'all' : h.svc.viewRole === 'mentor' ? 'mentor' : 'cw';
    this.filterBar = new FilterBar(h.svc, scope, h.svc.profileId, f => this.onFilter(f));
    this.lookup = new ParticipantLookup(h, () => this.bar.period, h.svc.viewRole === 'ah');
  }

  get period() { return this.bar.period; }
  get svc() { return this.h.svc; }

  async init() {
    await this.svc.init();
    const hr = new Date().getHours();
    const first = (this.svc.name(this.svc.profileId) || '').split(' ')[0];
    this.greeting = `Good ${hr < 12 ? 'morning' : hr < 17 ? 'afternoon' : 'evening'}${first && first !== '—' ? ', ' + first : ''}`;
    if (this.mode !== 'self') {
      const all = this.mode === 'all';
      this.subtitle = all ? 'Every specialist\'s availability, sessions and utilisation.'
                          : 'Pick a specialist to see and manage their availability on the calendar.';
      this.specialists = await this.svc.specialists();
      // Overview is always the whole team; one specialist at a time is Specialist Calendar (operator, 2026-12-11).
      if (!all) this.picker = new PersonPicker(this.specialists.map(s => ({ id: s.profileId, name: s.name, sub: roleLabel(s) })), null,
        v => { this.specialistId = v || ''; this.load(); }, 'Choose a specialist', 'Specialist', null);
    } else {
      const owned: string[] = this.svc.roles['productowner'] ?? [];
      this.subtitle = this.svc.viewRole === 'mentor'
        ? `Mentor${owned.length ? ' · product owner for ' + owned.join(', ') : ''}. Your utilisation, your calendar and your sessions.`
        : 'CW Specialist. Your utilisation, your calendar and your sessions.';
    }
    await this.load();
  }

  /* Whose data: the logged-in profile, one picked specialist, or everyone (null). */
  get hostIds(): string[] | null {
    if (this.mode === 'self') return [this.svc.profileId];
    if (this.mode === 'one') return this.specialistId ? [this.specialistId] : [];
    return null;
  }
  get allMode() { return this.hostIds === null; }
  /* Specialist Availability before a specialist is picked: nothing is read. */
  get needsPick() { return this.mode === 'one' && !this.specialistId; }

  /* Reloads everything for the current period and specialist. A newer call wins: an older one that
     finishes late (e.g. after a quick "next week") must not overwrite the newer period's data. */
  async load() {
    const run = ++this.loadRun;
    this.now = new Date();
    if (this.needsPick) { this.loading = false; return; }
    this.loading = true;
    const ids = this.hostIds, p = this.period;
    const upTo = new Date(this.now); upTo.setDate(upTo.getDate() + (ids ? 60 : 30));
    const upFrom = new Date(this.now); upFrom.setHours(0, 0, 0, 0);
    // The month grid shows whole weeks, so fetch from its first Monday to cover the edges.
    const calFrom = p.mode === 'month' ? mondayOf(p.from) : p.from;
    const calTo = p.mode === 'month' ? new Date(calFrom.getTime() + 42 * 86400000) : p.to;
    try {
      this.loadPast();
      const [wins, appts, up, joint, holds] = await Promise.all([
        this.svc.windows(ids, calFrom, calTo),
        this.svc.appointments(ids, calFrom, calTo),
        this.svc.appointments(ids, upFrom, upTo, ids ? 0 : 300),
        this.svc.jointTypes(),
        // Upcoming sessions reach past the calendar, so the reservations cover both ranges.
        this.svc.queueHolds(calFrom < upFrom ? calFrom : upFrom, calTo > upTo ? calTo : upTo),
      ]);
      // A specialist's joint types need their partners' free slots to say whether a slot is bookable.
      let partnerWins: AvailWindow[] = [];
      if (ids && joint.size) {
        const mine = [...joint.values()].filter(j => Object.values(j.eis).some(l => l.some(p => ids.includes(p))));
        const partners = [...new Set(mine.flatMap(j => Object.values(j.eis).flat()))].filter(p => !ids.includes(p));
        if (partners.length) partnerWins = await this.svc.windows(partners, calFrom, calTo);
      }
      if (run !== this.loadRun) return;
      this.raw = { wins, appts, up };
      this.holds = new Map();
      holds.filter(x => !x.booked && x.end > this.now).forEach(x => this.holds.set(x.availabilityid, [...(this.holds.get(x.availabilityid) ?? []), x]));
      this.queueAppts = new Map(holds.filter(x => x.appointmentId).map(x => [x.appointmentId!, x]));
      this.jointTypes = joint;
      this.partnerWins = partnerWins;
      this.apply();
    } catch (e) {
      if (run !== this.loadRun) return;
      console.error('Specialist appointment studio: load failed', e);
      this.h.snack.open('Could not load appointments. Try again.', 'OK', { duration: 5000 });
    }
    this.loading = false;
  }

  /* Everything below the period bar from the fetched data and the filter; no Firestore reads, so a
     filter change is instant. Windows are cut to the picked types (scopeWindow) before any hours. */
  private apply() {
    const f = this.filter, p = this.period;
    this.joint = new JointIndex(this.jointTypes, [...this.raw.wins, ...this.partnerWins], this.now);
    this.lookup.applyPeriod();
    const inP = <T extends { start: Date }>(x: T) => x.start >= p.from && x.start < p.to;
    const wins = this.raw.wins.map(w => scopeWindow(w, f.typeIds)).filter((w): w is AvailWindow => !!w);
    const appts = this.raw.appts.filter(r => apptMatches(r.appt, f));
    const pWins = wins.filter(inP), pAppts = appts.map(r => r.appt).filter(inP);
    this.summary = summaryHours(pWins, pAppts, this.now, this.allMode);
    this.openMin = pWins.reduce((a, w) => a + openMinutes(w, this.now), 0);
    this.upcoming = this.raw.up.filter(r => !r.appt.cancelled && !r.appt.attended && r.appt.end > this.now && apptMatches(r.appt, f));
    // Booked / Not booked narrows the calendar only; Not booked hides the sessions.
    this.buildCalendar(wins.filter(w => windowMatchesBooked(w, f.booked, this.now)), f.booked === 'open' ? [] : appts, p);
    // An open day list follows the filter; it closes when its day is no longer on the calendar.
    if (this.dayList) { const c = this.allMode ? this.month.find(x => sameDay(x.date, this.dayList!.date)) : null; this.dayList = c ? { date: c.date, rows: c.rows } : null; }
    this.slotMode = this.filterActive || (p.mode === 'week' && this.showBy !== 'avail');
    const all = appts.map(r => r.appt);
    this.dayCols = p.mode === 'day' ? this.slotCols(p.from, pWins, pAppts) : [];
    this.slotDays = this.slotMode && p.mode === 'week' ? this.days.map(d => ({ date: d.date, cols: this.slotCols(d.date, wins, all) })) : [];
    if (this.slotMode && p.mode === 'month') {
      this.month = this.month.map(c => {
        const entries = dayColumns(wins.filter(w => sameDay(w.start, c.date)), all.filter(a => sameDay(a.start, c.date)), this.now, f.booked)
          .flatMap(x => x.entries);
        const open = entries.filter(e => !e.booked).length, booked = entries.length - open;
        const lines = [
          ...(open ? [{ label: `${open} open`, color: STATE_DOT.open }] : []),
          ...(booked ? [{ label: `${booked} booked`, color: STATE_DOT.full }] : []),
        ];
        return { ...c, lines, more: 0 };
      });
    }
    const ids = new Set(pWins.map(w => w.id));
    this.availList = this.raw.wins.filter(w => ids.has(w.id))
      .sort((a, b) => a.start.getTime() - b.start.getTime() || this.svc.name(a.profileId).localeCompare(this.svc.name(b.profileId)));
    this.selected = new Set([...this.selected].filter(id => this.availList.some(w => w.id === id && this.canDelete(w))));
  }

  /* One day's slots, grouped by type or in time order, with cancelled sessions at their time (round-3 test run). */
  private slotCols(d: Date, wins: AvailWindow[], appts: Appt[]): DayColumn[] {
    const cols = dayColumns(wins.filter(w => sameDay(w.start, d)), appts.filter(a => sameDay(a.start, d)), this.now, this.filter.booked, true);
    return collapseJoint(groupColumns(cols, this.groupBy, id => this.h.typeLabel(id)), this.joint);
  }

  setGroup(g: SlotGrouping) { if (g !== this.groupBy) { this.groupBy = g; this.apply(); } }
  get filterActive() { const f = this.filter; return !!f.productId || !!f.typeIds || f.booked !== 'all'; }
  /* Week "Show by": Time slots / Delivery activities set the slot order; Availability goes back to window cards
     (not while a product / type filter is on — that always shows slots). */
  setShowBy(v: 'avail' | 'time' | 'type') {
    if (v === 'avail' && this.filterActive) return;
    this.showBy = v;
    if (v !== 'avail') this.groupBy = v;
    this.apply();
  }
  isShowBy(v: 'avail' | 'time' | 'type') { return v === 'avail' ? !this.slotMode : this.slotMode && this.groupBy === v; }

  onFilter(f: SasFilter) {
    this.filter = f;
    this.lookup.setProduct(f.productId);
    this.apply();
    this.applyPast();
  }

  /* Each appointment shows once (windowShown); the status filter (calF) narrows windows and session cards, and
     calCounts counts every status in the period before that filter (Muskan's review, 2026-11-23). */
  private buildCalendar(wins: AvailWindow[], live: ApptRow[], period: Period) {
    const f = this.calF, keep = (c: CalStatus) => !f.length || f.includes(c);
    const counts = emptyCalCounts();
    const dayOf = (d: Date, count: boolean): CalDay => {
      const ws = wins.filter(w => sameDay(w.start, d))
        .sort((a, b) => a.start.getTime() - b.start.getTime() || this.svc.name(a.profileId).localeCompare(this.svc.name(b.profileId)));
      // A session belongs to a window of the same specialist that it starts inside, once per specialist:
      // a collaborative session shows under every host's window (operator, 2026-10-05).
      const used = new Set<string>(), key = (r: ApptRow, who: string) => r.appt.id + '|' + who, carded = new Set<string>();
      const windows = ws.map(w => {
        const sessions = live.filter(r => sameDay(r.appt.start, d) && r.appt.hostIds.includes(w.profileId)
            && r.appt.start >= w.start && r.appt.start < w.end && !used.has(key(r, w.profileId))).sort(byStart);
        sessions.forEach(r => used.add(key(r, w.profileId)));
        const cards = this.allMode ? sessions.filter(r => !carded.has(r.appt.id)) : sessions;
        cards.forEach(r => carded.add(r.appt.id));
        const state = windowState(w, this.now), own = windowShown(state, sessions.length);
        if (count) {
          if (own) counts[windowCal(state)]++;
          cards.forEach(r => counts[sessionCal(r.appt, this.now)]++);
        }
        return {
          w, state, label: windowStatus(w, sessions.map(r => r.appt), this.now) as string, sessions,
          cards: cards.filter(r => keep(sessionCal(r.appt, this.now))), open: openMinutes(w, this.now), joint: this.windowJoint(w),
          shown: own && keep(windowCal(state)),
        };
      });
      const placed = new Set([...used].map(k => k.split('|')[0]));
      const loose = live.filter(r => sameDay(r.appt.start, d) && !placed.has(r.appt.id));
      if (count) loose.forEach(r => counts[sessionCal(r.appt, this.now)]++);
      const shownLoose = loose.filter(r => keep(sessionCal(r.appt, this.now)));
      const items = [
        ...windows.map(x => ({ key: 'w' + x.w.id, x, at: x.w.start.getTime() })),
        ...shownLoose.map(r => ({ key: 'a' + r.appt.id, r, at: r.appt.start.getTime() })),
      ].sort((a, b) => a.at - b.at).map(({ at, ...it }) => it);
      return { date: d, windows, loose: shownLoose, items };
    };
    if (period.mode === 'day') {
      this.days = [dayOf(period.from, false)];
      this.month = [];
    } else if (period.mode === 'week') {
      this.days = Array.from({ length: 7 }, (_, i) => dayOf(new Date(period.from.getFullYear(), period.from.getMonth(), period.from.getDate() + i), true));
      this.month = [];
    } else {
      const start = mondayOf(period.from), mo = period.from.getMonth();
      this.month = [];
      for (let i = 0; i < 42; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        if (i >= 35 && d.getMonth() !== mo) break;
        const day = dayOf(d, d.getMonth() === mo);
        const lines = this.monthLines(day);
        const rows = [...day.windows.flatMap(x => x.cards), ...day.loose].sort(byStart);
        const dots = this.monthDots(rows);
        this.month.push({
          date: d, out: d.getMonth() !== mo, lines: lines.slice(0, 4), more: Math.max(0, lines.length - 4), joint: this.dayJoint(day),
          dots: dots.slice(0, MONTH_DOTS), moreDots: Math.max(0, dots.length - MONTH_DOTS), rows,
        });
      }
      this.days = [];
    }
    this.calCounts = counts;
  }

  /* Month cell: the windows that get a card (time and open / unused), then one count per session status,
     e.g. "1 cancelled" in red. Everyone at once: a window summary instead of every window. */
  private monthLines(day: CalDay): { label: string; color: string; ink?: string }[] {
    // Everyone at once (Overview): dots only. One specialist: their windows (time and open / unused).
    if (this.allMode) return [];
    return day.windows.filter(x => x.shown).map(x => ({
      label: `${this.h.t(x.w.start)}–${this.h.t(x.w.end)} ${x.state === 'open' ? 'open' : x.w.end > this.now ? 'no open times' : 'unused'}`,
      color: STATE_DOT[x.state],
    }));
  }

  /* Design round 4 (operator 2026-12-11): one dot per session on every month calendar, replacing the
     "N booked / N cancelled" count lines. Order: completed, in session, booked, to close, cancelled. */
  private monthDots(rows: ApptRow[]): MonthDot[] {
    const col = new Map(CAL_STATUSES.map(s => [s.key, s] as const));
    return rows.map(r => {
      const c = sessionCal(r.appt, this.now), ns = isNoShow(r.appt);
      return { r, c, key: r.appt.id, color: ns ? NO_SHOW_DOT : col.get(c)!.color,
        title: `${this.h.t(r.appt.start)} · ${this.svc.name(r.appt.participantId)} · ${ns ? 'No-show' : col.get(c)!.label}` };
    }).sort((a, b) => DOT_ORDER.indexOf(a.c) - DOT_ORDER.indexOf(b.c) || a.r.appt.start.getTime() - b.r.appt.start.getTime())
      .map(({ key, color, title }) => ({ key, color, title }));
  }

  /* Overview month: clicking a day lists its sessions under the calendar (design round 4); elsewhere it opens the day. */
  dayList: { date: Date; rows: ApptRow[] } | null = null;
  pickMonthDay(c: MonthCell) {
    if (!this.allMode) { this.gotoDay(c.date); return; }
    this.dayList = this.dayList && sameDay(this.dayList.date, c.date) ? null : { date: c.date, rows: c.rows };
    if (this.dayList) this.scrollTo('sas-home-daylist');
  }
  isPicked(c: MonthCell) { return !!this.dayList && sameDay(this.dayList.date, c.date); }
  dayRowStatus(r: ApptRow): string { return isNoShow(r.appt) ? 'No-show' : this.cardStatus(r); }
  dayRowColor(r: ApptRow): string { return isNoShow(r.appt) ? NO_SHOW_DOT : CAL_STATUSES.find(s => s.key === sessionCal(r.appt, this.now))!.color; }

  /* Select a status to show only it; select it again (or Show all) to clear. No reads: the data is in memory. */
  setCalF(c: CalStatus | '') {
    this.calF = !c || (this.calF.length === 1 && this.calF[0] === c) ? [] : [c];
    this.apply();
  }
  isCalF(c: CalStatus) { return this.calF.includes(c); }
  get calOn() { return this.calF.length > 0; }

  /* Summary card → the data behind its number, with the filter that reproduces it (operator, 2026-11-24).
     The calendar's counts match the cards for the same period, so Booked / Not booked / Cancelled go there;
     Delivered and "needs a status update" go to Past sessions (a list with Update status); Total to Availability. */
  showCard(k: 'total' | 'booked' | 'upcoming' | 'pending' | 'notbooked' | 'delivered' | 'cancelled') {
    const cal = (f: CalStatus[]) => { this.calF = f; this.apply(); this.scrollTo('sas-home-calendar'); };
    switch (k) {
      case 'total': this.scrollTo('sas-home-avail'); break;
      case 'booked': cal(['booked', 'live', 'pending']); break;
      case 'upcoming': cal(['booked', 'live']); break;
      case 'notbooked': cal(['open', 'unused']); break;
      case 'cancelled': cal(['cancel']); break;
      case 'pending': this.setPast('pending'); this.scrollTo('sas-home-past'); break;
      case 'delivered': this.setPast('completed'); this.scrollTo('sas-home-past'); break;
    }
  }
  private scrollTo(id: string) {
    if (typeof document === 'undefined') return;
    setTimeout(() => document.querySelector(`[data-testid="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }
  /* The plain Week and Month calendars carry the status filter; Day view and the filtered (slot) views keep their legend. */
  get calFiltered() { return !this.slotMode && this.period.mode !== 'day'; }
  /* Week column: anything left to draw after the each-once rule and the status filter. */
  dayHasCards(d: CalDay) { return d.loose.length > 0 || d.windows.some(x => x.shown || x.cards.length > 0); }
  /* A session card's status line: who cancelled, and "To close" for an ended, unmarked session. */
  cardStatus(r: ApptRow): string {
    if (r.appt.cancelled) return cancelLabel(r.appt, id => this.svc.name(id));
    const s = this.status(r);
    return s === 'Pending' ? 'To close' : s;
  }

  isToday(d: Date) { return sameDay(d, this.now); }
  isFutureDay(d: Date) { const x = new Date(this.now); x.setHours(0, 0, 0, 0); return d >= x; }
  status(r: ApptRow): ApptStatus { return apptStatus(r.appt, this.now); }
  pillClass(r: ApptRow) { return APPT_PILL[this.status(r)]; }
  chipClass(r: ApptRow) { return APPT_CHIP[this.status(r)]; }
  hostNames(r: ApptRow) { return r.appt.hostIds.map(id => this.svc.name(id)).join(', '); }

  /* Past sessions' status group: Completed · Cancelled (no-shows included) · To close (ended, not marked). */
  private pastGroup(r: ApptRow): Exclude<PastFilter, ''> | null {
    const s = this.status(r);
    return s === 'Completed' ? 'completed' : s === 'Cancelled' ? 'cancelled' : s === 'Pending' ? 'pending' : null;
  }

  /* Read every session of the period that has ended (newest first). The top period bar drives it (operator,
     2026-11-24): a future period has none. A newer call wins over an older one. */
  async loadPast() {
    const run = ++this.pastRun;
    if (this.needsPick) { this.pastLoading = false; return; }
    this.pastLoading = true;
    const host = this.hostIds ? this.hostIds[0] : null, p = this.period;
    // A session that starts in the period may end just after it, so the end-time bound runs a day longer.
    const now = new Date(), until = new Date(p.to.getTime() + 86400000);
    try {
      const res = p.from >= now ? { rows: [], capped: false } : await this.svc.pastBetween(host, p.from, until < now ? until : now, PAST_MAX);
      if (run !== this.pastRun) return;
      // The period is by the session's start; the query bounds the end time, so trim to the start.
      this.pastRows = res.rows.filter(x => x.appt.start >= p.from && x.appt.start < p.to);
      this.pastCapped = res.capped;
    } catch (e) {
      if (run !== this.pastRun) return;
      console.error('Specialist appointment studio: past sessions failed', e);
      this.h.snack.open('Could not load past sessions. Try again.', 'OK', { duration: 5000 });
      this.pastRows = [];
    }
    this.pastLoading = false;
    this.applyPast();
  }

  /* Counts follow the product / type filter and the dates; the status button then narrows the list. No reads. */
  applyPast() {
    const base = this.pastRows.filter(r => apptMatches(r.appt, this.filter) && this.pastGroup(r));
    const n = { '': base.length, completed: 0, cancelled: 0, pending: 0 } as Record<PastFilter, number>;
    base.forEach(r => n[this.pastGroup(r)!]++);
    this.pastCounts = n;
    this.past = this.pastFilter ? base.filter(r => this.pastGroup(r) === this.pastFilter) : base;
  }
  setPast(v: PastFilter) { this.pastFilter = v; this.applyPast(); }
  /* Under a Cancelled badge: "No-show: the participant did not join", or the reason the specialist gave. */
  pastNote(r: ApptRow): string | null {
    if (!r.appt.cancelled) return null;
    if (isNoShow(r.appt)) return 'No-show: the participant did not join';
    return r.appt.cancelledReason?.trim() || null;
  }
  /* The product name under the participant (the Product column is gone, Muskan's review). */
  productName(r: ApptRow): string {
    return (r.appt.productId && this.filterBar.products.find(p => p.id === r.appt.productId)?.name) || '';
  }
  get pastProduct(): string | null {
    return this.filter.productId ? this.filterBar.products.find(p => p.id === this.filter.productId)?.name ?? null : null;
  }

  /* A date picked in Month view or a day header in Week view opens that day (operator, 2026-10-01). */
  gotoDay(d: Date) { this.bar.period = periodOf('day', d); this.load(); }
  bookSession() { this.h.go('book'); }

  /* ---------- Day view / filtered Week entries ---------- */
  entryRow(e: DayEntry): ApptRow | null { return e.appt ? this.raw.appts.find(r => r.appt.id === e.appt!.id) ?? null : null; }
  entryStatus(e: DayEntry): string {
    if (!e.booked) return this.waiting(e) ? 'Waiting for a partner' : 'Open';
    if (!e.appt) return 'Booked';
    const s = apptStatus(e.appt, this.now);
    return s === 'Pending' ? 'To close' : s === 'Cancelled' ? cancelLabel(e.appt, id => this.svc.name(id)) : s;
  }
  entryClass(e: DayEntry) {
    if (!e.booked) return this.waiting(e) ? 'sas-slot s-wait' : 'sas-slot s-open';
    const row = this.entryRow(e);
    return row ? 'sas-slot is-sess ' + this.chipClass(row) : 'sas-slot s-full';
  }
  /* ---------- Joint delivery types (operator, 2026-10-05) ---------- */
  isJoint(typeId: string) { return this.joint.isJoint(typeId); }
  /* An open joint slot nobody can pair with yet. */
  waiting(e: DayEntry) { return !e.booked && this.joint.isJoint(e.typeId) && !this.joint.teams(e.typeId, e.start).length; }
  private names(ids: string[]) { return ids.map(id => this.svc.name(id)); }
  /* The badge line: who it is with, or which role it is waiting for. */
  jointNote(e: DayEntry): string | null {
    const hosts = e.appt?.hostIds ?? [];
    if (!this.joint.isJoint(e.typeId) && hosts.length < 2) return null;
    if (e.booked) {
      const all = hosts.length ? hosts : (e.members ?? [e.profileId]);
      return this.allMode ? 'Joint · ' + this.names(all).join(' + ') : 'Joint · with ' + (this.names(all.filter(x => x !== e.profileId)).join(', ') || 'a partner');
    }
    const roles = (list: string[]) => list.map(r => this.svc.roleName(r)).join(' and ');
    if (this.allMode) {
      const who = this.names(e.members ?? [e.profileId]).join(' + ');
      if (this.joint.teams(e.typeId, e.start).length) return `Joint · ${who} · bookable`;
      const gap = this.joint.uncovered(e.typeId, e.start);
      return `Joint · ${who} · needs ${gap.length ? roles(gap) : 'a different person for each role'}`;
    }
    const partners = this.joint.partners(e.typeId, e.start, e.profileId);
    if (partners.length) return 'Joint · with ' + this.names(partners).join(' or ');
    const gap = this.joint.missing(e.typeId, e.start, e.profileId);
    return `Joint · needs ${gap.length ? roles(gap) : 'a partner'} free at ${this.h.t(e.start)}`;
  }
  /* Week window line and tooltip: each joint type it offers, with who its open slots pair with or the role
     they wait for (operator, 2026-10-05). */
  windowJoint(w: AvailWindow): string | null {
    const parts = w.typeIds.filter(t => this.joint.isJoint(t)).map(t => {
      const name = this.h.typeLabel(t);
      const open = w.slots.filter(s => s.typeId === t && s.available && !s.booked && s.start > this.now);
      if (!open.length) return name;
      const partners = new Set<string>();
      open.forEach(s => this.joint.partners(t, s.start, w.profileId).forEach(p => partners.add(p)));
      if (partners.size) return `${name} · with ${this.names([...partners]).join(', ')}`;
      const gap = this.joint.missing(t, open[0].start, w.profileId);
      return `${name} · needs ${gap.length ? gap.map(r => this.svc.roleName(r)).join(' and ') : 'a partner'}`;
    });
    return parts.length ? 'Joint: ' + parts.join('; ') : null;
  }

  /* Month cell line: joint start times that can be booked that day, and joint sessions booked. */
  private dayJoint(day: CalDay): string | null {
    const offers = day.windows.filter(x => x.w.typeIds.some(t => this.joint.isJoint(t)));
    const booked = new Set([...day.windows.flatMap(x => x.sessions), ...day.loose]
      .filter(r => !r.appt.cancelled && r.appt.hostIds.length > 1).map(r => r.appt.id)).size;
    if (!offers.length && !booked) return null;
    const times = new Set<string>();
    offers.forEach(x => x.w.slots.forEach(s => {
      if (this.joint.isJoint(s.typeId) && s.available && !s.booked && s.start > this.now && this.joint.partners(s.typeId, s.start, x.w.profileId).length) {
        times.add(s.typeId + '|' + s.start.getTime());
      }
    }));
    const parts = [...(times.size || !booked ? [`${times.size} bookable`] : []), ...(booked ? [`${booked} booked`] : [])];
    return 'Joint: ' + parts.join(' · ');
  }

  /* A booked joint session's other specialists (tables and week cards). */
  hostLine(r: ApptRow, me?: string): string | null {
    const hosts = r.appt.hostIds;
    if (hosts.length < 2) return null;
    return this.allMode || !me ? 'Joint · ' + this.names(hosts).join(' + ') : 'Joint · with ' + this.names(hosts.filter(x => x !== me)).join(', ');
  }

  entryClick(e: DayEntry) {
    const row = this.entryRow(e);
    if (row) this.openDetail(row);
    else if (e.w) this.openWindow(e.w);
  }

  /* ---------- actions ---------- */
  addAvailability(date?: Date) {
    const profileId = this.mode === 'self' ? this.svc.profileId : (this.specialistId || null);
    this.h.openAdd({ profileId, specialists: this.mode !== 'self' ? this.specialists : [], date }).then(saved => { if (saved) this.load(); });
  }

  /* Remove availability for a date range (design round 3, operator 2026-12-04). */
  removeAvailability() {
    const profileId = this.mode === 'self' ? this.svc.profileId : (this.specialistId || null);
    // Closing the dialog clears the rows ticked in the Availability list (operator, 2026-12-11).
    this.h.openRemove({ profileId, specialists: this.mode !== 'self' ? this.specialists : [] }).then(n => { this.selected = new Set(); if (n) this.load(); });
  }

  /* ---------- Cancel and Reschedule (design round 3, operator 2026-12-04) ----------
     A&H only, sessions that haven't started, never one booked through the Queue Planner. */
  canAct(r: ApptRow) {
    return this.svc.viewRole === 'ah' && !r.appt.cancelled && !r.appt.attended && r.appt.start > this.h.clock && !this.queueAppts.has(r.appt.id);
  }
  canReschedule(r: ApptRow) { return this.canAct(r) && this.h.reschedulable(r); }
  queueNote(r: ApptRow): string | null {
    const q = this.queueAppts.get(r.appt.id);
    return q ? `Booked through the Queue Planner (${q.queueName}${q.stage ? ' · ' + q.stage : ''})` : null;
  }
  cancel(r: ApptRow) { this.h.cancelFlow(r, 'cancel', () => this.load()); }
  reschedule(r: ApptRow) { this.h.cancelFlow(r, 'reschedule', () => this.load()); }

  /* Availability details for a calendar window. The dialog gets the unfiltered window, so it lists
     every type the window offers, and every session booked in it. */
  openWindow(w: AvailWindow) {
    const full = this.raw.wins.find(x => x.id === w.id) ?? w;
    const sessions = this.raw.appts.filter(r => r.appt.hostIds.includes(full.profileId)
      && r.appt.start >= full.start && r.appt.start < full.end).sort(byStart);
    this.h.openWindow(full, sessions, this.heldBy(full)).then(res => {
      if (res === 'delete') this.deleteWindow(full);
      else if (res) this.openDetail(res);
    });
  }

  /* ---------- Bulk delete (operator, 2026-10-01): future windows with nothing booked ---------- */
  canDelete(w: AvailWindow) { return w.start > this.now && !w.slots.some(s => s.booked) && !this.heldBy(w).length; }
  /* Unbooked queue planner reservations on this window, earliest first. */
  heldBy(w: AvailWindow): QueueHold[] { return (this.holds.get(w.id) ?? []).slice().sort((a, b) => a.start.getTime() - b.start.getTime()); }
  holdNote(w: AvailWindow): string | null {
    const l = this.heldBy(w);
    if (!l.length) return null;
    const queues = [...new Set(l.map(x => x.queueName))];
    return `Reserved for queue: ${queues.join(', ')} · ${l.length} slot${l.length === 1 ? '' : 's'}`;
  }
  get selectable() { return this.availList.filter(w => this.canDelete(w)); }
  get allSelected() { return this.selectable.length > 0 && this.selectable.every(w => this.selected.has(w.id)); }
  toggleAll() { this.selected = this.allSelected ? new Set() : new Set(this.selectable.map(w => w.id)); }
  toggle(w: AvailWindow) {
    const s = new Set(this.selected);
    if (s.has(w.id)) s.delete(w.id); else s.add(w.id);
    this.selected = s;
  }
  windowLabelOf(w: AvailWindow) {
    const sessions = this.raw.appts.filter(r => r.appt.hostIds.includes(w.profileId) && r.appt.start >= w.start && r.appt.start < w.end);
    return windowStatus(w, sessions.map(r => r.appt), this.now);
  }

  async deleteSelected() {
    // Re-check against the latest data: a slot may have been booked since the list was built.
    const ids = this.availList.filter(w => this.selected.has(w.id) && this.canDelete(w)).map(w => w.id);
    if (!ids.length) return;
    if (!confirm(`Delete ${ids.length} availability window${ids.length === 1 ? '' : 's'}?`)) return;
    this.deleting = true;
    try {
      for (let i = 0; i < ids.length; i += 400) {
        const batch = writeBatch(this.h.firestore);
        ids.slice(i, i + 400).forEach(id => batch.delete(doc(this.h.firestore, 'availability/' + id)));
        await batch.commit();
      }
      this.selected = new Set();
      this.h.snack.open(`${ids.length} availability window${ids.length === 1 ? '' : 's'} deleted.`, undefined, { duration: 3000 });
      await this.load();
    } catch (e) {
      console.error('Specialist appointment studio: bulk delete failed', e);
      this.h.snack.open('Could not delete. Try again.', 'OK', { duration: 5000 });
    }
    this.deleting = false;
  }

  /* Same rule as appointment-availability onrowdelete: only while nothing is booked in it. */
  async deleteWindow(w: AvailWindow, ev?: Event) {
    ev?.stopPropagation();
    if (w.slots.some(s => s.booked)) { alert('Booking were already made. Please ask client to cancel it'); return; }
    const held = this.heldBy(w);
    if (held.length) {
      const list = held.map(x => `• ${x.queueName} · ${x.stage} · ${this.h.datepipe.transform(x.start, 'EEE d MMM, H:mm')}`).join('\n');
      alert(`This time is reserved in the Queue Planner, so it can't be deleted:\n${list}\n\nRemove the reservation in the Queue Planner first.`);
      return;
    }
    if (!confirm('Delete this day Slot?')) return;
    try {
      await deleteDoc(doc(this.h.firestore, 'availability/' + w.id));
      this.h.snack.open('Availability deleted.', undefined, { duration: 3000 });
      this.load();
    } catch (e) { alert(e); }
  }

  openDetail(r: ApptRow) { this.h.openAppointment(r, () => this.load()); }
}

/* ======================================================================================
   Team table: one row per EIS; opening a row shows every availability window in the period with its
   status and the sessions booked in it. Used by My Team and by an opened Mentors row.
   ====================================================================================== */
interface Participant { id: string; productId: string | null; next: ApptRow | null; }
interface AvailEntry { w: AvailWindow; state: WindowState; status: WindowStatus; openMin: number; sessions: ApptRow[]; }
export interface TeamRow {
  id: string; name: string; status: AvailStatus; openWeekMin: number; hours: Hours; participants: Participant[];
  avail: AvailEntry[];      // every window in the period, oldest first
  outside: ApptRow[];       // sessions in the period that sit in no window
}
export interface TeamSummary { hours: Hours; openWeekMin: number; participants: number; members: number; }

export class TeamTable {
  rows: TeamRow[] = [];
  open: string | null = null;
  loading = true;
  availFilter: WindowStatus | '' = '';
  q = '';                 // name search: matches the EIS or any of their participants

  constructor(private h: SpecialistAppointmentStudioComponent, public members: string[], private period: () => Period,
    private summary: ((s: TeamSummary) => void) | null = null) {}

  get svc() { return this.h.svc; }
  get shown(): TeamRow[] {
    const t = this.q.trim().toLowerCase();
    if (!t) return this.rows;
    return this.rows.filter(r => r.name.toLowerCase().includes(t) || r.participants.some(p => this.svc.name(p.id).toLowerCase().includes(t)));
  }

  async load() {
    this.loading = true;
    const ids = this.members, period = this.period();
    if (!ids.length) { this.rows = []; this.loading = false; this.emit([], [], [], []); return; }
    const now = new Date(), wk = mondayOf(now), wkEnd = new Date(wk.getTime() + 7 * 86400000);
    const upTo = new Date(now.getTime() + 60 * 86400000);
    const [wins, appts, weekWins, upcoming] = await Promise.all([
      this.svc.windows(ids, period.from, period.to),
      this.svc.appointments(ids, period.from, period.to),
      this.svc.windows(ids, wk, wkEnd),
      this.svc.appointments(ids, now, upTo),
    ]);
    this.rows = ids.map(id => {
      const mine = (l: AvailWindow[]) => l.filter(w => w.profileId === id);
      const myAppts = appts.filter(r => r.appt.hostIds.includes(id));
      const myUp = upcoming.filter(r => r.appt.hostIds.includes(id) && !r.appt.cancelled && !r.appt.attended).sort(byStart);
      const openWeekMin = mine(weekWins).reduce((a, w) => a + openMinutes(w, now), 0);
      const status = availStatus(mine(weekWins), [...myAppts, ...myUp].map(r => r.appt), now);
      const people = new Map<string, Participant>();
      // Everyone they have a live booking with. Not limited to the mentor's products: about a quarter of
      // appointments carry no productid, so a product filter showed 0 for EIS who clearly had bookings.
      [...myAppts, ...myUp].filter(r => !r.appt.cancelled).forEach(r => {
        const p = r.appt.participantId;
        if (p && !people.has(p)) people.set(p, { id: p, productId: r.appt.productId, next: myUp.find(u => u.appt.participantId === p) ?? null });
      });
      const used = new Set<string>();
      const avail: AvailEntry[] = mine(wins).sort((a, b) => a.start.getTime() - b.start.getTime()).map(w => {
        const sessions = myAppts.filter(r => !used.has(r.appt.id) && r.appt.start >= w.start && r.appt.start < w.end).sort(byStart);
        sessions.forEach(r => used.add(r.appt.id));
        return { w, state: windowState(w, now), status: windowStatus(w, sessions.map(r => r.appt), now), openMin: openMinutes(w, now), sessions };
      });
      return {
        id, name: this.svc.name(id), status, openWeekMin, hours: hoursSummary(mine(wins), myAppts.map(r => r.appt)),
        participants: [...people.values()], avail, outside: myAppts.filter(r => !used.has(r.appt.id)).sort(byStart),
      } as TeamRow;
    }).sort((a, b) => a.name.localeCompare(b.name));
    this.emit(wins, appts, weekWins, this.rows);
    this.loading = false;
  }

  private emit(wins: AvailWindow[], appts: ApptRow[], weekWins: AvailWindow[], rows: TeamRow[]) {
    if (!this.summary) return;
    const now = new Date();
    this.summary({
      hours: hoursSummary(wins, appts.map(r => r.appt)),
      openWeekMin: weekWins.reduce((a, w) => a + openMinutes(w, now), 0),
      participants: new Set(rows.flatMap(r => r.participants.map(p => p.id))).size,
      members: rows.length,
    });
  }

  toggle(id: string) { this.open = this.open === id ? null : id; this.availFilter = ''; }
  setAvailFilter(v: WindowStatus | '' | undefined) { if (v !== undefined) this.availFilter = v; }
  initials(n: string) { return n.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase(); }
  statusClass(s: AvailStatus) { return s === 'In session' ? 'is-solid' : s === 'Available' ? 'is-success' : 'is-neutral'; }
  /* The open row's windows, narrowed by the status filter. */
  filteredAvail(r: TeamRow): AvailEntry[] { return this.availFilter ? r.avail.filter(a => a.status === this.availFilter) : r.avail; }
  statusCount(r: TeamRow, st: WindowStatus) { return r.avail.filter(a => a.status === st).length; }
  apptPill(r: ApptRow) { return APPT_PILL[apptStatus(r.appt, new Date())]; }
  apptLabel(r: ApptRow) { const s = apptStatus(r.appt, new Date()); return s === 'Pending' ? 'To close' : s; }
}

/* ======================================================================================
   Mentor · My Team. Products from users_roles.productowner (Profile list, Product Owner); each opens to
   the appointment types in its delivery sequence, their roles and the EIS on each role. The team is every
   EIS found that way. The search filters names in both lists.
   ====================================================================================== */
export class TeamTab {
  readonly bar: PeriodBar;
  owned: string[] = [];
  products: ProductBreakdown[] = [];
  loadingProducts = true;
  team: Team | null = null;
  table: TeamTable | null = null;
  sum: TeamSummary | null = null;
  open = new Set<string>();
  initialising = true;
  private _q = '';

  constructor(private h: SpecialistAppointmentStudioComponent) {
    this.bar = new PeriodBar(periodOf('week', new Date()), () => this.table?.load());
  }

  get q() { return this._q; }
  set q(v: string) { this._q = v; if (this.table) this.table.q = v; }
  get term() { return this._q.trim().toLowerCase(); }

  async init() {
    await this.h.svc.init();
    this.owned = this.h.svc.roles['productowner'] ?? [];
    this.initialising = false;
    if (!this.owned.length) return;
    [this.products, this.team] = await Promise.all([this.h.svc.productsFor(this.owned), this.h.svc.teamForAtcModels(this.owned)]);
    this.loadingProducts = false;
    this.table = new TeamTable(this.h, this.team.memberIds, () => this.bar.period, s => this.sum = s);
    this.table.q = this._q;
    await this.table.load();
  }

  /* EIS names on a role, narrowed to the search when there is one. */
  eisNames(ids: string[]): string[] {
    const names = ids.map(id => this.h.svc.name(id)).sort((a, b) => a.localeCompare(b));
    return this.term ? names.filter(n => n.toLowerCase().includes(this.term)) : names;
  }
  typeMatches(t: TypeBreakdown) { return t.roles.some(r => this.eisNames(r.eisIds).length); }
  productMatches(p: ProductBreakdown) { return p.types.some(t => this.typeMatches(t)); }
  anyProductMatch() { return this.products.some(p => this.productMatches(p)); }
  eisCount(p: ProductBreakdown) { return new Set(p.types.flatMap(t => t.roles.flatMap(r => r.eisIds))).size; }
  /* While searching, every product with a match is open so the names are visible. */
  isOpen(p: ProductBreakdown) { return this.term ? this.productMatches(p) : this.open.has(p.id); }
  toggle(id: string) { this.open.has(id) ? this.open.delete(id) : this.open.add(id); }
}

/* ======================================================================================
   A&H · Mentors: every mentor with their owned products, team size, participants and team utilisation
   (mentor + team). A row opens that mentor's team table.
   ====================================================================================== */
interface MentorRow { m: Specialist; team: Team; participants: number; hours: Hours; }

export class MentorsTab {
  readonly bar: PeriodBar;
  rows: MentorRow[] = [];
  open: string | null = null;
  table: TeamTable | null = null;
  loading = true;
  total: Hours = hoursSummary([], []);
  totalEis = 0;

  constructor(private h: SpecialistAppointmentStudioComponent) {
    this.bar = new PeriodBar(periodOf('month', new Date()), () => this.load());
  }

  init() { return this.load(); }

  async load() {
    this.loading = true;
    const svc = this.h.svc, period = this.bar.period;
    await svc.init();
    const mentors = await svc.mentors();
    const [teams, wins, appts] = await Promise.all([
      Promise.all(mentors.map(m => svc.teamForAtcModels(m.productowner))),
      svc.windows(null, period.from, period.to),
      svc.appointments(null, period.from, period.to),
    ]);
    this.rows = mentors.map((m, i) => {
      const ids = new Set([m.profileId, ...teams[i].memberIds]);
      const mine = appts.filter(r => r.appt.hostIds.some(id => ids.has(id)));
      const onProd = mine.filter(r => r.appt.productId && teams[i].productIds.includes(r.appt.productId));
      return {
        m, team: teams[i],
        participants: new Set(onProd.map(r => r.appt.participantId).filter(Boolean)).size,
        hours: hoursSummary(wins.filter(w => ids.has(w.profileId)), mine.map(r => r.appt)),
      };
    });
    const allIds = new Set(this.rows.flatMap(r => [r.m.profileId, ...r.team.memberIds]));
    this.totalEis = new Set(this.rows.flatMap(r => r.team.memberIds)).size;
    this.total = hoursSummary(wins.filter(w => allIds.has(w.profileId)),
      appts.filter(r => r.appt.hostIds.some(id => allIds.has(id))).map(r => r.appt));
    this.loading = false;
    if (this.open) this.table?.load();
  }

  toggle(r: MentorRow) {
    this.open = this.open === r.m.profileId ? null : r.m.profileId;
    this.table = this.open ? new TeamTable(this.h, r.team.memberIds, () => this.bar.period) : null;
    this.table?.load();
  }
}

/* ======================================================================================
   A&H · Utilisation: per-specialist hours with date, role, product and search filters. Same formulas as
   Home. Product = products.atcmodel; it keeps the EIS on that product's team.
   ====================================================================================== */
export class UtilTab {
  readonly bar: PeriodBar;
  product = '';
  productTeam: Set<string> | null = null;
  q = '';
  products: string[] = [];
  loading = true;
  productLoading = false;
  /* Choose specialists (design round 3): empty = everyone. Grouped Mentors / CW specialists in the picker. */
  specialistIds: string[] = [];
  qs = '';
  /* Specialist groups (design round 4): shared through availability_studio_filters, replacing the browser-only
     saved filters of round 3 (those are not carried over). */
  groups: SpecialistGroup[] = [];
  groupForm: { name: string; team: boolean; saving: boolean; error: string } | null = null;
  specialists: Specialist[] = [];
  private rows: { s: Specialist; h: Hours; sm: SummaryHours }[] = [];

  constructor(private h: SpecialistAppointmentStudioComponent) {
    this.bar = new PeriodBar(periodOf('month', new Date()), () => this.load());
  }

  async init() {
    const [all, products] = await Promise.all([this.h.svc.specialists(), this.h.svc.atcModels()]);
    // CW specialists only: mentors have their own Mentors tab (operator, 2026-12-11).
    this.specialists = all.filter(s => s.role === 'cw');
    this.products = products;
    this.loadGroups();
    await this.load();
  }

  /* ---------- Choose specialists ---------- */
  get cwOptions() {
    const q = this.qs.trim().toLowerCase();
    return this.specialists.filter(s => !q || s.name.toLowerCase().includes(q));
  }
  setSpecialists(v: (string | undefined)[]) { this.specialistIds = (v ?? []).filter((x): x is string => !!x); }
  clearSpecialists() { this.specialistIds = []; }
  get specialistLabel() {
    const n = this.specialistIds.length;
    return !n ? 'All specialists' : n === 1 ? this.h.svc.name(this.specialistIds[0]) : `${n} specialists`;
  }

  /* ---------- Specialist groups ---------- */
  async loadGroups() {
    try { this.groups = await this.h.svc.specialistGroups(); }
    catch (e) { console.error('Specialist appointment studio: specialist groups failed', e); this.groups = []; }
  }
  get canSave() { return this.specialistIds.length > 0 && !this.activeGroup; }
  get activeGroup(): SpecialistGroup | null { return this.groups.find(g => this.isApplied(g)) ?? null; }
  isApplied(g: SpecialistGroup) {
    const live = new Set(this.specialists.map(s => s.profileId));
    return [...g.specialistIds].filter(id => live.has(id)).sort().join(',') === [...this.specialistIds].sort().join(',') && this.specialistIds.length > 0;
  }
  /* Clicking the group that is on clears it; otherwise it picks its specialists (ones no longer listed are dropped). */
  applyGroup(g: SpecialistGroup) {
    if (this.isApplied(g)) { this.specialistIds = []; return; }
    const live = new Set(this.specialists.map(s => s.profileId));
    this.specialistIds = g.specialistIds.filter(id => live.has(id));
  }
  groupTitle(g: SpecialistGroup) { return (g.team ? 'Shared with the A&H team' : 'Only you') + ', saved by ' + (g.mine ? 'you' : g.createdByName || 'someone'); }
  openSave() { this.groupForm = { name: '', team: true, saving: false, error: '' }; }
  cancelSave() { this.groupForm = null; }
  async saveGroup() {
    const f = this.groupForm;
    if (!f || f.saving) return;
    const name = f.name.trim();
    if (!name) { f.error = 'Name the group.'; return; }
    if (!this.specialistIds.length) { f.error = 'Choose the specialists first.'; return; }
    const same = this.groups.find(g => g.mine && g.name.toLowerCase() === name.toLowerCase());
    f.saving = true; f.error = '';
    try {
      await this.h.svc.saveSpecialistGroup(name, [...this.specialistIds], f.team, same?.id ?? null);
      this.groupForm = null;
      this.h.snack.open(same ? `Group "${name}" updated.` : `Group "${name}" saved.`, undefined, { duration: 3000 });
      await this.loadGroups();
    } catch (e: any) {
      console.error('Specialist appointment studio: save group failed', e);
      f.error = 'Could not save the group. ' + (e?.message ?? ''); f.saving = false;
    }
  }
  async deleteGroup(g: SpecialistGroup) {
    if (!g.mine || !confirm(`Delete the group "${g.name}"?`)) return;
    try { await this.h.svc.deleteSpecialistGroup(g.id); this.groups = this.groups.filter(x => x.id !== g.id); }
    catch (e) { console.error('Specialist appointment studio: delete group failed', e); this.h.snack.open('Could not delete the group. Try again.', 'OK', { duration: 5000 }); }
  }

  /* One pass: group the period's windows and appointments by specialist, then summarise each. */
  async load() {
    this.loading = true;
    const p = this.bar.period;
    const [wins, appts] = await Promise.all([this.h.svc.windows(null, p.from, p.to), this.h.svc.appointments(null, p.from, p.to)]);
    const w = new Map<string, AvailWindow[]>(), a = new Map<string, ApptRow[]>();
    wins.forEach(x => w.set(x.profileId, [...(w.get(x.profileId) ?? []), x]));
    appts.forEach(x => x.appt.hostIds.forEach(id => a.set(id, [...(a.get(id) ?? []), x])));
    const now = new Date();
    this.rows = this.specialists.map(s => {
      const ws = w.get(s.profileId) ?? [], as = (a.get(s.profileId) ?? []).map(r => r.appt);
      return { s, h: hoursSummary(ws, as), sm: summaryHours(ws, as, now) };
    });
    this.loading = false;
  }

  setProduct(v: string | undefined) { if (v === undefined) return; this.product = v; this.onProduct(); }

  async onProduct() {
    if (!this.product) { this.productTeam = null; return; }
    this.productLoading = true;
    this.productTeam = new Set((await this.h.svc.teamForAtcModels([this.product])).memberIds);
    this.productLoading = false;
  }

  get shown(): { s: Specialist; h: Hours; sm: SummaryHours }[] {
    const q = this.q.trim().toLowerCase();
    return this.rows.filter(({ s }) =>
      (!this.productTeam || this.productTeam.has(s.profileId)) && (!q || s.name.toLowerCase().includes(q))
      && (!this.specialistIds.length || this.specialistIds.includes(s.profileId)));
  }

  /* The six top cards (design round 4) for the shown specialists: their summaries added up. */
  get cards(): SummaryHours {
    const t: SummaryHours = { totalMin: 0, bookedMin: 0, booked: 0, pendingMin: 0, pending: 0, notBookedMin: 0, deliveredMin: 0, completed: 0, cancelledMin: 0, cancelled: 0, pct: 0 };
    for (const { sm } of this.shown) {
      t.totalMin += sm.totalMin; t.bookedMin += sm.bookedMin; t.booked += sm.booked; t.pendingMin += sm.pendingMin; t.pending += sm.pending;
      t.notBookedMin += sm.notBookedMin; t.deliveredMin += sm.deliveredMin; t.completed += sm.completed; t.cancelledMin += sm.cancelledMin; t.cancelled += sm.cancelled;
    }
    t.pct = t.totalMin ? (t.deliveredMin / t.totalMin) * 100 : 0;
    return t;
  }

  /* Sum of the shown rows; utilisation recomputed from the summed hours. */
  get total(): Hours {
    const t = hoursSummary([], []);
    for (const { h } of this.shown) {
      t.availMin += h.availMin; t.bookedMin += h.bookedMin; t.deliveredMin += h.deliveredMin;
      t.cancelledMin += h.cancelledMin; t.completed += h.completed; t.noShowMin += h.noShowMin;
    }
    t.unutilisedMin = Math.max(0, t.availMin - t.deliveredMin);
    t.pct = t.availMin ? (t.deliveredMin / t.availMin) * 100 : 0;
    return t;
  }
}

/* ======================================================================================
   A&H · Delivery Type Details: delivery types and their length, view only.
   ====================================================================================== */
interface TypeRow { id: string; name: string; duration: number; group: boolean; maxbooking: number | null; changework: boolean; }

export class SettingsTab {
  rows: TypeRow[] = [];
  q = '';
  loading = true;

  constructor(private h: SpecialistAppointmentStudioComponent) {}

  async init() {
    await this.h.svc.init();
    this.rows = Object.entries(this.h.svc.mapAppointmentData).map(([id, d]: [string, any]) => ({
      id, name: d['appointmenttype'] ?? id, duration: d['duration'] ?? 0, group: !!d['groupappointment'],
      maxbooking: d['maxbooking'] ?? null, changework: !!d['ischangeworkrequired'],
    })).sort((a, b) => a.name.localeCompare(b.name));
    this.loading = false;
  }

  get shown() {
    const q = this.q.trim().toLowerCase();
    return q ? this.rows.filter(r => r.name.toLowerCase().includes(q)) : this.rows;
  }
}

/* ======================================================================================
   A&H · Book Session: Calendar (default) or By participant (the existing book-appointment, narrowed by
   the filter). Calendar: open slots for the picked product's delivery types; a collaborative type only
   shows times when every required role is free (AppointmentBookingService.mergeSlots). Needs a product
   and a delivery type (operator, 2026-10-05).
   ====================================================================================== */
interface BookGroup { typeId: string; slots: { typeId: string; slot: BookSlot }[]; }

export class BookTab {
  readonly filterBar: FilterBar;
  readonly bar: PeriodBar;
  readonly lookup: ParticipantLookup;
  filter: SasFilter = NO_FILTER;
  mode: 'calendar' | 'participant' = 'calendar';
  /* The participant the By participant tab opens on (set by the lookup's Book button). */
  participantId: string | null = null;
  /* Reschedule (design round 3): the cancelled session the next booking replaces, and the banner over the form. */
  rescheduleFrom: string | null = null;
  rescheduleNote = '';
  groupBy: SlotGrouping = 'type';
  loading = false;
  days: { date: Date; groups: BookGroup[] }[] = [];
  /* Per picked type with nothing to book in the period: why, naming the roles it needs (operator, 2026-10-05). */
  gaps: string[] = [];
  private slots: { typeId: string; slot: BookSlot }[] = [];
  private bases = new Map<string, TypeRoles>();
  private bookables = new Map<string, Promise<Bookable[]>>();
  private run = 0;

  constructor(private h: SpecialistAppointmentStudioComponent) {
    this.filterBar = new FilterBar(h.svc, 'all', h.svc.profileId, f => { this.filter = f; this.lookup.setProduct(f.productId); this.load(); });
    this.bar = new PeriodBar(periodOf('week', new Date()), () => { this.lookup.applyPeriod(); this.load(); }, true, false);
    this.lookup = new ParticipantLookup(h, () => this.bar.period, true);
  }

  get ready() { return !!this.filter.productId && !!this.filter.typeIds?.length; }

  /* Free, future slots of every specialist who holds a required role, merged per type. */
  async load() {
    const run = ++this.run;
    this.slots = []; this.days = []; this.gaps = [];
    if (!this.ready) return;
    this.loading = true;
    try {
      const typeIds = this.filter.typeIds!, now = new Date(), p = this.bar.period;
      const [wins, bases] = await Promise.all([
        this.h.svc.windows(null, p.from, p.to),
        Promise.all(typeIds.map(t => this.baseFor(t))),
      ]);
      if (run !== this.run) return;
      const out: { typeId: string; slot: BookSlot }[] = [];
      const when = p.mode === 'day' ? 'on ' + this.h.datepipe.transform(p.from, 'd MMM') : 'in the week of ' + this.h.datepipe.transform(p.from, 'd MMM');
      typeIds.forEach((t, i) => {
        const base = bases[i];
        const free: EisSlot[] = [];
        for (const role of base.required) for (const w of wins) {
          if (!w.typeIds.includes(t)) continue;
          const path = (base.eis[role] ?? []).find(x => x.split('/').pop() === w.profileId);
          if (!path) continue;
          for (const s of w.slots) {
            if (s.typeId === t && !s.booked && s.available && s.start > now && s.index != null) {
              free.push({ slotstart: s.start, slotend: s.end, docid: w.id, index: s.index, eisprofile: path, appointmentrole: role });
            }
          }
        }
        const merged = this.h.booking.mergeSlots(free, base.required, id => this.h.svc.name(id));
        merged.forEach(slot => out.push({ typeId: t, slot }));
        if (!merged.length) {
          this.gaps.push(slotGapMessage(this.h.typeLabel(t), base.required, base.eis, new Set(free.map(f => f.appointmentrole)),
            role => this.h.svc.mapRoles[role.split('/').pop()!] ?? 'another', when));
        }
      });
      this.slots = out;
      this.build();
    } catch (e) {
      if (run !== this.run) return;
      console.error('Specialist appointment studio: open slots failed', e);
      this.h.snack.open('Could not load open slots. Try again.', 'OK', { duration: 5000 });
    }
    if (run === this.run) this.loading = false;
  }

  private baseFor(typeId: string): Promise<TypeRoles> {
    const hit = this.bases.get(typeId);
    if (hit) return Promise.resolve(hit);
    return this.h.booking.typeRoles(typeId).then(b => { this.bases.set(typeId, b); return b; });
  }

  private build() {
    const p = this.bar.period, n = p.mode === 'day' ? 1 : 7, f = p.from, label = (id: string) => this.h.typeLabel(id);
    this.days = Array.from({ length: n }, (_, i) => new Date(f.getFullYear(), f.getMonth(), f.getDate() + i)).map(date => {
      const mine = this.slots.filter(x => sameDay(x.slot.start, date));
      let groups: BookGroup[];
      if (this.groupBy === 'type') {
        const ids = [...new Set(mine.map(x => x.typeId))].sort((a, b) => label(a).localeCompare(label(b)));
        groups = ids.map(typeId => ({ typeId, slots: mine.filter(x => x.typeId === typeId) }));
      } else {
        const sorted = [...mine].sort((a, b) => a.slot.start.getTime() - b.slot.start.getTime() || label(a.typeId).localeCompare(label(b.typeId)));
        groups = sorted.length ? [{ typeId: '', slots: sorted }] : [];
      }
      return { date, groups };
    });
  }

  setGroup(g: SlotGrouping) { if (g !== this.groupBy) { this.groupBy = g; this.build(); } }
  openDay(d: Date) { this.bar.period = periodOf('day', d); this.load(); }

  pick(typeId: string, slot: BookSlot) {
    const productId = this.filter.productId!, key = productId + '|' + typeId;
    if (!this.bookables.has(key)) this.bookables.set(key, this.h.booking.bookableParticipants(productId, typeId));
    this.h.openBookSlot({ typeId, productId, slot, base: this.bases.get(typeId)!, bookables: this.bookables.get(key)! }).then(changed => {
      if (!changed) return;
      this.bookables.delete(key);    // the booked participant's activity is now ongoing
      this.load();
    });
  }
}

/* ======================================================================================
   Dialogs (rendered by <ng-template>s: #addTpl, #windowTpl, #bookSlotTpl)
   ====================================================================================== */

/* Add availability. Auto = give a range and computeSlot cuts the start times. Static = the specialist's own
   slots: per slot a delivery type and a start time, ending after that type's duration; several per day.
   Each static slot is its own availability doc with only its type and a window exactly one duration long,
   so the unchanged computeSlot cuts exactly that one slot. Same doc shape as add-appointment-availability. */
export interface AddAvailabilityData { profileId: string | null; specialists: Specialist[]; date?: Date; }
interface StaticRow { typePath: string | null; start: string; }

export class AddDialog {
  readonly DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  ref: MatDialogRef<unknown, boolean> | null = null;
  picker: PersonPicker | null = null;
  profileId: string | null;
  mode: 'auto' | 'static' | null = 'auto';     // Auto configuration is selected by default
  types: TypeOption[] = [];
  picked = new Set<string>();
  existing: Interval[] = [];
  blocked: string | null = null;     // name of an unmarked appointment that blocks adding
  loadingTypes = false;
  monthAnchor: Date;
  from: Date | null = null;
  to: Date | null = null;
  picking = false;
  startTime = '09:00';
  endTime = '12:00';
  error = '';
  saving = false;
  today = new Date(new Date().setHours(0, 0, 0, 0));
  private dayRows = new Map<string, StaticRow[]>();
  /* Bulk add, design round 4 (operator 2026-12-11): any time or date can be left out of the Auto preview.
     Saved untouched = Auto (one window per date, as before). A time left out = the kept slots are saved as Static,
     one availability per slot. Only dates left out = still Auto, one window per kept date: as Static, Auto's
     30-minute-step starts would overlap and could both be booked. Keys: dropped "typePath@HH:MM", skippedDays dayKey. */
  dropped = new Set<string>();
  skippedDays = new Set<string>();

  constructor(private h: SpecialistAppointmentStudioComponent, public data: AddAvailabilityData) {
    this.profileId = data.profileId;
    const d0 = data.date && data.date >= this.today ? data.date : this.today;
    this.monthAnchor = new Date(d0.getFullYear(), d0.getMonth(), 1);
    if (data.date && data.date >= this.today) { this.from = new Date(d0); this.to = new Date(d0); }
    if (data.specialists.length && !data.profileId) {
      this.picker = new PersonPicker(data.specialists.map(s => ({ id: s.profileId, name: s.name, sub: roleLabel(s) })), null,
        v => { this.profileId = v || null; this.loadProfile(); }, 'Choose a specialist', 'Specialist');
    }
  }

  async loadProfile() {
    this.types = []; this.picked.clear(); this.blocked = null; this.error = '';
    if (!this.profileId) return;
    this.loadingTypes = true;
    const id = this.profileId;
    try {
      const [blocked, types, existing] = await Promise.all([
        this.h.svc.unmarkedLastAppointment(id), this.h.svc.typesFor(id), this.h.svc.futureIntervals(id),
      ]);
      if (id !== this.profileId) return;       // the specialist changed while loading
      this.blocked = blocked; this.types = types; this.existing = existing;
    } catch (e: any) {
      this.error = 'Could not load this specialist\'s delivery types. ' + (e?.message ?? '');
    }
    this.loadingTypes = false;
  }

  /* Auto: Select all delivery types at once (operator, 2026-10-05). */
  get allPicked() { return this.types.length > 0 && this.types.every(t => this.picked.has(t.path)); }
  toggleAllTypes() { this.picked = this.allPicked ? new Set() : new Set(this.types.map(t => t.path)); }
  toggleType(t: TypeOption) { this.picked.has(t.path) ? this.picked.delete(t.path) : this.picked.add(t.path); }
  pickedTypes(): TypeOption[] { return this.types.filter(t => this.picked.has(t.path)); }

  /* ---------- single-month range calendar: first click = start, second click = end ---------- */
  monthCells(): (Date | null)[] {
    const first = this.monthAnchor, lead = (first.getDay() + 6) % 7;
    const n = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    return [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => new Date(first.getFullYear(), first.getMonth(), i + 1))];
  }
  shiftMonth(dir: number) { this.monthAnchor = new Date(this.monthAnchor.getFullYear(), this.monthAnchor.getMonth() + dir, 1); }
  canGoBack() { return this.monthAnchor > new Date(this.today.getFullYear(), this.today.getMonth(), 1); }
  pickDay(d: Date) {
    if (!this.picking || !this.from || d < this.from) { this.from = d; this.to = d; this.picking = true; }
    else { this.to = d; this.picking = false; }
  }
  inRange(d: Date) { return !!this.from && !!this.to && d >= this.from && d <= this.to; }
  isEdge(d: Date) { return (!!this.from && sameDay(d, this.from)) || (!!this.to && sameDay(d, this.to)); }
  isToday(d: Date) { return sameDay(d, this.today); }
  dates(): Date[] { return this.from && this.to ? daysBetween(this.from, this.to) : []; }

  private at(d: Date, hhmm: string): Date {
    const [hh, mm] = hhmm.split(':').map(Number);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), hh, mm, 0, 0);
  }
  private mins(hhmm: string) { const [hh, mm] = hhmm.split(':').map(Number); return hh * 60 + mm; }
  windowMin(): number { return !this.startTime || !this.endTime ? 0 : this.mins(this.endTime) - this.mins(this.startTime); }

  /* ---------- Static: per picked date, rows of one delivery type + a start time ---------- */
  dayKey(d: Date) { return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; }
  /* The rows for a date; a date seen for the first time starts with one empty slot. */
  rowsFor(d: Date): StaticRow[] {
    const k = this.dayKey(d);
    if (!this.dayRows.has(k)) this.dayRows.set(k, [{ typePath: null, start: '' }]);
    return this.dayRows.get(k)!;
  }
  setSlotType(r: StaticRow, v: string | null | undefined) { if (v !== undefined) r.typePath = v; }
  typeOf(r: StaticRow) { return this.types.find(t => t.path === r.typePath) ?? null; }
  rowEndMin(r: StaticRow): number | null { const t = this.typeOf(r); return t && r.start ? this.mins(r.start) + t.duration : null; }
  rowEnd(r: StaticRow): string {
    const e = this.rowEndMin(r);
    if (e == null) return '—';
    return new Date(2000, 0, 1, Math.floor(e / 60), e % 60).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  /* A new slot starts empty: the specialist picks the type and start time, the end follows. */
  addRow(d: Date) { this.dayRows.set(this.dayKey(d), [...this.rowsFor(d), { typePath: null, start: '' }]); }
  removeRow(d: Date, i: number) { this.dayRows.set(this.dayKey(d), this.rowsFor(d).filter((_, k) => k !== i)); }
  /* Copy the first day's slots onto every other picked date. */
  copyToAll() {
    const [first, ...rest] = this.dates();
    if (!first) return;
    const src = this.rowsFor(first);
    rest.forEach(d => this.dayRows.set(this.dayKey(d), src.map(r => ({ ...r }))));
  }
  slotCount() { return this.dates().reduce((a, d) => a + this.rowsFor(d).length, 0); }
  private dayLabel(d: Date) { return d.toDateString().slice(0, 10); }

  /* ---------- Auto preview: leave a time or a date out ---------- */
  private hhmm(d: Date) { return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
  dropKey(t: TypeOption, s: Date) { return t.path + '@' + this.hhmm(s); }
  isDropped(t: TypeOption, s: Date) { return this.dropped.has(this.dropKey(t, s)); }
  toggleDrop(t: TypeOption, s: Date) { const k = this.dropKey(t, s); this.dropped.has(k) ? this.dropped.delete(k) : this.dropped.add(k); this.error = ''; }
  isSkipped(d: Date) { return this.skippedDays.has(this.dayKey(d)); }
  toggleDay(d: Date) { const k = this.dayKey(d); this.skippedDays.has(k) ? this.skippedDays.delete(k) : this.skippedDays.add(k); this.error = ''; }
  keptDates(): Date[] { return this.dates().filter(d => !this.isSkipped(d)); }
  /* A time shown in the preview was left out: the save turns into Static slots. */
  get edited(): boolean {
    return this.mode === 'auto' && this.preview().some(p => p.starts.some(s => this.isDropped(p.t, s)));
  }
  get anySkipped(): boolean { return this.mode === 'auto' && this.dates().some(d => this.isSkipped(d)); }
  keptStarts(p: { t: TypeOption; starts: Date[] }) { return p.starts.filter(s => !this.isDropped(p.t, s)); }
  autoSlotsPerDay() { return this.preview().reduce((a, p) => a + this.keptStarts(p).length, 0); }
  autoSlotTotal() { return this.autoSlotsPerDay() * this.keptDates().length; }
  resetLeftOut() { this.dropped.clear(); this.skippedDays.clear(); this.error = ''; }

  /* The start times computeSlot will cut for one day (same every day of the range). */
  preview(): { t: TypeOption; starts: Date[]; fits: boolean }[] {
    const base = this.from ?? this.today, s = this.at(base, this.startTime), e = this.at(base, this.endTime);
    const byId = previewSlots(s, e, this.pickedTypes().map(t => ({ id: t.path, duration: t.duration })));
    return this.pickedTypes().map(t => ({ t, starts: (byId[t.path] ?? []).map(x => x.start), fits: (byId[t.path] ?? []).length > 0 }));
  }

  /* Every [start,end) the save would write. */
  intervals(): { d: Date; s: Date; e: Date; typePath: string; n: number }[] {
    const out: { d: Date; s: Date; e: Date; typePath: string; n: number }[] = [];
    for (const d of this.dates()) {
      if (this.mode === 'auto' && this.edited) {
        if (this.isSkipped(d)) continue;
        let n = 0;
        for (const p of this.preview()) for (const st of this.keptStarts(p)) {
          const s = this.at(d, this.hhmm(st));
          out.push({ d, s, e: new Date(s.getTime() + p.t.duration * 60000), typePath: p.t.path, n: ++n });
        }
      } else if (this.mode === 'auto') {
        if (this.pickedTypes().length && !this.isSkipped(d)) out.push({ d, s: this.at(d, this.startTime), e: this.at(d, this.endTime), typePath: '', n: 0 });
      } else {
        this.rowsFor(d).forEach((r, i) => {
          const t = this.typeOf(r);
          if (t && r.start) { const s = this.at(d, r.start); out.push({ d, s, e: new Date(s.getTime() + t.duration * 60000), typePath: t.path, n: i + 1 }); }
        });
      }
    }
    return out;
  }

  private validate(): string {
    if (!this.profileId) return 'Choose the specialist.';
    if (this.blocked) return `The last appointment '${this.blocked}' Status is not updated by the specialist. Please update to proceed.`;
    if (!this.mode) return 'Choose Auto configuration or Static.';
    if (this.mode === 'auto' && !this.picked.size) return 'Choose at least one delivery type.';
    if (!this.from || !this.to || this.picking) return 'Choose the dates: the first day, then the last day.';
    if (this.mode === 'static') {
      if (!this.slotCount()) return 'Add at least one slot.';
      for (const d of this.dates()) {
        const rows = this.rowsFor(d), day = this.dayLabel(d);
        const bad = rows.findIndex(r => !r.typePath || !r.start);
        if (bad >= 0) return `${day}, slot ${bad + 1}: choose the delivery type and the start time.`;
        const late = rows.findIndex(r => (this.rowEndMin(r) ?? 0) > 24 * 60);
        if (late >= 0) return `${day}, slot ${late + 1} runs past midnight. Choose an earlier start time.`;
        for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
          const a = rows[i], b = rows[j];
          if (this.mins(a.start) < this.rowEndMin(b)! && this.mins(b.start) < this.rowEndMin(a)!) return `${day}: slots ${i + 1} and ${j + 1} overlap. Change a start time.`;
        }
      }
    }
    if (this.mode === 'auto') {
      if (this.windowMin() <= 0) return 'The end time must be after the start time.';
      const longest = Math.max(...this.pickedTypes().map(t => t.duration));
      if (!this.edited && this.windowMin() < longest) return `${longest} Minutes difference required for the selected delivery types.`;
      if (!this.keptDates().length) return 'Every date is left out. Keep at least one date.';
      if (this.edited) {
        if (!this.autoSlotsPerDay()) return 'Every time is left out. Keep at least one slot.';
        // Kept slots become separate availabilities; booking one only closes slots inside its own availability,
        // so two kept slots that overlap could both be booked. Same rule as Static.
        const day = this.intervals().filter(x => sameDay(x.d, this.keptDates()[0]));
        for (let i = 0; i < day.length; i++) for (let j = i + 1; j < day.length; j++) {
          const a = day[i], b = day[j];
          if (a.s < b.e && b.s < a.e) {
            const nm = (x: typeof a) => `${this.types.find(t => t.path === x.typePath)?.name ?? ''} ${x.s.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
            return `${nm(a)} and ${nm(b)} overlap. As separate slots both could be booked, so leave one of them out.`;
          }
        }
      }
    }
    const all = this.intervals();
    const past = all.find(x => x.s <= new Date());
    if (past) return past.n ? `Slot ${past.n} on ${past.d.toDateString().slice(4, 10)} has already started. Choose a later time or date.`
                             : 'That time has already passed. Choose a later date or time.';
    const clash = all.filter(x => overlapsAny(x.s, x.e, this.existing));
    if (clash.length) {
      const days = [...new Set(clash.map(x => x.d.toDateString().slice(4, 10)))].join(', ');
      return `This overlaps availability already given on ${days}. Change the time or the dates.`;
    }
    return '';
  }

  async save() {
    this.error = this.validate();
    if (this.error) return;
    this.saving = true;
    try {
      const fs = this.h.firestore, batch = writeBatch(fs), profileref = this.h.svc.profileRef(this.profileId!);
      const put = (data: Record<string, any>) => {
        const id = doc(collection(fs, 'availability')).id;
        batch.set(doc(fs, 'availability/' + id), { id, profileref, ...data });
      };
      if (this.mode === 'auto' && !this.edited) {
        const appointments = this.pickedTypes().map(t => doc(fs, t.path));
        for (const d of this.keptDates()) put({ starttime: this.at(d, this.startTime), endtime: this.at(d, this.endTime), appointments });
      } else {
        // One doc per slot, holding only its own type, window = one duration: computeSlot writes exactly that slot.
        for (const x of this.intervals()) put({ starttime: x.s, endtime: x.e, appointments: [doc(fs, x.typePath)] });
      }
      await batch.commit();
      this.ref?.close(true);
    } catch (e: any) {
      this.error = String(e?.message ?? e);
      this.saving = false;
    }
  }

  close() { this.ref?.close(false); }
}

/* Availability details: what a window offers (delivery types with length, slots given / booked / still open)
   and the sessions booked in it. Delete only while nothing is booked and it has not started.
   Closes with 'delete' or the session to open. */
export class WindowDialog {
  ref: MatDialogRef<unknown, 'delete' | ApptRow | undefined> | null = null;
  readonly now = new Date();
  readonly types: { id: string; name: string; duration: number; given: number; booked: number; open: number }[];
  readonly status: string;
  readonly canDelete: boolean;

  constructor(h: SpecialistAppointmentStudioComponent, public w: AvailWindow, public sessions: ApptRow[], public holds: QueueHold[] = []) {
    this.types = w.typeIds.map(id => {
      const slots = w.slots.filter(s => s.typeId === id), meta = h.svc.mapAppointmentData[id] ?? {};
      return {
        id, name: meta['appointmenttype'] ?? id, duration: meta['duration'] ?? 0, given: slots.length,
        booked: slots.filter(s => s.booked).length,
        open: slots.filter(s => s.available && !s.booked && s.start > this.now).length,
      };
    });
    this.status = windowStatus(w, sessions.map(r => r.appt), this.now);
    this.canDelete = w.start > this.now && !w.slots.some(s => s.booked) && !holds.length;
  }

  statusOf(r: ApptRow) { const s = apptStatus(r.appt, this.now); return s === 'Pending' ? 'To close' : s; }
}

/* Book a participant into a calendar slot. Only participants with the product active and this delivery
   type ready, and whose assigned specialists (customer_eismapping) fit the slot's specialists. Writes through
   AppointmentBookingService.book, the same write as Book Appointment. Closes with true once booked. */
export interface BookSlotData { typeId: string; productId: string; slot: BookSlot; base: TypeRoles; bookables: Promise<Bookable[]>; }

export class BookSlotDialog {
  ref: MatDialogRef<unknown, boolean> | null = null;
  loading = true;
  saving = false;
  picker: PersonPicker | null = null;
  excluded = 0;
  participantId: string | null = null;
  readonly ready: Promise<void>;
  private eligible = new Map<string, { b: Bookable; plan: RolePlan }>();

  constructor(private h: SpecialistAppointmentStudioComponent, public data: BookSlotData) {
    this.ready = this.init();
  }

  private async init() {
    try {
      const all = await this.data.bookables;
      for (const b of all) {
        const plan = this.h.booking.planForSlot(this.data.base, b, this.data.slot);
        if (plan) this.eligible.set(b.participantId, { b, plan });
      }
      this.excluded = all.length - this.eligible.size;
      const people = [...this.eligible.keys()].map(id => ({ id, name: this.h.svc.name(id) })).sort((a, b) => a.name.localeCompare(b.name));
      this.picker = new PersonPicker(people, null, v => this.participantId = v || null, 'Choose a participant', 'Participant');
    } catch (e) {
      console.error('Specialist appointment studio: participants failed', e);
      this.h.snack.open('Could not load participants. Try again.', 'OK', { duration: 5000 });
    }
    this.loading = false;
  }

  get typeName() { return this.h.svc.mapAppointment[this.data.typeId] ?? 'session'; }

  async book() {
    const hit = this.participantId ? this.eligible.get(this.participantId) : null;
    if (!hit) return;
    this.saving = true;
    if (this.picker) this.picker.disabled = true;
    try {
      const result = await this.h.booking.book({
        slot: this.data.slot, typeId: this.data.typeId, plan: hit.plan, participantId: hit.b.participantId,
        target: hit.b.target, loggedinPID: this.h.svc.profileId,
      });
      this.h.snack.open(result === 'unavailable' ? 'This slot was just taken. Pick another one.' : `Booked ${this.h.svc.name(hit.b.participantId)}.`,
        result === 'unavailable' ? 'OK' : undefined, { duration: result === 'unavailable' ? 5000 : 3000 });
      this.ref?.close(true);
    } catch (e) {
      console.error('Specialist appointment studio: booking failed', e);
      this.h.snack.open('Could not book. Try again.', 'OK', { duration: 5000 });
      this.saving = false;
      if (this.picker) this.picker.disabled = false;
    }
  }
}

/* Remove availability for a date range (design round 3, operator 2026-12-04). Removes only whole windows that
   have nothing booked: no booked slot, no session, no Queue Planner reservation, not started. Windows with
   bookings stay and are listed with their sessions. Hand-closing single slots was dropped (operator, 2026-12-04),
   so with only some delivery activities picked, a window that also offers another activity stays as it is. */
export interface RemoveData { profileId: string | null; specialists: Specialist[]; }
export type RemoveWhy = '' | 'booked' | 'queue' | 'other';
export interface RemoveRow { w: AvailWindow; why: RemoveWhy; sessions: ApptRow[]; holds: QueueHold[]; others: string[]; }
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromYmd = (v: string): Date | null => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v ?? ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };

export class RemoveDialog {
  ref: MatDialogRef<unknown, number> | null = null;
  picker: PersonPicker | null = null;
  profileId: string | null;
  from: string;
  to: string;
  types: { id: string; name: string }[] = [];
  typeIds: string[] = [];          // empty = every delivery activity
  rows: RemoveRow[] = [];
  loading = false;
  saving = false;
  error = '';
  private run = 0;

  constructor(private h: SpecialistAppointmentStudioComponent, data: RemoveData) {
    this.profileId = data.profileId;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    this.from = ymd(today);
    this.to = ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 6));
    if (data.specialists.length && !data.profileId) {
      this.picker = new PersonPicker(data.specialists.map(s => ({ id: s.profileId, name: s.name, sub: roleLabel(s) })), null,
        v => { this.profileId = v || null; this.typeIds = []; this.load(); }, 'Choose a specialist', 'Specialist');
    }
  }

  get name() { return this.profileId ? this.h.svc.name(this.profileId) : ''; }

  /* The specialist's future windows between the two dates, each with why it stays (or '' = it goes). */
  async load() {
    const run = ++this.run, pid = this.profileId, f = fromYmd(this.from), t0 = fromYmd(this.to);
    this.error = '';
    if (!pid || !f || !t0) { this.rows = []; return; }
    if (t0 < f) { this.rows = []; this.error = 'The last day must be on or after the first day.'; return; }
    const t = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + 1), now = new Date();
    this.loading = true;
    try {
      const [wins, appts, holds] = await Promise.all([
        this.h.svc.windows([pid], f, t), this.h.svc.appointments([pid], f, t), this.h.svc.queueHolds(f, t),
      ]);
      if (run !== this.run) return;
      const future = wins.filter(w => w.start > now).sort((a, b) => a.start.getTime() - b.start.getTime());
      const ids = [...new Set(future.flatMap(w => w.typeIds))];
      this.types = ids.map(id => ({ id, name: this.h.typeLabel(id) })).sort((a, b) => a.name.localeCompare(b.name));
      this.typeIds = this.typeIds.filter(id => ids.includes(id));
      const pick = this.typeIds;
      this.rows = future.filter(w => !pick.length || w.typeIds.some(x => pick.includes(x))).map(w => {
        const sessions = appts.filter(r => !r.appt.cancelled && r.appt.hostIds.includes(pid) && r.appt.start >= w.start && r.appt.start < w.end).sort(byStart);
        const held = holds.filter(x => x.availabilityid === w.id && x.end > now);
        const others = pick.length ? w.typeIds.filter(x => !pick.includes(x)) : [];
        const why: RemoveWhy = w.slots.some(x => x.booked) || sessions.length ? 'booked' : held.length ? 'queue' : others.length ? 'other' : '';
        return { w, why, sessions, holds: held, others };
      });
    } catch (e) {
      if (run !== this.run) return;
      console.error('Specialist appointment studio: remove availability load failed', e);
      this.error = 'Could not load the availability. Try again.';
      this.rows = [];
    }
    if (run === this.run) this.loading = false;
  }
  setTypes(v: (string | undefined)[]) { this.typeIds = (v ?? []).filter((x): x is string => !!x); this.load(); }

  get removable() { return this.rows.filter(r => !r.why); }
  get kept() { return this.rows.filter(r => r.why); }
  get removeMin() { return this.removable.reduce((a, r) => a + (r.w.end.getTime() - r.w.start.getTime()) / 60000, 0); }
  get removeDays() { return new Set(this.removable.map(r => r.w.start.toDateString())).size; }
  get keptSessions() { return this.kept.reduce((a, r) => a + r.sessions.length, 0); }
  keptNote(r: RemoveRow): string {
    if (r.why === 'booked') return r.sessions.length
      ? r.sessions.map(x => `${this.h.t(x.appt.start)} ${this.h.typeName(x)} · ${this.h.svc.name(x.appt.participantId)}`).join('; ')
      : 'Has a booked slot';
    if (r.why === 'queue') return `Reserved for queue: ${[...new Set(r.holds.map(x => x.queueName))].join(', ')}`;
    return 'Also offers ' + r.others.map(x => this.h.typeLabel(x)).join(', ');
  }

  /* Deletes in transactions that re-read each window first: one booked since the list was built is skipped. */
  async remove() {
    const ids = this.removable.map(r => r.w.id);
    if (!ids.length || this.saving) return;
    this.saving = true; this.error = '';
    let removed = 0, skipped = 0;
    try {
      for (let i = 0; i < ids.length; i += 100) {
        const part = ids.slice(i, i + 100);
        const res = await runTransaction(this.h.firestore, async tx => {
          const snaps = await Promise.all(part.map(id => tx.get(doc(this.h.firestore, 'availability/' + id))));
          let n = 0, k = 0;
          snaps.forEach(sn => {
            const d: any = sn.data();
            if (!d) return;
            const booked = (d['appointments'] ?? []).some((r: any) => (d[r.id] ?? []).some((x: any) => x?.booked));
            if (booked) { k++; return; }
            tx.delete(sn.ref); n++;
          });
          return { n, k };
        });
        removed += res.n; skipped += res.k;
      }
      if (skipped) this.h.snack.open(`${skipped} window${skipped === 1 ? ' was' : 's were'} kept: booked meanwhile or now inside the 12-hour cut-off.`, 'OK', { duration: 6000 });
      this.ref?.close(removed);
    } catch (e: any) {
      console.error('Specialist appointment studio: remove availability failed', e);
      this.error = 'Could not remove the availability. ' + (removed ? `${removed} window${removed === 1 ? ' was' : 's were'} removed before the error.` : 'Nothing was removed.');
      this.saving = false;
    }
  }
  close() { this.ref?.close(0); }
}

/* Cancel session / Reschedule (design round 3, operator 2026-12-04). Who cancelled (or asked to move it) is
   required and starts empty — nothing is pre-selected. Participant = the one who booked it; specialist = the only
   host, or picked from the hosts; A&H team = picked from users with the ahmember role. */
export class CancelDialog {
  ref: MatDialogRef<unknown, CancelRequest | undefined> | null = null;
  kind: CancelKind | null = null;
  byId: string | null = null;
  reason = '';
  hostPicker: PersonPicker | null = null;
  ahPicker: PersonPicker | null = null;
  ahLoading = false;
  readonly LATE_MIN = CANCEL_LATE_MIN;

  constructor(private h: SpecialistAppointmentStudioComponent, public r: ApptRow, public mode: 'cancel' | 'reschedule') {}

  get hosts() { return this.r.appt.hostIds; }
  get hostNames() { return this.hosts.map(id => this.h.svc.name(id)).join(' + ') || 'the specialist'; }
  get when() {
    const a = this.r.appt;
    return `${this.h.datepipe.transform(a.start, 'EEE d MMM')}, ${this.h.t(a.start)} – ${this.h.t(a.end)}`;
  }

  async setKind(k: CancelKind) {
    this.kind = k; this.byId = null; this.hostPicker = null; this.ahPicker = null;
    if (k === 'participant') this.byId = this.r.appt.participantId;
    else if (k === 'specialist') {
      if (this.hosts.length === 1) this.byId = this.hosts[0];
      else this.hostPicker = new PersonPicker(this.hosts.map(id => ({ id, name: this.h.svc.name(id) })), null,
        v => this.byId = v || null, 'Choose the specialist', 'Specialist');
    } else {
      this.ahLoading = true;
      try {
        // The session's own specialists are left out: who cancelled is read back from the id, and a host's id
        // reads as a specialist cancel (labels and the time rule). The signed-in user is pre-filled when they
        // are an A&H member and not a host (round-3 test run); still changeable.
        const list = (await this.h.svc.ahMembers()).filter(p => !this.hosts.includes(p.id));
        const me = list.some(p => p.id === this.h.svc.profileId) ? this.h.svc.profileId : null;
        if (this.kind === 'ah') {
          this.byId = me;
          this.ahPicker = new PersonPicker(list, me, v => this.byId = v || null, 'Choose the A&H member', 'A&H member');
        }
      } catch (e) {
        console.error('Specialist appointment studio: A&H members failed', e);
        this.h.snack.open('Could not load the A&H team. Try again.', 'OK', { duration: 5000 });
      }
      this.ahLoading = false;
    }
  }

  /* What happens to the time, said before anything is written. */
  get outcome(): string {
    if (!this.kind) return '';
    if (isLateCancel(this.r.appt.start, new Date())) return `It starts within ${CANCEL_LATE_MIN} minutes, so ${this.when} stays closed.`;
    if (this.kind !== 'specialist') return `${this.when} goes back to ${this.hostNames}'s open slots.`;
    // Specialist: only the one who cancelled loses the time; a joint partner gets it back.
    const names = (ids: string[]) => ids.map(id => this.h.svc.name(id)).join(' + ');
    if (!this.byId) return `${this.when} is taken out of the cancelling specialist's availability` +
      (this.hosts.length > 1 ? '; the other specialist gets it back.' : '.');
    const others = this.hosts.filter(id => id !== this.byId);
    return `${this.when} is taken out of ${names([this.byId])}'s availability` +
      (others.length ? ` and goes back to ${names(others)}'s open slots.` : '.');
  }
  get valid() { return !!this.kind && !!this.byId; }
  confirm() { if (this.valid) this.ref?.close({ kind: this.kind!, byId: this.byId!, reason: this.reason }); }
  close() { this.ref?.close(undefined); }
}

/* ======================================================================================
   The component
   ====================================================================================== */
@Component({
  selector: 'app-specialist-appointment-studio',
  imports: [
    DatePipe, DecimalPipe, NgTemplateOutlet, FormsModule, MatIconModule, MatMenuModule, MatProgressSpinnerModule,
    MatSelectModule, MatSnackBarModule, MatTooltipModule, NgxMatSelectSearchModule, BookAppointmentComponent,
  ],
  templateUrl: './specialist-appointment-studio.component.html',
  styleUrl: './specialist-appointment-studio.component.css',
  encapsulation: ViewEncapsulation.None,
  providers: [SpecialistAppointmentService, DatePipe],
})
export class SpecialistAppointmentStudioComponent implements OnInit, OnDestroy {
  readonly VIEW_LABEL = VIEW_LABEL;
  readonly DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  readonly WINDOW_STATUSES = WINDOW_STATUSES;
  readonly WINDOW_PILL = WINDOW_PILL;
  readonly fmtHours = fmtHours;
  /* Search text per dropdown (every dropdown is searchable, operator 2026-10-07). */
  q: Record<string, string> = {};
  hit(key: string, label: string) { const t = (this.q[key] ?? '').trim().toLowerCase(); return !t || label.toLowerCase().includes(t); }

  loading = true;
  viewRole: ViewRole = null;
  views: Exclude<ViewRole, null>[] = [];
  noProduct = false;          // Mentor view, but no product owner assigned
  nav: NavItem[] = [];
  tab: SasTab = 'home';

  /* The open tab's state; a new one each time a tab opens, so every tab loads fresh. */
  home: HomeTab | null = null;
  team: TeamTab | null = null;
  mentors: MentorsTab | null = null;
  util: UtilTab | null = null;
  settings: SettingsTab | null = null;
  book: BookTab | null = null;
  /* The open dialogs' state. */
  add: AddDialog | null = null;
  win: WindowDialog | null = null;
  bookSlot: BookSlotDialog | null = null;
  remove: RemoveDialog | null = null;
  cancelDlg: CancelDialog | null = null;

  /* Join opens 5 min before start; this clock re-checks every 30 s without a reload. */
  clock = new Date();
  private clockTimer: ReturnType<typeof setInterval> | null = null;

  @ViewChild('addTpl', { static: true }) addTpl!: TemplateRef<unknown>;
  @ViewChild('windowTpl', { static: true }) windowTpl!: TemplateRef<unknown>;
  @ViewChild('bookSlotTpl', { static: true }) bookSlotTpl!: TemplateRef<unknown>;
  @ViewChild('removeTpl', { static: true }) removeTpl!: TemplateRef<unknown>;
  @ViewChild('cancelTpl', { static: true }) cancelTpl!: TemplateRef<unknown>;

  constructor(
    public svc: SpecialistAppointmentService, public booking: AppointmentBookingService, public firestore: Firestore,
    public snack: MatSnackBar, private dialog: MatDialog, public datepipe: DatePipe, private guard: AuthguardService,
    private router: Router, private zone: NgZone,
  ) {}

  async ngOnInit() {
    // Outside the zone so the app (and tests) still settle; back inside only to tick the clock.
    this.zone.runOutsideAngular(() => this.clockTimer = setInterval(() => this.zone.run(() => this.clock = new Date()), 30000));
    try {
      await this.svc.init();
      this.views = this.svc.views;
      this.setView(this.svc.viewRole);
    } catch (e) {
      console.error('Specialist appointment studio: init failed', e);
    }
    this.loading = false;
  }

  ngOnDestroy() { if (this.clockTimer) clearInterval(this.clockTimer); }

  /* View as: switch to another view the user holds a role for. The tab opens fresh with the new view. */
  setView(v: ViewRole) {
    this.viewRole = v;
    this.svc.viewRole = v;
    this.noProduct = v === 'mentor' && !ownsProduct(this.svc.roles);
    this.nav = v && !this.noProduct ? NAV[v] : [];
    this.go(this.nav[0]?.tab ?? 'home', !this.nav.length);
  }

  get showSide() { return this.nav.length > 1 || this.views.length > 1; }

  go(tab: SasTab, skipLoad = false) {
    this.tab = tab;
    this.home = this.team = this.mentors = this.util = this.settings = this.book = null;
    if (!skipLoad) {
      const start = (x: { init?: () => Promise<unknown> } | null) => x?.init?.().catch(e => console.error('Specialist appointment studio: tab failed', e));
      if (tab === 'home' || tab === 'overview' || tab === 'avail') start(this.home = new HomeTab(this, tab === 'home' ? 'self' : tab === 'avail' ? 'one' : 'all'));
      else if (tab === 'team') start(this.team = new TeamTab(this));
      else if (tab === 'mentors') start(this.mentors = new MentorsTab(this));
      else if (tab === 'util') start(this.util = new UtilTab(this));
      else if (tab === 'settings') start(this.settings = new SettingsTab(this));
      else if (tab === 'book') this.book = new BookTab(this);
    }
    if (typeof window !== 'undefined') window.scrollTo(0, 0);
  }

  /* Lookup → Book: open Book Session's By participant tab on that product and delivery type, with the
     participant already picked (operator, 2026-11-24; it used to open the Calendar tab). */
  async bookStep(productId: string, typeId: string, participantId: string | null = null, rescheduleFrom: ApptRow | null = null) {
    if (this.tab !== 'book') this.go('book');
    const b = this.book!;
    b.mode = 'participant';
    b.participantId = participantId;
    b.rescheduleFrom = rescheduleFrom?.appt.id ?? null;
    b.rescheduleNote = rescheduleFrom
      ? `Rescheduling ${this.svc.name(rescheduleFrom.appt.participantId)}'s ${this.typeName(rescheduleFrom)} (was ${this.datepipe.transform(rescheduleFrom.appt.start, 'EEE d MMM, H:mm')}). It is cancelled; pick the new time below.`
      : '';
    await b.filterBar.ready;
    b.filterBar.productId = productId;
    b.filterBar.typeIds = [typeId];
    b.filterBar.emit();
  }

  /* ---------- dialogs ---------- */
  private readonly dialogBox = { panelClass: 'sas-dialog-panel', autoFocus: false, maxWidth: '96vw' } as const;

  openAdd(data: AddAvailabilityData): Promise<boolean> {
    this.add = new AddDialog(this, data);
    if (this.add.profileId) this.add.loadProfile();
    const ref = this.dialog.open<unknown, unknown, boolean>(this.addTpl, { ...this.dialogBox, disableClose: true });
    this.add.ref = ref;
    return firstValueFrom(ref.afterClosed()).then(v => { this.add = null; return !!v; });
  }

  openWindow(w: AvailWindow, sessions: ApptRow[], holds: QueueHold[] = []): Promise<'delete' | ApptRow | undefined> {
    this.win = new WindowDialog(this, w, sessions, holds);
    const ref = this.dialog.open<unknown, unknown, 'delete' | ApptRow>(this.windowTpl, this.dialogBox);
    this.win.ref = ref;
    return firstValueFrom(ref.afterClosed()).then(v => { this.win = null; return v; });
  }

  openRemove(data: RemoveData): Promise<number> {
    this.remove = new RemoveDialog(this, data);
    this.remove.load();
    const ref = this.dialog.open<unknown, unknown, number>(this.removeTpl, { ...this.dialogBox, disableClose: true });
    this.remove.ref = ref;
    return firstValueFrom(ref.afterClosed()).then(n => {
      this.remove = null;
      if (n) this.snack.open(`${n} availability window${n === 1 ? '' : 's'} removed.`, 'OK', { duration: 5000 });
      return n ?? 0;
    });
  }

  /* Reschedule = cancel, then book an open slot (operator, 2026-12-04). Only for a product session that Book
     Session can book again; Journey Coaching / onboarding sessions are booked from their own screens. */
  reschedulable(r: ApptRow) {
    const d = r.raw ?? {};
    return !!r.appt.productId && !!r.appt.typeId && !!r.appt.participantId && d['journeycoach'] !== true && d['onboarding'] !== true;
  }

  /* One cancel for the studio (design round 3): who cancelled is required, the session and its slots are written
     in one transaction (SpecialistAppointmentService.cancelSession), then the same follow-ups as authguard
     cancelAppointment. Reschedule then opens Book Session on that participant and activity. */
  async cancelFlow(r: ApptRow, mode: 'cancel' | 'reschedule', reload: () => void) {
    if (this.svc.viewRole !== 'ah') return;
    if (r.appt.cancelled || r.appt.attended || r.appt.start <= new Date()) {
      this.snack.open('Only sessions that haven\'t started can be cancelled or rescheduled here.', 'OK', { duration: 5000 });
      return;
    }
    const queue = await this.svc.queueTaken(r.appt.id).catch(() => null);
    if (queue) {
      alert(`This session was booked through the Queue Planner (${queue}), so it can't be cancelled or rescheduled here.`);
      return;
    }
    if (mode === 'reschedule' && !this.reschedulable(r)) mode = 'cancel';
    this.cancelDlg = new CancelDialog(this, r, mode);
    const ref = this.dialog.open<unknown, unknown, CancelRequest>(this.cancelTpl, { ...this.dialogBox, disableClose: true });
    this.cancelDlg.ref = ref;
    const req = await firstValueFrom(ref.afterClosed());
    this.cancelDlg = null;
    if (!req) return;
    try {
      const ok = await this.svc.cancelSession(r, req);
      if (!ok) { this.snack.open('This session was already cancelled.', 'OK', { duration: 5000 }); reload(); return; }
    } catch (e: any) {
      console.error('Specialist appointment studio: cancel failed', e);
      alert('Could not cancel the session. Nothing was changed.\n' + (e?.message ?? e));
      return;
    }
    try { await this.afterCancel(r); } catch (e) { console.error('Specialist appointment studio: after-cancel steps failed', e); }
    if (mode === 'reschedule') {
      this.bookStep(r.appt.productId!, r.appt.typeId!, r.appt.participantId, r);
    } else {
      this.snack.open('Session cancelled.', undefined, { duration: 3000 });
      reload();
    }
  }

  /* authguard cancelAppointment's follow-ups: the journey product goes back to "to schedule"; the activity's
     deliverable is ready to book again (or the journey coach dates are recomputed). */
  private async afterCancel(r: ApptRow) {
    const d = r.raw ?? {};
    const jc = d['journeycoach'] === true, ob = d['onboarding'] === true;
    if (jc || ob) {
      const p = d['participantjourneyproductid'] ?? d['participantjourneyproduct'];
      const id = typeof p === 'string' ? p : p?.id;
      if (id) await updateDoc(doc(this.firestore, 'participantjourneyproduct/' + id), { onboardingscheduled: null, onreschedule: true });
    }
    if (jc) await this.guard.updateJourneyCoach({ profileid: r.appt.participantId, participantjourneyid: d['participantjourneyid'] ?? null });
    else await this.guard.updateDeliveryStatus('appointments/' + r.appt.id, 'ready');
  }

  openBookSlot(data: BookSlotData): Promise<boolean> {
    this.bookSlot = new BookSlotDialog(this, data);
    const ref = this.dialog.open<unknown, unknown, boolean>(this.bookSlotTpl, { ...this.dialogBox, disableClose: true });
    this.bookSlot.ref = ref;
    return firstValueFrom(ref.afterClosed()).then(v => { this.bookSlot = null; return !!v; });
  }

  /* The appointment calendar's dialog: details, Update Status (when pending) and, for A&H, Cancel. */
  openAppointment(r: ApptRow, reload: () => void) {
    const isAh = this.svc.viewRole === 'ah';
    const ref = this.dialog.open(AppointmentDetailComponent, {
      data: this.svc.buildMeta(r, { disableCancel: !isAh }), disableClose: true, autoFocus: false,
    });
    ref.afterClosed().subscribe(data => {
      // Cancel from the details dialog goes through the studio's own cancel (who cancelled, one transaction).
      if (data != null && isAh) { this.cancelFlow(r, 'cancel', reload); return; }
      // Update Status opens MarkAppointmentStatusComponent; reload once that has closed too.
      const again = () => setTimeout(reload, 800);
      if (this.dialog.openDialogs.length) this.dialog.afterAllClosed.pipe(take(1)).subscribe(again);
      else again();
    });
  }

  /* ---------- Join: 5 minutes before the start until the end ---------- */
  canJoin(r: ApptRow) { return joinOpen(r.appt, this.clock); }
  joinTip(r: ApptRow): string {
    if (this.canJoin(r)) return '';
    if (r.appt.end <= this.clock) return 'This session has ended';
    const opens = new Date(r.appt.start.getTime() - JOIN_LEAD_MIN * 60000);
    return `Opens at ${this.t(opens)}${sameDay(opens, this.clock) ? '' : ' on ' + this.datepipe.transform(opens, 'd MMM')}`;
  }

  /* Join takes the specialist to the Appointment Studio (/appointmentstudio) in this tab; they join the
     session from there (operator, 2026-11-24). That screen opens on its own list — it takes no appointment
     id — so nothing is passed. Still offered from 5 minutes before the start until the end. */
  join(r: ApptRow) {
    if (!this.canJoin(r)) return;
    this.router.navigate(['/appointmentstudio']);
  }

  async copyZoom(r: ApptRow) {
    if (!r.appt.zoomUrl) { this.snack.open('No Zoom link on this session yet.', 'OK', { duration: 3000 }); return; }
    try { await navigator.clipboard.writeText(r.appt.zoomUrl); this.snack.open('Zoom link copied.', undefined, { duration: 2500 }); }
    catch { this.snack.open(r.appt.zoomUrl, 'OK', { duration: 8000 }); }
  }

  /* ---------- template helpers ---------- */
  t(d: Date) { return this.datepipe.transform(d, 'H:mm') ?? ''; }
  periodLabel(p: Period): string {
    if (p.mode === 'day') return this.datepipe.transform(p.from, 'EEE, d MMM y') ?? '';
    const last = new Date(p.to.getTime() - 86400000);
    return p.mode === 'week'
      ? `${this.datepipe.transform(p.from, 'd MMM')} – ${this.datepipe.transform(last, 'd MMM y')}`
      : this.datepipe.transform(p.from, 'MMMM y') ?? '';
  }
  typeLabel(id: string) { return this.svc.mapAppointment[id] ?? id; }
  typeDuration(id: string) { return fmtHours(this.svc.mapAppointmentData[id]?.['duration'] ?? 0); }
  typeName(r: ApptRow) { return (r.appt.typeId && this.svc.mapAppointment[r.appt.typeId]) || 'Appointment'; }
  /* Hover text on a calendar window, and the delivery-type column: its delivery types. */
  typeNames(w: AvailWindow) { return w.typeIds.map(id => this.typeLabel(id)).join(', '); }
  isToday(d: Date) { return sameDay(d, new Date()); }
  hostNamesOf(r: ApptRow) { return r.appt.hostIds.map(id => this.svc.name(id)).join(' + ') || '—'; }
  pct(n: number) { return n > 100 ? 100 : n; }
}
