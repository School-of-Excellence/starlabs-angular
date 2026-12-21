import { Injectable } from '@angular/core';
import {
  Firestore, collection, doc, query, where, getDocs, documentId, addDoc, serverTimestamp,
} from '@angular/fire/firestore';
import { Auth } from '@angular/fire/auth';
import { Filter, LightDoc, lightRead } from './opportunities-light-read';
import {
  Person, PersonStatus, JourneyGroup, Touchpoint, PlanChange, ContactLog, LivePlay, PlanKind, OtherSale,
} from './opportunities.types';
import { DAY, WINDOW_DAYS } from './opportunities.engine';

export interface LoadedData {
  now: number;
  people: Person[];
  touchpoints: Touchpoint[];
  plans: PlanChange[];
  contacts: ContactLog[];
  live: LivePlay[];
  otherSales: OtherSale[];
  onHold: Set<string>;                 // communication hold: `profile_data.deliveryonhold`
  plannedThisMonth: Set<string>;
  referredBy: Map<string, string>;     // pid → pid of the person who referred them
  salesperson: Map<string, string>;    // pid → latest sales person
  coachNames: Map<string, string>;
  warnings: string[];
}

interface Caller { name: string; team: string; }

const SLICE_DAYS = 30;
/** The fields of a submitted video that say what it was for, in the order the participantvideoask screen shows them. */
const VIDEO_FOR = [
  { field: 'arenaevent', kind: 'event' }, { field: 'queueref', kind: 'queue' },
  { field: 'workshopref', kind: 'workshop' }, { field: 'productref', kind: 'product' },
];
/** Every `participant metadata` field used below. */
const PERSON_FIELDS = [
  'testuser', 'name', 'phonenumber', 'number', 'activejourneyname', 'activejourney', 'lastsubscribedjourney', 'purchasedate',
  'subscriptionstart', 'lastsubscriptionstart', 'coachedby', 'dateofbirth', 'financialstatus', 'customerstatus',
  'subscriptionend', 'pp_totalpaid', 'pp_totalpurchasevalue',
];
const LIVE_MS = 45_000;                 // same heartbeat window as Content Analytics v2

const toMs = (v: any): number | null => {
  if (v == null) return null;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'string' || typeof v === 'number') { const t = new Date(v).getTime(); return isNaN(t) ? null : t; }
  return null;
};
const refId = (v: any): string => v == null ? '' : typeof v === 'string' ? v.split('/').pop() ?? '' : (v.id ?? '');
const str = (v: any): string => v == null || typeof v === 'object' ? '' : String(v);
const num = (v: any): number => Number(v) || 0;
const last10 = (v: any): string => String(v ?? '').replace(/\D/g, '').slice(-10);

export function journeyGroupOf(name: string): JourneyGroup {
  const n = (name || '').toLowerCase();
  if (n.startsWith('up!') || n.startsWith('up ')) return 'uP!';
  if (n.startsWith('cpm')) return 'CPM';
  if (n.startsWith('launch your legacy') || n.startsWith('lyl')) return 'LYL';
  if (n.startsWith('b!g') || n.startsWith('big')) return 'BIG';
  return 'Other';
}

export function statusOf(meta: any): PersonStatus {
  const cs = String(meta?.['customerstatus'] ?? '').toLowerCase();
  const fs = String(meta?.['financialstatus'] ?? '').toLowerCase();
  if (cs === 'discontinued') return 'Discontinued';
  if (fs === 'defaulted') return 'Defaulted';
  if (fs === 'locked') return 'Locked';
  if (cs === 'active') return 'Active';
  return 'Not active';
}

/**
 * All reads for the Opportunities Dashboard. One-shot getDocs (no listeners), base-wide, bounded to the
 * last WINDOW_DAYS. Read-only except `addLog`, which the "New log" dialog calls on Save.
 */
@Injectable({ providedIn: 'root' })
export class OpportunitiesDataService {
  constructor(private firestore: Firestore, private auth: Auth) {}

  /** How long each read of the last load took, for the console line at the end of it. */
  private timings: Array<{ read: string; docs: number; seconds: number; whole: boolean }> = [];

  private async safe<T>(label: string, warnings: string[], f: () => Promise<T>, fallback: T): Promise<T> {
    try { return await f(); } catch (e: any) {
      console.warn('[opportunities] ' + label + ' failed', e);
      warnings.push(`${label} could not be read (${e?.code ?? e?.message ?? 'error'})`);
      return fallback;
    }
  }

