import { Injectable } from '@angular/core';
import {
  Firestore, collection, doc, query, where, getDocsFromServer, getDoc, documentId, addDoc, serverTimestamp, getFirestore,
} from '@angular/fire/firestore';
import { Auth } from '@angular/fire/auth';
import { Filter, LightDoc, lightRead } from './opportunities-light-read';
import {
  Person, PersonStatus, JourneyGroup, Touchpoint, PlanChange, ContactLog, LivePlay, PlanKind, OtherSale, Extras, FormIncome, CustStatus, FinStatus,
  ProductLine, Coach,
} from './opportunities.types';
import { environment } from '../../../environments/environment';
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
  coaches: Coach[];                    // everyone with the journey coach role, by name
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
/**
 * StarLabs forms that ask for income (`delivery forms`, checked 2026-12-22). "Winning Heart Readiness 2026" is left out:
 * it asks what they pay their leaders, not what they earn.
 */
export const INCOME_FORMS: Record<string, string> = {
  QundpMXgXlXiCJYZ7WU4: 'B!G / Legacy / uP! Life Report', PXG71F09gzNoDCraQFBG: 'uP! Life Aspiration Report',
  Dmoa1ZPZ4NypxwoOWgT8: 'CTD Workshop Aspiration Form', TcujEfXYhP4veGEDb6Sh: 'CTD Mastermind - Aspiration Form',
  NqcpL7DZvYpSJ7I8H1ZA: 'CTD Aspiration Form', Ahqk2YlCdBRtrn9YlpO0: 'A&H Legacy / B!G Life Aspiration',
  exUAMbuu8ujg5aZ8Jot2: 'Your Career Growth – Readiness Form', '0ejVrVgjwHiFZ3NKKtkk': 'Breakthrough Challenge Aspiration Report',
  KFEAZ3hOpEokLhDVqOjQ: 'CTD - Workshop Aspiration Form', F7WRhKAfr3U7ChPFymCA: 'NLP Masterclass Aspiration form',
};
/** Requests for an event that ended longer ago than this are left out. */
const REQUEST_EVENT_GRACE_DAYS = 30;
const INCOME_QUESTION = /annual income|current income|earning|turnover/i;
const LIVE_MS = 45_000;                 // same heartbeat window as Content Analytics v2

/** Play heartbeats → plays; live = a heartbeat in the last 45 seconds. */
function toPlays(live: any[], known: Set<string>, now: number): LivePlay[] {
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
  return plays;
}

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

/**
 * Same rule as Journey Coach Health (`classifyJourneyType`): the FTO journey is a gift, whatever its type says. The
 * installation events come out of DFU into their own group: the "Installation Arena" journeys of the Segment Board.
 */
const INSTALLATION_EVENTS = new Set(['deee', 'winningheart', 'ctdliveevent']);
export function lineOf(type: any, journeyName: any): ProductLine {
  if (journeyName === 'FTO') return 'Other';
  if (INSTALLATION_EVENTS.has(str(journeyName).toLowerCase().replace(/[^a-z0-9]/g, ''))) return 'Installation Event';
  const t = (typeof type === 'string' ? type : '').trim().toLowerCase();
  return t === 'eco system' || t === 'ecosystem' ? 'Eco system' : t === 'dfu' ? 'DFU' : 'Other';
}
/** `coachedby` is a list of coaches, or on some records a single one. */
export function coachIdsOf(v: any): string[] {
  return (Array.isArray(v) ? v : [v]).map(refId).map(id => id.trim()).filter(Boolean);
}

