// Filter model: the participant row, reference data and the FilterModel a filter is made of.
// Moved unchanged from participant-intelligence.component.ts (2026-12-11).
import { FilterContext } from './rules';
import { Dict } from './util';

// ================================================================================================
// Models
// ================================================================================================

// Field names mirror the `participant metadata` Firestore document.

export type CustomerStatus =
  | 'active'
  | 'non active'
  | 'discontinued'
  | 'late'
  | 'banned'
  | 'none';

// Watson status; values are matched exactly.
export type FinancialStatus =
  | 'regular'
  | 'fully paid'
  | 'locked'
  | 'defaulted'
  | 'late'
  | 'discontinued'
  | 'banned'
  | 'none';

export type EmiStatus = 'on-track' | 'overdue' | 'completed' | 'none';

export type SupportStatus = 'Open' | 'Closed' | 'none';

export interface Remark {
  date: string; // ISO
  note: string;
  givenby: string;
}

// One row in the table. Id fields resolve to names through ReferenceData.
export interface Participant {
  profileid: string;
  name: string;
  email: string;
  phonenumber: string;
  countrycode: string;
  registered: boolean;
  participantmode: string;
  customerstatus: CustomerStatus;
  financialstatus: FinancialStatus;
  activejourney: string | null;
  lastcompletedjourney: string | null;
  higherorderpurchase: string | null;
  activeproduct: string[];
  consumedproducts: string[];
  unconsumedproducts: string[];
  addons: string[];
  gifts: string[];
  bonus: string[];
  tier: string[];
  profiletags: string[];
  atccount: number | null; // null when the field is missing, so "no data" never reads as 0
  customersupport: { status: SupportStatus; category: string | null };
  remarks: Remark[];
  // the subscription for the participant's status: non active / discontinued → the last one, others → the current one
  subscriptionstart: string | null;
  subscriptionend: string | null;
  isLastSubscription: boolean; // subscriptionstart / subscriptionend come from lastsubscription*
  currentSubscriptionStart: string | null; // subscriptionstart as stored
  currentSubscriptionEnd: string | null;
  lastSubscriptionStart: string | null; // lastsubscriptionstart as stored
  lastSubscriptionEnd: string | null;
  lastpaymentdate: string | null;
  purchasedate: string | null;
  dateofbirth: string | null;
  age: number | null;
  // currentjourneyonboarded: true / false as stored, null when never set
  onboarded: boolean | null;
  // journey for the participant's status: active → current, non active → last completed,
  // discontinued → last subscribed (cancelled); null otherwise
  journey: string | null;
  upcount: number; // consumed uP! products
  cpmcount: number; // consumed CPM products
  purchasevalue: number | null;
  paid: number | null;
  balance: number | null; // purchasevalue − paid
  paymentplan: string | null;
  emiStatus: EmiStatus;
  productevent: Record<string, string[]>; // productId -> event ids
  queueevent: Record<string, string[]>; // productId -> queue ids
  // the latest event in productevent by its start day; set once events and participants are loaded
  lastevent: string | null;
  lasteventdate: string | null;
  // participantjourneyproduct doc that holds the subscription: purchaseref (active) or
  // lastsubscribedpurchaseref (non active); null for any other status
  subscriptionPurchaseId: string | null;
  // recommended playlists (ids resolved through the playlist collections)
  eiflix: string[];
  solarvoice: string[];
  generalcontent: string[];
  // the untouched participant metadata doc — the analytics dialogs reused here expect it
  raw: Dict;
}

export interface NamedRef {
  id: string;
  name: string;
}

export interface Tag {
  id: string;
  name: string;
  tagsfor: string[];
  isActive: boolean;
}

export interface ProductRef extends NamedRef {
  type: string | null; // products.type, e.g. 'DFU'
}

// An event (start_date) or queue (created date). Names repeat; the date only orders same-name ones.
export interface DatedRef extends NamedRef {
  date: string | null;
  stages?: string[]; // queues only: queue generation.stages, in order
}

// A live segment board segment and its last saved member list (segmentboardlist).
export interface JourneySegment extends NamedRef {
  profileIds: string[];
  lastupdated: string | null;
}

