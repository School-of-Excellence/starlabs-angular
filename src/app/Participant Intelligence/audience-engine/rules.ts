// The filter rules: which participants a FilterModel selects, given a FilterContext.
// Moved unchanged from participant-intelligence.component.ts (2026-12-11).
// ================================================================================================
// Filter engine
// ================================================================================================
import { Participant, NamedRef, Tag, ReferenceData, CountCondition, ProductCountRule, SubscriptionRelation, SUBSCRIPTION_RELATIONS, SubscriptionFilter, ProductSubscriptionFilter, ProductSubscriptionDoc, EventStatus, VenueFeeStatus, EVENT_DETAIL_GROUPS, NO_ZONE, CHECK_GROUPS, CheckGroup, FilterModel, RuleMatch, emptyFilter, FilterChip } from './model';
import { dayKey, Dict } from './util';

// Pure AND-combination filter over the loaded participants.

// Values of a productId -> ids map, flattened. Map values may be a single id or a list, so they are
// concatenated the way the analytics screen does.
export function mapValues(map: Record<string, string[] | string> | undefined): string[] {
  return map ? ([] as string[]).concat(...Object.values(map)) : [];
}

// The ticked (included) events / queues, each widened to every id with its name.
export function includedEvents(f: FilterModel, ctx: FilterContext): string[] {
  return [...new Set(f.events.flatMap((v) => ctx.eventGroups?.[v] ?? [v]))];
}
export function includedQueues(f: FilterModel, ctx: FilterContext): string[] {
  return [...new Set(f.queues.flatMap((v) => ctx.queueGroups?.[v] ?? [v]))];
}
// Every event the Event section names (included or excluded), widened by name.
export function namedEvents(f: FilterModel, ctx: FilterContext): string[] {
  return [...new Set([...f.events, ...(f.exclude.events ?? [])].flatMap((v) => ctx.eventGroups?.[v] ?? [v]))];
}

// Whether a group's data is loaded. A group that isn't is left out of applyFilters (its chip says
// "fetch to apply"), so ticking never narrows the table to nobody while nothing has been fetched.
export function groupReady(g: CheckGroup, f: FilterModel, ctx: FilterContext): boolean {
  const fetched = (ids: string[]) => ids.length > 0 && ids.every((id) => !!ctx.fetchedEvents?.has(id));
  if (g === 'events') return f.eventStatus === 'attended' || fetched(namedEvents(f, ctx));
  if ((EVENT_DETAIL_GROUPS as readonly string[]).includes(g)) return fetched(includedEvents(f, ctx));
  if (g === 'queues') return !!ctx.queuesLoaded;
  if (g === 'queuestages') return !!ctx.queuesLoaded && f.queueStatus === 'live' && f.queues.length > 0;
  return true;
}

// Event participation request statuses a venue fee is read for (a revoked / unattended one is over)
export const VENUE_FEE_REQUEST_STATUSES = new Set(['requested', 'approved', 'attended']);

export function venueFeeStatus(eligibility: Dict | undefined): VenueFeeStatus {
  if (!eligibility) return 'notpaid';
  if (eligibility['exempted'] === true) return 'exempted';
  return eligibility['venue_fee_paid'] === true ? 'paid' : 'notpaid';
}

// ---- event details: what the Event section's Fetch loads, and the lookups the filters use ----

export interface EventRequestDoc {
  docid: string;
  eventId: string;
  profileid: string;
  status: string;
  arenaeventid: string | null;
}
export interface EventCohortDoc {
  id: string;
  name: string;
  eventId: string | null; // big cohorts.eventref; null when only an arena's eligibility names it
  members: string[];
}
export interface EventZoneDoc {
  id: string;
  name: string;
  eventId: string;
}
export interface ZoneAllocationDoc {
  eventId: string;
  profileid: string;
  zoneId: string;
}
// A sub-event (arena events doc). Owners = participantsproduct holders of its product (status null),
// loaded for child (non-hero) arenas only.
export interface ArenaDoc {
  id: string;
  eventId: string;
  title: string;
  heroevent: boolean;
  productId: string | null;
  eligibility: ArenaEligibility;
  owners: string[];
}
export interface ArenaEligibility {
  journeyid: string[];
  customerstatus: string[];
  cohortid: string[];
  productconsumption: { productid: string; operator: string; count: number }[];
}
export interface EventDetailData {
  eventIds: string[]; // the events this load covers
  requests: EventRequestDoc[];
  eligibility: Record<string, Dict>; // eventparticipationid -> e-ticket eligibility doc
  cohorts: EventCohortDoc[];
  zones: EventZoneDoc[];
  allocations: ZoneAllocationDoc[];
  arenas: ArenaDoc[];
}

export function emptyEventDetails(): EventDetailData {
  return { eventIds: [], requests: [], eligibility: {}, cohorts: [], zones: [], allocations: [], arenas: [] };
}

