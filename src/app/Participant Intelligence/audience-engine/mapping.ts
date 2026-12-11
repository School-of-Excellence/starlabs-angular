// Firestore docs -> engine objects: a `participant metadata` doc -> Participant, a `searchquery` doc
// (saved filter, analytics keys at the top level + this screen's keys in pifilter) -> FilterModel.
// Moved unchanged from ParticipantDataService in participant-intelligence.component.ts (2026-12-11).
import { CPM_PRODUCT_IDS, UP_LIVE_PRODUCT_IDS } from '../../Participants Profile Management/participants-analytics/participants-analytics.engine';
import { CustomerStatus, FinancialStatus, EmiStatus, SupportStatus, Remark, Participant, CountOp, isCountOp, CountCondition, ProductCountRule, SubscriptionRelation, SUBSCRIPTION_RELATIONS, SubscriptionFilter, ProductSubscriptionFilter, UpStatus, VenueFeeStatus, FilterModel, emptyFilter, Audience } from './model';
import { VENUE_FEE_LABELS } from './rules';
import { Dict, arr, tsToIso, toDay, num, ageFrom } from './util';

export function mapParticipant(id: string, d: Dict): Participant {
  const status = (d['customerstatus'] ?? 'none') as CustomerStatus;
  // status-conditional subscription window (mirrors the original screen)
  const useLast = status === 'discontinued' || status === 'non active';
  const current = { start: tsToIso(d['subscriptionstart']), end: tsToIso(d['subscriptionend']) };
  const last = { start: tsToIso(d['lastsubscriptionstart']), end: tsToIso(d['lastsubscriptionend']) };
  const sub = useLast ? last : current;
  const consumed = arr(d['consumedproducts']);
  const dob = tsToIso(d['dateofbirth']);
  const purchasevalue = num(d['pp_totalpurchasevalue']);
  const paid = num(d['pp_totalpaid']);
  const journey =
    status === 'active' ? d['activejourney'] : status === 'non active' ? d['lastcompletedjourney'] : status === 'discontinued' ? d['lastsubscribedjourney'] : null;

  return {
    profileid: d['profileid'] ?? id,
    name: d['name'] ?? '(no name)',
    email: d['email'] ?? '',
    phonenumber: d['phonenumber'] != null ? String(d['phonenumber']) : '',
    countrycode: d['countryCode'] ?? d['countrycode'] ?? '',
    registered: d['firebaseuserref'] != null,
    participantmode: d['participantmode'] || 'none',
    customerstatus: status,
    financialstatus: normFinancial(d['financialstatus']),
    activejourney: d['activejourney'] ?? null,
    lastcompletedjourney: d['lastcompletedjourney'] ?? null,
    higherorderpurchase: d['higherorderpurchase'] ?? null,
    activeproduct: arr(d['activeproduct']),
    consumedproducts: consumed,
    unconsumedproducts: arr(d['unconsumedproducts']),
    addons: arr(d['addons']),
    gifts: arr(d['gifts']),
    bonus: arr(d['bonus']),
    tier: arr(d['tier']),
    profiletags: arr(d['profiletags']),
    atccount: num(d['atccount']),
    customersupport: collapseSupport(d['customersupport']),
    remarks: mapRemarks(d['remarks']),
    subscriptionstart: sub.start,
    subscriptionend: sub.end,
    isLastSubscription: useLast,
    currentSubscriptionStart: current.start,
    currentSubscriptionEnd: current.end,
    lastSubscriptionStart: last.start,
    lastSubscriptionEnd: last.end,
    lastpaymentdate: tsToIso(d['lastpaymentdate']),
    purchasedate: tsToIso(d['purchasedate']),
    dateofbirth: dob,
    age: ageFrom(dob),
    onboarded: typeof d['currentjourneyonboarded'] === 'boolean' ? d['currentjourneyonboarded'] : null,
    journey: journey ?? null,
    upcount: consumed.filter((id) => UP_LIVE_PRODUCT_IDS.includes(id)).length,
    cpmcount: consumed.filter((id) => CPM_PRODUCT_IDS.includes(id)).length,
    purchasevalue,
    paid,
    balance: purchasevalue == null ? null : purchasevalue - (paid ?? 0),
    paymentplan: d['paymentplan'] ? String(d['paymentplan']) : null,
    emiStatus: mapEmi(d['financedata']?.['paymentstatus']),
    productevent: d['productevent'] && typeof d['productevent'] === 'object' ? d['productevent'] : {},
    queueevent: d['queueevent'] && typeof d['queueevent'] === 'object' ? d['queueevent'] : {},
    lastevent: null,
    lasteventdate: null,
    subscriptionPurchaseId:
      (status === 'active' ? d['purchaseref']?.id : status === 'non active' ? d['lastsubscribedpurchaseref']?.id : null) ?? null,
    eiflix: arr(d['eiflix']),
    solarvoice: arr(d['solarvoice']),
    generalcontent: arr(d['generalcontent']),
    raw: d,
  };
}

