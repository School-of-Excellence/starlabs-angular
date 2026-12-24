import { addCancelNote } from '../../Journey Onboarding/schedule-dialog/cancel-booked-call';
import { Injectable } from '@angular/core';
import {
  Firestore, collection, doc, getDoc, getDocs, query, where, orderBy, limit, startAfter, QueryConstraint, DocumentReference,
  QueryDocumentSnapshot, runTransaction, getCountFromServer, addDoc, updateDoc, deleteDoc, serverTimestamp,
} from '@angular/fire/firestore';
import { AuthguardService } from '../../authguard.service';
import {
  AvailWindow, Appt, JointType, CW_KEYS, MENTOR_KEYS, ViewRole, resolveViewRole, availableViews, Interval,
  CancelKind, keepsTimeClosed, reopensTime, isLateCancel, releaseSlots, RawSlot, cancelReasonText, hostIdsOf,
} from './sas-logic';

export interface ApptRow { appt: Appt; raw: any; }
export interface Specialist { profileId: string; name: string; role: 'mentor' | 'cw'; productowner: string[]; }
export interface TypeOption { path: string; id: string; name: string; duration: number; }
export interface Team { productIds: string[]; memberIds: string[]; }
/* A queue planner reservation on an availability slot (queue availability, slottype 'appointment'). booked =
   a participant has already booked it (appointmentref set); then the availability slot itself is booked too. */
export interface QueueHold { docid: string; availabilityid: string; queueid: string; queueName: string; stage: string; start: Date; end: Date; booked: boolean; appointmentId: string | null; }
/* Cancel (design round 3): who cancelled is required; reason is the optional typed note. noShow: the participant
   didn't join (Update Status only). */
export interface CancelRequest { kind: CancelKind; byId: string; reason: string; noShow?: boolean; at?: Date; }
export interface RoleEis { id: string; name: string; kind: 'required' | 'additional'; eisIds: string[]; }
export interface TypeBreakdown { id: string; name: string; duration: number; roles: RoleEis[]; }
export interface ProductBreakdown { id: string; name: string; atcmodel: string; types: TypeBreakdown[]; }
export interface FilterProduct { id: string; name: string; typeIds: string[]; }
export interface FilterType { id: string; name: string; duration: number; }
export interface FilterOptions { products: FilterProduct[]; types: FilterType[]; }

/* participantsproduct.status values the participant lookup lists. */
export const PARTICIPANT_PRODUCT_LIVE: (string | null)[] = [null, 'initiated', 'ongoing'];
const toDate = (v: any): Date | null => (v == null ? null : typeof v.toDate === 'function' ? v.toDate() : new Date(v));
const chunk = <T>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/* Data access for the Specialist Appointment Studio. It reads the same collections the existing
   Scheduling screens use (availability, appointments, Roles-To-EIS, AppointmentType-To-Roles,
   productToDeliverySequence, users_roles). It writes availability, and appointments only through cancelSession. */
/* hostIdsOf lives in sas-logic since 2026-12-11 (cancelledByText needs it); re-exported here. */
export { hostIdsOf } from './sas-logic';

/* providedIn root since 2026-12-11: the shared who-cancelled dialog (Scheduling/cancel-session) uses a root
   instance; the studio still provides its own. */
@Injectable({ providedIn: 'root' })
export class SpecialistAppointmentService {
  profileId = '';
  roles: Record<string, any> = {};
  viewRole: ViewRole = null;                       // the view being shown; the shell's View as switches it
  views: Exclude<ViewRole, null>[] = [];            // every view this user holds a role for

  mapAppointment: Record<string, string> = {};
  mapAppointmentData: Record<string, any> = {};
  mapProfile: Record<string, string> = {};
  mapRoles: Record<string, string> = {};

  private ready: Promise<void> | null = null;
  private productCache = new Map<string, Promise<ProductBreakdown[]>>();

  constructor(private firestore: Firestore, private guard: AuthguardService) {}