// Adds a fresh load to what is already loaded; events in the new load replace their old data.
export function mergeEventDetails(old: EventDetailData, next: EventDetailData): EventDetailData {
  const fresh = new Set(next.eventIds);
  const keep = <T extends { eventId: string | null }>(list: T[]) => list.filter((x) => !x.eventId || !fresh.has(x.eventId));
  const cohorts = new Map(keep(old.cohorts).map((c) => [c.id, c]));
  for (const c of next.cohorts) cohorts.set(c.id, c);
  return {
    eventIds: [...new Set([...old.eventIds, ...next.eventIds])],
    requests: [...keep(old.requests), ...next.requests],
    eligibility: { ...old.eligibility, ...next.eligibility },
    cohorts: [...cohorts.values()],
    zones: [...keep(old.zones), ...next.zones],
    allocations: [...keep(old.allocations), ...next.allocations],
    arenas: [...keep(old.arenas), ...next.arenas],
  };
}

// The event funnel's eligibility bucket (product-funnel.participantBucket) for one requester of a
// child sub-event, from their participant metadata doc.
export type ChildBucket = 'eligible' | 'upgrade' | 'addon' | 'continuity' | 'noteligible';
export function childEventBucket(pid: string, meta: Dict | undefined, isOwner: boolean, rules: ArenaEligibility, cohortParticipants: Set<string>): ChildBucket {
  if (!meta) return 'noteligible';
  const journey = meta['activejourney'] ?? meta['lastcompletedjourney'] ?? null;
  const status = meta['customerstatus'] ?? null;
  const consumed: Record<string, number> = {};
  for (const id of Array.isArray(meta['consumedproducts']) ? meta['consumedproducts'] : []) consumed[id] = (consumed[id] ?? 0) + 1;
  const journeyMatch = rules.journeyid.length === 0 || rules.journeyid.includes(journey);
  const cohortMatch = rules.cohortid.length === 0 || cohortParticipants.has(pid);
  const consumptionMatch = rules.productconsumption.every((r) => {
    const n = consumed[r.productid] ?? 0;
    if (r.operator === '==') return n === r.count;
    if (r.operator === '>=') return n >= r.count;
    if (r.operator === '<=') return n <= r.count;
    return false;
  });
  if (status === 'active') {
    if (!consumptionMatch || !cohortMatch) return 'noteligible';
    if (!journeyMatch) return 'upgrade';
    if (!isOwner) return 'addon';
    return 'eligible';
  }
  if (status === 'non active') {
    if (rules.customerstatus.includes('non active') && isOwner) return 'eligible';
    if (journeyMatch) return 'continuity';
    return 'upgrade';
  }
  return 'noteligible';
}

export interface EventDetailLookups {
  requestedByEvent: Record<string, Set<string>>;
  confirmedByEvent: Record<string, Set<string>>;
  venueFeeByEvent: Record<string, Record<string, Set<VenueFeeStatus>>>;
  cohortMembers: Record<string, Set<string>>;
  zoneMembers: Record<string, Set<string>>;
  zonedByEvent: Record<string, Set<string>>;
  childMembers: Record<string, Set<string>>;
}

// Turns the loaded docs into the member sets the filters read. metaById = participant metadata by
// profile id (the funnel's eligibility rules read it).
export function buildEventLookups(data: EventDetailData, metaById: Record<string, Dict>): EventDetailLookups {
  const add = (map: Record<string, Set<string>>, key: string, pid: string) => (map[key] ??= new Set()).add(pid);
  const out: EventDetailLookups = {
    requestedByEvent: {},
    confirmedByEvent: {},
    venueFeeByEvent: {},
    cohortMembers: {},
    zoneMembers: {},
    zonedByEvent: {},
    childMembers: {},
  };
  for (const id of data.eventIds) {
    out.requestedByEvent[id] ??= new Set();
    out.confirmedByEvent[id] ??= new Set();
  }
  const requestsByArena: Record<string, Map<string, EventRequestDoc[]>> = {};
  for (const r of data.requests) {
    if (r.status === 'requested') add(out.requestedByEvent, r.eventId, r.profileid);
    if (r.status === 'approved') add(out.confirmedByEvent, r.eventId, r.profileid);
    if (VENUE_FEE_REQUEST_STATUSES.has(r.status)) {
      const byPid = (out.venueFeeByEvent[r.eventId] ??= {});
      (byPid[r.profileid] ??= new Set()).add(venueFeeStatus(data.eligibility[r.docid]));
    }
    if (r.arenaeventid) {
      const byPid = (requestsByArena[r.arenaeventid] ??= new Map());
      byPid.set(r.profileid, [...(byPid.get(r.profileid) ?? []), r]);
    }
  }
  for (const c of data.cohorts) out.cohortMembers[c.id] = new Set(c.members);
  for (const a of data.allocations) {
    add(out.zoneMembers, a.zoneId, a.profileid);
    add(out.zonedByEvent, a.eventId, a.profileid);
  }
  for (const arena of data.arenas) {
    if (arena.heroevent) continue;
    const owners = new Set(arena.owners);
    const cohortParticipants = new Set(arena.eligibility.cohortid.flatMap((id) => [...(out.cohortMembers[id] ?? [])]));
    const requests = requestsByArena[arena.id] ?? new Map<string, EventRequestDoc[]>();
    const eligible = (out.childMembers[`${arena.id}:eligible`] = new Set());
    const notRequested = (out.childMembers[`${arena.id}:notrequested`] = new Set());
    // as the funnel: a 'requested' request whose bucket is eligible; owners with no request at all
    for (const [pid, reqs] of requests) {
      if (reqs.some((r) => r.status === 'requested') && childEventBucket(pid, metaById[pid], owners.has(pid), arena.eligibility, cohortParticipants) === 'eligible')
        eligible.add(pid);
    }
    for (const pid of owners) if (!requests.has(pid)) notRequested.add(pid);
  }
  return out;
}

