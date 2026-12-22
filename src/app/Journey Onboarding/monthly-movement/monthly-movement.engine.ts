// Monthly Movement — counting rules (pure: no Angular, no Firestore; `today` is always passed in).
//
// Sales rows (New Sales, Upgrades, Downgrades, Cancellation) count SALES and follow the Gross Sales card:
// approved only, new / upgrade by purchasedate, downgrade / cancelled by date. A downgrade or cancellation
// whose original sale cannot be found is left out, as on that card.
// Referral counts the New Sales whose onboarding report says the buyer was referred.
// Status rows (Active, Non Active, Discontinued) count PEOPLE on the last day of the period, with the rule the
// Customer Status card uses for its top date filter (`statusOn`): a period ending today or later is today's
// saved status exactly; an earlier one is worked out from subscription dates.
// Subscription Extended (Comparison only) counts EXTENSIONS from `subscription extend log`: on the day they
// were done when the log says so (extendedat, saved since 2026-12-22), else on the end date they replaced.

import { customerStatusOf, statusJourneyIdOf, statusOn } from '../journeycoach-dashboard/journeycoach.engine';

export type MmMetric = 'New Sales' | 'Upgrades' | 'Downgrades' | 'Cancellation' | 'Active' | 'Non Active' | 'Discontinued' | 'Referral' | 'Subscription Extended';
export type MmCategory = 'Ecosystem' | 'DFU' | 'Other';

export const MM_METRICS: MmMetric[] = ['New Sales', 'Upgrades', 'Downgrades', 'Cancellation', 'Active', 'Non Active', 'Discontinued', 'Referral', 'Subscription Extended'];
/** Shown on the Comparison tab only. */
export const MM_COMPARE_ONLY: MmMetric[] = ['Subscription Extended'];
export const MM_PEOPLE_METRICS: MmMetric[] = ['Active', 'Non Active', 'Discontinued'];
/** A rise in these is bad news: red arrow up, green arrow down. */
export const MM_BAD_WHEN_UP: MmMetric[] = ['Downgrades', 'Cancellation', 'Non Active', 'Discontinued'];
export const MM_MAX_MONTHS = 12;

/** Same exclusions as the sales cards of the Journey Experience dashboard. */
const EXCLUDED_JOURNEY = 'InLXMl7OBAqlDTZcXwK0';
const INTERNAL_JOURNEY = 'RXvsMYoK0g4SstvDDURZ';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Whole days, both ends included. */
export interface MmRange { from: Date; to: Date; }
export interface MmMonth extends MmRange { label: string; }

export interface MmRow {
  key: string;
  metric: MmMetric | null;       // null on people: their metric depends on the day asked about
  profileid: string;
  name: string;
  mobile: string;
  email: string;
  journeyId: string | null;      // the journey after the event
  prevJourneyId: string | null;  // the journey before it
  date: Date | null;             // event date; on people, filled in when their list is opened
  saleId: string | null;         // the sale whose subscription the row is about
  start: Date | null;
  end: Date | null;
  finance: string;
  toNewPurchase: boolean | null; // downgrades only
  referral: boolean;             // new sales only
  referredBy: string;            // filled in when the Referral list is opened
  liveStatus: string;
  liveJourneyId: string | null;  // people only: the journey Customer Status counts them under today
  since: Date | null;            // people only: their earliest known subscription start
  meta?: any;                    // people only: their participant-metadata doc (status on a day is read from it)
  // Subscription Extended only:
  prevEnd?: Date | null;         // the end date the extension replaced
  reason?: string;
  productId?: string | null;     // the participantjourneyproduct extended (its new end is read when the list opens)
  dated?: 'extended' | 'old end';
}

const blank = (v: any): boolean => v === null || v === undefined || v === '';
const text = (v: any): string => blank(v) ? '' : String(v);

