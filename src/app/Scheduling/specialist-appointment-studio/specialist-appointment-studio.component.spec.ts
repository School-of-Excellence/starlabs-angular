import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DatePipe } from '@angular/common';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { Firestore } from '@angular/fire/firestore';
import { of } from 'rxjs';
import { CancelSessionDialogComponent } from '../cancel-session/cancel-session-dialog.component';
import { AuthguardService } from '../../authguard.service';
import { AppointmentBookingService, Bookable, TypeRoles } from '../book-appointment/appointment-booking.service';
import {
  SpecialistAppointmentStudioComponent, NAV, HomeTab, TeamTable, MentorsTab, AddDialog, WindowDialog, FilterBar, PersonPicker,
  PeriodBar, BookTab, BookSlotDialog, SettingsTab, ParticipantLookup, RemoveDialog, UtilTab,
} from './specialist-appointment-studio.component';
import { SpecialistAppointmentService, ApptRow, hostIdsOf } from './specialist-appointment.service';
import { Appt, AvailWindow, NO_SHOW_REASON, Period, availableViews, periodOf, resolveViewRole } from './sas-logic';

/* Everything the screen reads, empty by default; each test overrides what it needs. */
function fakeSvc(over: Record<string, any> = {}): any {
  const roles = over['roles'] ?? {};
  return {
    roles, views: availableViews(roles), viewRole: resolveViewRole(roles), profileId: 'me',
    init: () => Promise.resolve(),
    name: (id: string | null) => id ?? '—', mapAppointment: {}, mapAppointmentData: {},
    filterOptions: () => Promise.resolve({ products: [], types: [] }),
    specialists: () => Promise.resolve([]), mentors: () => Promise.resolve([]), atcModels: () => Promise.resolve([]),
    windows: () => Promise.resolve([]), appointments: () => Promise.resolve([]),
    pastBetween: () => Promise.resolve({ rows: [], capped: false }),
    queueHolds: () => Promise.resolve([]),
    productsFor: () => Promise.resolve([]), teamForAtcModels: () => Promise.resolve({ productIds: [], memberIds: [] }),
    typesFor: () => Promise.resolve([]), futureIntervals: () => Promise.resolve([]), unmarkedLastAppointment: () => Promise.resolve(null),
    jointTypes: () => Promise.resolve(new Map()), mapRoles: {},
    participantsOf: () => Promise.resolve([]), participantSteps: () => Promise.resolve([]), participantBookings: () => Promise.resolve([]),
    roleName(this: any, r: string) { return this.mapRoles[r.split('/').pop()] ?? 'another'; },
    ...over,
  };
}

/* template '' = the component as a host for the tab / dialog classes, without rendering. */
async function make(svc: any, opts: { template?: string; booking?: any; init?: boolean } = {}) {
  await TestBed.configureTestingModule({
    imports: [SpecialistAppointmentStudioComponent, NoopAnimationsModule],
    providers: [
      provideRouter([]),
      { provide: Firestore, useValue: {} },
      { provide: AuthguardService, useValue: {} },
      { provide: AppointmentBookingService, useValue: opts.booking ?? new AppointmentBookingService({} as any) },
    ],
  }).overrideComponent(SpecialistAppointmentStudioComponent, {
    set: { providers: [DatePipe, { provide: SpecialistAppointmentService, useValue: svc }], ...(opts.template != null ? { template: opts.template } : {}) },
  }).compileComponents();
  const fixture = TestBed.createComponent(SpecialistAppointmentStudioComponent);
  const c = fixture.componentInstance;
  if (opts.init !== false) { await c.ngOnInit(); fixture.detectChanges(); }
  return { fixture, c };
}
const settle = async (f: ComponentFixture<unknown>) => { await f.whenStable(); await new Promise(r => setTimeout(r)); f.detectChanges(); };

/* ================================================================ shell */
describe('SpecialistAppointmentStudioComponent · shell', () => {
  it('gives each role its own nav', () => {
    expect(NAV.cw.map(n => n.tab)).toEqual(['home']);
    expect(NAV.mentor.map(n => n.tab)).toEqual(['home', 'team']);
    expect(NAV.ah.map(n => n.tab)).toEqual(['overview', 'avail', 'mentors', 'util', 'book', 'settings']);
    expect(NAV.ah.map(n => n.label)).toEqual(['Overview', 'Specialist Calendar', 'Mentors', 'Specialists', 'Book Session', 'Delivery Type Details']);
  });

  it('opens A&H on Overview', async () => {
    const { c } = await make(fakeSvc({ roles: { scheduler: true } }), { template: '' });
    expect(c.tab).toBe('overview');
    expect(c.home?.mode).toBe('all');
    expect(c.nav.length).toBe(6);
  });

  it('opens a mentor with a product on Home', async () => {
    const { c } = await make(fakeSvc({ roles: { mentor: true, productowner: ['EIS'] } }), { template: '' });
    expect(c.viewRole).toBe('mentor');
    expect(c.tab).toBe('home');
  });

  it('View as lists every view the user holds a role for, and switches', async () => {
    const { c } = await make(fakeSvc({ roles: { mentor: true, productowner: ['EIS'], admin: true, eis: true } }), { template: '' });
    expect(c.views).toEqual(['mentor', 'ah', 'cw']);
    c.setView('ah');
    expect(c.tab).toBe('overview');
    c.setView('cw');
    expect(c.nav.map(n => n.tab)).toEqual(['home']);
  });

  it('opens a mentor with no product on their other view', async () => {
    const { c } = await make(fakeSvc({ roles: { mentor: true, eis: true } }), { template: '' });
    expect(c.viewRole).toBe('cw');
    c.setView('mentor');
    expect(c.noProduct).toBeTrue();
    expect(c.nav.length).toBe(0);
  });

  it('Mentor view without a product says no product owner is assigned', async () => {
    const { fixture } = await make(fakeSvc({ roles: { mentor: true } }));
    expect(fixture.nativeElement.querySelector('[data-testid="sas-no-product"]')?.textContent).toContain('No product owner is assigned to you');
  });

  it('shows the no-role message without a scheduling role', async () => {
    const { fixture } = await make(fakeSvc({ roles: { participant: true } }));
    expect(fixture.nativeElement.querySelector('[data-testid="sas-no-role"]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-testid="sas-nav"]')).toBeNull();
  });

  it('renders every A&H tab from the one template', async () => {
    const { fixture, c } = await make(fakeSvc({ roles: { scheduler: true } }));
    for (const [tab, id] of [['mentors', 'sas-mentors-title'], ['util', 'sas-util-title'], ['book', 'sas-book-title'],
      ['settings', 'sas-settings-title'], ['overview', 'sas-home-title'], ['avail', 'sas-avail-pick']] as const) {
      c.go(tab);
      await settle(fixture);
      expect(fixture.nativeElement.querySelector(`[data-testid="${id}"]`)).withContext(tab).toBeTruthy();
    }
  });
});

/* ================================================================ Home: past sessions + Join */
describe('HomeTab · past sessions and Join', () => {
  // 60 past appointments, newest first: every 3rd is unmarked (pending), every 3rd+1 completed,
  // every 3rd+2 cancelled — half of those as no-shows.
  const history: ApptRow[] = Array.from({ length: 60 }, (_, i) => {
    const end = new Date(Date.now() - (i + 1) * 3600000), k = i % 3;
    const appt: Appt = {
      id: 'a' + i, start: new Date(end.getTime() - 3600000), end, attended: k === 1, cancelled: k === 2,
      cancelledReason: k === 2 ? (i % 2 ? NO_SHOW_REASON : 'Cancelled By Client') : null,
      hostIds: ['me'], participantId: 'p', typeId: 't', productId: null, zoomUrl: null,
    };
    return { appt, raw: {} };
  });
  let c: SpecialistAppointmentStudioComponent, h: HomeTab, fixture: ComponentFixture<SpecialistAppointmentStudioComponent>;

  beforeEach(async () => {
    const svc = fakeSvc({
      roles: { eis: true }, mapAppointment: { t: 'Journey Coach' },
      pastBetween: (_h: string | null, from: Date | null, to: Date) =>
        Promise.resolve({ rows: history.filter(r => (!from || r.appt.end >= from) && r.appt.end <= to), capped: false }),
    });
    ({ fixture, c } = await make(svc));
    await settle(fixture);
    h = c.home!;
    // A period that holds the whole 60-hour history, so the counts don't depend on today's weekday.
    h.bar.emit({ mode: 'week', from: new Date(Date.now() - 5 * 86400000), to: new Date(Date.now() + 86400000) });
    await settle(fixture);
  });

  /* Muskan's review (2026-11-23): status buttons with counts over the top period, no-shows under Cancelled. */
  it('counts every status in the period, no-shows under Cancelled, and lists them all in a scrolling box', () => {
    expect(h.pastCounts).toEqual({ '': 60, completed: 20, cancelled: 20, pending: 20 });
    expect(h.pastFilter).toBe('');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="sas-home-past-st-cancelled"]')?.textContent).toContain('20');
    expect(fixture.nativeElement.querySelector('[data-testid="sas-home-past-st-cancelled"]')?.classList.contains('is-danger')).toBeTrue();
    const past = fixture.nativeElement.querySelector('[data-testid="sas-home-past"]');
    expect(past.querySelectorAll('[data-testid="sas-home-past-row"]').length).toBe(60);   // no Show all: the box scrolls
    expect(past.querySelector('.sas-tw')?.classList.contains('is-capped')).toBeTrue();
    expect(fixture.nativeElement.querySelector('[data-testid="sas-home-past-count"]')?.textContent).toContain('60 sessions');
  });

  it('splits Not booked into still open + passed or unusable, adding up (operator, 2026-11-24)', () => {
    h.summary = { ...h.summary!, notBookedMin: 300 };
    h.openMin = 120;
    expect(h.notBookedSplit).toEqual({ open: 120, rest: 180 });
    h.openMin = 500;                                     // a re-opened cancelled slot: open is capped
    expect(h.notBookedSplit).toEqual({ open: 300, rest: 0 });
  });

  it('Delivered and "needs a status update" cards open Past sessions on that status', () => {
    h.showCard('delivered');
    expect(h.pastFilter).toBe('completed');
    expect(h.past.length).toBe(20);
    h.showCard('pending');
    expect(h.pastFilter).toBe('pending');
    expect(h.past.every(r => !r.appt.attended && !r.appt.cancelled)).toBeTrue();
  });

  it('the card has its own Product and Session pickers with counts (A&H feedback 2026-12-16)', () => {
    h.pastRows = history.map((r, i) => ({ ...r, appt: { ...r.appt, productId: i < 12 ? 'EIS' : null, typeId: i % 2 ? 'Review' : 'Kick-off' } }));
    h.filterBar.products = [{ id: 'EIS', name: 'EIS', typeIds: [] }];
    h.applyPast();
    expect(h.pastProducts.map(o => h.optionLabel(o))).toEqual(['EIS (12)', 'No product (48)']);
    h.pickPastProduct('EIS');
    expect(h.past.length).toBe(12);
    expect(h.pastTypes.map(o => o.n)).toEqual([6, 6]);
    h.pickPastType('Review');
    expect(h.past.length).toBe(6);
    expect(h.pastCounts['']).toBe(6);
    h.setPast('completed');
    expect(h.past.every(r => r.appt.attended && r.appt.typeId === 'Review')).toBeTrue();
    h.pickPastProduct('-');                                // another product starts with every session
    expect(h.pastTypeId).toBe('');
    h.clearPastPicks();
    expect(h.pastCounts['']).toBe(60);
  });

  it('a status button narrows the list in memory', () => {
    h.setPast('pending');
    expect(h.past.length).toBe(20);
    expect(h.past.every(r => !r.appt.attended && !r.appt.cancelled)).toBeTrue();
    h.setPast('');
    expect(h.past.length).toBe(60);
  });

  it('Cancelled shows a red badge, "No-show" under a no-show and the reason under the rest', () => {
    h.setPast('cancelled');
    fixture.detectChanges();
    expect(h.past.every(r => r.appt.cancelled)).toBeTrue();
    const notes = h.past.map(r => h.pastNote(r));
    expect(notes.filter(n => n === 'No-show: the participant did not join').length).toBe(10);
    // 'Cancelled By Client' is a fixed text (who cancelled), not a note, since 2026-12-11.
    expect(notes.filter(n => n === null).length).toBe(10);
    const pills = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="sas-home-past-row"] .sas-pill')) as HTMLElement[];
    expect(pills.length).toBe(20);
    expect(pills.every(p => p.classList.contains('is-danger') && p.textContent!.trim() === 'Cancelled')).toBeTrue();
  });

  it('follows the period at the top: a one-day period reads that day, a future one reads nothing', async () => {
    const day = (n: number) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - n); return d; };
    h.bar.emit(periodOf('day', day(1)));
    await settle(fixture);
    expect(h.pastCounts['']).toBe(history.filter(r => r.appt.start >= day(1) && r.appt.start < day(0)).length);
    h.bar.emit(periodOf('week', day(-14)));
    await settle(fixture);
    expect(h.pastCounts['']).toBe(0);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="sas-home-past-empty"]')?.textContent).toContain('No past sessions in this week');
  });

  const soon = (startInMin: number): Appt => ({
    ...history[0].appt, id: 'APPT1', start: new Date(Date.now() + startInMin * 60000), end: new Date(Date.now() + (startInMin + 60) * 60000),
  });

  it('Join goes to the Appointment Studio in this tab (operator, 2026-11-24)', () => {
    const nav = spyOn((c as any).router, 'navigate').and.resolveTo(true);
    const open = spyOn(window, 'open');
    c.clock = new Date();
    c.join({ appt: soon(2), raw: {} });                  // no Zoom meeting needed any more
    expect(nav).toHaveBeenCalledWith(['/appointmentstudio']);
    expect(open).not.toHaveBeenCalled();
  });

  it('Join opens 5 minutes before the start and closes at the end', () => {
    c.clock = new Date();
    const later = { appt: soon(30), raw: {} };
    expect(c.canJoin(later)).toBeFalse();
    expect(c.joinTip(later)).toContain('Opens at');
    expect(c.canJoin({ appt: soon(4), raw: {} })).toBeTrue();
    expect(c.canJoin({ appt: soon(-30), raw: {} })).toBeTrue();
    const ended = { appt: history[0].appt, raw: {} };
    expect(c.canJoin(ended)).toBeFalse();
    expect(c.joinTip(ended)).toBe('This session has ended');
    const nav = spyOn((c as any).router, 'navigate').and.resolveTo(true);
    c.join(later);
    c.join(ended);
    expect(nav).not.toHaveBeenCalled();
  });
});