// The latest event in productevent, by the event's start day (events with no date come last).
export function lastAttendedEvent(p: Participant, eventDays: Record<string, string | null>): { id: string; day: string | null } | null {
  let best: { id: string; day: string | null } | null = null;
  for (const id of new Set(mapValues(p.productevent))) {
    if (!(id in eventDays)) continue;
    const day = eventDays[id];
    if (!best || (day ?? '') > (best.day ?? '')) best = { id, day };
  }
  return best;
}

// Data that doesn't live on the participant record, used by the event / queue / journey segment filters.
export interface FilterContext {
  fetchedEvents?: Set<string>; // event ids whose requests / details the Event section's Fetch loaded
  requestedByEvent?: Record<string, Set<string>>; // eventId -> profile ids with a 'requested' request
  confirmedByEvent?: Record<string, Set<string>>; // eventId -> profile ids with an approved request
  venueFeeByEvent?: Record<string, Record<string, Set<VenueFeeStatus>>>; // eventId -> pid -> venue fee statuses of their requests
  cohortMembers?: Record<string, Set<string>>; // big cohorts id -> participantidlist
  zoneMembers?: Record<string, Set<string>>; // event zones id -> profile ids allocated to it
  zonedByEvent?: Record<string, Set<string>>; // eventId -> profile ids with any zone allocation
  childMembers?: Record<string, Set<string>>; // `${arenaId}:eligible|notrequested` -> profile ids
  lastEventByPid?: Record<string, { id: string; day: string | null }>; // last attended event (productevent + event dates)
  queuesLoaded?: boolean; // the Queue section's Fetch loaded the tokens
  stageByQueue?: Record<string, Record<string, Set<string>>>; // queueId -> currentstage -> profile ids (active, approved tokens)
  completedByQueue?: Record<string, Set<string>>; // queueId -> profile ids whose active, approved token is at 'Completed'
  liveByQueue?: Record<string, Set<string>>; // queueId -> profile ids whose active, approved token is at any other stage
  segmentMembers?: Record<string, Set<string>>; // journey segment id -> profile ids in its saved list
  eventGroups?: Record<string, string[]>; // event id -> every event id with the same name (nameGroups)
  queueGroups?: Record<string, string[]>; // queue id -> every queue id with the same name
  productSubscriptions?: Record<string, ProductSubscriptionDoc[]>; // productSubscriptionKey -> the docs its query returned (loaded on demand)
}

// Does participant p have value v in a checkbox group?
export function hasValue(p: Participant, f: FilterModel, g: CheckGroup, v: string, ctx: FilterContext): boolean {
  switch (g) {
    case 'registered':
      return v === (p.registered ? 'registered' : 'non-registered');
    case 'customersupport':
      return p.customersupport.status === v;
    case 'upStatus':
      return v === (p.upcount > 0 ? 'returning' : 'new');
    // a ticked event / queue stands for every event / queue with its name
    case 'events': {
      const ids = ctx.eventGroups?.[v] ?? [v];
      if (f.eventStatus === 'confirmed') return ids.some((id) => !!ctx.confirmedByEvent?.[id]?.has(p.profileid));
      if (f.eventStatus === 'requested') return ids.some((id) => !!ctx.requestedByEvent?.[id]?.has(p.profileid));
      const attended = mapValues(p.productevent);
      return ids.some((id) => attended.includes(id));
    }
    case 'queues': {
      const members = f.queueStatus === 'live' ? ctx.liveByQueue : ctx.completedByQueue;
      return (ctx.queueGroups?.[v] ?? [v]).some((id) => !!members?.[id]?.has(p.profileid));
    }
    // venue fee of the person's request(s) for the included events
    case 'venuefee':
      return includedEvents(f, ctx).some((id) => !!ctx.venueFeeByEvent?.[id]?.[p.profileid]?.has(v as VenueFeeStatus));
    case 'eventcohorts':
      return !!ctx.cohortMembers?.[v]?.has(p.profileid);
    case 'eventzones':
      if (v === NO_ZONE) return !includedEvents(f, ctx).some((id) => ctx.zonedByEvent?.[id]?.has(p.profileid));
      return !!ctx.zoneMembers?.[v]?.has(p.profileid);
    case 'childevents':
      return !!ctx.childMembers?.[v]?.has(p.profileid);
    // a live token at the stage in one of the included queues
    case 'queuestages':
      return includedQueues(f, ctx).some((id) => !!ctx.stageByQueue?.[id]?.[v]?.has(p.profileid));
    case 'lastevent': {
      const last = ctx.lastEventByPid?.[p.profileid];
      return !!last && (ctx.eventGroups?.[v] ?? [v]).includes(last.id);
    }
    case 'journeysegments':
      return !!ctx.segmentMembers?.[v]?.has(p.profileid);
    default: {
      const value = p[g];
      return Array.isArray(value) ? value.includes(v) : value === v;
    }
  }
}