export function mmDate(v: any): Date | null {
  if (blank(v)) return null;
  const d = typeof v?.toDate === 'function' ? v.toDate() : v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? null : d;
}
export function mmDay(d: Date): Date { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
export function mmDayEnd(d: Date): Date { return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999); }
export function mmRefId(v: any): string | null {
  const id = typeof v === 'string' ? v : v?.id;
  return blank(id) ? null : id;
}
export function mmFormat(d: Date | null): string {
  return d ? `${String(d.getDate()).padStart(2, '0')}-${MONTHS[d.getMonth()]}-${d.getFullYear()}` : '—';
}
export function mmRangeLabel(r: MmRange): string {
  return mmDay(r.from).getTime() === mmDay(r.to).getTime() ? mmFormat(r.from) : `${mmFormat(r.from)} – ${mmFormat(r.to)}`;
}

// ── Periods ──

/** The last `n` calendar months up to today. */
export function mmLastMonths(n: number, today: Date): MmRange {
  return { from: new Date(today.getFullYear(), today.getMonth() - (n - 1), 1), to: mmDay(today) };
}

/** One entry per calendar month of the range, newest first, clipped to the range, at most 12. */
export function mmMonths(r: MmRange): MmMonth[] {
  const from = mmDay(r.from), to = mmDay(r.to), out: MmMonth[] = [];
  let y = to.getFullYear(), m = to.getMonth();
  while (out.length < MM_MAX_MONTHS && new Date(y, m + 1, 0) >= from) {
    const first = new Date(y, m, 1), last = new Date(y, m + 1, 0);
    out.push({ label: `${MONTHS[first.getMonth()]} ${String(first.getFullYear()).slice(2)}`, from: first < from ? from : first, to: last > to ? to : last });
    m--;
  }
  return out;
}

const monthBack = (d: Date): Date => {
  const lastDay = new Date(d.getFullYear(), d.getMonth(), 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() - 1, Math.min(d.getDate(), lastDay));
};

/** The same days one month earlier. A period ending on a month's last day compares with the previous
 *  month's last day, so Feb is not compared with 1-28 Jan. */
export function mmPrevious(r: MmRange): MmRange {
  const to = r.to, isMonthEnd = new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1).getDate() === 1;
  return { from: monthBack(r.from), to: isMonthEnd ? new Date(to.getFullYear(), to.getMonth(), 0) : monthBack(to) };
}

// ── Sales ──

/** The sale's referral mark: true / false on older sales, 'Yes' / 'No' on newer ones ('No' is not a referral). */
export function mmIsReferral(v: any): boolean { return v === true || text(v).trim().toLowerCase() === 'yes'; }

/** When someone bought what they had on `day`: their latest approved new or upgrade sale up to that day. */
export function mmPurchaseOn(sales: any[], day: Date): Date | null {
  let latest: Date | null = null;
  for (const s of sales) {
    const d = mmDate(s['purchasedate']);
    if (!d || d > mmDayEnd(day) || (latest && d <= latest)) continue;
    if (['new', 'upgrade'].includes(s['journeytype']) && text(s['status']).toLowerCase() === 'approved' && s['journey'] !== EXCLUDED_JOURNEY) latest = d;
  }
  return latest;
}

/** Ids of the other sales a sale points at (the one it upgraded from, downgraded from / to, or cancelled). */
export function mmLinkedSaleIds(s: any): string[] {
  const fields: Record<string, string[]> = { upgrade: ['upgradefromdocid'], downgrade: ['downgradefromdocid', 'downgradetodocid'], cancelled: ['canceldocid'] };
  return (fields[s?.['journeytype']] ?? []).map(f => mmRefId(s[f])).filter((x): x is string => !!x);
}

