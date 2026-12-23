// Turns loaded data into the FilterContext the rules read, plus the two decisions every caller needs:
// which extra data a filter needs (requiredLoads) and which of its parts could not be applied
// (notApplied). The Participant Intelligence store and resolveAudience both build their context
// with these functions, so the screen and the server can't drift apart.
import { FilterModel, Participant, ProductSubscriptionDoc, ReferenceData, CHECK_GROUPS, CheckGroup, EVENT_DETAIL_GROUPS } from './model';
import {
  EventDetailData,
  EventDetailLookups,
  FilterContext,
  buildEventLookups,
  canonicalId,
  groupReady,
  lastAttendedEvent,
  nameGroups,
  namedEvents,
  productSubscriptionActive,
  productSubscriptionKey,
} from './rules';
import type { QueueMembers } from './loader';
import { Dict, dayKey } from './util';

export const toSets = (byId: Record<string, string[]>): Record<string, Set<string>> =>
  Object.fromEntries(Object.entries(byId).map(([id, ids]) => [id, new Set(ids)]));

// Each row's last attended event (from productevent and the events' start days), as the screen sets it
// when the page loads.
export function withLastEvents(participants: Participant[], reference: ReferenceData): Participant[] {
  const days: Record<string, string | null> = Object.fromEntries(reference.events.map((e) => [e.id, dayKey(e.date)]));
  return participants.map((p) => {
    const last = lastAttendedEvent(p, days);
    return last ? { ...p, lastevent: last.id, lasteventdate: last.day } : p;
  });
}

export function lastEventMap(participants: Participant[]): Record<string, { id: string; day: string | null }> {
  const out: Record<string, { id: string; day: string | null }> = {};
  for (const p of participants) if (p.lastevent) out[p.profileid] = { id: p.lastevent, day: p.lasteventdate };
  return out;
}

export interface QueueSets {
  completed: Record<string, Set<string>>;
  live: Record<string, Set<string>>;
  byStage: Record<string, Record<string, Set<string>>>;
}
export function queueSets(tokens: QueueMembers): QueueSets {
  const byStage: Record<string, Record<string, Set<string>>> = {};
  for (const [q, stages] of Object.entries(tokens.byStage)) byStage[q] = toSets(stages);
  return { completed: toSets(tokens.completed), live: toSets(tokens.live), byStage };
}

export function segmentSets(reference: ReferenceData): Record<string, Set<string>> {
  return toSets(Object.fromEntries(reference.journeySegments.map((s) => [s.id, s.profileIds])));
}

// The pieces a FilterContext is made of, each computed once (the store memoises them as signals).
export interface ContextPieces {
  eventLookups: EventDetailLookups;
  fetchedEvents: Set<string>;
  lastEventByPid: Record<string, { id: string; day: string | null }>;
  queuesLoaded: boolean;
  queueSets: QueueSets;
  segmentMembers: Record<string, Set<string>>;
  eventGroups: Record<string, string[]>;
  queueGroups: Record<string, string[]>;
  productSubscriptions: Record<string, ProductSubscriptionDoc[]>;
}

export function assembleContext(x: ContextPieces): FilterContext {
  return {
    ...x.eventLookups,
    fetchedEvents: x.fetchedEvents,
    lastEventByPid: x.lastEventByPid,
    queuesLoaded: x.queuesLoaded,
    stageByQueue: x.queueSets.byStage,
    completedByQueue: x.queueSets.completed,
    liveByQueue: x.queueSets.live,
    segmentMembers: x.segmentMembers,
    eventGroups: x.eventGroups,
    queueGroups: x.queueGroups,
    productSubscriptions: x.productSubscriptions,
  };
}

// Everything loaded for one filter -> its FilterContext.
export interface LoadedData {
  participants: Participant[]; // already through withLastEvents
  reference: ReferenceData;
  eventDetails: EventDetailData;
  queueTokens: QueueMembers | null; // null = not loaded
  productSubscriptions: Record<string, ProductSubscriptionDoc[]>;
}

export function buildFilterContext(d: LoadedData): FilterContext {
  const metaById: Record<string, Dict> = Object.fromEntries(d.participants.map((p) => [p.profileid, p.raw]));
  return assembleContext({
    eventLookups: buildEventLookups(d.eventDetails, metaById),
    fetchedEvents: new Set(d.eventDetails.eventIds),
    lastEventByPid: lastEventMap(d.participants),
    queuesLoaded: d.queueTokens != null,
    queueSets: queueSets(d.queueTokens ?? { completed: {}, live: {}, byStage: {} }),
    segmentMembers: segmentSets(d.reference),
    eventGroups: nameGroups(d.reference.events),
    queueGroups: nameGroups(d.reference.queues),
    productSubscriptions: d.productSubscriptions,
  });
}

// A saved filter as the screen applies it: events / queues under their name's option (older saves hold
// any same-name id) and tags that no longer exist dropped. Tags are left alone while the tag list is
// empty (not loaded or failed), so a load error never strips them.
export function normalizeFilter(saved: FilterModel, reference: ReferenceData): FilterModel {
  const f = structuredClone(saved);
  const eventGroups = nameGroups(reference.events);
  const queueGroups = nameGroups(reference.queues);
  const canon = (ids: string[] | undefined, groups: Record<string, string[]>) => [...new Set((ids ?? []).map((id) => canonicalId(groups, id)))];
  f.events = canon(f.events, eventGroups);
  f.queues = canon(f.queues, queueGroups);
  f.lastevent = canon(f.lastevent, eventGroups);
  f.exclude = {
    ...f.exclude,
    events: canon(f.exclude.events, eventGroups),
    queues: canon(f.exclude.queues, queueGroups),
    lastevent: canon(f.exclude.lastevent, eventGroups),
  };
  if (reference.tags.length) {
    const known = new Set(reference.tags.map((t) => t.id));
    f.profiletags = f.profiletags.filter((id) => known.has(id));
    f.exclude = { ...f.exclude, profiletags: (f.exclude.profiletags ?? []).filter((id) => known.has(id)) };
  }
  return f;
}

const hasValues = (f: FilterModel, g: CheckGroup): boolean => (f[g] as string[]).length > 0 || (f.exclude[g]?.length ?? 0) > 0;

// What a filter needs from outside participant metadata. Event data is loaded only when a part of the
// filter reads it (Requested / Confirmed, or a Details group); Attended reads productevent.
export interface RequiredLoads {
  eventIds: string[];
  queues: boolean;
  productSubscription: boolean;
}
export function requiredLoads(f: FilterModel, reference: ReferenceData): RequiredLoads {
  const ctx: FilterContext = { eventGroups: nameGroups(reference.events) };
  const eventsNeedData = (hasValues(f, 'events') && f.eventStatus !== 'attended') || EVENT_DETAIL_GROUPS.some((g) => hasValues(f, g));
  return {
    eventIds: eventsNeedData ? namedEvents(f, ctx) : [],
    queues: hasValues(f, 'queues') || hasValues(f, 'queuestages'),
    productSubscription: productSubscriptionActive(f.productSubscription),
  };
}

// The parts of a filter applyFilters left out because their data isn't there (or, for Stage, because
// the queue section isn't on Live with a queue ticked). The screen shows these as "fetch to apply";
// a send must not go out with any of them.
export function notApplied(f: FilterModel, ctx: FilterContext): string[] {
  const out: string[] = CHECK_GROUPS.filter((g) => hasValues(f, g) && !groupReady(g, f, ctx));
  if (productSubscriptionActive(f.productSubscription) && !ctx.productSubscriptions?.[productSubscriptionKey(f.productSubscription)]) out.push('productSubscription');
  return out;
}