// ---- validation: an invalid or incomplete condition is ignored by applyFilters and gets no chip ----

export const isCount = (n: number | null): boolean => n == null || (Number.isInteger(n) && n >= 0);

// Why a count condition can't be applied, or null. Blank isn't an error: the condition is simply off.
export function conditionError(c: CountCondition): string | null {
  if (!isCount(c.a) || (c.op === 'between' && !isCount(c.b))) return 'Use whole numbers, 0 or more.';
  if (c.op !== 'between') return null;
  if ((c.a == null) !== (c.b == null)) return 'Enter both numbers.';
  return c.a != null && c.b != null && c.a > c.b ? 'The first number is larger than the second.' : null;
}

// Filters only when complete and valid; "at least 0" matches everyone, so it counts as off too.
export function conditionActive(c: CountCondition): boolean {
  return c.a != null && (c.op !== 'between' || c.b != null) && !conditionError(c) && !(c.op === 'atLeast' && c.a === 0);
}

export function ruleCondition(r: ProductCountRule): CountCondition {
  return { op: r.comparison, a: r.count, b: r.count2 ?? null };
}

// A product rule applies once it names a product and its condition is active.
export function productRuleActive(r: ProductCountRule): boolean {
  return !!r.productId && conditionActive(ruleCondition(r));
}

export function ageRangeError(min: number | null, max: number | null): string | null {
  if (!isCount(min) || !isCount(max)) return 'Use whole numbers, 0 or more.';
  return min != null && max != null && min > max ? 'Min is larger than max.' : null;
}

export function ageActive(f: FilterModel): boolean {
  return (f.ageMin != null || f.ageMax != null) && !ageRangeError(f.ageMin, f.ageMax);
}

export function subscriptionFilterError(s: SubscriptionFilter): string | null {
  return s.from && s.to && s.from > s.to ? 'The start date is after the end date.' : null;
}

export function subscriptionActive(s: SubscriptionFilter): boolean {
  return !!(s.from || s.to) && !subscriptionFilterError(s);
}

export function productSubscriptionActive(s: ProductSubscriptionFilter): boolean {
  return !!s.productId && subscriptionActive(s);
}

export function lastEventRangeError(f: FilterModel): string | null {
  const r = f.lastEventRange;
  return r.from && r.to && r.from > r.to ? 'The start date is after the end date.' : null;
}

export function lastEventRangeActive(f: FilterModel): boolean {
  return !!(f.lastEventRange.from || f.lastEventRange.to) && !lastEventRangeError(f);
}

// Anything entered in the rail, including input the engine ignores (a reversed range, a half-filled
// "Is between", a rule without a number) and a changed switch, so Reset can clear it. The top search
// has its own clear. Checked field by field: cycling an option off leaves an empty exclude list behind.
export function filterTouched(f: FilterModel): boolean {
  const blank = emptyFilter();
  const cond = (c: CountCondition) => c.op !== blank.atcCount.op || c.a != null || c.b != null;
  return (
    CHECK_GROUPS.some((g) => (f[g] as string[]).length || f.exclude[g]?.length) ||
    cond(f.atcCount) ||
    cond(f.upCount) ||
    cond(f.cpmCount) ||
    f.ageMin != null ||
    f.ageMax != null ||
    !!f.subscription.from ||
    !!f.subscription.to ||
    f.subscription.relation !== blank.subscription.relation ||
    !!f.productSubscription.productId ||
    !!f.productSubscription.from ||
    !!f.productSubscription.to ||
    f.productSubscription.relation !== blank.productSubscription.relation ||
    f.eventStatus !== blank.eventStatus ||
    f.queueStatus !== blank.queueStatus ||
    !!f.lastEventRange.from ||
    !!f.lastEventRange.to ||
    f.consumed.length > 0 ||
    f.unconsumed.length > 0 ||
    f.consumedMatch !== blank.consumedMatch ||
    f.unconsumedMatch !== blank.unconsumedMatch
  );
}

// ---- matching ----

// A missing value (e.g. no atccount) never matches an active condition.
export function matchesCount(value: number | null, c: CountCondition): boolean {
  if (value == null) return false;
  const a = c.a ?? 0;
  switch (c.op) {
    case 'atLeast':
      return value >= a;
    case 'atMost':
      return value <= a;
    case 'exact':
      return value === a;
    case 'between':
      return value >= a && value <= (c.b ?? a);
  }
}