/** Sales in `sales` (id → doc) as movement rows. `linked` also holds the sales they point at. */
export function mmSalesRows(sales: Map<string, any>, linked: Map<string, any>, people: Map<string, MmRow>): MmRow[] {
  const rows: MmRow[] = [];
  const find = (v: any) => { const id = mmRefId(v); return id ? (linked.get(id) ?? sales.get(id) ?? null) : null; };
  sales.forEach((s, id) => {
    if (text(s['status']).toLowerCase() !== 'approved' || s['journey'] === EXCLUDED_JOURNEY) return;
    if (s['journey'] === INTERNAL_JOURNEY && text(s['email']).toLowerCase().includes('soexcellence.com')) return;

    let metric: MmMetric, date: Date | null, saleId = id, original: any = null;
    let journeyId = mmRefId(s['journey']), prevJourneyId: string | null = null, toNewPurchase: boolean | null = null;
    switch (s['journeytype']) {
      case 'new':
        metric = 'New Sales'; date = mmDate(s['purchasedate']); break;
      case 'upgrade':
        metric = 'Upgrades'; date = mmDate(s['purchasedate']);
        prevJourneyId = mmRefId(find(s['upgradefromdocid'])?.['journey']); break;
      case 'downgrade':
        original = find(s['downgradefromdocid']);
        if (!original) return;
        metric = 'Downgrades'; date = mmDate(s['date']);
        prevJourneyId = mmRefId(original['journey']);
        journeyId = mmRefId(find(s['downgradetodocid'])?.['journey']) ?? journeyId;
        saleId = mmRefId(s['downgradetodocid']) ?? id;
        toNewPurchase = !!s['downgradetonewpurchase']; break;
      case 'cancelled':
        original = find(s['canceldocid']);
        if (!original) return;
        metric = 'Cancellation'; date = mmDate(s['date']);
        prevJourneyId = journeyId = mmRefId(original['journey']);
        saleId = mmRefId(s['canceldocid'])!; break;
      default: return;
    }
    if (!date) return;
    const profileid = mmRefId(s['profileid']) ?? mmRefId(original?.['profileid']) ?? '';
    const p = people.get(profileid), from = (f: string) => text(s[f]) || text(original?.[f]);
    rows.push({
      key: id, metric, profileid, date, saleId, journeyId, prevJourneyId, toNewPurchase,
      referral: metric === 'New Sales' && mmIsReferral(s['referral']), referredBy: '',
      name: p?.name || from('name') || 'Unknown participant', mobile: p?.mobile || from('phonenumber'), email: p?.email || from('email'),
      start: p?.start ?? null, end: p?.end ?? null, finance: p?.finance ?? '', liveStatus: p?.liveStatus ?? '', liveJourneyId: null, since: null
    });
  });
  return rows;
}

// ── Extensions ──

/** `subscription extend log` docs (copies of the purchase before it was extended) as Subscription Extended rows. */
export function mmExtendedRows(logs: any[], people: Map<string, MmRow>): MmRow[] {
  const rows: MmRow[] = [];
  logs.forEach((l, i) => {
    const at = mmDate(l['extendedat']), prevEnd = mmDate(l['subscriptionend']), date = at ?? prevEnd;
    const journeyId = mmRefId(l['journeyref']) ?? mmRefId(l['journey']);
    if (!date || journeyId === EXCLUDED_JOURNEY) return;
    const profileid = mmRefId(l['profileid']) ?? '', p = people.get(profileid);
    rows.push({
      key: `ext-${i}`, metric: 'Subscription Extended', profileid, date, saleId: null, journeyId, prevJourneyId: null,
      name: p?.name || text(l['name']) || 'Unknown participant', mobile: p?.mobile ?? '', email: p?.email ?? '',
      start: mmDate(l['subscriptionstart']), end: mmDate(l['extendedto']), finance: p?.finance ?? '',
      toNewPurchase: null, referral: false, referredBy: '', liveStatus: p?.liveStatus ?? '', liveJourneyId: null, since: null,
      prevEnd, reason: text(l['extendreason']), productId: mmRefId(l['docid']), dated: at ? 'extended' : 'old end'
    });
  });
  return rows;
}

// ── People ──

/** One participant-metadata doc as a row: their current subscription, else their last one. */
export function mmPerson(meta: any): MmRow {
  const s = mmDate(meta['subscriptionstart']), e = mmDate(meta['subscriptionend']), current = !!(s || e);
  const order = e ? ['activejourney', 'lastcompletedjourney', 'lastsubscribedjourney'] : ['lastcompletedjourney', 'lastsubscribedjourney', 'activejourney'];
  return {
    key: text(meta['profileid']), metric: null, profileid: text(meta['profileid']), name: text(meta['name']),
    mobile: text(meta['phonenumber']), email: text(meta['email']),
    journeyId: order.map(k => mmRefId(meta[k])).find(x => !!x) ?? null, prevJourneyId: null, date: null, saleId: null,
    start: current ? s : mmDate(meta['lastsubscriptionstart']), end: current ? e : mmDate(meta['lastsubscriptionend']),
    finance: text(meta['financialstatus']), toNewPurchase: null, referral: false, referredBy: '', liveStatus: text(meta['customerstatus']).trim().toLowerCase(),
    liveJourneyId: statusJourneyIdOf(meta), meta,
    since: [mmDate(meta['subscriptionstart']), mmDate(meta['lastsubscriptionstart'])].filter((x): x is Date => !!x)
      .reduce<Date | null>((a, b) => !a || b < a ? b : a, null)
  };
}