export function normFinancial(v: unknown): FinancialStatus {
  const s = (v ?? '').toString();
  const allowed: FinancialStatus[] = ['regular', 'fully paid', 'locked', 'defaulted', 'late', 'discontinued', 'banned'];
  return allowed.includes(s as FinancialStatus) ? (s as FinancialStatus) : 'none';
}

export function collapseSupport(map: unknown): { status: SupportStatus; category: string | null } {
  if (!map || typeof map !== 'object') return { status: 'none', category: null };
  const tickets = Object.values(map as Dict);
  if (!tickets.length) return { status: 'none', category: null };
  const hasOpen = tickets.some((t: any) => t?.status === 'Open' || t?.status === 'open');
  const first = tickets[0] as any;
  return { status: hasOpen ? 'Open' : 'Closed', category: first?.category ?? null };
}

export function mapRemarks(remarks: unknown): Remark[] {
  if (!Array.isArray(remarks)) return [];
  return remarks.map((r: any) => ({
    date: tsToIso(r?.date) ?? new Date().toISOString(),
    note: r?.note ?? '',
    givenby: r?.givenby ?? '',
  }));
}

export function mapEmi(v: unknown): EmiStatus {
  const s = (v ?? '').toString().toLowerCase();
  if (!s) return 'none';
  if (s.includes('overdue') || s.includes('default') || s.includes('late')) return 'overdue';
  if (s.includes('complete') || s.includes('paid') || s.includes('closed')) return 'completed';
  if (s.includes('regular') || s.includes('active') || s.includes('track') || s.includes('ongoing')) return 'on-track';
  return 'none';
}


export function mapSavedFilter(d: Dict): FilterModel {
  const f = emptyFilter();
  f.customerstatus = arr(d['customerstatus']) as CustomerStatus[];
  f.financialstatus = arr(d['financialstatus']) as FinancialStatus[];
  f.activejourney = arr(d['activejourney']);
  f.lastcompletedjourney = arr(d['lastcompletedjourney']);
  f.activeproduct = arr(d['activeproduct']);
  f.profiletags = arr(d['profiletags']);
  f.tier = arr(d['tier']);
  f.registered = arr(d['registereduser']) as FilterModel['registered'];
  const pi = (d['pifilter'] ?? {}) as Dict;
  f.participantmode = arr(pi['participantmode'] ?? d['participantmode']);
  f.addons = arr(pi['addons'] ?? d['addons']);
  f.gifts = arr(pi['gifts'] ?? d['gifts']);
  f.bonus = arr(pi['bonus'] ?? d['bonus']);
  f.queues = arr(pi['queues']);
  f.customersupport = arr(pi['customersupport']) as SupportStatus[];
  f.journeysegments = arr(pi['journeysegments']);
  // Before count conditions: this screen saved the top-level atccount as a minimum (its docs have a
  // pifilter), analytics saves it as an exact count; upCountMin / cpmCountMin were minimums.
  const atc = num(d['atccount']);
  f.atcCount = countCondition(pi['atcCount']) ?? { op: d['pifilter'] ? 'atLeast' : 'exact', a: atc, b: null };
  f.upCount = countCondition(pi['upCount']) ?? { op: 'atLeast', a: num(pi['upCountMin']), b: null };
  f.cpmCount = countCondition(pi['cpmCount']) ?? { op: 'atLeast', a: num(pi['cpmCountMin']), b: null };
  f.upStatus = arr(pi['upStatus']) as UpStatus[];
  f.ageMin = num(pi['ageMin']);
  f.ageMax = num(pi['ageMax']);
  f.events = arr(pi['events']);
  f.eventStatus = pi['eventStatus'] === 'confirmed' || pi['eventStatus'] === 'requested' ? pi['eventStatus'] : 'attended';
  f.queueStatus = pi['queueStatus'] === 'live' ? 'live' : 'completed';
  f.venuefee = arr(pi['venuefee']).filter((v): v is VenueFeeStatus => v in VENUE_FEE_LABELS);
  f.eventcohorts = arr(pi['eventcohorts']);
  f.eventzones = arr(pi['eventzones']);
  f.childevents = arr(pi['childevents']);
  f.queuestages = arr(pi['queuestages']);
  f.lastevent = arr(pi['lastevent']);
  const lr = (pi['lastEventRange'] ?? {}) as Dict;
  f.lastEventRange = { from: typeof lr['from'] === 'string' ? lr['from'] : null, to: typeof lr['to'] === 'string' ? lr['to'] : null };
  f.exclude = (pi['exclude'] && typeof pi['exclude'] === 'object' ? pi['exclude'] : {}) as FilterModel['exclude'];
  f.subscription = subscriptionFilter(pi['subscription'], d);
  f.productSubscription = productSubscriptionFilter(pi['productSubscription']);
  f.consumed = productRules(pi['consumed']);
  f.unconsumed = productRules(pi['unconsumed']);
  f.consumedMatch = pi['consumedMatch'] === 'any' ? 'any' : 'all';
  f.unconsumedMatch = pi['unconsumedMatch'] === 'any' ? 'any' : 'all';
  return f;
}

