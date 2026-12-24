import { DatePipe } from '@angular/common';
import { CancelWhoComponent, CancelWhoData } from './cancel-who.component';
import { CancelSessionDialogComponent } from './cancel-session-dialog.component';
import { cancelLabel, cancelledByText, cancelNote, cancelReasonText, kindFromReason, NO_SHOW_REASON } from '../specialist-appointment-studio/sas-logic';

/* The who-cancelled question (inline in Update Status, inside the cancel dialog elsewhere). Hook prefix: csd. */
describe('CancelWhoComponent', () => {
  const inHours = (h: number) => new Date(Date.now() + h * 3600_000);
  const svc = (ah: { id: string; name: string }[] = [{ id: 'ah1', name: 'Rene' }]) => ({
    init: () => Promise.resolve(), profileId: 'me', name: (id: string | null) => id ?? '—', ahMembers: () => Promise.resolve(ah),
  });
  function make(over: Partial<CancelWhoData> = {}, s: any = svc()) {
    const c = new CancelWhoComponent(s, new DatePipe('en-US'));
    c.d = { mode: 'cancel', typeName: 'EI Diagnostics', participantId: 'p1', hostIds: ['s1'], start: inHours(5), end: inHours(6), ...over };
    const seen: any[] = [];
    c.changed.subscribe(v => seen.push(v));
    return { c, seen };
  }

  it('who cancelled starts empty and is required; one specialist is stored directly', async () => {
    const { c, seen } = make();
    expect(c.choice).toBeNull();
    expect(c.request).toBeNull();
    await c.pick('specialist');
    expect(c.byId).toBe('s1');
    expect(c.outcome).toContain("is taken out of s1's availability");
    await c.pick('participant');
    expect(c.byId).toBe('p1');
    expect(c.outcome).toContain("goes back to s1's open slots");
    await c.pick('ah');
    expect(c.byId).toBeNull();                          // the signed-in user is not an A&H member here
    expect(seen[seen.length - 1]).toBeNull();
    c.byId = 'ah1';
    c.reason = 'Travel';
    c.emit();
    expect(seen[seen.length - 1]).toEqual({ kind: 'ah', byId: 'ah1', reason: 'Travel', noShow: false });
  });

  it('A&H team pre-fills the signed-in member and leaves out the session\'s own specialists', async () => {
    const { c } = make({ hostIds: ['s1', 'ah1'] }, svc([{ id: 'ah1', name: 'Rene' }, { id: 'me', name: 'me' }]));
    await c.pick('ah');
    expect(c.byId).toBe('me');
    expect(c.people!.map(p => p.id)).toEqual(['me']);
  });

  it('a joint session: the specialist is picked from the hosts, and the partner gets the time back', async () => {
    const { c } = make({ hostIds: ['s1', 's2'] });
    await c.pick('specialist');
    expect(c.byId).toBeNull();
    expect(c.people!.map(p => p.id)).toEqual(['s1', 's2']);
    c.byId = 's1';
    expect(c.outcome).toContain("taken out of s1's availability and goes back to s2's open slots");
  });

  it('within 30 minutes of the start the time stays closed whoever cancelled', async () => {
    const { c } = make({ start: inHours(0.2), end: inHours(1) });
    await c.pick('participant');
    expect(c.outcome).toContain('stays closed');
  });

  it('Update Status (mode status) adds "didn\'t show up", stored as a participant no-show, and says nothing about the time', async () => {
    const { c, seen } = make({ mode: 'status', start: inHours(-2), end: inHours(-1) });
    expect(c.ask).toBe("Why didn't it happen");
    await c.pick('noshow');
    expect(c.byId).toBe('p1');
    expect(c.outcome).toBe('');
    expect(seen[seen.length - 1]).toBeNull();            // the note is required
    c.reason = 'No answer on call';
    c.emit();
    expect(seen[seen.length - 1]).toEqual({ kind: 'participant', byId: 'p1', reason: 'No answer on call', noShow: true });
  });

  it('the cancel dialog offers "didn\'t show up" only once the session has started, and says the time stays closed', async () => {
    expect(make().c.offerNoShow).toBeFalse();                                        // not started yet
    const { c, seen } = make({ start: inHours(-1), end: inHours(-0.5) });             // e.g. a red date on the JC dashboard
    expect(c.offerNoShow).toBeTrue();
    await c.pick('noshow');
    expect(c.byId).toBe('p1');
    expect(c.outcome).toContain('has already started');
    c.reason = 'Did not join';
    c.emit();
    expect(seen[seen.length - 1]).toEqual({ kind: 'participant', byId: 'p1', reason: 'Did not join', noShow: true });
    expect(make({ mode: 'reschedule', start: inHours(-1), end: inHours(0) }).c.offerNoShow).toBeTrue();
  });
});

