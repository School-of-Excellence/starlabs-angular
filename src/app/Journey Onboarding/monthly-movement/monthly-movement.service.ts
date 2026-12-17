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

  private key(d: Date): string { return `${d.getFullYear()}-${d.getMonth()}`; }
  private chunks(ids: string[]): string[][] {
    const out: string[][] = [];
    for (let i = 0; i < ids.length; i += 30) out.push(ids.slice(i, i + 30));
    return out;
  }
}