  /* Resolves the logged-in profile, its view role and the name maps. Safe to call many times. */
  init(): Promise<void> {
    if (!this.ready) {
      this.ready = (async () => {
        const roles = (await this.guard.getRoles()) ?? {};
        this.roles = roles;
        this.profileId = roles['profile_ref']?.id ?? '';
        this.views = availableViews(roles);
        this.viewRole = resolveViewRole(roles);
        const [appt, profile, eis] = await Promise.all([
          this.guard.getAppointmentMap(), this.guard.getProfileMap(), this.guard.getAppointmentRolesMap(),
        ]);
        this.mapAppointment = appt['map'];
        this.mapAppointmentData = appt['mapData'];
        this.mapProfile = profile['map'];
        this.mapRoles = eis['map'];
      })();
    }
    return this.ready;
  }

  profileRef(id: string): DocumentReference {
    return doc(this.firestore, 'profile_data/' + id);
  }

  name(id: string | null | undefined): string {
    return (id && this.mapProfile[id]) || '—';
  }

  /* ---------- Availability ---------- */
  private parseWindow(id: string, d: any): AvailWindow {
    const typeIds: string[] = (d['appointments'] ?? []).map((r: any) => r.id);
    const slots = typeIds.flatMap(t => (d[t] ?? []).map((s: any, index: number) => ({
      typeId: t, start: toDate(s.slotstart)!, end: toDate(s.slotend)!, booked: !!s.booked, available: !!s.available, index,
    })));
    return { id, profileId: d['profileref']?.id ?? '', start: toDate(d['starttime'])!, end: toDate(d['endtime'])!, typeIds, slots };
  }

  /* profileIds null = every specialist (A&H). */
  async windows(profileIds: string[] | null, from: Date, to: Date): Promise<AvailWindow[]> {
    const col = collection(this.firestore, 'availability');
    const range: QueryConstraint[] = [where('starttime', '>=', from), where('starttime', '<', to), orderBy('starttime')];
    const snaps = profileIds === null
      ? [await getDocs(query(col, ...range))]
      : await Promise.all(chunk(profileIds, 30).map(ids =>
          getDocs(query(col, where('profileref', 'in', ids.map(i => this.profileRef(i))), ...range))));
    return snaps.flatMap(s => s.docs.map(x => this.parseWindow(x.id, x.data())));
  }

  /* Windows from today on, used by add-availability to reject overlaps. */
  async futureIntervals(profileId: string): Promise<Interval[]> {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const s = await getDocs(query(collection(this.firestore, 'availability'),
      where('profileref', '==', this.profileRef(profileId)), where('starttime', '>=', today)));
    return s.docs.map(x => ({ start: toDate(x.data()['starttime'])!, end: toDate(x.data()['endtime'])! }));
  }

  /* ---------- Appointments ---------- */
  parseAppt(id: string, d: any): Appt {
    return {
      id, start: toDate(d['starttime'])!, end: toDate(d['endtime'])!,
      attended: d['attended'] === true, cancelled: d['cancelled'] === true, cancelledReason: d['cancelledreason'] ?? null,
      hostIds: hostIdsOf(d), participantId: d['bookedby']?.id ?? null,
      typeId: d['appointment']?.id ?? null, productId: d['productid'] ?? null, zoomUrl: d['zoomdata']?.['join_url'] ?? null,
      cancelledBy: d['cancelledby']?.id ?? null, cancelledOn: toDate(d['cancelledon']), rescheduledTo: d['rescheduledto']?.id ?? null,
      cancelledNote: d['cancellednote'] ?? null,
    };
  }

  /* hostIds null = every appointment (A&H). Uses the hosts + starttime index the calendar already relies on. */
  async appointments(hostIds: string[] | null, from: Date, to: Date, max = 0): Promise<ApptRow[]> {
    const col = collection(this.firestore, 'appointments');
    const range: QueryConstraint[] = [where('starttime', '>=', from), where('starttime', '<', to), orderBy('starttime')];
    if (max) range.push(limit(max));
    const snaps = hostIds === null
      ? [await getDocs(query(col, ...range))]
      : await Promise.all(chunk(hostIds, 30).map(ids => getDocs(query(col,
          ids.length === 1 ? where('hosts', 'array-contains', this.profileRef(ids[0]))
                           : where('hosts', 'array-contains-any', ids.map(i => this.profileRef(i))), ...range))));
    const seen = new Set<string>();
    return snaps.flatMap(s => s.docs).filter(x => !seen.has(x.id) && !!seen.add(x.id))
      .map(x => ({ appt: this.parseAppt(x.id, x.data()), raw: x.data() }));
  }

