// The public entry point: a filter in, profile ids out. The engine loads everything itself; the caller
// passes only the filter and a database (webDb in Angular, adminDb in Cloud Functions).
//
//   const ids = await resolveProfileIds(adminDb(admin.firestore()), { customerstatus: ['active'] });
//   const ids = await resolveProfileIds(db, { savedFilterId: 'abc123' });
//
// The result is exactly what Participant Intelligence's table shows for the same filter once every
// Fetch is done (minus the screen-only search box, signal and audience membership views).
import type { AudienceDb } from './db-port';
import { CHECK_GROUPS, FilterModel, Participant, emptyFilter } from './model';
import { applyFilters, emptyEventDetails, filterSignature, productSubscriptionKey } from './rules';
import { mapSavedFilter } from './mapping';
import { loadEventDetails, loadParticipants, loadProductSubscriptions, loadQueueTokens, loadReference } from './loader';
import { buildFilterContext, normalizeFilter, notApplied, requiredLoads, withLastEvents } from './context';
import type { Dict } from './util';
import { ENGINE_VERSION } from './version';
import { AdminFirestoreLike, adminDb } from './admin-db';

// A filter can come three ways:
// - a plain filter object, full or partial: every key left out means "no condition";
// - a saved filter doc (`searchquery` shape) you already read: { savedFilter: doc };
// - a saved filter's id, which the engine reads: { savedFilterId: 'abc123' }.
export type FilterInput = Partial<FilterModel> | { savedFilter: Dict } | { savedFilterId: string };

export interface AudienceResult {
  profileIds: string[]; // in participant name order
  people: Participant[]; // the matching participants (same order), from the one participant metadata read
  count: number;
  signature: string; // filterSignature of the filter as applied: equal signatures select the same way
  engineVersion: string;
  notApplied: string[]; // filter parts that could not be applied (resolveProfileIds refuses these)
  filter: FilterModel; // the full filter that was applied
}

export class AudienceError extends Error {
  constructor(
    readonly code: 'unknown-field' | 'bad-value' | 'saved-filter-not-found' | 'saved-filter-deleted' | 'not-applied',
    message: string,
    readonly details: string[] = []
  ) {
    super(message);
    this.name = 'AudienceError';
  }
}

const NESTED_OBJECTS = new Set(['subscription', 'productSubscription', 'lastEventRange', 'atcCount', 'upCount', 'cpmCount']);

// A partial filter -> a full FilterModel. Keys left out take emptyFilter()'s value (no condition);
// nested objects (subscription, count conditions, ...) are merged over their defaults. An unknown key
// or a list given as a non-list is an error, so a typo can never widen who a message goes to.
export function filterFromPartial(partial: Partial<FilterModel>): FilterModel {
  const base = emptyFilter() as unknown as Dict;
  const unknown = Object.keys(partial).filter((k) => !(k in base));
  if (unknown.length) throw new AudienceError('unknown-field', `Unknown filter field(s): ${unknown.join(', ')}`, unknown);
  const f: Dict = { ...base };
  const bad: string[] = [];
  for (const [k, v] of Object.entries(partial)) {
    if (v === undefined) continue;
    if (k === 'exclude') {
      if (!v || typeof v !== 'object' || Array.isArray(v)) {
        bad.push(k);
        continue;
      }
      const groups = CHECK_GROUPS as readonly string[];
      const wrong = Object.keys(v).filter((g) => !groups.includes(g));
      if (wrong.length) throw new AudienceError('unknown-field', `Unknown exclude group(s): ${wrong.join(', ')}`, wrong);
      for (const [g, ids] of Object.entries(v)) if (!Array.isArray(ids)) bad.push(`exclude.${g}`);
      f[k] = { ...(v as Dict) };
    } else if (NESTED_OBJECTS.has(k)) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) bad.push(k);
      else f[k] = { ...base[k], ...(v as Dict) };
    } else if (Array.isArray(base[k]) !== Array.isArray(v)) {
      bad.push(k);
    } else {
      f[k] = v;
    }
  }
  if (bad.length) throw new AudienceError('bad-value', `Filter field(s) with the wrong kind of value: ${bad.join(', ')}`, bad);
  return f as FilterModel;
}

// Any FilterInput -> FilterModel (reads the saved filter when given its id).
export async function toFilterModel(db: AudienceDb, input: FilterInput): Promise<FilterModel> {
  if (input && typeof input === 'object' && 'savedFilterId' in input) {
    const id = (input as { savedFilterId: string }).savedFilterId;
    const row = await db.get('searchquery', id);
    if (!row) throw new AudienceError('saved-filter-not-found', `Saved filter ${id} not found`);
    if (row.data['isdeleted'] === true) throw new AudienceError('saved-filter-deleted', `Saved filter ${id} was deleted`);
    return mapSavedFilter(row.data);
  }
  if (input && typeof input === 'object' && 'savedFilter' in input) return mapSavedFilter((input as { savedFilter: Dict }).savedFilter);
  return filterFromPartial((input ?? {}) as Partial<FilterModel>);
}