/* ================================================================ Queue Planner reservations */
describe('Queue Planner reservations (operator, 2026-11-27)', () => {
  it('a window with an unbooked queue reservation cannot be deleted and says why; booked or past ones do not block', async () => {
    const monday = new Date(); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) + 7);
    const at = (hr: number) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate(), hr);
    const win = (id: string): any => ({ id, profileId: 'me', start: at(9), end: at(12), typeIds: ['t'],
      slots: [{ typeId: 't', start: at(10), end: at(11), booked: false, available: true }] });
    const hold = (id: string, availabilityid: string, extra: any = {}) => ({ docid: id, availabilityid, queueid: 'q1', queueName: 'BIG Nov',
      stage: 'Diagnostics', start: at(10), end: at(11), booked: false, ...extra });
    const part = { ...win('partHeld'), slots: [...win('x').slots, { typeId: 't', start: at(11), end: at(12), booked: false, available: true }] };
    const held = win('held'), free = win('free'), bookedHold = win('bookedHold');
    const svc = fakeSvc({
      roles: { eis: true },
      windows: () => Promise.resolve([held, free, bookedHold, part]),
      queueHolds: () => Promise.resolve([hold('h1', 'held'), hold('h2', 'bookedHold', { booked: true }), hold('h3', 'partHeld')]),
    });
    const { fixture, c } = await make(svc);
    const h = c.home!;
    h.bar.emit({ mode: 'week', from: monday, to: new Date(monday.getTime() + 7 * 86400000) });
    await settle(fixture);
    const w = (id: string) => ({ held, free, bookedHold } as any)[id];
    // Only time that can be booked: the fully reserved window is gone, the partly reserved one keeps its free hour.
    expect(h.availList.map(x => x.id).sort()).toEqual(['bookedHold', 'free', 'partHeld']);
    expect(h.free.get('partHeld')!.times).toEqual([{ start: at(11), end: at(12) }]);
    expect(h.freeMin).toBe(180);
    expect(h.canDelete(w('held'))).toBeFalse();
    expect(h.canDelete(w('free'))).toBeTrue();
    expect(h.canDelete(w('bookedHold'))).toBeTrue();      // booked: the slot itself is booked once a participant books
    expect(h.holdNote(w('held'))).toBe('Reserved for queue: BIG Nov · 1 slot');
    expect(h.selectable.map(x => x.id).sort()).toEqual(['bookedHold', 'free']);
    const alert = spyOn(window, 'alert'), confirm = spyOn(window, 'confirm');
    await h.deleteWindow(w('held'));
    expect(alert.calls.mostRecent().args[0]).toContain('reserved in the Queue Planner');
    expect(alert.calls.mostRecent().args[0]).toContain('BIG Nov · Diagnostics');
    expect(confirm).not.toHaveBeenCalled();                // never reaches the delete
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('[data-testid="sas-home-avail-queue"]').length).toBe(1);
  });
});

/* ================================================================ Lookup → Book Session */
describe('Participant lookup → Book Session', () => {
  it('opens the By participant tab on that product and type, with the participant picked (operator, 2026-11-24)', async () => {
    const booking = { typeRoles: () => Promise.resolve({ required: [], additional: [], eis: {} }), mergeSlots: () => [] };
    const { c } = await make(fakeSvc({ roles: { scheduler: true } }), { template: '', booking });
    await c.bookStep('P1', 't', 'p9');
    const b = c.book!;
    expect(c.tab).toBe('book');
    expect(b.mode).toBe('participant');
    expect(b.participantId).toBe('p9');
    expect(b.filterBar.productId).toBe('P1');
    expect(b.filterBar.typeIds).toEqual(['t']);
  });
});

/* ================================================================ Home: all specialists */
describe('HomeTab · calendar for all specialists', () => {
  it('shows every specialist\'s windows, each booking under its own specialist\'s window', async () => {
    const monday = new Date(); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) + 7);
    const at = (hr: number) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate(), hr);
    // Anita's window still has an open start time (11:00), so it keeps its own card; Bala's is fully booked,
    // so only its sessions show that time (each appointment shows once, Muskan's review 2026-11-23).
    const open = { typeId: 't', start: at(11), end: at(12), booked: false, available: true };
    const win = (id: string, who: string, slots: any[]): any => ({ id, profileId: who, start: at(9), end: at(12), typeIds: ['t'], slots });
    const row = (id: string, who: string[]): ApptRow => ({ raw: {}, appt: {
      id, start: at(10), end: at(11), attended: false, cancelled: false, cancelledReason: null,
      hostIds: who, participantId: 'p', typeId: 't', productId: null, zoomUrl: null } });
    const svc = fakeSvc({
      roles: { scheduler: true },
      windows: () => Promise.resolve([win('wA', 'anita', [open]), win('wB', 'bala', [])]),
      appointments: () => Promise.resolve([row('xB', ['bala']), row('xA', ['anita']), row('joint', ['anita', 'bala'])]),
    });
    const { fixture, c } = await make(svc);
    const h = c.home!;
    h.bar.emit({ mode: 'week', from: monday, to: new Date(monday.getTime() + 7 * 86400000) });   // next week, straight away
    await settle(fixture);
    expect(h.days[0].date.getTime()).toBe(monday.getTime());   // the older load did not overwrite the newer week
    const day = h.days[0];
    expect(day.windows.map(x => x.w.profileId)).toEqual(['anita', 'bala']);
    expect(day.windows[0].sessions.map(r => r.appt.id).sort()).toEqual(['joint', 'xA']);
    expect(day.windows[1].sessions.map(r => r.appt.id).sort()).toEqual(['joint', 'xB']);   // collaborative: under both
    expect(day.windows.map(x => x.shown)).toEqual([true, false]);
    const who = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="sas-home-window-who"]')).map((e: any) => e.textContent.trim());
    expect(who).toEqual(['anita']);
    // Bala's session stands alone and names its specialist; the joint one is drawn once, under Anita's window.
    const sessions = fixture.nativeElement.querySelectorAll('[data-testid="sas-home-session"]');
    expect(sessions.length).toBe(3);
    expect(Array.from(sessions).filter((e: any) => e.classList.contains('is-solo')).length).toBe(1);
    // Status filter: the week's counts, and Booked narrows the calendar to sessions only.
    expect(h.calCounts.open).toBe(1);
    expect(h.calCounts.booked).toBe(3);
    h.setCalF('booked');
    expect(h.days[0].windows.every(x => !x.shown)).toBeTrue();
    expect(h.days[0].windows.flatMap(x => x.cards).length).toBe(3);
    h.setCalF('booked');   // selecting it again clears it
    expect(h.calF).toEqual([]);
    // A summary card sets several statuses at once (operator, 2026-11-24): Booked = booked + in session + pending.
    h.showCard('booked');
    expect(h.calF).toEqual(['booked', 'live', 'pending']);
    expect(h.days[0].windows.every(x => !x.shown)).toBeTrue();
    h.showCard('notbooked');
    expect(h.days[0].windows.filter(x => x.shown).length).toBe(1);   // Anita's open window
    expect(h.days[0].windows.flatMap(x => x.cards).length).toBe(0);
    h.setCalF('');
    expect(h.calOn).toBeFalse();
  });

  it('draws a cancelled session red, names a no-show, and counts it per day in Month view', async () => {
    const monday = new Date(); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) + 7);
    const at = (hr: number) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate(), hr);
    const row = (id: string, reason: string | null): ApptRow => ({ raw: {}, appt: {
      id, start: at(10), end: at(11), attended: false, cancelled: true, cancelledReason: reason,
      hostIds: ['me'], participantId: 'p', typeId: 't', productId: null, zoomUrl: null } });
    const svc = fakeSvc({
      roles: { eis: true },
      windows: () => Promise.resolve([{ id: 'w', profileId: 'me', start: at(9), end: at(12), typeIds: ['t'], slots: [] }]),
      appointments: () => Promise.resolve([row('c1', 'Cancelled By Client'), row('c2', NO_SHOW_REASON)]),
    });
    const { fixture, c } = await make(svc);
    const h = c.home!;
    h.bar.emit({ mode: 'week', from: monday, to: new Date(monday.getTime() + 7 * 86400000) });
    await settle(fixture);
    const cards = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="sas-home-session"]')) as HTMLElement[];
    expect(cards.length).toBe(2);
    // Same colours as the legend: cancelled red, no-show grey (A&H feedback 2026-12-16).
    expect(cards.filter(e => e.classList.contains('st-cancel')).length).toBe(1);
    expect(cards.filter(e => e.classList.contains('st-noshow')).length).toBe(1);
    const status = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="sas-home-session-status"]')).map((e: any) => e.textContent.trim());
    expect(status.sort()).toEqual(['Cancelled by participant', 'Cancelled · no-show']);   // the old fixed text says who
    expect(fixture.nativeElement.querySelectorAll('[data-testid="sas-home-window"]').length).toBe(0);   // only cancelled sessions in it
    expect(h.calCounts.cancel).toBe(1);
    expect(h.calCounts.noshow).toBe(1);
    h.setCalF('noshow');
    expect(h.days[0].windows.flatMap(x => x.cards).map(r => r.appt.id)).toEqual(['c2']);
    h.setCalF('');
    h.showCard('cancelled');                       // the card counts no-shows too
    expect(h.calF).toEqual(['cancel', 'noshow']);
    h.setCalF('');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="sas-home-calf-cancel"]')?.classList.contains('is-danger')).toBeTrue();
    h.bar.emit({ mode: 'month', from: new Date(monday.getFullYear(), monday.getMonth(), 1), to: new Date(monday.getFullYear(), monday.getMonth() + 1, 1) });
    await settle(fixture);
    const cell = h.month.find(m => m.date.getTime() === monday.getTime())!;
    // Design round 4: one dot per session instead of count lines; a no-show is grey.
    expect(cell.lines).toEqual([]);
    expect(cell.dots.map(d => d.color)).toEqual(['var(--bt-danger)', 'var(--bt-ink-45)']);
    expect(cell.rows.length).toBe(2);
  });
});