export function custOf(meta: any): CustStatus {
  const cs = String(meta?.['customerstatus'] ?? '').toLowerCase();
  return cs === 'active' ? 'Active' : cs === 'non active' ? 'Not active' : cs === 'discontinued' ? 'Discontinued' : 'Other';
}
export function finOf(meta: any): FinStatus {
  const fs = String(meta?.['financialstatus'] ?? '').toLowerCase();
  return fs === 'locked' ? 'Locked' : fs === 'defaulted' ? 'Defaulted' : 'Clear';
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

  /**
   * `fields` = every field the caller uses. Falls back to the SDK's whole documents if the light read fails.
   * From the server only: without a connection `getDocs` answers with an empty list, and the dashboard would show 0.
   */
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
      const val = (v: any) => v && typeof v === 'object' && typeof v.$ref === 'string' ? doc(this.firestore, v.$ref) : v;
      const w = filters.map(([f, op, v]) => op === '!=null' ? where(f, '!=', null) : where(f, op, Array.isArray(v) ? v.map(val) : val(v)));
      out = (await getDocsFromServer(query(collection(this.firestore, col), ...w))).docs;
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

  private async journeysOf(): Promise<Map<string, { name: string; line: ProductLine }>> {
    return new Map((await this.docs('journey', ['journey', 'type'])).map(d => {
      const x: any = d.data();
      return [d.id, { name: str(x['journey']).trim(), line: lineOf(x['type'], x['journey']) }] as [string, { name: string; line: ProductLine }];
    }));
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
      this.safe('profile_data (call loggers)', warnings, () => getDocsFromServer(query(collection(this.firestore, 'profile_data'), where('user_ref', 'in', c))).then(q => q.docs as any[]), [])))).flat();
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
      () => getDocsFromServer(query(collection(this.firestore, 'queue generation'), where(documentId(), 'in', c))).then(q => q.docs as any[]), [])))).flat();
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
      read('journey', () => this.journeysOf(), new Map()),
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
      // the same coach list as Journey Coach Health
      read('users_roles (journey coaches)', () => this.docs('users_roles', ['name', 'profile_ref', 'journeycoach'], ['journeycoach', '==', true]), []),
    ]);

    const [meta, journeys] = await peopleReads;
    const docdata: Record<string, any> = {};
    for (const d of meta) docdata[d.id] = d.data();
    const people: Person[] = [];
    const byPhone = new Map<string, string>();
    const lineByName = new Map([...journeys.values()].filter(j => j.name).map(j => [j.name, j.line] as [string, ProductLine]));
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
        line: (journeys.get(refId(m?.['activejourney'])) ?? journeys.get(refId(m?.['lastsubscribedjourney'])))?.line ?? lineByName.get(jname) ?? 'Other',
        status: statusOf(m),
        cust: custOf(m),
        fin: finOf(m),
        entered: toMs(m?.['purchasedate']) ?? toMs(m?.['subscriptionstart']) ?? toMs(m?.['lastsubscriptionstart']),
        phone10,
        coachIds: coachIdsOf(m?.['coachedby']),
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

    const [teamOf, held, operators, coachRoles] = await callerReads;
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

    const plays = toPlays(live, known, now);

    step(92, 'Resolving coach names…');
    const coachIds = [...new Set(people.flatMap(p => p.coachIds))];
    const coachNames = new Map<string, string>();
    for (const id of coachIds) if (docdata[id]?.['name']) coachNames.set(id, docdata[id]['name']);
    const need = coachIds.filter(id => !coachNames.has(id));
    for (let i = 0; i < need.length; i += 30) {
      const chunk = need.slice(i, i + 30);
      const snap = await this.safe('profile_data (coaches)', warnings, () => getDocsFromServer(query(collection(this.firestore, 'profile_data'), where(documentId(), 'in', chunk))).then(q => q.docs as any[]), []);
      snap.forEach(d => coachNames.set(d.id, str((d.data() as any)['name'])));
    }

    const coaches = [...new Map(coachRoles.map(d => {
      const x: any = d.data(), id = refId(x['profile_ref']);
      return [id, { id, name: str(x['name']).trim() || str(docdata[id]?.['name']).trim() || coachNames.get(id) || id }] as [string, Coach];
    })).values()].filter(c => c.id).sort((a, b) => a.name.localeCompare(b.name));

    step(97, 'Working out patterns…');
    console.info(`[opportunities] read in ${((Date.now() - now) / 1000).toFixed(1)} s`);
    console.table([...this.timings].sort((a, b) => b.seconds - a.seconds));
    return {
      now, people, touchpoints: tps, plans, contacts, live: plays, otherSales, onHold: new Set(held.map(d => d.id)), plannedThisMonth, referredBy,
      salesperson: new Map([...salesperson.entries()].map(([k, v]) => [k, v.name])), coachNames, coaches, warnings,
    };
  }

  /**
   * After the main load, in the background: income (Sales CRM), bulk payments (Watson) and event requests that need an
   * upgrade or add-on. Each part fails on its own into `warnings`.
   */
  /** Only the last 12 hours of play heartbeats: the one read the Live now refresh makes. */
  async livePlays(known: Set<string>): Promise<LivePlay[]> {
    const now = Date.now();
    const docs = await this.docs('content analytics', ['logdate', 'profileid', 'from', 'type', 'videoname', 'platform_name'],
      ['logdate', '>=', new Date(now - 12 * 3600e3)]);
    return toPlays(docs, known, now);
  }

  async loadExtras(pids: string[], now: number): Promise<Extras> {
    const warnings: string[] = [];
    const env = environment as any;
    const [income, inForms, bulk, requests] = await Promise.all([
      this.safe('Sales CRM income', warnings, () => this.crmIncome(pids, env?.salescrm?.projectId), new Map()),
      this.safe('forms with income', warnings, () => this.incomeFormPeople(), new Set<string>()),
      this.safe('Watson bulk payments', warnings, () => this.bulkPayments(env?.watson?.projectId), new Map()),
      this.safe('upgrade and add-on requests', warnings, () => this.eventRequests(now), []),
    ]);
    return { income, inForms, bulk, requests, warnings };
  }

  private async crmIncome(pids: string[], projectId?: string): Promise<Extras['income']> {
    if (!projectId) throw new Error('no Sales CRM in this build');
    const chunks: string[][] = [];
    for (let i = 0; i < pids.length; i += 30) chunks.push(pids.slice(i, i + 30));
    const out: Extras['income'] = new Map();
    for (let i = 0; i < chunks.length; i += 15) {
      const rows = await Promise.all(chunks.slice(i, i + 15).map(c =>
        lightRead(projectId, null, 'person', ['profileid', 'annualincome', 'annualincomebandlabel', 'annualincomeupdated'], [['profileid', 'in', c]])));
      for (const d of rows.flat()) {
        const x = d.data();
        const band = str(x['annualincome']) || str(x['annualincomebandlabel']);
        const pid = str(x['profileid']);
        const updated = toMs(x['annualincomeupdated']);
        if (pid && band && (out.get(pid)?.updated ?? -1) <= (updated ?? 0)) out.set(pid, { band, updated });
      }
    }
    return out;
  }

  private async incomeFormPeople(): Promise<Set<string>> {
    const token = await this.auth.currentUser?.getIdToken();
    const projectId = this.firestore.app.options.projectId;
    if (!token || !projectId) throw new Error('not signed in');
    const docs = await lightRead(projectId, token, 'formsByClient', ['profileid'], [['formid', 'in', Object.keys(INCOME_FORMS)]], 'firestore-forms');
    return new Set(docs.map(d => str(d.data()['profileid'])).filter(Boolean));
  }

  /** Watson participant → StarLabs profile through the sales lead that created them (`salesleads.watsonparticipantid`). */
  private async bulkPayments(projectId?: string): Promise<Extras['bulk']> {
    if (!projectId) throw new Error('no Watson in this build');
    const [pays, leads] = await Promise.all([
      lightRead(projectId, null, 'ParticipantPayments', ['participantid', 'paymentdate', 'date', 'bulkamount', 'receipt', 'cancelled'], [['p_type', '==', 'bulkpayment']]),
      this.docs('salesleads', ['profileid', 'watsonparticipantid'], ['watsonparticipantid', '!=null']),
    ]);
    const toPid = new Map<string, string>();
    for (const d of leads) { const x = d.data(); const w = str(x['watsonparticipantid']); if (w) toPid.set(w, refId(x['profileid'])); }
    const out: Extras['bulk'] = new Map();
    for (const d of pays) {
      const x = d.data();
      if (x['cancelled'] === true) continue;
      const pid = toPid.get(str(x['participantid']));
      if (!pid) continue;
      const ts = toMs(x['paymentdate']) ?? toMs(x['date']) ?? 0;
      const b = out.get(pid) ?? { last: 0, total: 0, count: 0 };
      out.set(pid, { last: Math.max(b.last, ts), total: b.total + (num(x['bulkamount']) || num(x['receipt'])), count: b.count + 1 });
    }
    return out;
  }

  /**
   * Requests still waiting (`event participation request.status == 'requested'`, last WINDOW_DAYS) sorted into
   * "needs an upgrade" / "needs an add-on" exactly as Event Participation Confirmations' participantBucket does:
   *   active:     consumption or cohort not met → not eligible; journey not allowed → upgrade; not an owner of the event's product → add-on
   *   not active: allowed for non-active owners → eligible; journey allowed → continuity; else → upgrade
   * (That screen also drops people already in the event's queue. Here: requests from the last WINDOW_DAYS, for events
 * still to come or held in the last REQUEST_EVENT_GRACE_DAYS.)
   */
  private async eventRequests(now: number): Promise<Extras['requests']> {
    const since = now - WINDOW_DAYS * DAY;
    const reqs = (await this.docs('event participation request', ['profileid', 'arenaeventid', 'eventref', 'doccreateddate'], ['status', '==', 'requested']))
      .map(d => d.data()).filter(x => (toMs(x['doccreateddate']) ?? 0) >= since && refId(x['profileid']) && str(x['arenaeventid']));
    if (!reqs.length) return [];
    const arenaIds = [...new Set(reqs.map(x => str(x['arenaeventid'])))];
    const arenaChunks: string[][] = [];
    for (let i = 0; i < arenaIds.length; i += 30) arenaChunks.push(arenaIds.slice(i, i + 30));
    const [arenas, meta, events, queues] = await Promise.all([
      Promise.all(arenaChunks.map(c => this.docs('arena events', ['docid', 'eligibility', 'productref', 'eventref'], ['docid', 'in', c]))).then(r => r.flat()),
      this.docs('participant metadata', ['activejourney', 'lastcompletedjourney', 'customerstatus', 'consumedproducts']),
      this.namesOf('event collection', ['name', 'eventname'], x => x['name'] ?? x['eventname']),
      this.namesOf('queue generation', ['queuename'], x => x['queuename']),
    ]);
    const arenaById = new Map(arenas.map(d => [str(d.data()['docid']) || d.id, d.data()]));
    const metaById = new Map(meta.map(d => [d.id, d.data()]));
    const productPaths = [...new Set(arenas.map(d => d.data()['productref']?.path).filter(Boolean))] as string[];
    const cohortIds = [...new Set(arenas.flatMap(d => d.data()['eligibility']?.['cohortid'] ?? []).map(refId).filter(Boolean))];
    const cohortChunks: string[][] = [];
    for (let i = 0; i < cohortIds.length; i += 30) cohortChunks.push(cohortIds.slice(i, i + 30));
    const [owners, cohorts] = await Promise.all([
      Promise.all(productPaths.map(async path => [path, new Set((await this.docs('participantsproduct', ['profileid', 'status'], ['productref', '==', { $ref: path }]))
        .filter(d => d.data()['status'] == null).map(d => refId(d.data()['profileid'])))] as const)).then(r => new Map(r)),
      Promise.all(cohortChunks.map(c => this.docs('big cohorts', ['docid', 'participantidlist'], ['docid', 'in', c]))).then(r => r.flat()),
    ]);
    const cohortMembers = new Map(cohorts.map(d => [str(d.data()['docid']) || d.id, (d.data()['participantidlist'] ?? []).map(refId) as string[]]));
    const bucket = (pid: string, a: any): string => {
      const m = metaById.get(pid);
      if (!m) return 'not eligible';
      const el = a['eligibility'] ?? {};
      const journeys: string[] = (el['journeyid'] ?? []).map(refId);
      const consumption: any[] = el['productconsumption'] ?? [];
      const statuses: string[] = el['customerstatus'] ?? [];
      const cohort = (el['cohortid'] ?? []).map(refId).flatMap((id: string) => cohortMembers.get(id) ?? []);
      const journey = refId(m['activejourney'] ?? m['lastcompletedjourney']);
      const consumed = new Map<string, number>();
      for (const p of (m['consumedproducts'] ?? []).map(refId)) consumed.set(p, (consumed.get(p) ?? 0) + 1);
      const journeyMatch = !journeys.length || journeys.includes(journey);
      const cohortMatch = !cohort.length || cohort.includes(pid);
      const consumptionMatch = consumption.every(c => {
        const n = consumed.get(refId(c?.['productid'])) ?? 0;
        return c?.['operator'] === '==' ? n === c?.['count'] : c?.['operator'] === '>=' ? n >= c?.['count'] : c?.['operator'] === '<=' ? n <= c?.['count'] : false;
      });
      const isOwner = !!owners.get(a['productref']?.path)?.has(pid);
      if (m['customerstatus'] === 'active') {
        if (!consumptionMatch || !cohortMatch) return 'not eligible';
        if (!journeyMatch) return 'upgrade';
        if (!isOwner) return 'addon';
        return 'eligible';
      }
      if (m['customerstatus'] === 'non active') {
        if (statuses.includes('non active') && isOwner) return 'eligible';
        return journeyMatch ? 'continuity' : 'upgrade';
      }
      return 'not eligible';
    };
    const out: Extras['requests'] = [];
    for (const x of reqs) {
      const a = arenaById.get(str(x['arenaeventid']));
      if (!a) continue;
      const pid = refId(x['profileid']);
      const kind = bucket(pid, a);
      if (kind !== 'upgrade' && kind !== 'addon') continue;
      const evId = refId(a['eventref'] ?? x['eventref']);
      const ev = events.get(evId) ?? queues.get(evId);
      // an event that is long over is no longer something to sell them
      if (ev?.start != null && ev.start < now - REQUEST_EVENT_GRACE_DAYS * DAY) continue;
      out.push({ pid, ts: toMs(x['doccreateddate']) ?? 0, kind, event: ev?.name || 'Event', eventTs: ev?.start ?? null });
    }
    return out;
  }

  /** On-demand, for the participant detail panel: what they wrote for income in StarLabs forms, newest first. */
  async formIncomeOf(pid: string): Promise<FormIncome[]> {
    const token = await this.auth.currentUser?.getIdToken();
    const projectId = this.firestore.app.options.projectId;
    if (!token || !projectId) return [];
    const mine = (await lightRead(projectId, token, 'formsByClient', ['formid', 'date'], [['profileid', '==', pid]], 'firestore-forms'))
      .filter(d => INCOME_FORMS[str(d.data()['formid'])]);
    const full = await Promise.all(mine.map(d => getDoc(doc(getFirestore('firestore-forms'), 'formsByClient', d.id))));
    const out: FormIncome[] = [];
    for (const snap of full) {
      const x: any = snap.data();
      if (!x) continue;
      for (const q of Array.isArray(x['formarray']) ? x['formarray'] : []) {
        const answer = Array.isArray(q?.['value']) ? q['value'].join(', ') : str(q?.['value']).trim();
        if (answer && INCOME_QUESTION.test(str(q?.['fieldname'])))
          out.push({ form: INCOME_FORMS[str(x['formid'])], question: str(q['fieldname']).replace(/^\s*\d+[.)]\s*/, '').trim(), answer, ts: toMs(x['date']) });
      }
    }
    return out.sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0));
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
