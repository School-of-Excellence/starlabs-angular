import { Injectable, inject } from '@angular/core';
import { Firestore, collection, doc, documentId, getDocs, query, where } from '@angular/fire/firestore';
import { Timestamp } from 'firebase/firestore';
import { mmDate, mmDayEnd, mmLinkedSaleIds, mmRefId } from './monthly-movement.engine';

export interface MmDates { start: Date | null; end: Date | null; }

/** Reads for the Monthly Movement panel. Sales are read once per calendar month and kept. */
@Injectable()
export class MonthlyMovementService {
  private firestore = inject(Firestore);
  private months = new Set<string>();
  readonly sales = new Map<string, any>();
  readonly linked = new Map<string, any>();
  private bought = new Map<string, any[]>();
  /** `subscription extend log`, read once (Comparison's Subscription Extended). */
  extensions: any[] = [];
  private extensionsRead: Promise<void> | null = null;

  loadExtensions(): Promise<void> {
    this.extensionsRead ??= getDocs(collection(this.firestore, 'subscription extend log'))
      .then(s => { this.extensions = s.docs.map(d => d.data()); })
      .catch(e => { this.extensionsRead = null; throw e; });
    return this.extensionsRead;
  }

  /** Current end date of these purchases (participantjourneyproduct id → subscriptionend). */
  async productEnds(ids: string[]): Promise<Map<string, Date | null>> {
    const out = new Map<string, Date | null>();
    const snaps = await Promise.all(this.chunks([...new Set(ids)].filter(id => id && !id.includes('/'))).map(c =>
      getDocs(query(collection(this.firestore, 'participantjourneyproduct'), where(documentId(), 'in', c)))));
    snaps.forEach(s => s.forEach(d => out.set(d.id, mmDate(d.data()['subscriptionend']))));
    return out;
  }

  /** Loads the sales (and the sales they point at) of every month touched by from..to not read yet. */
  async load(from: Date, to: Date): Promise<void> {
    const missing: Date[] = [];
    for (let m = new Date(from.getFullYear(), from.getMonth(), 1); m <= to; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
      if (!this.months.has(this.key(m))) missing.push(m);
    }
    if (!missing.length) return;
    const last = missing[missing.length - 1];
    const start = Timestamp.fromDate(missing[0]);
    const end = Timestamp.fromDate(mmDayEnd(new Date(last.getFullYear(), last.getMonth() + 1, 0)));
    // Sales are dated by purchasedate, downgrades / cancellations by date. Two queries, not one or():
    // a range on two fields makes Firestore skip every sale that lacks either field.
    const found = new Map<string, any>();
    const snaps = await Promise.all(['purchasedate', 'date'].map(f =>
      getDocs(query(collection(this.firestore, 'salesleads'), where(f, '>=', start), where(f, '<=', end)))));
    snaps.forEach(s => s.forEach(d => found.set(d.id, d.data())));

    const ids = [...new Set([...found.values()].flatMap(mmLinkedSaleIds))]
      .filter(id => !found.has(id) && !this.sales.has(id) && !this.linked.has(id));
    const linkedSnaps = await Promise.all(this.chunks(ids).map(c =>
      getDocs(query(collection(this.firestore, 'salesleads'), where(documentId(), 'in', c)))));
    linkedSnaps.forEach(s => s.forEach(d => this.linked.set(d.id, d.data())));
    found.forEach((v, id) => this.sales.set(id, v));
    missing.forEach(m => this.months.add(this.key(m)));
  }

  /** Subscription dates of the products bought in these sales (sale id → earliest start, latest end). */
  async subscriptionDates(saleIds: string[]): Promise<Map<string, MmDates>> {
    const out = new Map<string, MmDates>();
    const snaps = await Promise.all(this.chunks([...new Set(saleIds)]).map(c =>
      getDocs(query(collection(this.firestore, 'participantjourneyproduct'),
        where('salesleadsref', 'in', c.map(id => doc(this.firestore, 'salesleads', id)))))));
    snaps.forEach(s => s.forEach(d => {
      const id = mmRefId(d.data()['salesleadsref']);
      const start = mmDate(d.data()['subscriptionstart']), end = mmDate(d.data()['subscriptionend']);
      if (!id || (!start && !end)) return;
      const cur = out.get(id);
      out.set(id, {
        start: !cur?.start || (start && start < cur.start) ? start : cur.start,
        end: !cur?.end || (end && end > cur.end) ? end : cur.end
      });
    }));
    return out;
  }

  /** All sales of these people (profile id → sales), kept for the next list. */
  async purchases(profileIds: string[]): Promise<Map<string, any[]>> {
    const missing = [...new Set(profileIds)].filter(id => id && !this.bought.has(id));
    await Promise.all(this.chunks(missing).map(async c => {
      const snap = await getDocs(query(collection(this.firestore, 'salesleads'), where('profileid', 'in', c)));
      c.forEach(id => this.bought.set(id, []));
      snap.forEach(d => this.bought.get(d.data()['profileid'])?.push(d.data()));
    }));
    return this.bought;
  }

  /** Who referred these people (profile id → name). The referrer is stored only on the app user record, whose
   *  id is the profile id; many have none. `nameOf` names participants; other referrers are app users. */
  async referrers(profileIds: string[], nameOf: (id: string) => string | undefined): Promise<Map<string, string>> {
    const by = new Map<string, string>();
    (await this.newUsers(profileIds)).forEach((u, id) => { const r = mmRefId(u['refferedprofile']); if (r) by.set(id, r); });
    const users = await this.newUsers([...by.values()].filter(id => !nameOf(id)));
    return new Map([...by].map(([id, r]) => [id, nameOf(r) || users.get(r)?.['name'] || 'Name not found']));
  }
  private async newUsers(ids: string[]): Promise<Map<string, any>> {
    const out = new Map<string, any>(), valid = [...new Set(ids)].filter(id => id && !id.includes('/'));
    const snaps = await Promise.all(this.chunks(valid).map(c =>
      getDocs(query(collection(this.firestore, 'new_user_data'), where(documentId(), 'in', c)))));
    snaps.forEach(s => s.forEach(d => out.set(d.id, d.data())));
    return out;
  }

  private key(d: Date): string { return `${d.getFullYear()}-${d.getMonth()}`; }
  private chunks(ids: string[]): string[][] {
    const out: string[][] = [];
    for (let i = 0; i < ids.length; i += 30) out.push(ids.slice(i, i + 30));
    return out;
  }
}