/* ================================================================ Home: filters, Day view, bulk delete */
describe('HomeTab · filters, Day view and bulk delete', () => {
  let h: HomeTab, fixture: ComponentFixture<SpecialistAppointmentStudioComponent>;
  const day = new Date(); day.setHours(0, 0, 0, 0); day.setDate(day.getDate() + 2);
  const at = (hr: number, m = 0) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), hr, m);
  const slot = (typeId: string, hr: number, m: number, len: number, booked = false) =>
    ({ typeId, start: at(hr, m), end: new Date(at(hr, m).getTime() + len * 60000), booked, available: !booked });
  // w1 offers a (60 min) and b (30 min), one a-slot booked; w2 offers only b, nothing booked.
  const w1: any = { id: 'w1', profileId: 'me', start: at(9), end: at(11), typeIds: ['a', 'b'],
    slots: [slot('a', 9, 0, 60, true), slot('a', 10, 0, 60), slot('b', 9, 0, 30), slot('b', 10, 0, 30)] };
  const w2: any = { id: 'w2', profileId: 'me', start: at(14), end: at(15), typeIds: ['b'], slots: [slot('b', 14, 0, 30), slot('b', 14, 30, 30)] };
  const booking: ApptRow = { raw: {}, appt: { id: 'x1', start: at(9), end: at(10), attended: false, cancelled: false, cancelledReason: null,
    hostIds: ['me'], participantId: 'p', typeId: 'a', productId: 'P1', zoomUrl: null } };

  beforeEach(async () => {
    const svc = fakeSvc({
      roles: { eis: true }, mapAppointment: { a: 'Kick-off', b: 'Review' }, mapAppointmentData: { a: { duration: 60 }, b: { duration: 30 } },
      windows: () => Promise.resolve([w1, w2]), appointments: () => Promise.resolve([booking]),
    });
    let c: SpecialistAppointmentStudioComponent;
    ({ fixture, c } = await make(svc));
    h = c.home!;
    h.gotoDay(day);
    await settle(fixture);
  });

  it('a calendar date opens Day view with one column per delivery type', () => {
    expect(h.period.mode).toBe('day');
    expect(h.dayCols.map(x => x.typeId)).toEqual(['a', 'b']);
    expect(h.dayCols[0].entries.length).toBe(2);
    expect(h.entryStatus(h.dayCols[0].entries[0])).toBe('Booked');
    expect(fixture.nativeElement.querySelectorAll('[data-testid="sas-home-day-col"]').length).toBe(2);
  });

  it('a type filter keeps only matching slots and counts hours from them', () => {
    h.onFilter({ productId: null, typeIds: ['a'], booked: 'all' });
    expect(h.dayCols.map(x => x.typeId)).toEqual(['a']);
    expect(h.summary!.totalMin).toBe(120);
    h.onFilter({ productId: null, typeIds: null, booked: 'all' });
    expect(h.summary!.totalMin).toBe(180);
  });

  it('Booked / Not booked narrows the calendar but not the stats', () => {
    h.onFilter({ productId: null, typeIds: null, booked: 'booked' });
    expect(h.dayCols.flatMap(x => x.entries).every(e => e.booked)).toBeTrue();
    expect(h.summary!.totalMin).toBe(180);
    h.onFilter({ productId: null, typeIds: null, booked: 'open' });
    expect(h.dayCols.flatMap(x => x.entries).every(e => !e.booked)).toBeTrue();
  });

  it('Sort by time puts the day\'s slots in one time-ordered list', () => {
    h.setGroup('time');
    expect(h.dayCols.length).toBe(1);
    expect(h.dayCols[0].typeId).toBe('');
    const starts = h.dayCols[0].entries.map(e => e.start.getTime());
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
  });

  it('a filtered Week lists slots, so Booked and Not booked never show the same one', async () => {
    h.bar.emit(periodOf('week', day));
    await settle(fixture);
    h.onFilter({ productId: null, typeIds: null, booked: 'booked' });
    expect(h.slotMode).toBeTrue();
    const booked = h.slotDays.flatMap(d => d.cols.flatMap(x => x.entries));
    h.onFilter({ productId: null, typeIds: null, booked: 'open' });
    const open = h.slotDays.flatMap(d => d.cols.flatMap(x => x.entries));
    expect(booked.length).toBe(1);
    expect(open.length).toBe(5);
    expect(open.some(o => booked.some(b => b.start.getTime() === o.start.getTime() && b.typeId === o.typeId))).toBeFalse();
    h.onFilter({ productId: null, typeIds: null, booked: 'all' });
    expect(h.slotMode).toBeFalse();
  });

  it('the legend filters every view, several statuses at once (A&H feedback 2026-12-16)', async () => {
    expect(h.calCounts.booked).toBe(1);
    const open = h.calCounts.open;
    expect(open).toBe(5);
    h.setCalF('booked');
    expect(h.dayCols.flatMap(x => x.entries).map(e => h.entryCal(e))).toEqual(['booked']);
    expect(h.calCounts.open).toBe(open);                   // counts stay those of the whole day
    h.setCalF('open');
    expect(h.dayCols.flatMap(x => x.entries).length).toBe(6);
    h.setCalF('booked');
    expect(h.calF).toEqual(['open']);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="sas-home-calf-open"]').textContent).toContain('Available');
    expect(fixture.nativeElement.querySelector('[data-testid="sas-home-calf-unused"]')).toBeNull();   // slot views never list them
    h.bar.emit(periodOf('week', day));
    await settle(fixture);
    h.setShowBy('time');
    expect(h.slotDays.flatMap(d => d.cols.flatMap(x => x.entries)).every(e => !e.booked)).toBeTrue();
    h.setCalF('');
    h.setShowBy('avail');
    h.setCalF('unused');
    h.setShowBy('time');
    expect(h.calF).toEqual([]);                            // Unused has no meaning here, so it does not blank the view
  });

  it('Availability lists the times still open, joined, and their total', () => {
    expect(h.free.get('w1')!.times).toEqual([{ start: at(9), end: at(9, 30) }, { start: at(10), end: at(11) }]);
    expect(h.free.get('w2')!.times).toEqual([{ start: at(14), end: at(15) }]);
    expect(h.freeMin).toBe(150);
    const el = fixture.nativeElement;
    expect(el.querySelector('[data-testid="sas-home-avail-total"]').textContent).toContain('2h 30m');
    expect(el.querySelectorAll('[data-testid="sas-home-avail-row"]').length).toBe(2);
  });

  it('Select all picks only future windows with nothing booked', () => {
    expect(h.availList.map(w => w.id)).toEqual(['w1', 'w2']);
    h.toggleAll();
    expect([...h.selected]).toEqual(['w2']);
    h.toggleAll();
    expect(h.selected.size).toBe(0);
  });
});

/* ================================================================ Home: joint delivery types */
describe('HomeTab · joint delivery types', () => {
  const day = new Date(); day.setHours(0, 0, 0, 0); day.setDate(day.getDate() + 2);
  const at = (hr: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), hr);
  const sl = (hr: number, booked = false) => ({ typeId: 'j', start: at(hr), end: at(hr + 1), booked, available: !booked });
  const wins: any[] = [
    { id: 'wa', profileId: 'anu', start: at(9), end: at(12), typeIds: ['j'], slots: [sl(9), sl(10), sl(11, true)] },
    { id: 'wr', profileId: 'ravi', start: at(9), end: at(12), typeIds: ['j'], slots: [sl(9), sl(11, true)] },
  ];
  const joint: ApptRow = { raw: {}, appt: { id: 'joint', start: at(11), end: at(12), attended: false, cancelled: false, cancelledReason: null,
    hostIds: ['anu', 'ravi'], participantId: 'p', typeId: 'j', productId: null, zoomUrl: null } };
  const svcFor = (roles: any, profileId: string) => fakeSvc({
    roles, profileId, mapAppointment: { j: 'Kick-off' }, mapAppointmentData: { j: { duration: 60 } },
    mapRoles: { diag: 'EI Diagnostics', impl: 'EI Implementation' },
    name: (id: string) => ({ anu: 'Anu', ravi: 'Ravi', p: 'Anna' } as any)[id] ?? id,
    jointTypes: () => Promise.resolve(new Map([['j', { roles: ['r/diag', 'r/impl'], eis: { 'r/diag': ['anu'], 'r/impl': ['ravi'] } }]])),
    // self mode asks for its own windows, then for its partners'
    windows: (ids: string[] | null) => Promise.resolve(ids ? wins.filter(w => ids.includes(w.profileId)) : wins),
    appointments: () => Promise.resolve([joint]),
  });

  it('a specialist sees who a joint slot is with, or which role it is waiting for', async () => {
    const { fixture, c } = await make(svcFor({ eis: true }, 'anu'));
    const h = c.home!;
    h.gotoDay(day);
    await settle(fixture);
    const col = h.dayCols.find(x => x.typeId === 'j')!;
    const at9 = col.entries.find(e => e.start.getHours() === 9)!, at10 = col.entries.find(e => e.start.getHours() === 10)!;
    const booked = col.entries.find(e => e.booked)!;
    expect(h.jointNote(at9)).toBe('Joint · with Ravi');
    expect(h.entryStatus(at9)).toBe('Open');
    expect(h.jointNote(at10)).toContain('needs EI Implementation free at');
    expect(h.entryStatus(at10)).toBe('Waiting for a partner');
    expect(h.jointNote(booked)).toBe('Joint · with Ravi');
    expect(fixture.nativeElement.querySelector('[data-testid="sas-home-joint-col"]')).toBeTruthy();
  });

  it('Week windows and Month days say which joint types they offer', async () => {
    const { fixture, c } = await make(svcFor({ eis: true }, 'anu'));
    const h = c.home!;
    h.bar.emit(periodOf('week', day));
    await settle(fixture);
    const d = h.days.find(x => x.date.getDate() === day.getDate())!;
    expect(d.windows[0].joint).toBe('Joint: Kick-off · with Ravi');
    expect(fixture.nativeElement.querySelector('[data-testid="sas-home-window-joint"]')?.textContent).toContain('Joint: Kick-off · with Ravi');
    h.bar.emit(periodOf('month', day));
    await settle(fixture);
    const cell = h.month.find(x => x.date.getTime() === day.getTime())!;
    expect(cell.joint).toBe('Joint: 1 bookable · 1 booked');     // 9:00 pairs with Ravi; 11:00 is the booked joint session
  });

  it('the all-specialists view shows each joint time and each joint session once', async () => {
    const { fixture, c } = await make(svcFor({ scheduler: true }, 'admin'));
    const h = c.home!;
    h.gotoDay(day);
    await settle(fixture);
    const col = h.dayCols.find(x => x.typeId === 'j')!;
    expect(col.entries.filter(e => e.start.getHours() === 9).length).toBe(1);
    expect(h.jointNote(col.entries.find(e => e.start.getHours() === 9)!)).toBe('Joint · Anu + Ravi · bookable');
    expect(col.entries.filter(e => e.booked).length).toBe(1);
    expect(h.jointNote(col.entries.find(e => e.booked)!)).toBe('Joint · Anu + Ravi');
    h.bar.emit(periodOf('week', day));
    await settle(fixture);
    const d = h.days.find(x => x.date.getDate() === day.getDate())!;
    expect(d.windows.flatMap(x => x.cards).map(r => r.appt.id)).toEqual(['joint']);           // drawn once
    expect(d.windows.every(x => x.sessions.some(r => r.appt.id === 'joint'))).toBeTrue();     // counted for both
  });
});