  /* Queue planner reservations starting in [from, to] (operator, 2026-11-27). The planner reserves a slot by
     writing a queue availability doc that points at the availability doc (availabilityid) — it never marks the
     slot itself — so the studio must read these to know a window is taken. Same slottype + startdate query the
     planner runs. Queue names come from queue generation.queuename (cached). */
  private queueNames = new Map<string, string>();
  async queueHolds(from: Date, to: Date): Promise<QueueHold[]> {
    const s = await getDocs(query(collection(this.firestore, 'queue availability'),
      where('slottype', '==', 'appointment'), where('startdate', '>=', from), where('startdate', '<', to)));
    const holds = s.docs.map(x => {
      const d = x.data();
      return {
        docid: x.id, availabilityid: d['availabilityid'] ?? '', queueid: d['queueid'] ?? '', queueName: '',
        stage: d['stagename'] ?? '', start: toDate(d['startdate'])!, end: toDate(d['enddate'])!, booked: !!d['appointmentref'],
        appointmentId: d['appointmentref']?.id ?? null,
      };
    }).filter(h => h.availabilityid && h.start && h.end);
    const missing = [...new Set(holds.map(h => h.queueid))].filter(q => q && !this.queueNames.has(q));
    await Promise.all(missing.map(async q => {
      const g = await getDoc(doc(this.firestore, 'queue generation/' + q)).catch(() => null);
      this.queueNames.set(q, (g?.exists() && g.data()['queuename']) || 'a queue');
    }));
    holds.forEach(h => h.queueName = this.queueNames.get(h.queueid) ?? 'a queue');
    return holds;
  }

  /* Every session that ended in [from, to] (from null = no lower bound), newest first, read in pages of 500
     until done or max rows — Past sessions needs the whole range for its status counts (Muskan's review,
     2026-11-23). Uses the hosts + endtime index. capped = there were more than max. */
  async pastBetween(hostId: string | null, from: Date | null, to: Date, max: number): Promise<{ rows: ApptRow[]; capped: boolean }> {
    const rows: ApptRow[] = [];
    let cursor: QueryDocumentSnapshot | null = null;
    for (;;) {
      const q: QueryConstraint[] = [];
      if (hostId) q.push(where('hosts', 'array-contains', this.profileRef(hostId)));
      if (from) q.push(where('endtime', '>=', from));
      q.push(where('endtime', '<=', to), orderBy('endtime', 'desc'));
      if (cursor) q.push(startAfter(cursor));
      q.push(limit(500));
      const s = await getDocs(query(collection(this.firestore, 'appointments'), ...q));
      s.docs.forEach(x => rows.push({ appt: this.parseAppt(x.id, x.data()), raw: x.data() }));
      if (rows.length >= max) return { rows: rows.slice(0, max), capped: rows.length > max || s.docs.length === 500 };
      if (s.docs.length < 500) return { rows, capped: false };
      cursor = s.docs[s.docs.length - 1];
    }
  }

  /* The metaData shape AppointmentDetailComponent / MarkAppointmentStatusComponent expect.
     Same construction as appointment-calendar.component.ts fetchAppointment(). */
  buildMeta(row: ApptRow, opts: { disableCancel?: boolean } = {}): any {
    const d = { ...row.raw };
    const hostData: string[] = [], hostID: string[] = [];
    (d['appointmentrole'] ?? []).forEach((role: any) => {
      const names = (d['hostRole']?.[role.path] ?? []).map((h: any) => { hostID.push(h.path); return this.mapProfile[h.id]; });
      hostData.push(this.mapRoles[role.id] + ': ' + names.join(', '));
    });
    d['type'] = 'appointment';
    d['clientname'] = this.mapProfile[d['bookedby']?.id];
    d['bookingid'] = row.appt.id;
    d['docid'] = row.appt.id;
    d['appointmenttype'] = this.mapAppointment[d['appointment']?.id];
    d['appointmentid'] = d['appointment']?.id;
    d['hostdata'] = Array.from(new Set(hostData));
    d['hostpath'] = Array.from(new Set(hostID));
    if (opts.disableCancel) d['disableCancel'] = true;
    return d;
  }