// How many times the product appears in the participant's consumed / unconsumed list.
export function matchesProductCount(products: string[], rule: ProductCountRule): boolean {
  return matchesCount(products.filter((id) => id === rule.productId).length, ruleCondition(rule));
}

// The active rules of one kind, AND'd ('all') or OR'd ('any'). No active rule never narrows.
export function matchesRules(products: string[], rules: ProductCountRule[], match: RuleMatch): boolean {
  if (!rules.length) return true;
  return match === 'any' ? rules.some((r) => matchesProductCount(products, r)) : rules.every((r) => matchesProductCount(products, r));
}

// Local calendar day as yyyy-mm-dd: subscription dates compare by day, not by time of day. A bare day
// string is kept as it is; new Date() would read it as UTC midnight, the previous day west of UTC.

// How the participant's subscription (S, E) relates to the From–To range, by day and inclusive.
// A missing date never matches; an open side of the range is unbounded.
export function matchesSubscription(p: Participant, s: SubscriptionFilter): boolean {
  return matchesWindow(dayKey(p.subscriptionstart), dayKey(p.subscriptionend), s);
}

// The same relations on any start / end days (a participant's subscription, or one product doc).
export function matchesWindow(start: string | null, end: string | null, s: SubscriptionFilter): boolean {
  const from = s.from ?? '0000-01-01';
  const to = s.to ?? '9999-12-31';
  const inRange = (day: string) => from <= day && day <= to;
  if (s.relation === 'startBetween') return !!start && inRange(start);
  if (s.relation === 'endBetween') return !!end && inRange(end);
  if (!start || !end) return false;
  switch (s.relation) {
    case 'within':
      return inRange(start) && inRange(end);
    case 'startInEndAfter':
      return inRange(start) && end > to;
    case 'startBeforeEndIn':
      return start < from && inRange(end);
    case 'throughout':
      return start <= from && end >= to;
    case 'anyTime':
      return start <= to && end >= from;
    case 'notActive':
      return end < from || start > to;
  }
}

// The participantsproduct docs a product subscription filter needs are fetched with the range in the
// query, so only docs near it are downloaded. Firestore takes a range on one field here (productref ==
// plus subscriptionstart or subscriptionend, each with its own composite index); the other condition
// is checked afterwards by productSubscriptionMembers, so a loose bound never changes the result.
// Bounds are local days: from = 00:00 that day, to = the end of that day.
export interface ProductSubscriptionQuery {
  field: 'subscriptionstart' | 'subscriptionend' | null; // null = every doc of the product
  min: Date | null;
  max: Date | null;
  empty?: boolean; // the relation can match nobody (e.g. "Active throughout" with no From)
}

export const dayStart = (day: string): Date => new Date(`${day}T00:00:00`);
export const dayEnd = (day: string): Date => new Date(`${day}T23:59:59.999`);

export function productSubscriptionQuery(s: SubscriptionFilter): ProductSubscriptionQuery {
  const min = s.from ? dayStart(s.from) : null;
  const max = s.to ? dayEnd(s.to) : null;
  switch (s.relation) {
    case 'startBetween':
    case 'within':
    case 'startInEndAfter':
      return { field: 'subscriptionstart', min, max };
    case 'endBetween':
    case 'startBeforeEndIn':
      return { field: 'subscriptionend', min, max };
    case 'throughout': // start on or before From (end after To is checked afterwards)
      return s.from ? { field: 'subscriptionstart', min: null, max: dayEnd(s.from) } : { field: null, min: null, max: null, empty: true };
    case 'anyTime': // ends on or after From, or (no From) starts on or before To
      return s.from ? { field: 'subscriptionend', min, max: null } : { field: 'subscriptionstart', min: null, max };
    case 'notActive': // has to see every doc to know none is active
      return { field: null, min: null, max: null };
  }
}

// options whose query can still return most of a product's docs
export const HEAVY_PRODUCT_RELATIONS = new Set<SubscriptionRelation>(['throughout', 'anyTime', 'notActive']);

// one cache entry per product + relation + range
export function productSubscriptionKey(s: ProductSubscriptionFilter): string {
  return [s.productId, s.relation, s.from ?? '', s.to ?? ''].join('|');
}

// Profile ids whose docs for the product fit the window — a Set, so someone holding the product more
// than once counts once. Any matching doc is enough, except "Not active in the range": there no doc
// may be active in it (an expired copy must not match someone whose current one is active).
export function productSubscriptionMembers(docs: ProductSubscriptionDoc[], s: SubscriptionFilter): Set<string> {
  if (s.relation !== 'notActive') return new Set(docs.filter((d) => matchesWindow(d.start, d.end, s)).map((d) => d.profileid));
  const dated = new Set(docs.filter((d) => d.start && d.end).map((d) => d.profileid));
  const active = productSubscriptionMembers(docs, { ...s, relation: 'anyTime' });
  return new Set([...dated].filter((id) => !active.has(id)));
}