/* ================================================================ Collaborative pending: EI Diagnostics + EI Implementation */
describe('Collaborative session pending — EI Diagnostics + EI Implementation', () => {
  // Yesterday 10:00–11:00, booked for both specialists, ended, not marked.
  const y = new Date(); y.setHours(0, 0, 0, 0); y.setDate(y.getDate() - 1);
  const at = (hr: number) => new Date(y.getFullYear(), y.getMonth(), y.getDate(), hr);
  const ref = (id: string) => ({ id, path: 'profile_data/' + id });
  const raw = (over: any = {}) => ({
    starttime: at(10), endtime: at(11), attended: false, cancelled: false, appointment: { id: 'impl' }, bookedby: { id: 'anna' },
    hosts: [ref('diag'), ref('impl')], hostRole: { 'roles/diag': [ref('diag')], 'roles/impl': [ref('impl')] }, ...over,
  });
  // The same parse the service does: hosts plus everyone under hostRole.
  const row = (d: any): ApptRow => ({ raw: d, appt: {
    id: 'joint', start: d.starttime, end: d.endtime, attended: d.attended, cancelled: d.cancelled, cancelledReason: null,
    hostIds: hostIdsOf(d), participantId: 'anna', typeId: 'impl', productId: null, zoomUrl: null } });
  const win = (id: string, who: string): any => ({ id, profileId: who, start: at(9), end: at(12), typeIds: ['impl'],
    slots: [{ typeId: 'impl', start: at(10), end: at(11), booked: true, available: false }] });

  /* pastBetween / appointments behave like the Firestore queries: a specialist's own sessions are found through
     the `hosts` array only (array-contains); A&H (null) gets everything. */
  function svcFor(viewer: { roles: any; id: string }, d: any) {
    const r = row(d), inHosts = (id: string) => (d.hosts ?? []).some((h: any) => h.id === id);
    return fakeSvc({
      roles: viewer.roles, profileId: viewer.id,
      name: (id: string) => ({ diag: 'Diag Specialist', impl: 'Impl Specialist', anna: 'Anna' } as any)[id] ?? id,
      mapAppointment: { impl: 'EI Implementation' },
      windows: (ids: string[] | null) => Promise.resolve([win('wd', 'diag'), win('wi', 'impl')].filter(w => !ids || ids.includes(w.profileId))),
      appointments: (ids: string[] | null) => Promise.resolve(!ids || ids.some(inHosts) ? [r] : []),
      pastBetween: (host: string | null) => Promise.resolve({ rows: !host || inHosts(host) ? [r] : [], capped: false }),
    });
  }
  async function homeOf(viewer: { roles: any; id: string }, d: any) {
    const { fixture, c } = await make(svcFor(viewer, d));
    const h = c.home!;
    h.bar.emit(periodOf('week', y));
    await settle(fixture);
    const day = h.days.find(x => x.date.getTime() === y.getTime())!;
    return { h, day };
  }
  const diag = { roles: { eis: true }, id: 'diag' }, impl = { roles: { eis: true }, id: 'impl' }, ah = { roles: { scheduler: true }, id: 'admin' };

  it('EI Diagnostics specialist: in Past sessions as pending, and their window reads To close', async () => {
    const { h, day } = await homeOf(diag, raw());
    expect(h.past.map(r => r.appt.id)).toEqual(['joint']);
    expect(h.status(h.past[0])).toBe('Pending');
    expect(day.windows.map(x => x.label)).toEqual(['To close']);
    expect(h.hostLine(h.past[0], 'diag')).toBe('Joint · with Impl Specialist');
  });

  it('EI Implementation specialist: the same', async () => {
    const { h, day } = await homeOf(impl, raw());
    expect(h.past.map(r => r.appt.id)).toEqual(['joint']);
    expect(day.windows.map(x => x.label)).toEqual(['To close']);
    expect(h.hostLine(h.past[0], 'impl')).toBe('Joint · with Diag Specialist');
  });

  it('A&H Overview: both windows read To close, the session is drawn once, listed once', async () => {
    const { h, day } = await homeOf(ah, raw());
    expect(day.windows.map(x => [x.w.profileId, x.label])).toEqual([['diag', 'To close'], ['impl', 'To close']]);
    expect(day.windows.flatMap(x => x.cards).length).toBe(1);
    expect(h.past.length).toBe(1);
  });

  it('once either specialist marks it, it is pending for neither (one shared doc)', async () => {
    for (const viewer of [diag, impl, ah]) {
      const { h, day } = await homeOf(viewer, raw({ attended: true }));
      expect(h.pastCounts.pending).withContext(viewer.id).toBe(0);             // nothing waiting for a status
      expect(h.pastCounts.completed).withContext(viewer.id).toBe(1);
      expect(day.windows.every(x => x.label === 'Completed')).withContext(viewer.id).toBeTrue();
      TestBed.resetTestingModule();
    }
  });

  it('second specialist only under hostRole: A&H sees it pending for both; that specialist\'s own Home cannot find it', async () => {
    const d = raw({ hosts: [ref('impl')] });                                  // diag is only in hostRole
    const overview = await homeOf(ah, d);
    expect(overview.day.windows.map(x => x.label)).toEqual(['To close', 'To close']);
    TestBed.resetTestingModule();
    // A specialist's sessions are queried by `hosts`, so diag's Home never receives it (known limit, journal).
    const forDiag = await homeOf(diag, d);
    expect(forDiag.h.past.length).toBe(0);
    expect(forDiag.day.windows[0].label).not.toBe('To close');
    TestBed.resetTestingModule();
    const forImpl = await homeOf(impl, d);
    expect(forImpl.h.past.length).toBe(1);
  });
});

/* ================================================================ Participant lookup */
describe('ParticipantLookup', () => {
  const now = new Date();
  const day = (d: number, hr: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, hr);
  const row = (id: string, typeId: string, d: number, over: Partial<Appt> = {}): ApptRow => ({ raw: {}, appt: {
    id, start: day(d, 10), end: day(d, 11), attended: false, cancelled: false, cancelledReason: null,
    hostIds: ['priya'], participantId: 'anna', typeId, productId: 'P1', zoomUrl: null, ...over } });
  const bookings = [                                   // newest first, as the service returns them
    row('next', 'review', 3),                          // booked, upcoming
    row('old-review', 'review', -10, { cancelled: true }),
    row('unmarked', 'final', -1),                      // ended, not marked
    row('done', 'kickoff', -5, { attended: true }),
    row('other-product', 'kickoff', -2, { productId: 'P2' }),
    row('no-product', 'adjust', -20, { productId: null, cancelled: true }),
  ];

  async function lookupFor(canBook = true, period: Period = periodOf('month', now)) {
    const svc = fakeSvc({
      name: (id: string) => ({ anna: 'Anna Kumar', priya: 'Priya' } as any)[id] ?? id,
      participantsOf: () => Promise.resolve([{ id: 'anna', status: 'ongoing' }]),
      participantSteps: () => Promise.resolve([
        { typeId: 'kickoff', status: 'completed' }, { typeId: 'review', status: 'ongoing' }, { typeId: 'final', status: 'ongoing' },
        { typeId: 'adjust', status: 'ready' }, { typeId: 'closing', status: null },
      ]),
      participantBookings: () => Promise.resolve(bookings),
    });
    const { c } = await make(svc, { template: '', init: false });
    const lk = new ParticipantLookup(c, () => period, canBook);
    await lk.setProduct('P1');
    return lk;
  }

  it('lists the product\'s participants in a searchable picker', async () => {
    const lk = await lookupFor();
    expect(lk.picker!.people).toEqual([{ id: 'anna', name: 'Anna Kumar', sub: 'ongoing' }]);
  });

  it('shows each appointment step: completed, booked, pending, not booked (ready or not)', async () => {
    const lk = await lookupFor();
    await lk.pick('anna');
    expect(lk.steps.map(s => [s.typeId, s.state, s.appt?.appt.id ?? null])).toEqual([
      ['kickoff', 'Completed', 'done'],        // the other product's kick-off is ignored
      ['review', 'Booked', 'next'],            // the cancelled one does not count
      ['final', 'Pending', 'unmarked'],
      ['adjust', 'Not booked', null],          // its only booking was cancelled
      ['closing', 'Not booked', null],
    ]);
    expect(lk.note(lk.steps[3])).toBe('Ready to book');
    expect(lk.note(lk.steps[4])).toContain('Not ready yet');
    expect(lk.canBookStep(lk.steps[3])).toBeTrue();
    expect(lk.canBookStep(lk.steps[4])).toBeFalse();
  });

  it('history lists every booking of the product in the selected period, cancelled too', async () => {
    const lk = await lookupFor(true, { mode: 'day', from: day(-10, 0), to: day(-9, 0) });
    await lk.pick('anna');
    expect(lk.history.map(r => r.appt.id)).toEqual(['old-review']);
    expect(lk.historyStatus(lk.history[0])).toBe('Cancelled');
  });

  it('only A&H can book from it', async () => {
    const lk = await lookupFor(false);
    await lk.pick('anna');
    expect(lk.canBookStep(lk.steps[3])).toBeFalse();
  });

  it('asks for a product first, and clears when the product is cleared', async () => {
    const lk = await lookupFor();
    await lk.pick('anna');
    await lk.setProduct(null);
    expect(lk.picker).toBeNull();
    expect(lk.participantId).toBeNull();
    expect(lk.steps).toEqual([]);
  });
});