describe('CancelSessionDialogComponent', () => {
  it('confirm closes with the answer; Keep closes with nothing', () => {
    const ref = jasmine.createSpyObj('ref', ['close']);
    const s: any = { init: () => Promise.resolve(), name: (id: string | null) => id ?? '—' };
    const d = new CancelSessionDialogComponent({ mode: 'cancel', typeName: 'T', participantId: 'p1', hostIds: ['s1'],
      start: new Date(), end: new Date() }, ref, s, new DatePipe('en-US'));
    d.confirm();
    expect(ref.close).not.toHaveBeenCalled();             // nothing picked yet
    d.req = { kind: 'participant', byId: 'p1', reason: '', noShow: false };
    d.confirm();
    expect(ref.close).toHaveBeenCalledWith(d.req);
    d.close();
    expect(ref.close).toHaveBeenCalledWith(undefined);
  });
});

describe('cancel reason text', () => {
  it('keeps the four fixed texts in cancelledreason and reads old ones back', () => {
    expect(cancelReasonText('participant')).toBe('Cancelled By Client');
    expect(cancelReasonText('specialist')).toBe('Cancelled By Specialist');
    expect(cancelReasonText('ah')).toBe('Cancelled By Integrator');
    expect(cancelReasonText('participant', true)).toBe(NO_SHOW_REASON);
    expect(kindFromReason('cancelled by specialist')).toBe('specialist');
    expect(kindFromReason('travel')).toBeNull();
  });

  it('the note comes from cancellednote, or an older free-text reason; a fixed text is never shown as a note', () => {
    expect(cancelNote({ cancelledNote: 'Travel', cancelledReason: 'Cancelled By Client' })).toBe('Travel');
    expect(cancelNote({ cancelledNote: null, cancelledReason: 'Sick' })).toBe('Sick');
    expect(cancelNote({ cancelledNote: null, cancelledReason: 'Cancelled By Client' })).toBeNull();
    expect(cancelNote({ cancelledNote: null, cancelledReason: NO_SHOW_REASON })).toBeNull();
  });

  it('cancelledByText names who cancelled from the raw appointment', () => {
    const name = (id: string) => ({ p1: 'Ragav', s1: 'Sara', ah1: 'Rene' } as any)[id] ?? '—';
    const raw = (over: any) => ({ cancelled: true, bookedby: { id: 'p1' }, hosts: [{ id: 's1' }], ...over });
    expect(cancelledByText(raw({ cancelledby: { id: 's1' } }), name)).toBe('Cancelled by Sara (specialist)');
    expect(cancelledByText(raw({ cancelledby: { id: 'ah1' } }), name)).toBe('Cancelled by Rene (A&H team)');
    expect(cancelledByText(raw({ cancelledreason: NO_SHOW_REASON }), name)).toBe("No-show: Ragav didn't join");
    expect(cancelledByText(raw({ cancelledreason: 'Cancelled By Client' }), name)).toBe('Cancelled by participant');
    expect(cancelledByText(raw({}), name)).toBeNull();
    expect(cancelledByText({ cancelled: false }, name)).toBeNull();
  });

  it('an Update Status cancel without cancelledby still says who', () => {
    const a: any = { id: 'a', start: new Date(), end: new Date(), attended: false, cancelled: true, cancelledReason: 'Cancelled By Specialist',
      hostIds: ['s1'], participantId: 'p1', typeId: 't', productId: null, zoomUrl: null, cancelledBy: null };
    expect(cancelLabel(a)).toBe('Cancelled by specialist');
  });
});