export function matchesSearch(p: Participant, term: string): boolean {
  if (!term.trim()) return true;
  const t = term.trim().toLowerCase();
  return (
    p.name.toLowerCase().includes(t) ||
    p.email.toLowerCase().includes(t) ||
    p.phonenumber.includes(t) ||
    p.profileid.toLowerCase().includes(t)
  );
}

// Checkbox groups: included values are OR'd, excluded values remove matches. Then the count, age,
// date and product-count rules that are active are AND'd on top.
export function applyFilters(participants: Participant[], f: FilterModel, ctx: FilterContext = {}): Participant[] {
  const groups = CHECK_GROUPS.map((g) => ({ g, inc: f[g] as string[], exc: f.exclude[g] ?? [] })).filter(
    (x) => (x.inc.length || x.exc.length) && groupReady(x.g, f, ctx)
  );
  const lastRange = lastEventRangeActive(f) ? f.lastEventRange : null;
  const counts = [
    { value: (p: Participant) => p.atccount, c: f.atcCount },
    { value: (p: Participant) => p.upcount, c: f.upCount },
    { value: (p: Participant) => p.cpmcount, c: f.cpmCount },
  ].filter((x) => conditionActive(x.c));
  const age = ageActive(f);
  const subscription = subscriptionActive(f.subscription);
  const ps = f.productSubscription;
  // not fetched yet = not applied (its chip says "fetch to apply"), like the event and queue groups
  const psDocs = productSubscriptionActive(ps) ? ctx.productSubscriptions?.[productSubscriptionKey(ps)] : undefined;
  const productSub = psDocs ? productSubscriptionMembers(psDocs, ps) : null;
  const consumed = f.consumed.filter(productRuleActive);
  const unconsumed = f.unconsumed.filter(productRuleActive);
  return participants.filter((p) => {
    if (!matchesSearch(p, f.search)) return false;
    for (const { g, inc, exc } of groups) {
      if (inc.length && !inc.some((v) => hasValue(p, f, g, v, ctx))) return false;
      if (exc.some((v) => hasValue(p, f, g, v, ctx))) return false;
    }
    for (const { value, c } of counts) if (!matchesCount(value(p), c)) return false;
    if (age) {
      if (p.age == null) return false;
      if (f.ageMin != null && p.age < f.ageMin) return false;
      if (f.ageMax != null && p.age > f.ageMax) return false;
    }
    if (subscription && !matchesSubscription(p, f.subscription)) return false;
    if (productSub && !productSub.has(p.profileid)) return false;
    if (lastRange) {
      const day = ctx.lastEventByPid?.[p.profileid]?.day ?? null;
      if (!day || (lastRange.from && day < lastRange.from) || (lastRange.to && day > lastRange.to)) return false;
    }
    if (!matchesRules(p.consumedproducts, consumed, f.consumedMatch)) return false;
    if (!matchesRules(p.unconsumedproducts, unconsumed, f.unconsumedMatch)) return false;
    return true;
  });
}

export function describeCondition(c: CountCondition): string {
  switch (c.op) {
    case 'atLeast':
      return `at least ${c.a}`;
    case 'atMost':
      return `at most ${c.a}`;
    case 'exact':
      return `exactly ${c.a}`;
    case 'between':
      return `between ${c.a} and ${c.b}`;
  }
}