describe('Searchable dropdowns', () => {
  it('every dropdown filters its options by the typed text', async () => {
    const { c } = await make(fakeSvc(), { template: '', init: false });
    c.q['role'] = 'special';
    expect(c.hit('role', 'CW specialists')).toBeTrue();
    expect(c.hit('role', 'Mentors')).toBeFalse();
    const fb = new FilterBar(fakeSvc(), 'all', 'me', () => {});
    expect(fb.hit('lead', 'Leadership')).toBeTrue();
    expect(fb.hit('lead', 'Wellbeing')).toBeFalse();
    fb.pickProduct(undefined);                         // the search row, not an option
    expect(fb.productId).toBeNull();
  });
});

/* ================================================================ Team table */
describe('TeamTable', () => {
  const base = new Date(); base.setDate(base.getDate() + 7); base.setHours(0, 0, 0, 0);
  const at = (hr: number, dayOffset = 0) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + dayOffset, hr);
  const win = (id: string, s: number, e: number, d = 0): AvailWindow => ({
    id, profileId: 'eis1', start: at(s, d), end: at(e, d), typeIds: ['t1'],
    slots: [{ typeId: 't1', start: at(s, d), end: at(s + 1, d), booked: false, available: true }],
  });
  const row = (id: string, hr: number, d = 0, over: Partial<Appt> = {}): ApptRow => ({ raw: {}, appt: {
    id, start: at(hr, d), end: at(hr + 1, d), attended: false, cancelled: false, cancelledReason: null,
    hostIds: ['eis1'], participantId: 'p1', typeId: 't1', productId: 'prod', zoomUrl: null, ...over } });
  let fixture: ComponentFixture<SpecialistAppointmentStudioComponent>, tt: TeamTable;

  beforeEach(async () => {
    const svc = fakeSvc({
      roles: { mentor: true, productowner: ['M'] }, mapAppointment: { t1: 'EI Implementation' },
      name: (id: string) => ({ eis1: 'Anita Desai', p1: 'Aditi Sharma' } as any)[id] ?? '—',
      windows: () => Promise.resolve([win('w2', 14, 16, 1), win('w1', 9, 12)]),
      appointments: () => Promise.resolve([row('a1', 10), row('a2', 15, 1, { cancelled: true }), row('a3', 18, 2)]),
      productsFor: () => Promise.resolve([]), teamForAtcModels: () => Promise.resolve({ productIds: ['prod'], memberIds: ['eis1'] }),
    });
    let c: SpecialistAppointmentStudioComponent;
    ({ fixture, c } = await make(svc));
    c.go('team');
    await settle(fixture);
    tt = c.team!.table!;
    c.team!.bar.emit(periodOf('month', base));
    await settle(fixture);
  });

  it('lists every window in time order with the sessions booked inside it', () => {
    const r = tt.rows[0];
    expect(r.avail.map(a => a.w.id)).toEqual(['w1', 'w2']);
    expect(r.avail[0].sessions.map(s => s.appt.id)).toEqual(['a1']);
    expect(r.avail[1].sessions.map(s => s.appt.id)).toEqual(['a2']);
    expect(r.outside.map(s => s.appt.id)).toEqual(['a3']);
  });

  it('shows availability, type, participant and status when a name is opened', () => {
    tt.toggle('eis1');
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('[data-testid="sas-tt-avail-row"]').length).toBe(2);
    const bookings = Array.from(el.querySelectorAll('[data-testid="sas-tt-booking"]')).map(b => b.textContent ?? '');
    expect(bookings.length).toBe(3);
    expect(bookings[0]).toContain('EI Implementation');
    expect(bookings[0]).toContain('Aditi Sharma');
    expect(bookings[1]).toContain('Cancelled');
    expect(el.querySelector('[data-testid="sas-tt-outside-row"]')).toBeTruthy();
  });

  it('filters by name without reloading', () => {
    tt.q = 'zzz';
    expect(tt.rows.length).toBe(1);
    expect(tt.shown.length).toBe(0);
    tt.q = 'aditi';
    expect(tt.shown.length).toBe(1);
  });
});

/* ================================================================ Add availability dialog */
describe('AddDialog', () => {
  let c: SpecialistAppointmentStudioComponent, a: AddDialog, blocked: string | null;
  const tomorrow = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 1); return d; };

  beforeEach(async () => {
    blocked = null;
    const svc = fakeSvc({
      typesFor: () => Promise.resolve([
        { path: 'appointmenttype/a', id: 'a', name: 'Consultation', duration: 60 },
        { path: 'appointmenttype/b', id: 'b', name: 'Diagnostics', duration: 120 },
      ]),
      unmarkedLastAppointment: () => Promise.resolve(blocked),
    });
    ({ c } = await make(svc, { template: '', init: false }));
    a = new AddDialog(c, { profileId: 'p1', specialists: [] });
    a.ref = { close: jasmine.createSpy('close') } as any;
    await a.loadProfile();
  });

  it('loads only the types mapped to the specialist', () => {
    expect(a.types.map(t => t.name)).toEqual(['Consultation', 'Diagnostics']);
  });

  it('starts on Auto configuration and asks for types, then dates, before saving', async () => {
    expect(a.mode).toBe('auto');
    await a.save();
    expect(a.error).toContain('delivery type');
    a.toggleType(a.types[0]);
    await a.save();
    expect(a.error).toContain('dates');
  });

  it('Select all ticks every delivery type, and again clears them', () => {
    a.toggleAllTypes();
    expect(a.allPicked).toBeTrue();
    expect(a.picked.size).toBe(a.types.length);
    a.toggleAllTypes();
    expect(a.picked.size).toBe(0);
  });

  it('auto mode needs the longest selected type to fit', async () => {
    a.types.forEach(t => a.toggleType(t));
    a.pickDay(tomorrow()); a.pickDay(tomorrow());
    a.startTime = '09:00'; a.endTime = '10:00';
    await a.save();
    expect(a.error).toContain('120 Minutes');
  });

  it('previews computeSlot start times in auto mode', () => {
    a.toggleType(a.types[0]);
    a.pickDay(tomorrow()); a.pickDay(tomorrow());
    a.startTime = '09:00'; a.endTime = '11:00';
    expect(a.preview()[0].starts.length).toBe(3);
  });

  it('static: each slot ends after its delivery type\'s duration; a new slot starts empty', () => {
    const d = tomorrow();
    a.mode = 'static';
    a.pickDay(d); a.pickDay(d);
    const rows = a.rowsFor(d);
    expect(rows).toEqual([{ typePath: null, start: '' }]);
    rows[0].typePath = 'appointmenttype/b'; rows[0].start = '09:00';
    expect(a.rowEndMin(rows[0])).toBe(11 * 60);
    a.addRow(d);
    expect(a.rowsFor(d)[1]).toEqual({ typePath: null, start: '' });
    expect(a.rowEnd(a.rowsFor(d)[1])).toBe('—');
  });

  it('static: each picked day has its own slots, and Copy fills the rest', () => {
    const d = tomorrow(), d2 = new Date(d); d2.setDate(d2.getDate() + 1);
    a.mode = 'static';
    a.pickDay(d); a.pickDay(d2);
    a.rowsFor(d)[0] = { typePath: 'appointmenttype/a', start: '09:00' };
    expect(a.rowsFor(d2)[0].typePath).toBeNull();
    a.copyToAll();
    expect(a.rowsFor(d2)).toEqual([{ typePath: 'appointmenttype/a', start: '09:00' }]);
    a.rowsFor(d2)[0].start = '14:00';
    expect(a.rowsFor(d)[0].start).toBe('09:00');
  });

  it('static: rejects slots that overlap on the same day', async () => {
    const d = tomorrow();
    a.mode = 'static';
    a.pickDay(d); a.pickDay(d);
    a.rowsFor(d).splice(0, 1, { typePath: 'appointmenttype/b', start: '09:00' }, { typePath: 'appointmenttype/a', start: '10:00' });
    await a.save();
    expect(a.error).toContain('slots 1 and 2 overlap');
  });

  it('static: writes one doc per slot, each day with its own slots', () => {
    const d = tomorrow(), d2 = new Date(d); d2.setDate(d2.getDate() + 1);
    a.mode = 'static';
    a.pickDay(d); a.pickDay(d2);
    a.rowsFor(d).splice(0, 1, { typePath: 'appointmenttype/b', start: '09:00' }, { typePath: 'appointmenttype/a', start: '13:00' });
    a.rowsFor(d2).splice(0, 1, { typePath: 'appointmenttype/a', start: '11:00' });
    const out = a.intervals();
    expect(out.length).toBe(3);
    expect(out[0].e.getHours()).toBe(11);
    expect(out[2].s.getDate()).toBe(d2.getDate());
    expect(out[2].s.getHours()).toBe(11);
  });

  it('bulk add: untouched preview saves Auto; a time left out saves the kept slots as Static (design round 4)', () => {
    const d = tomorrow(), d2 = new Date(d); d2.setDate(d2.getDate() + 1);
    a.toggleType(a.types[0]);                      // Consultation, 60 min
    a.pickDay(d); a.pickDay(d2);
    a.startTime = '09:00'; a.endTime = '11:00';    // starts 9:00, 9:30, 10:00
    expect(a.edited).toBeFalse();
    expect(a.intervals().map(x => x.typePath)).toEqual(['', '']);   // one Auto window per date
    expect(a.autoSlotTotal()).toBe(6);
    const [s0, s1] = a.preview()[0].starts;
    a.toggleDrop(a.types[0], s1);                  // leave out 9:30
    expect(a.edited).toBeTrue();
    expect(a.autoSlotTotal()).toBe(4);
    const out = a.intervals();
    expect(out.length).toBe(4);
    expect(out.every(x => x.typePath === 'appointmenttype/a')).toBeTrue();
    expect(out.map(x => x.s.getHours() * 60 + x.s.getMinutes())).toEqual([540, 600, 540, 600]);
    a.toggleDrop(a.types[0], s1);                  // tap again: back to Auto
    expect(a.edited).toBeFalse();
    expect(s0.getHours()).toBe(9);
  });

  it('bulk add: only a date left out stays Auto for the kept dates', () => {
    const d = tomorrow(), d2 = new Date(d); d2.setDate(d2.getDate() + 1);
    a.toggleType(a.types[0]);
    a.pickDay(d); a.pickDay(d2);
    a.startTime = '09:00'; a.endTime = '11:00';
    a.toggleDay(d);
    expect(a.edited).toBeFalse();
    expect(a.anySkipped).toBeTrue();
    const out = a.intervals();
    expect(out.length).toBe(1);
    expect(out[0].typePath).toBe('');
    expect(out[0].s.getDate()).toBe(d2.getDate());
  });

  it('bulk add: overlapping kept slots, every time or every date left out are refused', async () => {
    const d = tomorrow(), d2 = new Date(d); d2.setDate(d2.getDate() + 1);
    a.toggleType(a.types[0]);
    a.pickDay(d); a.pickDay(d2);
    a.startTime = '09:00'; a.endTime = '11:00';
    const starts = a.preview()[0].starts;
    a.toggleDrop(a.types[0], starts[2]);           // keep 9:00 and 9:30: they overlap
    await a.save();
    expect(a.error).toContain('overlap');
    starts.forEach((s, i) => { if (!a.isDropped(a.types[0], s)) a.toggleDrop(a.types[0], s); });
    await a.save();
    expect(a.error).toContain('Every time is left out');
    a.resetLeftOut();
    a.toggleDay(d); a.toggleDay(d2);
    await a.save();
    expect(a.error).toContain('Every date is left out');
  });

  it('a range calendar pick sets start then end', () => {
    const x = tomorrow(), y = new Date(x); y.setDate(y.getDate() + 3);
    a.pickDay(x);
    expect(a.picking).toBeTrue();
    a.pickDay(y);
    expect(a.picking).toBeFalse();
    expect(a.dates().length).toBe(4);
  });

  it('blocks saving while the last appointment is unmarked', async () => {
    blocked = 'EI Diagnostics';
    await a.loadProfile();
    await a.save();
    expect(a.error).toContain("'EI Diagnostics'");
  });

  it('A&H gets a searchable specialist picker first', () => {
    const pick = new AddDialog(c, { profileId: null, specialists: [{ profileId: 's1', name: 'Priya', role: 'cw', productowner: [] }] });
    expect(pick.picker?.people.map(p => p.name)).toEqual(['Priya']);
    expect(pick.profileId).toBeNull();
  });
});

