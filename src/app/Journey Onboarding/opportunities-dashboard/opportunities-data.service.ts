import { Injectable } from '@angular/core';
import {
  Firestore, collection, doc, query, where, getDocs, documentId, addDoc, serverTimestamp,
} from '@angular/fire/firestore';
import { AuthguardService } from '../../authguard.service';
import {
  Person, PersonStatus, JourneyGroup, Touchpoint, PlanChange, ContactLog, LivePlay, PlanKind,
} from './opportunities.types';
import { DAY, WINDOW_DAYS } from './opportunities.engine';

export interface LoadedData {
  now: number;
  people: Person[];
  touchpoints: Touchpoint[];
  plans: PlanChange[];
  contacts: ContactLog[];
  live: LivePlay[];
  plannedThisMonth: Set<string>;
  referredBy: Map<string, string>;     // pid → pid of the person who referred them
  salesperson: Map<string, string>;    // pid → latest sales person
  coachNames: Map<string, string>;
  warnings: string[];
}

interface Caller { name: string; team: string; }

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
  constructor(private firestore: Firestore, private guard: AuthguardService) {}

  private async safe<T>(label: string, warnings: string[], f: () => Promise<T>, fallback: T): Promise<T> {
    try { return await f(); } catch (e: any) {
      console.warn('[opportunities] ' + label + ' failed', e);
      warnings.push(`${label} could not be read (${e?.code ?? e?.message ?? 'error'})`);
      return fallback;
    }
  }

  private docs(col: string, ...w: any[]) {
    return getDocs(w.length ? query(collection(this.firestore, col), ...w) : collection(this.firestore, col)).then(s => s.docs);
  }

  private async namesOf(col: string, pick: (d: any) => any): Promise<Map<string, { name: string; start: number | null }>> {
    const m = new Map<string, { name: string; start: number | null }>();
    (await this.docs(col)).forEach(d => {
      const x: any = d.data();
      m.set(d.id, { name: str(pick(x)).trim(), start: toMs(x['start_date'] ?? x['startdate'] ?? x['date']) });
    });
    return m;
  }

  /**
   * Who made each call, and their team. MyOperator calls carry the caller's MyOperator id
   * (`profile_data.myoperatorid`); calls logged in the health screens carry the login uid
   * (`profile_data.user_ref`). Teams list their members by profile id: `sales_teams` first, then `teams`.
   */
  private async callersOf(actorUids: string[], warnings: string[]): Promise<{ byOperator: Map<string, Caller>; byUid: Map<string, Caller> }> {
    const refs = [...new Set(actorUids.filter(Boolean))].map(u => doc(this.firestore, 'user_data', u));
    const chunks: any[][] = [];
    for (let i = 0; i < refs.length; i += 30) chunks.push(refs.slice(i, i + 30));
    const [salesTeams, teams, operators, ...actors] = await Promise.all([
      this.safe('sales_teams', warnings, () => this.docs('sales_teams'), []),
      this.safe('teams', warnings, () => this.docs('teams'), []),
      this.safe('profile_data (callers)', warnings, () => this.docs('profile_data', where('myoperatorid', '!=', null)), []),
      ...chunks.map(c => this.safe('profile_data (call loggers)', warnings, () => this.docs('profile_data', where('user_ref', 'in', c)), [])),
    ]);
    const teamOf = new Map<string, string>();
    for (const d of [...salesTeams, ...teams]) {
      const x: any = d.data();
      const name = (str(x['team']) || str(x['name']) || str(x['teamname']) || str(x['title'])).trim();
      const members = Array.isArray(x['members']) ? x['members'] : Array.isArray(x['memberIds']) ? x['memberIds'] : [];
      if (name) for (const id of members.map(refId)) if (id && !teamOf.has(id)) teamOf.set(id, name);
    }
    const caller = (d: any): Caller => {
      const x: any = d.data();
      return { name: str(x['name']).trim(), team: teamOf.get(d.id) ?? teamOf.get(str(x['profileid'])) ?? '' };
    };
    return {
      byOperator: new Map(operators.map(d => [str((d.data() as any)['myoperatorid']).trim(), caller(d)])),
      byUid: new Map(actors.flat().map(d => [refId((d.data() as any)['user_ref']), caller(d)])),
    };
  }

  async load(onProgress?: (pct: number, label: string) => void): Promise<LoadedData> {
    const now = Date.now();
    const since = new Date(now - WINDOW_DAYS * DAY);
    const warnings: string[] = [];
    const step = (p: number, l: string) => onProgress?.(p, l);

    step(5, 'Loading participants…');
    const [meta, journeys] = await Promise.all([
      this.guard.getParticipantMetaMap(),
      this.safe('journey', warnings, () => this.namesOf('journey', x => x['journey']), new Map()),
    ]);
    const docdata: Record<string, any> = (meta as any).docdata ?? {};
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
      });
    }
    const known = new Set(people.map(p => p.pid));
    const tps: Touchpoint[] = [];
    const add = (t: Touchpoint) => { if (t.pid && known.has(t.pid) && t.ts) tps.push(t); };

    step(20, 'Loading sales, tickets and appointments…');
    const [sales, tickets, appts, apptTypes, events] = await Promise.all([
      this.safe('salesleads', warnings, () => this.docs('salesleads', where('journeytype', 'in', ['new', 'upgrade', 'downgrade', 'cancelled'])), []),
      this.safe('clientissue', warnings, () => this.docs('clientissue', where('reporteddate', '>=', since)), []),
      this.safe('appointments', warnings, () => this.docs('appointments', where('starttime', '>=', since)), []),
      this.safe('appointmenttype', warnings, () => this.namesOf('appointmenttype', x => x['appointmenttype'] ?? x['name']), new Map()),
      this.safe('event collection', warnings, () => this.namesOf('event collection', x => x['name'] ?? x['eventname']), new Map()),
    ]);

    // plan changes + sales person
    const plans: PlanChange[] = [];
    const salesperson = new Map<string, { ts: number; name: string }>();
    for (const d of sales) {
      const x: any = d.data();
      if (String(x['status'] ?? '').toLowerCase() !== 'approved') continue;
      const pid = refId(x['profileid']);
      const ts = toMs(x['purchasedate']) ?? toMs(x['date']);
      if (!pid || !ts) continue;
      const sp = str(x['salespersonname']);
      if (sp && (salesperson.get(pid)?.ts ?? 0) < ts) salesperson.set(pid, { ts, name: sp });
      const kind = String(x['journeytype']).toLowerCase() as PlanKind | 'new';
      if (kind === 'new') continue;
      // cancellations are dated by when they were entered (salesleads.date), not the original purchase
      const when = kind === 'cancelled' ? (toMs(x['date']) ?? ts) : ts;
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

    step(45, 'Loading calls, events and workshops…');
    const [calls, evreq, ws, wsNames, vask, acts, refs, plan, live] = await Promise.all([
      this.safe('myoperator calls', warnings, () => this.docs('myoperator calls', where('time', '>=', since)), []),
      this.safe('event participation request', warnings, () => this.docs('event participation request', where('doccreateddate', '>=', since)), []),
      this.safe('workshop participant enrolled', warnings, () => this.docs('workshop participant enrolled', where('enrollmentdate', '>=', since)), []),
      this.safe('workshopconfiguration', warnings, () => this.namesOf('workshopconfiguration', x => x?.['detailpage']?.['title'] ?? x['workshopname'] ?? x['name']), new Map()),
      this.safe('participantvideoask', warnings, () => this.docs('participantvideoask', where('uploaded', '>=', since)), []),
      this.safe('healthtracker_activity', warnings, () => this.docs('healthtracker_activity'), []),
      this.safe('new_user_data', warnings, () => this.docs('new_user_data', where('refferedprofile', '!=', null)), []),
      this.safe('participantplanning', warnings, () => {
        const d = new Date(now); return this.docs('participantplanning', where('monthstartdate', '>=', new Date(d.getFullYear(), d.getMonth(), 1)));
      }, []),
      this.safe('content analytics', warnings, () => this.docs('content analytics', where('logdate', '>=', new Date(now - 12 * 3600e3))), []),
    ]);

    const callers = await this.callersOf(
      acts.map(d => d.data() as any).filter(x => x['type'] === 'call').map(x => str(x['actorUid'])), warnings);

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
      const ev = events.get(refId(x['eventref']));
      const evName = ev?.name || 'Event';
      const evTs = ev?.start ?? toMs(x['eventdate']) ?? toMs(x['doccreateddate']) ?? 0;
      const selfSigned = ['app', 'web'].includes(String(x['initiatedfrom'] ?? '').toLowerCase());
      const live = /up!|up live/i.test(evName);
      if (st === 'attended') {
        add({ pid: refId(x['profileid']), ts: evTs, type: live ? 'uP! Live' : 'Event attended', own: true, status: 'done', bucket: selfSigned ? 'interest' : 'planned', label: evName, source: 'event participation request' });
      } else if (st === 'unattended') {
        add({ pid: refId(x['profileid']), ts: evTs, type: live ? 'uP! Live' : 'Event attended', own: true, status: 'missed', bucket: 'planned', label: evName, detail: 'Did not attend', source: 'event participation request' });
      } else if (selfSigned) {
        add({ pid: refId(x['profileid']), ts: toMs(x['doccreateddate']) ?? evTs, type: 'Event requested', own: true, status: 'interest', bucket: 'interest', label: evName, detail: 'Signed up on their own', source: 'event participation request' });
        if (evTs > now) add({ pid: refId(x['profileid']), ts: evTs, type: live ? 'uP! Live' : 'Event attended', own: true, status: 'planned', bucket: 'interest', label: evName, detail: 'Coming up', source: 'event participation request' });
      } else if (evTs > now) {
        add({ pid: refId(x['profileid']), ts: evTs, type: live ? 'uP! Live' : 'Event attended', own: true, status: 'planned', bucket: 'planned', label: evName, detail: 'Planned · coming up', source: 'event participation request' });
      }
    }

    for (const d of ws) {
      const x: any = d.data();
      add({ pid: refId(x['profileid']), ts: toMs(x['enrollmentdate']) ?? 0, type: 'Workshop', own: true, status: 'done', bucket: 'interest', label: wsNames.get(refId(x['workshopref']))?.name || 'Workshop', source: 'workshop participant enrolled' });
    }
    for (const d of vask) {
      const x: any = d.data();
      add({ pid: refId(x['profileid']), ts: toMs(x['uploaded']) ?? toMs(x['created']) ?? 0, type: 'Video Log', own: true, status: 'done', bucket: 'other', label: 'Video Log submitted', source: 'participantvideoask' });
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

    step(80, 'Resolving coach names…');
    const coachIds = [...new Set(people.flatMap(p => p.coachIds))];
    const coachNames = new Map<string, string>();
    for (const id of coachIds) if (docdata[id]?.['name']) coachNames.set(id, docdata[id]['name']);
    const need = coachIds.filter(id => !coachNames.has(id));
    for (let i = 0; i < need.length; i += 30) {
      const chunk = need.slice(i, i + 30);
      const snap = await this.safe('profile_data (coaches)', warnings, () => this.docs('profile_data', where(documentId(), 'in', chunk)), []);
      snap.forEach(d => coachNames.set(d.id, str((d.data() as any)['name'])));
    }

    step(95, 'Working out patterns…');
    return {
      now, people, touchpoints: tps, plans, contacts, live: plays, plannedThisMonth, referredBy,
      salesperson: new Map([...salesperson.entries()].map(([k, v]) => [k, v.name])), coachNames, warnings,
    };
  }

  /** On-demand, for the participant detail panel: products they hold. */
  async productsOf(pid: string): Promise<Array<{ name: string; status: string; start: number | null; end: number | null }>> {
    const [pp, products] = await Promise.all([
      this.docs('participantsproduct', where('profileid', '==', pid)).catch(() => []),
      this.namesOf('products', x => x['product'] ?? x['name']).catch(() => new Map()),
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