  /** `fields` = every field the caller uses. Falls back to the SDK's whole documents if the light read fails. */
  private async docs(col: string, fields: string[], ...filters: Filter[]): Promise<LightDoc[]> {
    const t0 = Date.now();
    let whole = false, out: LightDoc[];
    try {
      const token = await this.auth.currentUser?.getIdToken();
      const projectId = this.firestore.app.options.projectId;
      if (!token || !projectId) throw new Error('not signed in');
      out = await lightRead(projectId, token, col, fields, filters);
    } catch (e) {
      console.warn(`[opportunities] light read of ${col} failed, reading whole documents`, e);
      whole = true;
      const w = filters.map(([f, op, v]) => op === '!=null' ? where(f, '!=', null) : where(f, op, v));
      out = (await getDocs(query(collection(this.firestore, col), ...w))).docs;
    }
    this.timings.push({ read: col, docs: out.length, seconds: (Date.now() - t0) / 1000, whole });
    return out;
  }

  /** Reads `field >= since` as 30-day slices side by side: same documents, same order as one query. */
  private async docsSince(col: string, field: string, fields: string[], since: number, now: number): Promise<LightDoc[]> {
    const slices: Array<Promise<LightDoc[]>> = [];
    for (let from = since; from < now; from += SLICE_DAYS * DAY) {
      const to = from + SLICE_DAYS * DAY;
      const lower: Filter = [field, '>=', new Date(from)];
      // the last slice stays open, so future dates (booked appointments) are included
      slices.push(to < now ? this.docs(col, [field, ...fields], lower, [field, '<', new Date(to)]) : this.docs(col, [field, ...fields], lower));
    }
    return (await Promise.all(slices)).flat();
  }

  private async namesOf(col: string, fields: string[], pick: (d: any) => any): Promise<Map<string, { name: string; start: number | null }>> {
    const m = new Map<string, { name: string; start: number | null }>();
    (await this.docs(col, [...fields, 'start_date', 'startdate', 'date'])).forEach(d => {
      const x: any = d.data();
      m.set(d.id, { name: str(pick(x)).trim(), start: toMs(x['start_date'] ?? x['startdate'] ?? x['date']) });
    });
    return m;
  }

  /** Profile id → team name. Teams list their members by profile id: `sales_teams` first, then `teams`. */
  private async teamsOf(warnings: string[]): Promise<Map<string, string>> {
    const [salesTeams, teams] = await Promise.all([
      this.safe('sales_teams', warnings, () => this.docs('sales_teams', ['team', 'name', 'teamname', 'title', 'members', 'memberIds']), []),
      this.safe('teams', warnings, () => this.docs('teams', ['team', 'name', 'teamname', 'title', 'members', 'memberIds']), []),
    ]);
    const teamOf = new Map<string, string>();
    for (const d of [...salesTeams, ...teams]) {
      const x: any = d.data();
      const name = (str(x['team']) || str(x['name']) || str(x['teamname']) || str(x['title'])).trim();
      const members = Array.isArray(x['members']) ? x['members'] : Array.isArray(x['memberIds']) ? x['memberIds'] : [];
      if (name) for (const id of members.map(refId)) if (id && !teamOf.has(id)) teamOf.set(id, name);
    }
    return teamOf;
  }

  /** Profiles of the people who logged calls in the health screens, by login uid (`profile_data.user_ref`). */
  private async loggersOf(actorUids: string[], warnings: string[]): Promise<any[]> {
    const refs = [...new Set(actorUids.filter(Boolean))].map(u => doc(this.firestore, 'user_data', u));
    const chunks: any[][] = [];
    for (let i = 0; i < refs.length; i += 30) chunks.push(refs.slice(i, i + 30));
    return (await Promise.all(chunks.map(c =>
      this.safe('profile_data (call loggers)', warnings, () => getDocs(query(collection(this.firestore, 'profile_data'), where('user_ref', 'in', c))).then(q => q.docs as any[]), [])))).flat();
  }