// Lookup tables loaded once; the table and filters resolve ids to names through these.
export interface ReferenceData {
  journeys: NamedRef[];
  products: ProductRef[];
  modes: NamedRef[];
  tiers: NamedRef[];
  tags: Tag[];
  events: DatedRef[]; // name A–Z, then newest first
  queues: DatedRef[]; // name A–Z, then newest first
  journeySegments: JourneySegment[]; // board display order
  queueProductIds: string[]; // products on a queue that is ongoing or upcoming
}

// Count conditions (uP! / CPM / ATC counts and product-count rules); both numbers are inclusive.
export type CountOp = 'atLeast' | 'atMost' | 'exact' | 'between';

export const COUNT_OPS: { value: CountOp; label: string }[] = [
  { value: 'atLeast', label: 'At least' },
  { value: 'atMost', label: 'At most' },
  { value: 'exact', label: 'Exact' },
  { value: 'between', label: 'Is between' },
];
export const isCountOp = (v: unknown): v is CountOp => COUNT_OPS.some((o) => o.value === v);

// `b` is only used by 'between'.
export interface CountCondition {
  op: CountOp;
  a: number | null;
  b: number | null;
}

export interface ProductCountRule {
  productId: string;
  comparison: CountOp;
  count: number | null;
  count2?: number | null; // upper bound for 'between'
}

// How a subscription (S = start, E = end) relates to the From–To range; day precision, inclusive.
export type SubscriptionRelation =
  | 'startBetween'
  | 'endBetween'
  | 'within'
  | 'startInEndAfter'
  | 'startBeforeEndIn'
  | 'throughout'
  | 'anyTime'
  | 'notActive';

export const SUBSCRIPTION_RELATIONS: { value: SubscriptionRelation; label: string }[] = [
  { value: 'startBetween', label: 'Start between' },
  { value: 'endBetween', label: 'End between' },
  { value: 'within', label: 'Start and end in range' },
  { value: 'startInEndAfter', label: 'Start in range, end after it' },
  { value: 'startBeforeEndIn', label: 'Start before range, end in it' },
  { value: 'throughout', label: 'Active throughout' },
  { value: 'anyTime', label: 'Active at any time' },
  { value: 'notActive', label: 'Not active in the range' },
];

// from / to are yyyy-mm-dd; a missing side is unbounded.
export interface SubscriptionFilter {
  relation: SubscriptionRelation;
  from: string | null;
  to: string | null;
}

// A subscription window on one product, matched against that product's participantsproduct docs.
export interface ProductSubscriptionFilter extends SubscriptionFilter {
  productId: string | null;
}

// One participantsproduct doc as the filter needs it (start / end as yyyy-mm-dd). Cancelled and
// shifted docs are dropped when loaded.
export interface ProductSubscriptionDoc {
  profileid: string;
  start: string | null;
  end: string | null;
}

export type RegisteredFilter = 'registered' | 'non-registered';

export type UpStatus = 'new' | 'returning';

// attended = participant metadata.productevent; requested / confirmed = event participation requests
// with status 'requested' / 'approved' (loaded by the section's Fetch button)
export type EventStatus = 'attended' | 'requested' | 'confirmed';

// e-ticket eligibility of a person's request: exempted, else venue_fee_paid (as the event funnel)
export type VenueFeeStatus = 'paid' | 'notpaid' | 'exempted';

// Event "Details" groups: built from the Fetch of the included events, applied only once they are fetched
export const EVENT_DETAIL_GROUPS = ['venuefee', 'eventcohorts', 'eventzones', 'childevents'] as const;
export type EventDetailGroup = (typeof EVENT_DETAIL_GROUPS)[number];
// zone option for people with no zone allocation in the included events
export const NO_ZONE = 'nozone';

// active + approved queue_token: completed = currentstage 'Completed'; live = any other stage
export type QueueStatus = 'completed' | 'live';

// Checkbox sections: each supports include (OR within the group) and exclude.
export const CHECK_GROUPS = [
  'customerstatus',
  'financialstatus',
  'registered',
  'customersupport',
  'activejourney',
  'lastcompletedjourney',
  'activeproduct',
  'tier',
  'participantmode',
  'profiletags',
  'addons',
  'gifts',
  'bonus',
  'events',
  'queues',
  'upStatus',
  'journeysegments',
  ...EVENT_DETAIL_GROUPS,
  'queuestages',
  'lastevent',
] as const;
export type CheckGroup = (typeof CHECK_GROUPS)[number];