// A saved {op, a, b}, or null when the doc predates count conditions.
export function countCondition(x: unknown): CountCondition | null {
  if (!x || typeof x !== 'object') return null;
  const c = x as Dict;
  return { op: isCountOp(c['op']) ? c['op'] : 'atLeast', a: num(c['a']), b: num(c['b']) };
}

// Comparisons saved as 'gte' / 'lte' / 'eq' read as at least / at most / exact.
export function productRules(x: unknown): ProductCountRule[] {
  const legacy: Record<string, CountOp> = { gte: 'atLeast', lte: 'atMost', eq: 'exact' };
  return (Array.isArray(x) ? (x as Dict[]) : [])
    .filter((r) => r && typeof r['productId'] === 'string')
    .map((r) => ({
      productId: r['productId'],
      comparison: legacy[r['comparison']] ?? (isCountOp(r['comparison']) ? r['comparison'] : 'atLeast'),
      count: num(r['count']),
      count2: num(r['count2']),
    }));
}

// pifilter keeps the relation. Older docs (and analytics) only have the start / end ranges, read back
// as "Start between" or, when only the end range is set, "End between".
export function productSubscriptionFilter(saved: unknown): ProductSubscriptionFilter {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Dict;
  const relation = SUBSCRIPTION_RELATIONS.some((r) => r.value === s['relation']) ? (s['relation'] as SubscriptionRelation) : 'startBetween';
  const productId = typeof s['productId'] === 'string' && s['productId'] ? s['productId'] : null;
  return { productId, relation, from: toDay(s['from']), to: toDay(s['to']) };
}

export function subscriptionFilter(saved: unknown, d: Dict): SubscriptionFilter {
  if (saved && typeof saved === 'object') {
    const s = saved as Dict;
    const relation = SUBSCRIPTION_RELATIONS.some((r) => r.value === s['relation']) ? (s['relation'] as SubscriptionRelation) : 'startBetween';
    return { relation, from: toDay(s['from']), to: toDay(s['to']) };
  }
  const start = range(d['subscriptionstart']);
  const end = range(d['subscriptionend']);
  return !start.from && !start.to && (end.from || end.to) ? { relation: 'endBetween', ...end } : { relation: 'startBetween', ...start };
}

// This screen writes subscriptionend only for "End between", so an end range under any other relation
// was saved by analytics, or before relations, next to a start range.
export function legacySubscriptionEnd(d: Dict, f: FilterModel): Audience['legacySubscriptionEnd'] {
  const end = range(d['subscriptionend']);
  return f.subscription.relation !== 'endBetween' && (end.from || end.to) ? end : undefined;
}

export function range(x: unknown): { from: string | null; to: string | null } {
  if (!x || typeof x !== 'object') return { from: null, to: null };
  const r = x as Dict;
  return { from: toDay(r['start']), to: toDay(r['end']) };
}

// ---------- writes (safe set: tags, remarks, audiences, lists) ----------
