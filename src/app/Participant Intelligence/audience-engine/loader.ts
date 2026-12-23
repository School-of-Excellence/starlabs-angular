// Every Firestore read the filter needs, written against AudienceDb so it runs in Angular and in
// Cloud Functions alike. Ported from ParticipantDataService (participant-intelligence.component.ts,
// 2026-12-11) with the same collections, clauses, fallbacks and mapping; only the SDK calls changed.
import type { AudienceDb, Row } from './db-port';
import { DatedRef, JourneySegment, NamedRef, Participant, ProductSubscriptionDoc, ProductSubscriptionFilter, ReferenceData, Tag } from './model';
import { EventCohortDoc, EventDetailData, emptyEventDetails, productSubscriptionQuery } from './rules';
import { mapParticipant } from './mapping';
import { Dict, arr, dayKey, toDay, toProductSubscriptionDocs, tsToIso } from './util';

// queueId -> profile ids with an active, approved queue token, by whether the token's stage is 'Completed'.
export interface QueueMembers {
  completed: Record<string, string[]>;
  live: Record<string, string[]>;
  byStage: Record<string, Record<string, string[]>>; // queueId -> currentstage -> profile ids (live tokens)
}

export function emptyQueueMembers(): QueueMembers {
  return { completed: {}, live: {}, byStage: {} };
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// ---------- reference data (option lists, event dates, segments) ----------

export async function loadReference(db: AudienceDb): Promise<ReferenceData> {
  const col = (name: string) => db.all(name).catch(() => null);
  const [journeys, products, modes, tiers, tags, events, queues, segmentConfigs, segmentLists, queueProducts] = await Promise.all([
    col('journey'),
    col('products'),
    col('modes'),
    col('tier'),
    col('participant tags'),
    col('event collection'),
    col('queue generation'),
    col('segmentboardconfig'),
    col('segmentboardlist'),
    db.where('arena events', [['type', '==', 'queue']]).catch(() => null),
  ]);
  const named = (rows: Row[] | null, field: string): NamedRef[] => (rows ? rows.map((d) => ({ id: d.id, name: d.data[field] ?? d.id })) : []);
  // event / queue names repeat, so options are listed by name, then newest first
  const dated = (rows: Row[] | null, nameField: string, dateField: string): DatedRef[] =>
    (rows ?? [])
      .map((d) => ({ id: d.id, name: d.data[nameField] ?? d.id, date: tsToIso(d.data[dateField]) }))
      .sort((a: DatedRef, b: DatedRef) => String(a.name).localeCompare(String(b.name)) || (b.date ?? '').localeCompare(a.date ?? ''));
  const tagList: Tag[] = tags
    ? tags.map((d) => ({ id: d.id, name: d.data['name'] ?? d.id, tagsfor: arr(d.data['tagsfor']), isActive: d.data['isActive'] !== false }))
    : [];
  return {
    journeys: named(journeys, 'journey'),
    products: products ? products.map((d) => ({ id: d.id, name: d.data['product'] ?? d.id, type: d.data['type'] ?? null })) : [],
    // participant metadata stores the mode NAME, so the name is also the id
    modes: modes ? [...new Set<string>(modes.map((d) => String(d.data['mode'] ?? '')).filter(Boolean))].map((m) => ({ id: m, name: m })) : [],
    tiers: named(tiers, 'tier'),
    tags: tagList,
    events: dated(events, 'name', 'start_date'),
    queues: dated(queues, 'queuename', 'created').map((q) => ({ ...q, stages: queueStages(queues, q.id) })),
    journeySegments: journeySegments(segmentConfigs, segmentLists),
    queueProductIds: queueProductIds(queueProducts),
  };
}

// queue generation.stages as stored (stage names, in order)
function queueStages(rows: Row[] | null, id: string): string[] {
  const d = rows?.find((x) => x.id === id);
  return d ? arr(d.data['stages']) : [];
}

// Products on a queue that is ongoing or upcoming: arena events of type 'queue', not deleted, whose
// end day is today or later (the start can be past or future). Dates are checked here, so the query
// needs no composite index.
export function queueProductIds(rows: Row[] | null): string[] {
  const today = dayKey(new Date()) ?? '';
  const ids = new Set<string>();
  for (const d of rows ?? []) {
    const end = toDay(d.data['enddate']);
    const id = d.data['productref']?.id;
    if (d.data['delete'] !== true && id && end && end >= today) ids.add(id);
  }
  return [...ids];
}

// Live segment board segments in board order (as the segment board), each with its saved member list.
// Archived and inactive segments are left out: the board places no one in an inactive segment, even
// though its segmentboardlist doc can still hold the last refreshed list.
function journeySegments(configs: Row[] | null, lists: Row[] | null): JourneySegment[] {
  if (!configs) return [];
  const saved = new Map<string, Dict>();
  for (const d of lists ?? []) saved.set(d.data['segmentid'] ?? d.id, d.data);
  return configs
    .map((d) => ({ id: d.id, data: d.data }))
    .filter(({ data }) => !data['archived'] && data['status'] !== 'inactive')
    .sort(
      (a, b) =>
        (a.data['displayIndex'] ?? 1e9) - (b.data['displayIndex'] ?? 1e9) || String(a.data['name'] ?? '').localeCompare(String(b.data['name'] ?? ''))
    )
    .map(({ id, data }) => {
      const list = saved.get(id);
      return { id, name: data['name'] ?? id, profileIds: arr(list?.['profilelist']), lastupdated: tsToIso(list?.['lastupdated']) };
    });
}

// ---------- participants ----------

// Every participant metadata doc that has a name (orderBy('name') leaves the others out, as the screen
// always has), in name order.
export async function loadParticipants(db: AudienceDb): Promise<Participant[]> {
  const rows = await db.where('participant metadata', [], 'name');
  return rows.map((d) => mapParticipant(d.id, d.data));
}

// ---------- queue tokens ----------

// Active + approved queue tokens (as analytics), queueId -> profile ids, split by stage: currentstage
// 'Completed' finished the queue (as analytics' Queue Event checklist), any other stage is still live.
export async function loadQueueTokens(db: AudienceDb): Promise<QueueMembers> {
  const rows = await db.where('queue_token', [
    ['stagestatus', '==', 'Approved'],
    ['tokenstatus', '==', 'Active'],
  ]);
  const out = emptyQueueMembers();
  for (const d of rows) {
    const data = d.data;
    const queueId = data['queueref']?.id;
    const completed = data['currentstage'] === 'Completed';
    const byQueue = completed ? out.completed : out.live;
    if (!queueId || !data['profile_id']) continue;
    (byQueue[queueId] ??= []).push(data['profile_id']);
    if (!completed && data['currentstage']) ((out.byStage[queueId] ??= {})[data['currentstage']] ??= []).push(data['profile_id']);
  }
  return out;
}

// ---------- product subscription ----------

// The product's participantsproduct docs near the filter's range (productSubscriptionQuery), minus
// cancelled / shifted. Needs the (productref, subscriptionstart) / (productref, subscriptionend)
// composite indexes; without them Firestore rejects it with failed-precondition.
export async function loadProductSubscriptions(db: AudienceDb, s: ProductSubscriptionFilter): Promise<ProductSubscriptionDoc[]> {
  const plan = productSubscriptionQuery(s);
  if (plan.empty || !s.productId) return [];
  const clauses: [string, '==' | '>=' | '<=', unknown][] = [['productref', '==', db.ref('products', s.productId)]];
  if (plan.field && plan.min) clauses.push([plan.field, '>=', plan.min]);
  if (plan.field && plan.max) clauses.push([plan.field, '<=', plan.max]);
  const rows = await db.where('participantsproduct', clauses);
  return toProductSubscriptionDocs(rows.map((d) => d.data));
}

// ---------- event details ----------

// Everything the Event section's Fetch needs for the given events, read-only. `in` takes at most 30
// values. Child (non-hero) sub-events also get their product's holders (participantsproduct,
// status null), as the event funnel's "potential".
export async function loadEventDetails(db: AudienceDb, eventIds: string[]): Promise<EventDetailData> {
  const out = emptyEventDetails();
  out.eventIds = [...eventIds];
  const groups = chunk(eventIds, 30);
  const each = (name: string, field: string, value: (ids: string[]) => unknown[]) =>
    Promise.all(groups.map((ids) => db.where(name, [[field, 'in', value(ids)]])));
  const refs = (ids: string[]) => ids.map((id) => db.ref('event collection', id));
  const [requestRows, eligibilityRows, cohortRows, zoneRows, allocationRows, arenaRows] = await Promise.all([
    each('event participation request', 'eventref', refs),
    each('e-ticket eligibility', 'eventid', (ids) => ids),
    each('big cohorts', 'eventref', refs),
    each('event zones', 'eventref', refs),
    each('event participant zones', 'eventref', refs),
    each('arena events', 'eventref', refs),
  ]);
  const flat = (rows: Row[][]) => rows.flat();
  for (const d of flat(requestRows)) {
    const x = d.data;
    const eventId = x['eventref']?.id;
    if (!eventId || typeof x['profileid'] !== 'string' || !x['profileid']) continue;
    out.requests.push({ docid: x['docid'] ?? d.id, eventId, profileid: x['profileid'], status: String(x['status'] ?? ''), arenaeventid: x['arenaeventid'] ?? null });
  }
  for (const d of flat(eligibilityRows)) {
    const x = d.data;
    if (x['eventparticipationid']) out.eligibility[x['eventparticipationid']] = x;
  }
  const cohort = (id: string, x: Dict): EventCohortDoc => ({ id, name: x['name'] ?? id, eventId: x['eventref']?.id ?? null, members: arr(x['participantidlist']) });
  for (const d of flat(cohortRows)) out.cohorts.push(cohort(d.id, d.data));
  for (const d of flat(zoneRows)) {
    const x = d.data;
    if (x['eventref']?.id) out.zones.push({ id: d.id, name: x['zonename'] ?? d.id, eventId: x['eventref'].id });
  }
  for (const d of flat(allocationRows)) {
    const x = d.data;
    if (x['eventref']?.id && x['profileid'] && x['selectedzone']) out.allocations.push({ eventId: x['eventref'].id, profileid: x['profileid'], zoneId: x['selectedzone'] });
  }
  const productRefs = new Map<string, unknown>(); // arena id -> its productref as stored
  for (const d of flat(arenaRows)) {
    const x = d.data;
    if (x['delete'] === true || !x['eventref']?.id) continue;
    if (x['productref']) productRefs.set(x['docid'] ?? d.id, x['productref']);
    const e = (x['eligibility'] ?? {}) as Dict;
    out.arenas.push({
      id: x['docid'] ?? d.id,
      eventId: x['eventref'].id,
      title: x['title'] ?? x['eventname'] ?? d.id,
      heroevent: x['heroevent'] === true,
      productId: x['productref']?.id ?? null,
      eligibility: {
        journeyid: arr(e['journeyid']),
        customerstatus: arr(e['customerstatus']),
        cohortid: arr(e['cohortid']),
        productconsumption: Array.isArray(e['productconsumption'])
          ? e['productconsumption'].map((r: Dict) => ({ productid: String(r?.['productid'] ?? ''), operator: String(r?.['operator'] ?? ''), count: Number(r?.['count'] ?? 0) }))
          : [],
      },
      owners: [],
    });
  }
  // cohorts an arena's eligibility names but that aren't tied to the event by eventref
  const known = new Set(out.cohorts.map((c) => c.id));
  const extra = [...new Set(out.arenas.flatMap((a) => a.eligibility.cohortid))].filter((id) => !known.has(id));
  const children = out.arenas.filter((a) => !a.heroevent && a.productId);
  const [extraRows, ownerRows] = await Promise.all([
    Promise.all(chunk(extra, 30).map((ids) => db.where('big cohorts', [['docid', 'in', ids]]))),
    Promise.all(
      children.map((a) =>
        db.where('participantsproduct', [
          ['productref', '==', productRefs.get(a.id)],
          ['status', '==', null],
        ])
      )
    ),
  ]);
  for (const d of flat(extraRows)) out.cohorts.push({ ...cohort(d.id, d.data), eventId: null });
  children.forEach((a, i) => {
    a.owners = [...new Set(ownerRows[i].map((d) => d.data['profileid']).filter((x): x is string => typeof x === 'string' && !!x))];
  });
  return out;
}