  /**
   * `<queue id>|<video question id>` → the stage that asks for that video. Only the queues somebody submitted a
   * video for are read: `stageproperty` is large. A stage lists its video questions in `actionresource`.
   */
  private async videoStagesOf(queueIds: string[], warnings: string[]): Promise<Map<string, string>> {
    const ids = [...new Set(queueIds)];
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 30) chunks.push(ids.slice(i, i + 30));
    const queues = (await Promise.all(chunks.map(c => this.safe('queue generation (stages)', warnings,
      () => getDocs(query(collection(this.firestore, 'queue generation'), where(documentId(), 'in', c))).then(q => q.docs as any[]), [])))).flat();
    const out = new Map<string, string>();
    for (const q of queues) for (const [stage, p] of Object.entries<any>((q.data() as any)['stageproperty'] ?? {})) {
      if (p?.['actiontype'] !== 'videoask') continue;
      const r = p['actionresource'];
      for (const id of (Array.isArray(r) ? r : [r]).map(refId)) if (id && !out.has(`${q.id}|${id}`)) out.set(`${q.id}|${id}`, stage);
    }
    return out;
  }

  /**
   * Starts every read at once. `onPeople` fires as soon as the participants are in, so the list can show
   * while the rest is still coming.
   */
  async load(onProgress?: (pct: number, label: string) => void, onPeople?: (people: Person[]) => void): Promise<LoadedData> {
    const now = Date.now();
    const since = new Date(now - WINDOW_DAYS * DAY);
    const warnings: string[] = [];
    this.timings = [];
    const step = (p: number, l: string) => onProgress?.(p, l);
    let started = 0, finished = 0;
    const read = <T>(label: string, f: () => Promise<T>, fallback: T): Promise<T> => {
      started++;
      return this.safe(label, warnings, f, fallback).then(r => {
        finished++;
        step(5 + 85 * finished / started, `Loading activity… ${finished} of ${started}`);
        return r;
      });
    };
    const from = since.getTime();

    step(5, 'Loading participants…');
    const peopleReads = Promise.all([
      this.docs('participant metadata', PERSON_FIELDS),
      read('journey', () => this.namesOf('journey', ['journey'], x => x['journey']), new Map()),
    ]);
    const month = new Date(now);
    const reads = Promise.all([
      read('salesleads', () => this.docs('salesleads',
        ['status', 'profileid', 'purchasedate', 'date', 'salespersonname', 'journeytype', 'purchaselabel', 'journey', 'addons'],
        ['journeytype', 'in', ['new', 'upgrade', 'downgrade', 'cancelled', 'addons']]), []),
      read('clientissue', () => this.docsSince('clientissue', 'reporteddate', ['clientid', 'issueno', 'category', 'issue'], from, now), []),
      read('appointments', () => this.docsSince('appointments', 'starttime', ['bookedby', 'appointment', 'journeycoach', 'onboarding', 'cancelled', 'attended'], from, now), []),
      read('appointmenttype', () => this.namesOf('appointmenttype', ['appointmenttype', 'name'], x => x['appointmenttype'] ?? x['name']), new Map()),
      read('event collection', () => this.namesOf('event collection', ['name', 'eventname'], x => x['name'] ?? x['eventname']), new Map()),
    ]);
    const moreReads = Promise.all([
      read('myoperator calls', () => this.docsSince('myoperator calls', 'time', ['calledto', 'calledby', 'callstatus', 'status', 'date', 'duration'], from, now), []),
      read('event participation request', () => this.docsSince('event participation request', 'doccreateddate', ['profileid', 'status', 'eventref', 'eventdate', 'initiatedfrom'], from, now), []),
      read('workshop participant enrolled', () => this.docsSince('workshop participant enrolled', 'enrollmentdate', ['profileid', 'workshopref'], from, now), []),
      read('workshopconfiguration', () => this.namesOf('workshopconfiguration', ['detailpage.title', 'workshopname', 'name'], x => x?.['detailpage']?.['title'] ?? x['workshopname'] ?? x['name']), new Map()),
      read('participantvideoask', () => this.docsSince('participantvideoask', 'uploaded', ['profileid', 'created', 'videoaskid', ...VIDEO_FOR.map(f => f.field)], from, now), []),
      read('healthtracker_activity', () => this.docs('healthtracker_activity',
        ['profileid', 'timestamp', 'created', 'type', 'dueDate', 'nextactiondate', 'note', 'outcome', 'callWho', 'callFor', 'actorName', 'actorUid']), []),
      read('new_user_data', () => this.docs('new_user_data',
        ['refferedprofile', 'name', 'created', 'createddate', 'date', 'timestamp'], ['refferedprofile', '!=null']), []),
      read('participantplanning', () => this.docs('participantplanning',
        ['profileid', 'solarvoice', 'eiflix', 'workshop', 'generalcontent', 'products'],
        ['monthstartdate', '>=', new Date(month.getFullYear(), month.getMonth(), 1)]), []),
      read('queue generation', () => this.namesOf('queue generation', ['queuename'], x => x['queuename']), new Map()),
      read('products', () => this.namesOf('products', ['product', 'name'], x => x['product'] ?? x['name']), new Map()),
      read('arenavideoask', () => this.docs('arenavideoask', ['eventref']), []),
      read('eiflix workshop', () => this.namesOf('eiflix workshop', ['title'], x => x['title']), new Map()),
      read('content analytics', () => this.docs('content analytics',
        ['logdate', 'profileid', 'from', 'type', 'videoname', 'platform_name'], ['logdate', '>=', new Date(now - 12 * 3600e3)]), []),
    ]);
    const callerReads = Promise.all([
      this.teamsOf(warnings),
      read('profile_data (communication hold)', () => this.docs('profile_data', ['deliveryonhold'], ['deliveryonhold', '==', true]), []),
      read('profile_data (callers)', () => this.docs('profile_data', ['myoperatorid', 'name', 'profileid'], ['myoperatorid', '!=null']), []),
    ]);

    const [meta, journeys] = await peopleReads;
    const docdata: Record<string, any> = {};
    for (const d of meta) docdata[d.id] = d.data();
    const people: Person[] = [];
    const byPhone = new Map<string, string>();
    for (const [pid, m] of Object.entries(docdata)) {
      if (m?.['testuser'] === true) continue;
      const jname = str(m?.['activejourneyname']) || journeys.get(refId(m?.['activejourney']))?.name
        || journeys.get(refId(m?.['lastsubscribedjourney']))?.name || '';
      const phone10 = last10(m?.['phonenumber'] ?? m?.['number']);
      if (phone10.length === 10) byPhone.set(phone10, pid);
      people.push({
        pid,
        name: str(m?.['name']) || 'Unnamed participant',
        journeyName: jname,
        journey: journeyGroupOf(jname),
        status: statusOf(m),
        entered: toMs(m?.['purchasedate']) ?? toMs(m?.['subscriptionstart']) ?? toMs(m?.['lastsubscriptionstart']),
        phone10,
        coachIds: (Array.isArray(m?.['coachedby']) ? m['coachedby'] : []).map(refId).filter(Boolean),
        dob: toMs(m?.['dateofbirth']),
        financeStatus: str(m?.['financialstatus']),
        ends: toMs(m?.['subscriptionend']),
        paid: num(m?.['pp_totalpaid']),
        value: num(m?.['pp_totalpurchasevalue']),
      });
    }
    onPeople?.(people);
    const known = new Set(people.map(p => p.pid));
    const tps: Touchpoint[] = [];
    const add = (t: Touchpoint) => { if (t.pid && known.has(t.pid) && t.ts) tps.push(t); };

    const [sales, tickets, appts, apptTypes, events] = await reads;

    // plan changes + sales person
    const plans: PlanChange[] = [];
    const salesperson = new Map<string, { ts: number; name: string }>();
    const otherSales: OtherSale[] = [];
    const addonSales: Array<{ pid: string; ts: number; approved: boolean; ids: string[] }> = [];
    for (const d of sales) {
      const x: any = d.data();
      const saleStatus = String(x['status'] ?? '').trim().toLowerCase();
      const pid = refId(x['profileid']);
      const ts = toMs(x['purchasedate']) ?? toMs(x['date']);
      if (!pid || !ts) continue;
      const addonIds = (Array.isArray(x['addons']) ? x['addons'] : x['addons'] ? [x['addons']] : []).map(refId).filter(Boolean);
      const addonOnly = x['journeytype'] === 'addons';
      if ((addonIds.length || addonOnly) && !['downgrade', 'cancelled'].includes(x['journeytype']) && ['approved', '', 'pending'].includes(saleStatus))
        addonSales.push({ pid, ts, approved: saleStatus === 'approved', ids: addonIds });
      if (saleStatus !== 'approved' || addonOnly) continue;
      const sp = str(x['salespersonname']);
      if (sp && (salesperson.get(pid)?.ts ?? 0) < ts) salesperson.set(pid, { ts, name: sp });
      const kind = String(x['journeytype']).toLowerCase() as PlanKind | 'new';
      if (kind === 'new') {
        otherSales.push({ pid, ts, kind: 'new', label: str(x['purchaselabel']) || journeys.get(refId(x['journey']))?.name || '' });
        continue;
      }
      // downgrades and cancellations are dated by when they were entered (salesleads.date), not the original purchase
      const when = kind !== 'upgrade' ? (toMs(x['date']) ?? ts) : ts;
      plans.push({ pid, ts: when, kind, label: str(x['purchaselabel']) || journeys.get(refId(x['journey']))?.name || '', salesperson: sp });
    }

    for (const d of tickets) {
      const x: any = d.data();
      add({
        pid: refId(x['clientid']), ts: toMs(x['reporteddate']) ?? 0, type: 'Ticket', own: true, status: 'problem', bucket: 'ticket',
        label: `Ticket #${str(x['issueno'])} · ${str(x['category']) || 'Uncategorised'}`, detail: str(x['issue']),
        category: str(x['category']), source: 'clientissue',
      });
    }

    for (const d of appts) {
      const x: any = d.data();
      const tname = apptTypes.get(refId(x['appointment']))?.name ?? 'Appointment';
      const ts = toMs(x['starttime']) ?? 0;
      const type = x['journeycoach'] === true ? 'JC call' : x['onboarding'] === true ? 'Onboarding call'
        : /ctd/i.test(tname) ? 'CTD Diagnostics' : 'Appointment';
      const status = x['cancelled'] === true ? 'missed' : x['attended'] === true ? 'done' : ts > now ? 'planned' : 'missed';
      add({
        pid: refId(x['bookedby']), ts, type, own: false, status, bucket: status === 'planned' ? 'planned' : 'call',
        label: tname, detail: status === 'missed' ? (x['cancelled'] ? 'Cancelled' : 'Not marked attended') : undefined,
        jp: status === 'done', source: 'appointments',
      });
    }

    const [calls, evreq, ws, wsNames, vask, acts, refs, plan, queues, products, questions, oldWorkshops, live] = await moreReads;

    const [teamOf, held, operators] = await callerReads;
    // An event / video reference does not always point where its field name says, so ids are looked up in every list.
    const lists = [['event', events], ['queue', queues], ['workshop', wsNames], ['workshop', oldWorkshops], ['product', products]] as const;
    type Linked = { id: string; name: string; kind: NonNullable<Touchpoint['kind']>; start: number | null };
    const linkedTo = (ref: any): Linked | null => {
      const id = refId(ref);
      if (id) for (const [kind, list] of lists) { const f = list.get(id); if (f?.name) return { id, name: f.name, kind, start: f.start }; }
      return null;
    };
    const questionFor = new Map(questions.map(d => [d.id, (d.data() as any)['eventref']] as [string, any]));
    /** What each video was for: its own links first, then what the video question belongs to. */
    const videos = vask.map(d => {
      const x: any = d.data();
      const links = VIDEO_FOR.filter(f => refId(x[f.field]));
      let to: Linked | null = null;
      for (const f of links) to ??= linkedTo(x[f.field]);
      to ??= linkedTo(questionFor.get(str(x['videoaskid'])));
      return { x, to, lost: !to && links.length ? links[0].kind : '' };
    });
    const [loggers, videoStages] = await Promise.all([
      this.loggersOf(acts.map(d => d.data() as any).filter(x => x['type'] === 'call').map(x => str(x['actorUid'])), warnings),
      this.videoStagesOf(videos.filter(v => v.to?.kind === 'queue').map(v => v.to!.id), warnings),
    ]);
    for (const a of addonSales) otherSales.push({
      pid: a.pid, ts: a.ts, kind: a.approved ? 'addon-bought' : 'addon-requested',
      label: a.ids.map(id => products.get(id)?.name).filter(Boolean).join(', ') || 'Add-on',
    });
    const caller = (d: any): Caller => {
      const x: any = d.data();
      return { name: str(x['name']).trim(), team: teamOf.get(d.id) ?? teamOf.get(str(x['profileid'])) ?? '' };
    };
    const callers = {
      byOperator: new Map(operators.map(d => [str((d.data() as any)['myoperatorid']).trim(), caller(d)] as [string, Caller])),
      byUid: new Map(loggers.map(d => [refId((d.data() as any)['user_ref']), caller(d)] as [string, Caller])),
    };

    for (const d of calls) {
      const x: any = d.data();
      const pid = byPhone.get(last10(x['calledto']));
      const ok = /receiv|answer|complet|connect/i.test(str(x['callstatus']) || str(x['status']));
      if (!pid || !ok) continue;
      const by = callers.byOperator.get(str(x['calledby']).trim());
      add({
        pid, ts: toMs(x['time']) ?? toMs(x['date']) ?? 0, type: 'Phone call', own: false, status: 'done', bucket: 'call',
        label: 'Phone call (MyOperator)', detail: str(x['duration']) ? `Duration ${str(x['duration'])}` : undefined, jp: true, source: 'myoperator calls',
        caller: by?.name, team: by?.team,
      });
    }

    for (const d of evreq) {
      const x: any = d.data();
      const st = String(x['status'] ?? '').toLowerCase();
      if (st === 'denied' || st === 'revoked') continue;
      const ev = linkedTo(x['eventref']);
      const evName = ev?.name || 'name not found';
      const kind = ev?.kind;
      const evTs = ev?.start ?? toMs(x['eventdate']) ?? toMs(x['doccreateddate']) ?? 0;
      const selfSigned = ['app', 'web'].includes(String(x['initiatedfrom'] ?? '').toLowerCase());
      const live = /up!|up live/i.test(evName);
      if (st === 'attended') {
        add({ pid: refId(x['profileid']), ts: evTs, type: live ? 'uP! Live' : 'Event attended', own: true, status: 'done', bucket: selfSigned ? 'interest' : 'planned', label: evName, kind, source: 'event participation request' });
      } else if (st === 'unattended') {
        add({ pid: refId(x['profileid']), ts: evTs, type: live ? 'uP! Live' : 'Event attended', own: true, status: 'missed', bucket: 'planned', label: evName, kind, detail: 'Did not attend', source: 'event participation request' });
      } else if (selfSigned) {
        add({ pid: refId(x['profileid']), ts: toMs(x['doccreateddate']) ?? evTs, type: 'Event requested', own: true, status: 'interest', bucket: 'interest', label: evName, kind, detail: 'Signed up on their own', source: 'event participation request' });
        if (evTs > now) add({ pid: refId(x['profileid']), ts: evTs, type: live ? 'uP! Live' : 'Event attended', own: true, status: 'planned', bucket: 'interest', label: evName, kind, detail: 'Coming up', source: 'event participation request' });
      } else if (evTs > now) {
        add({ pid: refId(x['profileid']), ts: evTs, type: live ? 'uP! Live' : 'Event attended', own: true, status: 'planned', bucket: 'planned', label: evName, kind, detail: 'Planned · coming up', source: 'event participation request' });
      }
    }

    for (const d of ws) {
      const x: any = d.data();
      add({ pid: refId(x['profileid']), ts: toMs(x['enrollmentdate']) ?? 0, type: 'Workshop', own: true, status: 'done', bucket: 'interest', label: wsNames.get(refId(x['workshopref']))?.name || 'Workshop', source: 'workshop participant enrolled' });
    }
    for (const { x, to, lost } of videos) {
      const stage = to?.kind === 'queue' ? videoStages.get(`${to.id}|${str(x['videoaskid'])}`) : undefined;
      add({
        pid: refId(x['profileid']), ts: toMs(x['uploaded']) ?? toMs(x['created']) ?? 0, type: 'Video submitted', own: true, status: 'done', bucket: 'other',
        label: to?.name ?? (lost ? `${lost} (name not found)` : 'Video submitted'), kind: to?.kind, stage,
        detail: to?.kind === 'queue' ? `Queue · ${stage ? 'Stage: ' + stage : 'stage not recorded'}` : to ? `Submitted for ${to.kind === 'event' ? 'an' : 'a'} ${to.kind}` : undefined,
        source: 'participantvideoask',
      });
    }

    const contacts: ContactLog[] = [];
    for (const d of acts) {
      const x: any = d.data();
      const pid = refId(x['profileid']);
      const ts = toMs(x['timestamp']) ?? toMs(x['created']) ?? 0;
      const type = str(x['type']);
      if (!pid || !ts) continue;
      contacts.push({
        pid, ts, type, dueTs: toMs(x['dueDate'] ?? x['nextactiondate']), note: str(x['note']),
        who: str(x['callWho']), callFor: str(x['callFor']), actor: str(x['actorName']),
      });
      if (type === 'call' && ts >= since.getTime()) {
        const by = callers.byUid.get(str(x['actorUid']));
        add({ pid, ts, type: 'Coach call', own: false, status: 'done', bucket: 'call', label: 'Call logged', detail: str(x['note']) || str(x['outcome']), jp: true, source: 'healthtracker_activity', caller: str(x['actorName']) || by?.name, team: by?.team });
      }
    }

    const referredBy = new Map<string, string>();
    for (const d of refs) {
      const x: any = d.data();
      const by = refId(x['refferedprofile']);
      if (!by) continue;
      referredBy.set(d.id, by);
      const ts = toMs(x['created']) ?? toMs(x['createddate']) ?? toMs(x['date']) ?? toMs(x['timestamp']);
      if (ts && ts >= since.getTime()) add({ pid: by, ts, type: 'Referral given', own: true, status: 'done', bucket: 'interest', label: `Referred ${str(x['name']) || 'someone new'}`, source: 'new_user_data' });
    }

    const plannedThisMonth = new Set<string>();
    for (const d of plan) {
      const x: any = d.data();
      const any = ['solarvoice', 'eiflix', 'workshop', 'generalcontent', 'products'].some(k => Array.isArray(x[k]) && x[k].length);
      if (any) plannedThisMonth.add(refId(x['profileid']));
    }

    const plays: LivePlay[] = [];
    for (const d of live) {
      const x: any = d.data();
      const ts = toMs(x['logdate']);
      const pid = refId(x['profileid']);
      if (!ts || !pid || !known.has(pid)) continue;
      const src = String(x['from'] ?? x['type'] ?? '').toLowerCase();
      plays.push({
        pid, ts, live: now - ts < LIVE_MS, mode: src.includes('solar') ? 'Listening' : 'Watching',
        title: str(x['videoname']) || 'Untitled', platform: str(x['platform_name']) || '',
      });
    }

    step(92, 'Resolving coach names…');
    const coachIds = [...new Set(people.flatMap(p => p.coachIds))];
    const coachNames = new Map<string, string>();
    for (const id of coachIds) if (docdata[id]?.['name']) coachNames.set(id, docdata[id]['name']);
    const need = coachIds.filter(id => !coachNames.has(id));
    for (let i = 0; i < need.length; i += 30) {
      const chunk = need.slice(i, i + 30);
      const snap = await this.safe('profile_data (coaches)', warnings, () => getDocs(query(collection(this.firestore, 'profile_data'), where(documentId(), 'in', chunk))).then(q => q.docs as any[]), []);
      snap.forEach(d => coachNames.set(d.id, str((d.data() as any)['name'])));
    }

    step(97, 'Working out patterns…');
    console.info(`[opportunities] read in ${((Date.now() - now) / 1000).toFixed(1)} s`);
    console.table([...this.timings].sort((a, b) => b.seconds - a.seconds));
    return {
      now, people, touchpoints: tps, plans, contacts, live: plays, otherSales, onHold: new Set(held.map(d => d.id)), plannedThisMonth, referredBy,
      salesperson: new Map([...salesperson.entries()].map(([k, v]) => [k, v.name])), coachNames, warnings,
    };
  }

  /** On-demand, for the participant detail panel: products they hold. */
  async productsOf(pid: string): Promise<Array<{ name: string; status: string; start: number | null; end: number | null }>> {
    const [pp, products] = await Promise.all([
      this.docs('participantsproduct', ['productref', 'status', 'subscriptionstart', 'subscriptionend'], ['profileid', '==', pid]).catch(() => []),
      this.namesOf('products', ['product', 'name'], x => x['product'] ?? x['name']).catch(() => new Map()),
    ]);
    return pp.map(d => {
      const x: any = d.data();
      return { name: products.get(refId(x['productref']))?.name || 'Product', status: str(x['status']), start: toMs(x['subscriptionstart']), end: toMs(x['subscriptionend']) };
    }).sort((a, b) => (b.start ?? 0) - (a.start ?? 0));
  }

  /** The "New log" dialog's Save. Same collection and shape as the Journey Coach Health screen. */
  addLog(pid: string, type: 'call' | 'schedule' | 'note', payload: Record<string, any>, actor: { uid: string | null; name: string }): Promise<unknown> {
    return addDoc(collection(this.firestore, 'healthtracker_activity'), {
      profileid: pid, type, actorName: actor.name, actorUid: actor.uid, timestamp: serverTimestamp(), source: 'opportunities-dashboard', ...payload,
    });
  }
}