// The single source of truth for what the user has filtered by.
export interface FilterModel {
  search: string;
  participantmode: string[];
  customerstatus: CustomerStatus[];
  financialstatus: FinancialStatus[];
  activejourney: string[];
  lastcompletedjourney: string[];
  activeproduct: string[];
  addons: string[];
  gifts: string[];
  bonus: string[];
  events: string[];
  queues: string[];
  profiletags: string[];
  tier: string[];
  registered: RegisteredFilter[];
  customersupport: SupportStatus[];
  journeysegments: string[]; // segment board segment ids
  venuefee: VenueFeeStatus[];
  eventcohorts: string[]; // big cohorts doc ids
  eventzones: string[]; // event zones doc ids, or NO_ZONE
  childevents: string[]; // `${arenaId}:eligible` / `${arenaId}:notrequested`
  queuestages: string[]; // stage names (Live only)
  lastevent: string[]; // event option ids (same-name events are one option)
  lastEventRange: { from: string | null; to: string | null }; // local days, the last attended event's date
  atcCount: CountCondition;
  upCount: CountCondition;
  cpmCount: CountCondition;
  upStatus: UpStatus[];
  ageMin: number | null;
  ageMax: number | null;
  eventStatus: EventStatus;
  queueStatus: QueueStatus;
  exclude: Partial<Record<CheckGroup, string[]>>;
  subscription: SubscriptionFilter;
  productSubscription: ProductSubscriptionFilter;
  consumed: ProductCountRule[];
  unconsumed: ProductCountRule[];
  // how several rules of one kind combine: 'all' = every rule must match (AND), 'any' = at least one (OR)
  consumedMatch: RuleMatch;
  unconsumedMatch: RuleMatch;
}

export type RuleMatch = 'all' | 'any';

export function emptyCondition(): CountCondition {
  return { op: 'atLeast', a: null, b: null };
}

export function emptyFilter(): FilterModel {
  return {
    search: '',
    participantmode: [],
    customerstatus: [],
    financialstatus: [],
    activejourney: [],
    lastcompletedjourney: [],
    activeproduct: [],
    addons: [],
    gifts: [],
    bonus: [],
    events: [],
    queues: [],
    profiletags: [],
    tier: [],
    registered: [],
    customersupport: [],
    journeysegments: [],
    venuefee: [],
    eventcohorts: [],
    eventzones: [],
    childevents: [],
    queuestages: [],
    lastevent: [],
    lastEventRange: { from: null, to: null },
    atcCount: emptyCondition(),
    upCount: emptyCondition(),
    cpmCount: emptyCondition(),
    upStatus: [],
    ageMin: null,
    ageMax: null,
    eventStatus: 'attended',
    queueStatus: 'completed',
    exclude: {},
    subscription: { relation: 'startBetween', from: null, to: null },
    productSubscription: { productId: null, relation: 'startBetween', from: null, to: null },
    consumed: [],
    unconsumed: [],
    consumedMatch: 'all',
    unconsumedMatch: 'all',
  };
}

// Unified "audience" — collapses the old saved-filters, lists and segments into one concept.
export type AudienceKind = 'filter' | 'list' | 'segment';

export interface Audience {
  id: string;
  name: string;
  kind: AudienceKind;
  createdBy: string;
  createdDate: string;
  filter?: FilterModel; // kind === 'filter'
  // kind === 'filter': an end range saved next to a start range (by analytics or before relations).
  // This screen applies one relation, so it isn't applied here, and saving leaves it in place for analytics.
  legacySubscriptionEnd?: { from: string | null; to: string | null };
  profileIds?: string[]; // kind === 'list'
  memberAudienceIds?: string[]; // kind === 'segment'
  live?: boolean; // lists only
  communication?: boolean; // kind === 'filter': offered as an audience in the communication grid planner (searchquery.communication)
}

export type ColumnType =
  | 'name'
  | 'text'
  | 'date'
  | 'number'
  | 'money'
  | 'array'
  | 'tags'
  | 'status'
  | 'remarks';

export interface ColumnDef {
  key: string;
  label: string;
  type: ColumnType;
  // how to resolve array/id columns to display text
  resolve?: 'journey' | 'product' | 'tag' | 'tier' | 'mode' | 'playlist' | 'event';
}

// A removable filter pill shown above the table.
export interface FilterChip {
  group: keyof FilterModel;
  label: string;
  value: string; // identifies the specific value to remove (or '' for whole-group resets)
  exclude?: boolean;
}