describe('AddDialog · rendered', () => {
  it('shows only the picker until a specialist is chosen, then a working type dropdown', async () => {
    const svc = fakeSvc({ roles: { scheduler: true },
      typesFor: () => Promise.resolve([{ path: 'appointmenttype/a', id: 'a', name: 'Consultation', duration: 60 }, { path: 'appointmenttype/b', id: 'b', name: 'Diagnostics', duration: 120 }]) });
    const { fixture, c } = await make(svc);
    c.openAdd({ profileId: null, specialists: [{ profileId: 'p1', name: 'Priya', role: 'cw', productowner: [] }] });
    await settle(fixture);
    const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
    expect(q('sas-add-pick-first')).toBeTruthy();
    expect(q('sas-add-calendar')).toBeNull();
    expect((q('sas-add-save') as HTMLButtonElement).disabled).toBeTrue();

    c.add!.picker!.pick('p1');
    await settle(fixture);
    const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 1);
    c.add!.mode = 'static';
    c.add!.pickDay(d); c.add!.pickDay(d);
    await settle(fixture);
    (document.querySelector('[data-testid="sas-add-slot-type"] .mat-mdc-select-trigger') as HTMLElement).click();
    await settle(fixture);
    const options = Array.from(document.querySelectorAll('[data-testid="sas-add-slot-type-option"]')) as HTMLElement[];
    expect(options.length).toBe(2);
    options[1].click();
    await settle(fixture);
    expect(c.add!.rowsFor(d)[0].typePath).toBe('appointmenttype/b');
    c.add!.close();
    await settle(fixture);
  });
});

/* ================================================================ Availability details dialog */
describe('WindowDialog', () => {
  const at = (hr: number) => { const d = new Date(); d.setDate(d.getDate() + 2); d.setHours(hr, 0, 0, 0); return d; };
  const slot = (typeId: string, hr: number, booked = false) => ({ typeId, start: at(hr), end: at(hr + 1), booked, available: !booked });
  const w = (booked: boolean): AvailWindow => ({ id: 'w', profileId: 'anita', start: at(9), end: at(12), typeIds: ['a', 'b'],
    slots: [slot('a', 9, booked), slot('a', 10), slot('b', 9)] });
  let c: SpecialistAppointmentStudioComponent;

  beforeEach(async () => {
    ({ c } = await make(fakeSvc({ mapAppointmentData: { a: { appointmenttype: 'Kick-off', duration: 60 }, b: { appointmenttype: 'Review', duration: 30 } } }),
      { template: '', init: false }));
  });

  it('lists every delivery type with slots given, booked and still open', () => {
    const d = new WindowDialog(c, w(false), []);
    expect(d.types.map(t => [t.name, t.duration, t.given, t.booked, t.open])).toEqual([['Kick-off', 60, 2, 0, 2], ['Review', 30, 1, 0, 1]]);
  });

  it('offers Delete only while nothing is booked', () => {
    expect(new WindowDialog(c, w(false), []).canDelete).toBeTrue();
    expect(new WindowDialog(c, w(true), []).canDelete).toBeFalse();
  });

  it('lets an unbooked window be deleted any time before it starts (12-hour rule dropped, operator 2026-12-11)', () => {
    const soon = new Date(Date.now() + 2 * 3600000);
    expect(new WindowDialog(c, { ...w(false), start: soon, end: new Date(soon.getTime() + 3 * 3600000) }, []).canDelete).toBeTrue();
  });
});

/* ================================================================ shared pieces */
describe('FilterBar', () => {
  let fb: FilterBar, out: any[];
  beforeEach(async () => {
    out = [];
    const svc = fakeSvc({ filterOptions: () => Promise.resolve({
      products: [{ id: 'P1', name: 'Leadership', typeIds: ['a', 'b'] }, { id: 'P2', name: 'Empty', typeIds: [] }],
      types: [{ id: 'a', name: 'Kick-off', duration: 60 }, { id: 'b', name: 'Review', duration: 30 }, { id: 'c', name: 'Other', duration: 45 }],
    }) });
    fb = new FilterBar(svc, 'all', 'me', f => out.push(f));
    await fb.ready;
  });

  it('a picked product limits the type list to its own types, all ticked', () => {
    expect(fb.shownTypes.map(t => t.id)).toEqual(['a', 'b', 'c']);
    fb.productId = 'P1';
    fb.onProduct();
    expect(fb.shownTypes.map(t => t.id)).toEqual(['a', 'b']);
    expect(out.pop()).toEqual({ productId: 'P1', typeIds: ['a', 'b'], booked: 'all' });
  });

  it('a product with no types you can give filters to nothing', () => {
    fb.productId = 'P2';
    fb.onProduct();
    expect(out.pop().typeIds).toEqual([]);
  });

  it('Clear resets everything, and the bar never narrows booked / not booked', () => {
    fb.productId = 'P1';
    fb.onProduct();
    expect(fb.active).toBeTrue();
    expect(out.pop().booked).toBe('all');
    fb.clear();
    expect(fb.active).toBeFalse();
    expect(out.pop()).toEqual({ productId: null, typeIds: null, booked: 'all' });
  });
});

describe('PersonPicker and PeriodBar', () => {
  it('PersonPicker filters names by the search text and emits the pick', () => {
    const out: (string | null)[] = [];
    const p = new PersonPicker([{ id: '1', name: 'Priya Shah' }, { id: '2', name: 'Ravi Menon' }, { id: '3', name: 'Priyanka Rao' }], null, v => out.push(v), 'x', 'y');
    p.q = 'pri';
    expect(p.shown.map(x => x.id)).toEqual(['1', '3']);
    p.pick('3');
    p.pick(undefined as any);           // the search row
    expect(out).toEqual(['3']);
  });

  it('PeriodBar moves by week, day or month and Today opens Day on the calendar screens', () => {
    const got: Period[] = [];
    const wk = new PeriodBar(periodOf('week', new Date(2026, 8, 30)), p => got.push(p));
    wk.shift(1);
    expect(got.pop()!.from.getTime()).toBe(new Date(2026, 9, 5).getTime());
    wk.setMode('month');
    expect(got.pop()!.from.getMonth()).toBe(9);
    wk.today();
    expect(got.pop()!.mode).toBe('month');
    const cal = new PeriodBar(periodOf('day', new Date(2026, 8, 30)), p => got.push(p), true);
    cal.shift(1);
    expect(got.pop()!.from.getTime()).toBe(new Date(2026, 9, 1).getTime());
    cal.today();
    expect(got.pop()!.from.getTime()).toBe(periodOf('day', new Date()).from.getTime());
  });
});

/* ================================================================ Book Session */
describe('BookTab · calendar', () => {
  const day = new Date(); day.setHours(0, 0, 0, 0); day.setDate(day.getDate() + 1);
  const at = (hr: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), hr);
  const slot = (hr: number, booked = false, index = 0) => ({ typeId: 't', start: at(hr), end: at(hr + 1), booked, available: !booked, index });
  const wins = [
    { id: 'wa', profileId: 'anu', start: at(9), end: at(12), typeIds: ['t'], slots: [slot(9, false, 0), slot(10, true, 1)] },
    { id: 'wr', profileId: 'ravi', start: at(9), end: at(12), typeIds: ['t'], slots: [slot(9, false, 0), slot(10, false, 1)] },
  ];

  it('needs a product and a delivery type, then shows collaborative times only when every role is free', async () => {
    const real = new AppointmentBookingService({} as any);
    const booking = {
      typeRoles: () => Promise.resolve({ required: ['diag', 'impl'], additional: [], eis: { diag: ['profile_data/anu'], impl: ['profile_data/ravi'] } }),
      mergeSlots: real.mergeSlots.bind(real),
    };
    const { c } = await make(fakeSvc({ windows: () => Promise.resolve(wins), mapAppointment: { t: 'Joint review' } }), { template: '', init: false, booking });
    const b = new BookTab(c);
    expect(b.ready).toBeFalse();
    b.filter = { productId: 'P', typeIds: ['t'], booked: 'all' };
    b.bar.period = { mode: 'day', from: day, to: new Date(day.getTime() + 86400000) };
    await b.load();
    const slots = b.days[0].groups.flatMap(g => g.slots);
    expect(slots.map(x => x.slot.start.getHours())).toEqual([9]);       // 10:00 — anu is booked
    expect(slots[0].slot.specialist).toBe('anu, ravi');
    expect(b.gaps).toEqual([]);
  });

  it('says which role is missing when a collaborative type has nothing to book', async () => {
    const real = new AppointmentBookingService({} as any);
    const booking = {
      typeRoles: () => Promise.resolve({ required: ['roles/diag', 'roles/impl'], additional: [], eis: { 'roles/diag': ['profile_data/anu'], 'roles/impl': ['profile_data/kim'] } }),
      mergeSlots: real.mergeSlots.bind(real),
    };
    const { c } = await make(fakeSvc({ windows: () => Promise.resolve(wins), mapAppointment: { t: 'Joint review' },
      mapRoles: { diag: 'EI Diagnostics', impl: 'EI Implementation' } }), { template: '', init: false, booking });
    const b = new BookTab(c);
    b.filter = { productId: 'P', typeIds: ['t'], booked: 'all' };
    b.bar.period = { mode: 'day', from: day, to: new Date(day.getTime() + 86400000) };
    await b.load();
    expect(b.days[0].groups.length).toBe(0);
    expect(b.gaps.length).toBe(1);
    expect(b.gaps[0]).toContain('needs 2 specialists at the same time: EI Diagnostics and EI Implementation');
    expect(b.gaps[0]).toContain('EI Implementation has no open slots');      // kim gave no availability
  });
});