// Loads what the filter needs and applies it. Never throws for unapplied parts: they are listed in
// notApplied, for a caller that wants to report them.
export async function resolveAudience(db: AudienceDb, input: FilterInput): Promise<AudienceResult> {
  const given = await toFilterModel(db, input);
  const [reference, loaded] = await Promise.all([loadReference(db), loadParticipants(db)]);
  const participants = withLastEvents(loaded, reference);
  const filter = normalizeFilter(given, reference);
  const need = requiredLoads(filter, reference);
  const [eventDetails, queueTokens, productDocs] = await Promise.all([
    need.eventIds.length ? loadEventDetails(db, need.eventIds) : Promise.resolve(emptyEventDetails()),
    need.queues ? loadQueueTokens(db) : Promise.resolve(null),
    need.productSubscription ? loadProductSubscriptions(db, filter.productSubscription) : Promise.resolve(null),
  ]);
  const ctx = buildFilterContext({
    participants,
    reference,
    eventDetails,
    queueTokens,
    productSubscriptions: productDocs ? { [productSubscriptionKey(filter.productSubscription)]: productDocs } : {},
  });
  const people = applyFilters(participants, filter, ctx);
  const profileIds = people.map((p) => p.profileid);
  return {
    profileIds,
    people,
    count: profileIds.length,
    signature: filterSignature(filter),
    engineVersion: ENGINE_VERSION,
    notApplied: notApplied(filter, ctx),
    filter,
  };
}

// The profile ids a filter selects. Throws AudienceError('not-applied') if any part of the filter
// could not be applied, rather than return a wider list than the filter describes.
export async function resolveProfileIds(db: AudienceDb, input: FilterInput): Promise<string[]> {
  const r = await resolveAudience(db, input);
  if (r.notApplied.length) throw new AudienceError('not-applied', `Filter part(s) could not be applied: ${r.notApplied.join(', ')}`, r.notApplied);
  return r.profileIds;
}

// ---------- contacts ----------

export interface Contact {
  profileid: string;
  name: string;
  email: string; // '' when none
  number: string; // participant metadata phonenumber, without the country code; '' when none
  countrycode: string; // as stored (countryCode / countrycode), e.g. '+91'; '' when none
}

// Profile ids on delivery hold: never email or WhatsApp them. A profile is on hold when its
// profile_data doc or its new_user_data doc has deliveryonhold === true (the Cloud Functions senders'
// rule, commonService.getDeliveryHeldProfileIds). A new_user_data doc adds its doc id and its profileid.
export async function loadDeliveryHeld(db: AudienceDb): Promise<Set<string>> {
  const [profiles, newUsers] = await Promise.all([
    db.where('profile_data', [['deliveryonhold', '==', true]]),
    db.where('new_user_data', [['deliveryonhold', '==', true]]),
  ]);
  const held = new Set<string>();
  profiles.forEach((d) => held.add(d.id));
  newUsers.forEach((d) => {
    held.add(d.id);
    if (d.data['profileid']) held.add(String(d.data['profileid']));
  });
  return held;
}

const isAudienceDb = (x: unknown): x is AudienceDb => !!x && typeof (x as AudienceDb).all === 'function' && typeof (x as AudienceDb).ref === 'function';

// THE one call for sending: everyone a saved filter selects, minus people on delivery hold, as
// { profileid, name, email, number, countrycode }, in name order.
//
//   const contacts = await getContacts(admin.firestore(), 'savedFilterId');
//
// `firestore` is admin.firestore() (or any AudienceDb, e.g. webDb in Angular). participant metadata is
// read once. Throws AudienceError if the saved filter is missing / deleted or part of it can't be
// applied, and fails outright if the delivery-hold read fails — never a wider list than the filter.
export async function getContacts(firestore: AdminFirestoreLike | AudienceDb, savedFilterId: string): Promise<Contact[]> {
  const db = isAudienceDb(firestore) ? firestore : adminDb(firestore);
  const [r, held] = await Promise.all([resolveAudience(db, { savedFilterId }), loadDeliveryHeld(db)]);
  if (r.notApplied.length) throw new AudienceError('not-applied', `Filter part(s) could not be applied: ${r.notApplied.join(', ')}`, r.notApplied);
  return r.people
    .filter((p) => !held.has(p.profileid))
    .map((p) => ({ profileid: p.profileid, name: p.name, email: p.email, number: p.phonenumber, countrycode: p.countrycode }));
}