export const formatDay = (day: string): string =>
  new Date(`${day}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

// Events / queues that share a name are one filter option. Maps every id to all the ids with its
// name (trimmed, case-insensitive), in list order; the first (newest) id is the option's value.
export function nameGroups(items: NamedRef[]): Record<string, string[]> {
  const byName = new Map<string, string[]>();
  for (const { id, name } of items) {
    const key = String(name).trim().toLowerCase();
    const ids = byName.get(key);
    ids ? ids.push(id) : byName.set(key, [id]);
  }
  const out: Record<string, string[]> = {};
  for (const ids of byName.values()) for (const id of ids) out[id] = ids;
  return out;
}

// The option value an id is ticked under: the first id with its name (the id itself when unknown).
export const canonicalId = (groups: Record<string, string[]>, id: string): string => groups[id]?.[0] ?? id;

export const EVENT_STATUS_CHIP: Record<EventStatus, string> = { attended: 'Attended', requested: 'Requested for', confirmed: 'Confirmed for' };
export const VENUE_FEE_LABELS: Record<VenueFeeStatus, string> = { paid: 'Paid', notpaid: 'Not paid', exempted: 'Exempted' };

// A From–To day range in words; a missing side is open.
export function describeRange(from: string | null, to: string | null): string {
  if (from && to) return `${formatDay(from)} – ${formatDay(to)}`;
  return from ? `from ${formatDay(from)}` : `until ${formatDay(to ?? '')}`;
}

// Builds the removable pills shown above the table from the current filter model. Conditions that
// applyFilters ignores (invalid, incomplete, no-op) get no pill.
// names = labels of options that aren't in ReferenceData (fetched cohorts, zones, child sub-events);
// ctx, when given, marks a chip whose data isn't fetched yet.
export function deriveChips(f: FilterModel, ref: ReferenceData, names: Record<string, string> = {}, ctx?: FilterContext): FilterChip[] {
  const chips: FilterChip[] = [];
  const journeyName = (id: string) => ref.journeys.find((j) => j.id === id)?.name ?? id;
  const productName = (id: string) => ref.products.find((p) => p.id === id)?.name ?? id;
  const tierName = (id: string) => ref.tiers.find((t) => t.id === id)?.name ?? id;
  const tagName = (id: string) => ref.tags.find((t) => t.id === id)?.name ?? id;
  const eventName = (id: string) => ref.events.find((e) => e.id === id)?.name ?? id;
  const queueName = (id: string) => ref.queues.find((q) => q.id === id)?.name ?? id;
  const segmentName = (id: string) => ref.journeySegments.find((s) => s.id === id)?.name ?? id;

  const addEach = (group: CheckGroup, values: string[], prefix: string, fmt: (v: string) => string = (v) => v) => {
    const pending = ctx && !groupReady(group, f, ctx) ? ' (fetch to apply)' : '';
    for (const v of values) chips.push({ group, value: v, label: `${prefix}: ${fmt(v)}${pending}` });
    for (const v of f.exclude[group] ?? []) chips.push({ group, value: v, label: `${prefix}: not ${fmt(v)}${pending}`, exclude: true });
  };
  const named = (v: string) => names[v] ?? v;

  addEach('customerstatus', f.customerstatus, 'Status');
  addEach('financialstatus', f.financialstatus, 'Financial');
  addEach('participantmode', f.participantmode, 'Mode', (v) => (v === 'none' ? 'None' : v));
  addEach('activejourney', f.activejourney, 'Journey', journeyName);
  addEach('lastcompletedjourney', f.lastcompletedjourney, 'Completed', journeyName);
  addEach('journeysegments', f.journeysegments, 'Journey segment', segmentName);
  addEach('activeproduct', f.activeproduct, 'Product', productName);
  addEach('addons', f.addons, 'Add-on', productName);
  addEach('gifts', f.gifts, 'Gift', productName);
  addEach('bonus', f.bonus, 'Bonus', productName);
  addEach('events', f.events, EVENT_STATUS_CHIP[f.eventStatus], eventName);
  addEach('venuefee', f.venuefee, 'Venue fee', (v) => VENUE_FEE_LABELS[v as VenueFeeStatus] ?? v);
  addEach('eventcohorts', f.eventcohorts, 'Event cohort', named);
  addEach('eventzones', f.eventzones, 'Zone', (v) => (v === NO_ZONE ? 'No zone' : named(v)));
  addEach('childevents', f.childevents, 'Child event', named);
  addEach('queues', f.queues, f.queueStatus === 'live' ? 'Live in queue' : 'Completed queue', queueName);
  addEach('queuestages', f.queuestages, 'Queue stage');
  addEach('lastevent', f.lastevent, 'Last event', eventName);
  if (lastEventRangeActive(f)) chips.push({ group: 'lastEventRange', value: '', label: `Last event: ${describeRange(f.lastEventRange.from, f.lastEventRange.to)}` });
  addEach('tier', f.tier, 'Tier', tierName);
  addEach('profiletags', f.profiletags, 'Tag', tagName);
  addEach('registered', f.registered, 'Registered');
  addEach('customersupport', f.customersupport, 'Support');
  addEach('upStatus', f.upStatus, 'uP!', (v) => (v === 'new' ? 'New' : 'Already attended'));

  const addCount = (group: 'atcCount' | 'upCount' | 'cpmCount', label: string) => {
    if (conditionActive(f[group])) chips.push({ group, value: '', label: `${label}: ${describeCondition(f[group])}` });
  };
  addCount('atcCount', 'ATC count');
  addCount('upCount', 'uP! count');
  addCount('cpmCount', 'CPM count');

  if (ageActive(f)) {
    const age =
      f.ageMin != null && f.ageMax != null ? `${f.ageMin}–${f.ageMax}` : f.ageMin != null ? `${f.ageMin} or older` : `${f.ageMax} or younger`;
    chips.push({ group: 'ageMin', value: '', label: `Age: ${age}` });
  }

  const s = f.subscription;
  if (subscriptionActive(s)) {
    const relation = SUBSCRIPTION_RELATIONS.find((r) => r.value === s.relation)?.label ?? s.relation;
    chips.push({ group: 'subscription', value: '', label: `Subscription · ${relation}: ${describeRange(s.from, s.to)}` });
  }
  const ps = f.productSubscription;
  if (productSubscriptionActive(ps)) {
    const relation = SUBSCRIPTION_RELATIONS.find((r) => r.value === ps.relation)?.label ?? ps.relation;
    const waiting = ctx && !ctx.productSubscriptions?.[productSubscriptionKey(ps)] ? ' (fetch to apply)' : '';
    chips.push({ group: 'productSubscription', value: '', label: `${productName(ps.productId!)} · ${relation}: ${describeRange(ps.from, ps.to)}${waiting}` });
  }

  // value = the rule's index, so two rules on the same product are removed one at a time
  // with "any" and more than one active rule, each chip says it is one of several alternatives
  const addRules = (group: 'consumed' | 'unconsumed', prefix: string) => {
    const any = (group === 'consumed' ? f.consumedMatch : f.unconsumedMatch) === 'any' && f[group].filter(productRuleActive).length > 1;
    f[group].forEach((r, i) => {
      if (productRuleActive(r))
        chips.push({ group, value: String(i), label: `${prefix}${any ? ' (any)' : ''} ${productName(r.productId)}: ${describeCondition(ruleCondition(r))}` });
    });
  };
  addRules('consumed', 'Consumed');
  addRules('unconsumed', 'Unconsumed');

  return chips;
}

// What a filter actually applies, independent of order: tells whether a loaded saved filter was
// modified. Search, switched-off conditions and an event / queue switch with nothing ticked don't count.
export function filterSignature(f: FilterModel): string {
  const sorted = (values: string[] = []) => [...values].sort();
  const cond = (c: CountCondition) => (conditionActive(c) ? [c.op, c.a, c.op === 'between' ? c.b : null] : null);
  const rules = (list: ProductCountRule[]) =>
    list
      .filter(productRuleActive)
      .map((r) => JSON.stringify([r.productId, cond(ruleCondition(r))]))
      .sort();
  const s = f.subscription;
  return JSON.stringify([
    CHECK_GROUPS.map((g) => [sorted(f[g] as string[]), sorted(f.exclude[g])]),
    f.events.length || f.exclude.events?.length ? f.eventStatus : null,
    f.queues.length || f.exclude.queues?.length ? f.queueStatus : null,
    lastEventRangeActive(f) ? [f.lastEventRange.from, f.lastEventRange.to] : null,
    [cond(f.atcCount), cond(f.upCount), cond(f.cpmCount)],
    ageActive(f) ? [f.ageMin, f.ageMax] : null,
    subscriptionActive(s) ? [s.relation, s.from, s.to] : null,
    productSubscriptionActive(f.productSubscription)
      ? [f.productSubscription.productId, f.productSubscription.relation, f.productSubscription.from, f.productSubscription.to]
      : null,
    rules(f.consumed),
    rules(f.unconsumed),
    // the match mode only changes the result once two rules of the kind apply
    f.consumed.filter(productRuleActive).length > 1 ? f.consumedMatch : null,
    f.unconsumed.filter(productRuleActive).length > 1 ? f.unconsumedMatch : null,
  ]);
}

// What updating a saved filter changes, by chip label: kept, added (only in after), removed (only in before).
export interface FilterDiff {
  kept: string[];
  added: string[];
  removed: string[];
}

export function filterDiff(before: string[], after: string[]): FilterDiff {
  const b = new Set(before);
  const a = new Set(after);
  return { kept: before.filter((l) => a.has(l)), added: after.filter((l) => !b.has(l)), removed: before.filter((l) => !a.has(l)) };
}

// Pipelines view: 'all' = everyone in each pipeline, 'every' = only names in every pipeline,
// 'notEvery' = names in some pipelines but missing from at least one (each still under the ones it's in).
export type PipelineMatch = 'all' | 'every' | 'notEvery';

export function pipelineColumns<T extends { profileid: string }>(members: T[][], mode: PipelineMatch): T[][] {
  if (mode === 'all' || !members.length) return members;
  const seen = new Map<string, number>();
  for (const list of members) for (const id of new Set(list.map((p) => p.profileid))) seen.set(id, (seen.get(id) ?? 0) + 1);
  const inEvery = (p: T) => seen.get(p.profileid) === members.length;
  return members.map((list) => list.filter((p) => (mode === 'every' ? inEvery(p) : !inEvery(p))));
}

// The pipelines view's unique-name list ("in every" / "not in every"): each person once, with the
// pipelines they are in, A–Z. cols are the pipelines after pipelineColumns.
export function uniquePipelineNames<T extends { profileid: string; name: string }>(
  cols: { name: string; people: T[] }[]
): { person: T; pipelines: string[] }[] {
  const byId = new Map<string, { person: T; pipelines: string[] }>();
  for (const col of cols) {
    for (const p of col.people) {
      const row = byId.get(p.profileid) ?? { person: p, pipelines: [] };
      if (!row.pipelines.includes(col.name)) row.pipelines.push(col.name);
      byId.set(p.profileid, row);
    }
  }
  return [...byId.values()].sort((a, b) => a.person.name.localeCompare(b.person.name, undefined, { sensitivity: 'base', numeric: true }));
}

// id -> name lookup for a reference list.
export function toNameMap(items: { id: string; name: string }[]): Record<string, string> {
  const m: Record<string, string> = {};
  for (const i of items) m[i.id] = i.name;
  return m;
}