describe('BookSlotDialog', () => {
  it('lists only participants who fit the slot, and books the picked one', async () => {
    const base: TypeRoles = { required: ['diag'], additional: [], eis: { diag: ['profile_data/anu'] } };
    const slot = { start: new Date(2026, 9, 6, 9), end: new Date(2026, 9, 6, 10), specialist: 'anu', eisprofiles: ['profile_data/anu'], docdata: [{ id: 'd', index: 0 }] };
    const who = (id: string, mapped: any = null): Bookable => ({ participantId: id, mapped, target: { id: 't' } as any });
    const real = new AppointmentBookingService({} as any);
    const book = jasmine.createSpy('book').and.returnValue(Promise.resolve('booked'));
    const { c } = await make(fakeSvc({ profileId: 'admin', mapAppointment: { t: 'Kick-off' } }),
      { template: '', init: false, booking: { planForSlot: real.planForSlot.bind(real), book } });
    const d = new BookSlotDialog(c, { typeId: 't', productId: 'P', slot, base,
      bookables: Promise.resolve([who('p1'), who('p2', { diag: [{ path: 'profile_data/ravi' }] }), who('p3')]) });
    const close = jasmine.createSpy('close');
    d.ref = { close } as any;
    await d.ready;
    expect(d.picker!.people.map(p => p.id)).toEqual(['p1', 'p3']);
    expect(d.excluded).toBe(1);
    d.picker!.pick('p3');
    await d.book();
    expect(book.calls.mostRecent().args[0].participantId).toBe('p3');
    expect(book.calls.mostRecent().args[0].loggedinPID).toBe('admin');
    expect(close).toHaveBeenCalledWith(true);
  });
});

/* ================================================================ Delivery Type Details */
describe('SettingsTab', () => {
  it('lists delivery types sorted and filters by search', async () => {
    const { c } = await make(fakeSvc({ mapAppointmentData: {
      b: { appointmenttype: 'W!SH Diagnostics', duration: 120, ischangeworkrequired: true },
      a: { appointmenttype: 'Consultation', duration: 60, groupappointment: true, maxbooking: 5 },
    } }), { template: '', init: false });
    const s = new SettingsTab(c);
    await s.init();
    expect(s.rows.map(r => r.name)).toEqual(['Consultation', 'W!SH Diagnostics']);
    s.q = 'wish';
    expect(s.shown.length).toBe(0);
    s.q = 'w!sh';
    expect(s.shown.length).toBe(1);
  });
});

/* ================================================================ Design round 3 (operator, 2026-12-04) */
describe('Design round 3', () => {
  const monday = (() => { const m = new Date(); m.setHours(0, 0, 0, 0); m.setDate(m.getDate() - ((m.getDay() + 6) % 7) + 7); return m; })();
  const at = (day: number, hr: number, min = 0) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + day, hr, min);
  const appt = (id: string, over: Partial<Appt> = {}): ApptRow => ({
    appt: { id, start: at(0, 10), end: at(0, 11), attended: false, cancelled: false, cancelledReason: null, hostIds: ['s1'],
      participantId: 'p1', typeId: 't', productId: 'prod', zoomUrl: null, ...over }, raw: {},
  });
  const win = (id: string, booked = false, typeIds = ['t']): any => ({ id, profileId: 's1', start: at(0, 9), end: at(0, 12), typeIds,
    slots: [{ typeId: 't', start: at(0, 10), end: at(0, 11), booked, available: !booked }] });

  it('Specialist Calendar reads nothing until a specialist is picked, then is the Overview screen for that person', async () => {
    const windows = jasmine.createSpy('windows').and.returnValue(Promise.resolve([]));
    const pastBetween = jasmine.createSpy('past').and.returnValue(Promise.resolve({ rows: [], capped: false }));
    const { fixture, c } = await make(fakeSvc({ roles: { scheduler: true }, windows, pastBetween,
      specialists: () => Promise.resolve([{ profileId: 's1', name: 'Disha', role: 'cw', productowner: [] }]) }));
    await settle(fixture);
    expect(c.home!.mode).toBe('all');
    expect(c.home!.picker).toBeNull();                    // Overview is always the whole team (operator 2026-12-11)
    expect(c.home!.allMode).toBeTrue();
    windows.calls.reset(); pastBetween.calls.reset();     // A&H opens on Overview first
    c.go('avail');
    await settle(fixture);
    expect(c.home!.mode).toBe('one');
    expect(c.home!.needsPick).toBeTrue();
    expect(windows).not.toHaveBeenCalled();
    expect(pastBetween).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[data-testid="sas-avail-pick"]')).toBeTruthy();
    expect(c.home!.picker!.allLabel).toBeNull();          // one specialist at a time, no "All specialists"
    c.home!.picker!.pick('s1');
    await settle(fixture);
    expect(windows.calls.mostRecent().args[0]).toEqual(['s1']);
    const el = fixture.nativeElement;
    expect(el.querySelector('[data-testid="sas-home-calendar"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="sas-home-avail"]')).toBeTruthy();
    for (const id of ['sas-home-stats', 'sas-home-upcoming', 'sas-home-past', 'sas-avail-book']) {
      expect(el.querySelector(`[data-testid="${id}"]`)).withContext(id).toBeTruthy();
    }
    expect(pastBetween.calls.mostRecent().args[0]).toBe('s1');
    expect(el.querySelector('[data-testid="sas-home-remove-availability"]')).toBeTruthy();
  });

  it('Show by: Time slots and Delivery activities list slots, Availability goes back to windows (not while filtered)', async () => {
    const { fixture, c } = await make(fakeSvc({ roles: { eis: true }, windows: () => Promise.resolve([win('w1')]) }));
    const h = c.home!;
    h.bar.emit({ mode: 'week', from: monday, to: new Date(monday.getTime() + 7 * 86400000) });
    await settle(fixture);
    expect(h.isShowBy('avail')).toBeTrue();
    h.setShowBy('time');
    expect(h.slotMode).toBeTrue();
    expect(h.groupBy).toBe('time');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="sas-home-slot-week"]')).toBeTruthy();
    h.setShowBy('type');
    expect(h.isShowBy('type')).toBeTrue();
    h.setShowBy('avail');
    expect(h.slotMode).toBeFalse();
    h.onFilter({ productId: null, typeIds: ['t'], booked: 'all' });
    h.setShowBy('avail');
    expect(h.slotMode).toBeTrue();                         // a type filter always shows slots
  });

  it('Cancel and Reschedule: A&H only, not started, never a session booked through the Queue Planner', async () => {
    const rows = [appt('a1'), appt('q1'), appt('past', { start: new Date(Date.now() - 7200000), end: new Date(Date.now() - 3600000) })];
    const { fixture, c } = await make(fakeSvc({ roles: { scheduler: true },
      appointments: () => Promise.resolve(rows),
      queueHolds: () => Promise.resolve([{ docid: 'h', availabilityid: 'w', queueid: 'q', queueName: 'BIG Dec', stage: 'S1',
        start: at(0, 10), end: at(0, 11), booked: true, appointmentId: 'q1' }]) }), { template: '' });
    await settle(fixture);
    const h = c.home!;
    await h.load();
    expect(h.canAct(rows[0])).toBeTrue();
    expect(h.canReschedule(rows[0])).toBeTrue();
    expect(h.canAct(rows[1])).toBeFalse();
    expect(h.queueNote(rows[1])).toBe('Booked through the Queue Planner (BIG Dec · S1)');
    expect(h.canAct(rows[2])).toBeFalse();
    expect(h.canReschedule({ ...rows[0], raw: { journeycoach: true } })).toBeFalse();
  });

  it('a CW never gets Cancel or Reschedule', async () => {
    const { c } = await make(fakeSvc({ roles: { eis: true } }), { template: '' });
    expect(c.home!.canAct(appt('a1'))).toBeFalse();
  });

  it('Cancel from the menu writes through the one-transaction cancel, then reschedule opens Book Session', async () => {
    const addGeneralNote = jasmine.createSpy('note');
    const cancelSession = jasmine.createSpy('cancel').and.returnValue(Promise.resolve(true));
    const { fixture, c } = await make(fakeSvc({ roles: { scheduler: true }, cancelSession, addGeneralNote, queueTaken: () => Promise.resolve(null) }));
    await settle(fixture);
    const guard: any = TestBed.inject(AuthguardService);
    guard.updateDeliveryStatus = jasmine.createSpy('ready').and.returnValue(Promise.resolve());
    const row = appt('a1');
    const step = spyOn(c, 'bookStep').and.returnValue(Promise.resolve());
    const req = { kind: 'participant', byId: 'p1', reason: 'Work', noShow: false };
    const open = spyOn((c as any).dialog, 'open').and.returnValue({ afterClosed: () => of(req) });
    await c.cancelFlow(row, 'reschedule', () => {});
    expect(open.calls.mostRecent().args[0]).toBe(CancelSessionDialogComponent);
    expect((open.calls.mostRecent().args[1] as any).data.mode).toBe('reschedule');
    expect(cancelSession).toHaveBeenCalledWith(row, req);
    expect(guard.updateDeliveryStatus).toHaveBeenCalledWith('appointments/a1', 'ready');
    expect(step).toHaveBeenCalledWith('prod', 't', 'p1', row);
    expect(addGeneralNote).not.toHaveBeenCalled();     // only Journey Coaching / onboarding
  });

  it('Reschedule of a Journey Coaching session cancels it and points to the Journey Coach dashboard', async () => {
    const cancelSession = jasmine.createSpy('cancel').and.returnValue(Promise.resolve(true));
    const addGeneralNote = jasmine.createSpy('note').and.returnValue(Promise.resolve());
    const { fixture, c } = await make(fakeSvc({ roles: { scheduler: true }, cancelSession, addGeneralNote, queueTaken: () => Promise.resolve(null) }));
    await settle(fixture);
    const guard: any = TestBed.inject(AuthguardService);
    guard.updateJourneyCoach = jasmine.createSpy('jc').and.returnValue(Promise.resolve());
    const row = { ...appt('a1'), raw: { journeycoach: true } };
    const step = spyOn(c, 'bookStep');
    const snack = spyOn(c.snack, 'open');
    const open = spyOn((c as any).dialog, 'open').and.returnValue({ afterClosed: () => of({ kind: 'ah', byId: 'me', reason: ' Moved ' }) });
    await c.cancelFlow(row, 'reschedule', () => {});
    const data = (open.calls.mostRecent().args[1] as any).data;
    expect(data.mode).toBe('cancel');
    expect(data.hint).toContain('Journey Coach dashboard');
    expect(cancelSession).toHaveBeenCalled();
    expect(step).not.toHaveBeenCalled();
    expect(addGeneralNote).toHaveBeenCalledWith('p1', 'Moved');
    expect(snack.calls.mostRecent().args[0]).toContain('Session cancelled. ');
    expect(snack.calls.mostRecent().args[0]).toContain('Journey Coach dashboard');
  });

  it('Book Session shows only where to book when Journey Coaching or onboarding is picked', async () => {
    const { c } = await make(fakeSvc({ roles: { scheduler: true },
      mapAppointmentData: { jc: { journeycoach: true }, ob: { onboardingcall: true }, t: {} } }), { template: '' });
    c.go('book');
    const b = c.book!;
    b.setFilter({ productId: 'prod', typeIds: ['t', 'jc'], booked: 'all' });
    expect(b.jcBlocked).toBeTrue();
    expect(b.filter.typeIds).toEqual(['t']);
    expect(b.jcTypeIds).toEqual(['jc', 'ob']);
    expect(b.ready).toBeFalse();
    b.setFilter({ productId: 'prod', typeIds: ['t'], booked: 'all' });
    expect(b.jcBlocked).toBeFalse();
    expect(b.ready).toBeTrue();
  });

  it('Cancel is refused for a session booked through the Queue Planner', async () => {
    const cancelSession = jasmine.createSpy('cancel');
    const { c } = await make(fakeSvc({ roles: { scheduler: true }, cancelSession, queueTaken: () => Promise.resolve('BIG Dec') }), { template: '' });
    const alert = spyOn(window, 'alert');
    await c.cancelFlow(appt('a1'), 'cancel', () => {});
    expect(alert.calls.mostRecent().args[0]).toContain('Queue Planner (BIG Dec)');
    expect(cancelSession).not.toHaveBeenCalled();
  });

  it('Remove availability removes only windows with nothing booked, and lists what stays and why', async () => {
    const w = (id: string, typeIds = ['t']) => ({ ...win(id, false, typeIds), slots: [{ typeId: 't', start: at(0, 10), end: at(0, 11), booked: id === 'booked', available: true }] });
    const { c } = await make(fakeSvc({ roles: { scheduler: true },
      windows: () => Promise.resolve([w('free'), w('booked'), w('held'), w('mixed', ['t', 'u'])]),
      appointments: () => Promise.resolve([appt('a1', { start: at(0, 10) })]),
      queueHolds: () => Promise.resolve([{ docid: 'h', availabilityid: 'held', queueid: 'q', queueName: 'BIG Dec', stage: '', start: at(0, 10), end: at(0, 11), booked: false, appointmentId: null }]),
      mapAppointment: { t: 'EI Diagnostics', u: 'Consultation' } }), { template: '' });
    const d = new RemoveDialog(c, { profileId: 's1', specialists: [] });
    d.from = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
    d.to = d.from;
    await d.load();
    // appointment a1 sits in every window (same times), so with no activity picked every window has a session
    expect(d.removable.length).toBe(0);
    expect(d.kept.every(k => k.why === 'booked')).toBeTrue();
  });

  it('Remove availability: with one activity picked, a window that also offers another stays', async () => {
    const w = (id: string, typeIds: string[]) => ({ ...win(id, false, typeIds) });
    const { c } = await make(fakeSvc({ roles: { scheduler: true },
      windows: () => Promise.resolve([w('only', ['t']), w('mixed', ['t', 'u']), w('other', ['u'])]),
      mapAppointment: { t: 'EI Diagnostics', u: 'Consultation' } }), { template: '' });
    const d = new RemoveDialog(c, { profileId: 's1', specialists: [] });
    d.from = d.to = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
    d.typeIds = ['t'];
    await d.load();
    expect(d.removable.map(r => r.w.id)).toEqual(['only']);
    expect(d.kept.map(r => r.w.id)).toEqual(['mixed']);    // 'other' doesn't offer the picked activity: not listed
    expect(d.keptNote(d.kept[0])).toBe('Also offers Consultation');
  });

  it('Specialists › Hours: choose specialists, the six cards, No-show hours', async () => {
    const sp = (profileId: string, role: 'mentor' | 'cw') => ({ profileId, name: profileId, role, productowner: [] });
    const { c } = await make(fakeSvc({ roles: { scheduler: true },
      specialists: () => Promise.resolve([sp('m1', 'mentor'), sp('c1', 'cw'), sp('c2', 'cw')]),
      windows: () => Promise.resolve([{ ...win('w1'), profileId: 'c1' }]),
      appointments: () => Promise.resolve([appt('ns', { hostIds: ['c1'], cancelled: true, cancelledReason: NO_SHOW_REASON })]) }), { template: '' });
    const u = new UtilTab(c);
    await u.init();
    expect(u.cwOptions.map(s => s.profileId)).toEqual(['c1', 'c2']);   // mentors are on the Mentors tab
    expect(u.shown.map(r => r.s.profileId)).toEqual(['c1', 'c2']);
    u.setSpecialists(['c1']);
    expect(u.shown.map(r => r.s.profileId)).toEqual(['c1']);
    expect(u.total.noShowMin).toBe(60);
    expect(u.cards.totalMin).toBe(180);
    expect(u.cards.cancelledMin).toBe(60);
  });

  it('Specialist groups: shared or only me, saved to availability_studio_filters, creator deletes', async () => {
    const sp = (profileId: string) => ({ profileId, name: profileId, role: 'cw', productowner: [] });
    let groups: any[] = [{ id: 'g1', name: 'EI team', team: true, specialistIds: ['c1', 'gone'], createdBy: 'other', createdByName: 'Asha', mine: false }];
    const saveSpecialistGroup = jasmine.createSpy('save').and.callFake((name: string, ids: string[], team: boolean, id: string | null) => {
      groups = [...groups.filter(g => g.id !== id), { id: id ?? 'g2', name, team, specialistIds: ids, createdBy: 'me', createdByName: 'me', mine: true }];
      return Promise.resolve(id ?? 'g2');
    });
    const deleteSpecialistGroup = jasmine.createSpy('delete').and.returnValue(Promise.resolve());
    const { c } = await make(fakeSvc({ roles: { scheduler: true }, specialists: () => Promise.resolve([sp('c1'), sp('c2')]),
      specialistGroups: () => Promise.resolve(groups), saveSpecialistGroup, deleteSpecialistGroup }), { template: '' });
    const u = new UtilTab(c);
    await u.init();
    await u.loadGroups();
    // A group picks its specialists that are still listed; clicking it again clears it.
    u.applyGroup(u.groups[0]);
    expect(u.specialistIds).toEqual(['c1']);
    expect(u.isApplied(u.groups[0])).toBeTrue();
    expect(u.canSave).toBeFalse();               // a group is on: nothing new to save
    expect(u.groupTitle(u.groups[0])).toBe('Shared with the A&H team, saved by Asha');
    u.applyGroup(u.groups[0]);
    expect(u.specialistIds).toEqual([]);
    // Save a new "Only me" group.
    u.setSpecialists(['c2']);
    u.openSave();
    u.groupForm!.name = '  ';
    await u.saveGroup();
    expect(u.groupForm!.error).toContain('Name');
    u.groupForm!.name = 'Mine'; u.groupForm!.team = false;
    await u.saveGroup();
    expect(saveSpecialistGroup).toHaveBeenCalledWith('Mine', ['c2'], false, null);
    expect(u.groupForm).toBeNull();
    // Saving the same name (any case) updates it.
    u.setSpecialists(['c1', 'c2']);
    u.openSave(); u.groupForm!.name = 'mine';
    await u.saveGroup();
    expect(saveSpecialistGroup.calls.mostRecent().args[3]).toBe('g2');
    // Only the creator deletes.
    spyOn(window, 'confirm').and.returnValue(true);
    await u.deleteGroup(u.groups.find(g => g.id === 'g1')!);
    expect(deleteSpecialistGroup).not.toHaveBeenCalled();
    await u.deleteGroup(u.groups.find(g => g.id === 'g2')!);
    expect(deleteSpecialistGroup).toHaveBeenCalledWith('g2');
  });

  it('Overview month: one dot per session, at most 12, and a day lists its sessions', async () => {
    const many = Array.from({ length: 14 }, (_, i) => appt('a' + i, { start: at(0, 9, i * 2), end: at(0, 10, i * 2) }));
    const { fixture, c } = await make(fakeSvc({ roles: { scheduler: true }, appointments: () => Promise.resolve(many) }));
    const h = c.home!;
    expect(h.allMode).toBeTrue();
    h.bar.emit({ mode: 'month', from: new Date(monday.getFullYear(), monday.getMonth(), 1), to: new Date(monday.getFullYear(), monday.getMonth() + 1, 1) });
    await settle(fixture);
    const cell = h.month.find(m => m.date.getTime() === monday.getTime())!;
    expect(cell.dots.length).toBe(12);
    expect(cell.moreDots).toBe(2);
    h.pickMonthDay(cell);
    expect(h.dayList?.rows.length).toBe(14);
    expect(h.dayList?.rows[0].appt.id).toBe('a0');
    h.pickMonthDay(cell);
    expect(h.dayList).toBeNull();
  });
});