  /* ---------- People ---------- */
  /* Everyone who can hold availability: CW keys or mentor, from users_roles. */
  async specialists(): Promise<Specialist[]> {
    await this.init();
    const col = collection(this.firestore, 'users_roles');
    const byId = new Map<string, Specialist>();
    const snaps = await Promise.all([...MENTOR_KEYS, ...CW_KEYS].map(k => getDocs(query(col, where(k, '==', true)))));
    snaps.forEach(s => s.docs.forEach(x => {
      const d = x.data(), id = d['profile_ref']?.id;
      if (!id) return;
      const role: 'mentor' | 'cw' = MENTOR_KEYS.some(k => d[k] === true) ? 'mentor' : 'cw';
      byId.set(id, { profileId: id, name: this.name(id), role, productowner: d['productowner'] ?? [] });
    }));
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /* A&H team members (users_roles.ahmember) for "Cancelled by A&H team" — picked by hand, no default. */
  private ahP: Promise<{ id: string; name: string }[]> | null = null;
  ahMembers(): Promise<{ id: string; name: string }[]> {
    return this.ahP ??= (async () => {
      await this.init();
      const s = await getDocs(query(collection(this.firestore, 'users_roles'), where('ahmember', '==', true)));
      const ids = [...new Set(s.docs.map(x => x.data()['profile_ref']?.id).filter(Boolean))] as string[];
      return ids.map(id => ({ id, name: this.name(id) })).sort((a, b) => a.name.localeCompare(b.name));
    })();
  }

  /* ---------- Cancel (design round 3, operator 2026-12-04) ----------
     The session is marked cancelled and its slots are released in ONE transaction, and the caller waits for it.
     Today's cancel (authguard cancelAppointment) frees the slot in a separate, unawaited write whose errors are
     only logged — about 1 cancel in 6 since June left its slot booked. Writes: appointments.cancelled,
     cancelledon, cancelledby (profile ref), cancelledreason; the availability slot lists (booked / available
     only, never adding or removing a slot). Returns false when someone cancelled it meanwhile. */
  async cancelSession(row: ApptRow, req: CancelRequest): Promise<boolean> {
    const fs = this.firestore, at = req.at ?? new Date(), raw = row.raw ?? {};
    const apptRef = doc(fs, 'appointments/' + row.appt.id);
    const typeRef = raw['appointment'] as DocumentReference | undefined;
    const typeId = typeRef?.id ?? row.appt.typeId;
    const slotdata: { id: string; index: number }[] = raw['slotdata'] ?? [];
    // Late cancels keep every host's time closed; otherwise each host doc decides (see reopensTime).
    const late = isLateCancel(row.appt.start, at);
    // Group sessions: others may still be booked into the same slot (count before, the transaction can't query).
    const typeData = typeRef ? (await getDoc(typeRef)).data() : null;
    const others: Record<string, number> = {};
    if (typeData?.['groupappointment'] === true && typeRef) {
      await Promise.all(slotdata.map(async sd => {
        const c = await getCountFromServer(query(collection(fs, 'appointments'), where('slotdata', 'array-contains', { id: sd.id, index: sd.index }),
          where('appointment', '==', typeRef), where('cancelled', '==', false)));
        others[sd.id + '|' + sd.index] = Math.max(0, c.data().count - 1);      // minus this session
      }));
    }
    // Times a nearby reopen must leave closed: sessions in the same window that the specialist (or a late cancel) took out.
    const blockers = new Map<string, Interval[]>();
    if (!late) {
      await Promise.all(slotdata.map(async sd => {
        const a = await getDoc(doc(fs, 'availability/' + sd.id));
        const w = a.data();
        if (!w) return;
        const s = await getDocs(query(collection(fs, 'appointments'), where('hosts', 'array-contains', w['profileref']),
          where('starttime', '>=', toDate(w['starttime'])), where('starttime', '<', toDate(w['endtime']))));
        blockers.set(sd.id, s.docs.filter(x => x.id !== row.appt.id).map(x => this.parseAppt(x.id, x.data()))
          .filter(x => keepsTimeClosed(x, w['profileref']?.id)).map(x => ({ start: x.start, end: x.end })));
      }));
    }
    return runTransaction(fs, async tx => {
      const cur = await tx.get(apptRef);
      if (!cur.exists() || cur.data()['cancelled'] === true) return false;
      const avail = await Promise.all(slotdata.map(sd => tx.get(doc(fs, 'availability/' + sd.id))));
      avail.forEach((snap, i) => {
        const sd = slotdata[i], d = snap.data();
        if (!d || !typeId || !Array.isArray(d[typeId])) return;
        const lists: Record<string, RawSlot[]> = {};
        (d['appointments'] ?? []).forEach((r: any) => { if (Array.isArray(d[r.id])) lists[r.id] = d[r.id]; });
        lists[typeId] ??= d[typeId];
        const reopen = reopensTime(req.kind, row.appt.start, at, d['profileref']?.id, req.byId);
        const next = releaseSlots(lists, { typeId, index: sd.index }, {
          reopen, stillBooked: (others[sd.id + '|' + sd.index] ?? 0) > 0, blockers: blockers.get(sd.id) ?? [],
        });
        tx.update(snap.ref, next);
      });
      tx.update(apptRef, {
        ...this.cancelFields(req, at),
      });
      return true;
    });
  }

  /* The fields every cancel writes (operator, 2026-12-11): who, the fixed reason text, the note. */
  cancelFields(req: CancelRequest, at: Date = req.at ?? new Date()) {
    return {
      cancelled: true, cancelledon: at, cancelledby: doc(this.firestore, 'profile_data/' + req.byId),
      cancelledreason: cancelReasonText(req.kind, req.noShow), cancellednote: req.reason.trim() || null,
    };
  }

  /* A cancelled Journey Coaching / onboarding call's note, on the participant's general notes (operator, 2026-12-16). */
  addGeneralNote(participantId: string, note: string) { return addCancelNote(this.firestore, participantId, note, this.profileId || null); }

  /* The queue a session was booked through (queue availability.appointmentref), or null. */
  async queueTaken(apptId: string): Promise<string | null> {
    const s = await getDocs(query(collection(this.firestore, 'queue availability'),
      where('appointmentref', '==', doc(this.firestore, 'appointments/' + apptId)), limit(1)));
    if (s.empty) return null;
    const q = s.docs[0].data()['queueid'];
    if (q && !this.queueNames.has(q)) {
      const g = await getDoc(doc(this.firestore, 'queue generation/' + q)).catch(() => null);
      this.queueNames.set(q, (g?.exists() && g.data()['queuename']) || 'a queue');
    }
    return (q && this.queueNames.get(q)) || 'a queue';
  }

  mentors(): Promise<Specialist[]> {
    return this.specialists().then(l => l.filter(s => s.role === 'mentor'));
  }

  private productMapP: Promise<Record<string, string>> | null = null;
  productMap(): Promise<Record<string, string>> {
    return this.productMapP ??= this.guard.getProductMap();
  }

  /* Distinct products.atcmodel values: the "product" a mentor can own (see profile list, Product Owner). */
  async atcModels(): Promise<string[]> {
    const s = await getDocs(collection(this.firestore, 'products'));
    return [...new Set(s.docs.map(x => (x.data()['atcmodel'] ?? '').trim()).filter(Boolean))].sort() as string[];
  }

  /* ---------- Mentor team chain ----------
     productowner (atc model names) → products.atcmodel → productToDeliverySequence →
     appointmenttype activities → AppointmentType-To-Roles → Roles-To-EIS.assigned_eis.
     productsFor() keeps the whole breakdown per product; the team is the union of its EIS. */
  productsFor(atcmodels: string[]): Promise<ProductBreakdown[]> {
    const key = [...atcmodels].sort().join('|');
    if (!this.productCache.has(key)) this.productCache.set(key, this.buildProducts(atcmodels));
    return this.productCache.get(key)!;
  }

  async teamForAtcModels(atcmodels: string[]): Promise<Team> {
    const products = await this.productsFor(atcmodels);
    const members = new Set(products.flatMap(p => p.types.flatMap(t => t.roles.flatMap(r => r.eisIds))));
    return { productIds: products.map(p => p.id), memberIds: [...members] };
  }

  private async buildProducts(atcmodels: string[]): Promise<ProductBreakdown[]> {
    await this.init();
    if (!atcmodels.length) return [];
    const products = (await Promise.all(chunk(atcmodels, 30).map(c =>
      getDocs(query(collection(this.firestore, 'products'), where('atcmodel', 'in', c)))))).flatMap(s => s.docs);
    if (!products.length) return [];

    const seqs = (await Promise.all(chunk(products.map(p => p.ref), 30).map(c =>
      getDocs(query(collection(this.firestore, 'productToDeliverySequence'), where('product', 'in', c)))))).flatMap(s => s.docs);
    // Appointment types per product, in delivery-sequence order.
    const typesByProduct = new Map<string, string[]>();
    seqs.forEach(s => {
      const pid = s.data()['product']?.id, list = typesByProduct.get(pid) ?? [];
      (s.data()['deliveryoptions'] ?? []).forEach((o: any) => (o['deliverysequence'] ?? []).forEach((a: any) => {
        const path: string = a?.['activity']?.path ?? '';
        if (path.startsWith('appointmenttype/') && !list.includes(path)) list.push(path);
      }));
      typesByProduct.set(pid, list);
    });

    const [atr, r2e] = await Promise.all([
      getDocs(collection(this.firestore, 'AppointmentType-To-Roles')),
      getDocs(collection(this.firestore, 'Roles-To-EIS')),
    ]);
    const rolesByType = new Map<string, { path: string; kind: 'required' | 'additional' }[]>();
    atr.docs.forEach(x => {
      const d = x.data(), t = d['assigned_appttype_ref']?.path;
      if (!t) return;
      rolesByType.set(t, [
        ...(d['required_role'] ?? []).map((r: any) => ({ path: r.path, kind: 'required' as const })),
        ...(d['additional_role'] ?? []).map((r: any) => ({ path: r.path, kind: 'additional' as const })),
      ]);
    });
    const eisByRole = new Map<string, string[]>();
    r2e.docs.forEach(x => {
      const d = x.data(), r = d['assigned_role_ref']?.path;
      if (r) eisByRole.set(r, [...(eisByRole.get(r) ?? []), ...(d['assigned_eis'] ?? []).map((e: any) => e.id)]);
    });

    return products.map(p => ({
      id: p.id, name: p.data()['product'] ?? p.id, atcmodel: p.data()['atcmodel'] ?? '',
      types: (typesByProduct.get(p.id) ?? []).map(path => {
        const id = path.split('/')[1], data = this.mapAppointmentData[id] ?? {};
        return {
          id, name: data['appointmenttype'] ?? id, duration: data['duration'] ?? 0,
          roles: (rolesByType.get(path) ?? []).map(r => ({
            id: r.path.split('/')[1], name: this.mapRoles[r.path.split('/')[1]] ?? r.path, kind: r.kind,
            eisIds: [...new Set(eisByRole.get(r.path) ?? [])],
          })),
        };
      }),
    })).sort((a, b) => a.name.localeCompare(b.name));
  }

  /* ---------- Participant lookup (operator, 2026-10-07) ----------
     Search a product's participants and see, per appointment step of that product, whether it is booked. */

  /* Everyone holding the product (participantsproduct.productref) whose product is not started (null),
     initiated or ongoing — cancelled, shifted and completed ones are left out (operator, 2026-10-08). */
  async participantsOf(productId: string): Promise<{ id: string; status: string | null }[]> {
    const s = await getDocs(query(collection(this.firestore, 'participantsproduct'), where('productref', '==', doc(this.firestore, 'products/' + productId))));
    const byId = new Map<string, string | null>();
    s.docs.forEach(x => {
      const pid = x.data()['profileid'], status = x.data()['status'] ?? null;
      if (pid && !byId.has(pid) && PARTICIPANT_PRODUCT_LIVE.includes(status)) byId.set(pid, status);
    });
    return [...byId.entries()].map(([id, status]) => ({ id, status })).sort((a, b) => this.name(a.id).localeCompare(this.name(b.id)));
  }

  /* The product's appointment steps in the participant's delivery sequence, in order, with each step's
     status (ready / ongoing / completed / null = not ready) and its delivery type (from the deliverable). */
  async participantSteps(profileId: string, productId: string): Promise<{ typeId: string; status: string | null }[]> {
    const seq = await getDoc(doc(this.firestore, 'participantdeliverysequence/' + profileId));
    if (!seq.exists()) return [];
    const product = (seq.data()['products'] ?? []).find((p: any) => p.productref?.id === productId);
    const steps = (product?.delivery ?? []).filter((d: any) => d.type === 'appointment' && d.sequenceref?.path);
    const delivs = await Promise.all(steps.map((d: any) => getDoc(doc(this.firestore, d.sequenceref.path))));
    return steps.map((d: any, i: number) => ({ typeId: delivs[i].data()?.['deliveryref']?.id ?? '', status: d.status ?? null }))
      .filter((x: { typeId: string }) => x.typeId);
  }

  /* Every appointment the participant booked (bookedby), newest first. */
  async participantBookings(profileId: string): Promise<ApptRow[]> {
    const s = await getDocs(query(collection(this.firestore, 'appointments'), where('bookedby', '==', doc(this.firestore, 'profile_data/' + profileId))));
    return s.docs.map(x => ({ appt: this.parseAppt(x.id, x.data()), raw: x.data() }))
      .sort((a, b) => b.appt.start.getTime() - a.appt.start.getTime());
  }

  /* ---------- Joint delivery types ----------
     Types whose AppointmentType-To-Roles.required_role has 2+ roles, with the people on each role
     (Roles-To-EIS). Read once per screen. */
  private jointP: Promise<Map<string, JointType>> | null = null;
  jointTypes(): Promise<Map<string, JointType>> {
    return this.jointP ??= (async () => {
      const [atr, r2e] = await Promise.all([
        getDocs(collection(this.firestore, 'AppointmentType-To-Roles')), getDocs(collection(this.firestore, 'Roles-To-EIS')),
      ]);
      const eisByRole = new Map<string, string[]>();
      r2e.docs.forEach(x => {
        const r = x.data()['assigned_role_ref']?.path;
        if (r) eisByRole.set(r, [...(eisByRole.get(r) ?? []), ...(x.data()['assigned_eis'] ?? []).map((e: any) => e.id)]);
      });
      const out = new Map<string, JointType>();
      atr.docs.forEach(x => {
        const t = x.data()['assigned_appttype_ref']?.id, roles: string[] = (x.data()['required_role'] ?? []).map((r: any) => r.path);
        if (t && roles.length > 1) out.set(t, { roles, eis: Object.fromEntries(roles.map(r => [r, [...new Set(eisByRole.get(r) ?? [])]])) });
      });
      return out;
    })();
  }

  roleName(rolePath: string) { return this.mapRoles[rolePath.split('/').pop() ?? ''] ?? 'another'; }

  /* ---------- Product + appointment-type filter ----------
     all (A&H): every product and every appointment type.
     mentor: the products they own; types = the ones they can give (typesFor).
     cw: products that hold a type they can give; types = the ones they can give.
     A product's typeIds are its delivery-sequence types, cut to the type options. */
  async filterOptions(scope: 'all' | 'mentor' | 'cw', profileId: string): Promise<FilterOptions> {
    await this.init();
    const toProducts = (list: ProductBreakdown[], keep: (id: string) => boolean) =>
      list.map(p => ({ id: p.id, name: p.name, typeIds: p.types.map(t => t.id).filter(keep) }));
    if (scope === 'all') {
      const types = Object.keys(this.mapAppointmentData).map(id => ({
        id, name: this.mapAppointmentData[id]?.['appointmenttype'] ?? id, duration: this.mapAppointmentData[id]?.['duration'] ?? 0,
      })).sort((a, b) => a.name.localeCompare(b.name));
      return { products: toProducts(await this.productsFor(await this.atcModels()), () => true), types };
    }
    const types = (await this.typesFor(profileId)).map(({ id, name, duration }) => ({ id, name, duration }));
    const own = new Set(types.map(t => t.id));
    if (scope === 'mentor') {
      return { products: toProducts(await this.productsFor(this.roles['productowner'] ?? []), id => own.has(id)), types };
    }
    return { products: toProducts(await this.productsFor(await this.atcModels()), id => own.has(id)).filter(p => p.typeIds.length), types };
  }

  /* ---------- Add availability ---------- */
  /* The appointment types this specialist can give: the chain in add-appointment-availability onProfileSelect(). */
  async typesFor(profileId: string): Promise<TypeOption[]> {
    await this.init();
    const assigned = await getDocs(query(collection(this.firestore, 'Roles-To-EIS'),
      where('assigned_eis', 'array-contains', this.profileRef(profileId))));
    const roles = new Set(assigned.docs.map(x => x.data()['assigned_role_ref']?.path));
    if (!roles.size) return [];
    const paths = new Set<string>();
    (await getDocs(collection(this.firestore, 'AppointmentType-To-Roles'))).docs.forEach(x => {
      const d = x.data();
      const all = [...(d['required_role'] ?? []), ...(d['additional_role'] ?? [])].map((r: any) => r.path);
      if (all.some(p => roles.has(p)) && d['assigned_appttype_ref']?.path) paths.add(d['assigned_appttype_ref'].path);
    });
    return [...paths].map(path => {
      const id = path.split('/')[1], data = this.mapAppointmentData[id] ?? {};
      return { path, id, name: data['appointmenttype'] ?? id, duration: data['duration'] ?? 60 };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }

  /* Same gate as add-appointment-availability: the last finished appointment must have a status. */
  async unmarkedLastAppointment(profileId: string): Promise<string | null> {
    const s = await getDocs(query(collection(this.firestore, 'appointments'),
      where('hosts', 'array-contains', this.profileRef(profileId)), where('endtime', '<=', new Date()),
      orderBy('endtime', 'desc'), limit(1)));
    if (!s.size) return null;
    const d = s.docs[0].data();
    return d['cancelled'] || d['attended'] ? null : (this.mapAppointment[d['appointment']?.id] ?? 'an appointment');
  }

  /* ---------- Specialist groups (design round 4, operator 2026-12-11) ----------
     availability_studio_filters/{id}: { name, specialists: profile refs, team: boolean, createdBy: profile ref, created }.
     team = every A&H member sees it; otherwise only its creator does. Only the creator changes or deletes it. */
  async specialistGroups(): Promise<SpecialistGroup[]> {
    await this.init();
    const col = collection(this.firestore, GROUPS);
    const [team, mine] = await Promise.all([
      getDocs(query(col, where('team', '==', true))),
      this.profileId ? getDocs(query(col, where('createdBy', '==', this.profileRef(this.profileId)))) : Promise.resolve(null),
    ]);
    const byId = new Map<string, SpecialistGroup>();
    for (const x of [...team.docs, ...(mine?.docs ?? [])]) {
      const d = x.data(), by = d['createdBy']?.id ?? '';
      byId.set(x.id, {
        id: x.id, name: d['name'] ?? '', team: d['team'] === true, createdBy: by, createdByName: this.name(by),
        specialistIds: (d['specialists'] ?? []).map((r: any) => r?.id).filter(Boolean), mine: by === this.profileId,
      });
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /* Saving under a name the user already used updates that group; anything else adds one. */
  async saveSpecialistGroup(name: string, specialistIds: string[], team: boolean, existingId: string | null): Promise<string> {
    await this.init();
    const data = { name, team, specialists: specialistIds.map(id => this.profileRef(id)) };
    if (existingId) { await updateDoc(doc(this.firestore, GROUPS + '/' + existingId), { ...data, updated: serverTimestamp() }); return existingId; }
    const ref = await addDoc(collection(this.firestore, GROUPS), { ...data, createdBy: this.profileRef(this.profileId), created: serverTimestamp() });
    return ref.id;
  }

  deleteSpecialistGroup(id: string) { return deleteDoc(doc(this.firestore, GROUPS + '/' + id)); }
}

export const GROUPS = 'availability_studio_filters';
export interface SpecialistGroup {
  id: string; name: string; team: boolean; specialistIds: string[]; createdBy: string; createdByName: string; mine: boolean;
}