/** Status on the evening of `day`, from subscription dates. null = not a customer yet, or no dates.
 *
 *  Nobody records WHEN a person was discontinued. Someone whose subscription was stopped early (today's
 *  status is not active, yet the end date is still ahead) therefore takes today's status in every month
 *  since they started. Switching them over in the current month would show a drop that did not happen then. */
export function mmStatusOn(p: MmRow, day: Date, today: Date): MmMetric | null {
  if (!p.start || !p.end || p.start > mmDayEnd(day)) return null;
  const ended: MmMetric = ['discontinued', 'banned', 'late'].includes(p.liveStatus) ? 'Discontinued' : 'Non Active';
  const stoppedEarly = p.end >= mmDay(today) && ['discontinued', 'banned', 'late', 'non active'].includes(p.liveStatus);
  if (stoppedEarly) return ended;
  return p.end >= mmDay(day) ? 'Active' : ended;
}

/** The Customer Status card's status for this person (their saved status today). Needs the journey it is counted under, as there. */
export function mmStatusToday(p: MmRow): MmMetric | null {
  if (!p.liveJourneyId) return null;
  const s = customerStatusOf(p.liveStatus);
  return s === 'active' ? 'Active' : s === 'non active' ? 'Non Active' : s === 'discontinued' ? 'Discontinued' : null;
}

// ── Counting ──

export function mmCategory(journeyId: string | null, types: Record<string, string>): MmCategory {
  const t = journeyId ? types[journeyId] : null;
  return t === 'Eco system' ? 'Ecosystem' : t === 'DFU' ? 'DFU' : 'Other';
}

/** statusToday: count every status row exactly as Customer Status does, start date or not (the Comparison tab). */
/** names: journey id → name; when given, a person whose status journey is not in it is left out (as on Customer Status). */
export interface MmFilter { categories: MmCategory[]; journeyIds: string[]; types: Record<string, string>; names?: Record<string, string>; }

const STATUS_METRIC: Record<string, MmMetric> = { 'active': 'Active', 'non active': 'Non Active', 'discontinued': 'Discontinued' };

/** A person's status row and journey at the end of `day` (Customer Status's dated rule), or null. */
export function mmStatusAt(p: MmRow, day: Date, today: Date): { metric: MmMetric; journeyId: string } | null {
  const s = p.meta ? statusOn(p.meta, day, today) : null;
  return s ? { metric: STATUS_METRIC[s.status], journeyId: s.journeyId } : null;
}

/** The rows behind one cell; the cell shows this list's length. The journey filter matches the journey
 *  before or after the event; the category is that of the journey after it. */
export function mmRows(metric: MmMetric, r: MmRange, sales: MmRow[], people: MmRow[], f: MmFilter, today: Date): MmRow[] {
  const from = mmDay(r.from), to = mmDayEnd(r.to), isPeople = MM_PEOPLE_METRICS.includes(metric);
  return (isPeople ? people : sales).filter(x => {
    const at = isPeople ? mmStatusAt(x, r.to, today) : null;
    const jid = isPeople ? at?.journeyId ?? null : x.journeyId;
    return (isPeople ? at?.metric === metric && (!f.names || !!f.names[jid!])
      : (metric === 'Referral' ? x.referral : x.metric === metric) && x.date! >= from && x.date! <= to)
      && (!f.categories.length || f.categories.includes(mmCategory(jid, f.types)))
      && (!f.journeyIds.length || f.journeyIds.includes(jid!) || (!isPeople && f.journeyIds.includes(x.prevJourneyId!)));
  });
}

/** Is a change of `delta` in this metric good news? */
export function mmIsGood(delta: number, metric: MmMetric): boolean { return (delta > 0) !== MM_BAD_WHEN_UP.includes(metric); }