/* ================================================================ Mentors by product */
describe('MentorsTab · by product (A&H feedback 2026-12-16)', () => {
  const m = (id: string, productowner: string[]) => ({ profileId: id, name: id, role: 'mentor', productowner });
  const at = (hr: number) => { const d = new Date(); d.setHours(hr, 0, 0, 0); return d; };
  async function tab() {
    const { fixture, c } = await make(fakeSvc({
      roles: { scheduler: true },
      mentors: () => Promise.resolve([m('anita', ['EIS', 'BIG']), m('bala', ['EIS']), m('chitra', [])]),
      atcModels: () => Promise.resolve(['BIG', 'CTD', 'EIS']),
      teamForAtcModels: (p: string[]) => Promise.resolve({ productIds: [], memberIds: p.includes('EIS') ? ['e1'] : [] }),
      windows: () => Promise.resolve([{ id: 'w', profileId: 'e1', start: at(9), end: at(11), typeIds: [], slots: [] }]),
    }));
    c.go('mentors');
    await settle(fixture);
    return { fixture, t: c.mentors as MentorsTab };
  }

  it('lists every mentor of a product under it, and counts each once in the totals', async () => {
    const { fixture, t } = await tab();
    expect(t.groups.map(g => [g.product, g.rows.map(r => r.m.profileId)])).toEqual([['BIG', ['anita']], ['EIS', ['anita', 'bala']], ['', ['chitra']]]);
    expect(t.totalMentors).toBe(3);
    expect(t.totalEis).toBe(1);
    expect(t.total.availMin).toBe(120);
    const heads = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="sas-mentors-group"]')).map((e: any) => e.textContent.trim());
    expect(heads).toEqual(['BIG1 mentor', 'EIS2 mentors', 'No product1 mentor']);
    expect(fixture.nativeElement.querySelectorAll('[data-testid="sas-mentors-row"]').length).toBe(4);
  });

  it('the product filter keeps one product; one with no mentor says so; a row opens under its own product only', async () => {
    const { fixture, t } = await tab();
    t.toggle(t.groups[1], t.groups[1].rows[0]);
    expect(t.open).toBe('EIS|anita');
    t.setProduct('EIS');
    expect(t.open).toBeNull();
    expect(t.groups.length).toBe(1);
    expect(t.totalMentors).toBe(2);
    t.setProduct('CTD');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="sas-mentors-none"]').textContent).toContain('No mentor for CTD');
  });
});

describe('Specialist groups · refused by the database', () => {
  it('says in plain words that nothing was saved, and that the saved ones could not be read', async () => {
    const denied = () => Promise.reject(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }));
    const { fixture, c } = await make(fakeSvc({ roles: { scheduler: true }, specialistGroups: denied, saveSpecialistGroup: denied,
      specialists: () => Promise.resolve([{ profileId: 's1', name: 'Disha', role: 'cw', productowner: [] }]) }));
    c.go('util');
    await settle(fixture);
    const u = c.util as UtilTab;
    expect(u.groupsError).toBeTrue();
    u.setSpecialists(['s1']);
    u.openSave();
    u.groupForm!.name = 'EI';
    await u.saveGroup();
    expect(u.groupForm!.error).toContain('not allowed to save groups');
    expect(u.groupForm!.error).not.toContain('Missing or insufficient');
    expect(u.groupForm!.saving).toBeFalse();
  });
});
