/*
 * Participant Intelligence
 *
 * Everything for this screen lives in this file, in dependency order: models, data service,
 * filter engine, signals, checklists, store, dialogs, child components and finally the page
 * component (ParticipantIntelligenceComponent).
 */

import { ChangeDetectionStrategy, Component, ElementRef, Injectable, Injector, OnInit, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialog, MatDialogConfig, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Firestore, QuerySnapshot, arrayRemove, arrayUnion, collection, deleteDoc, doc, getDoc, getDocs, orderBy, query, setDoc, updateDoc, where, writeBatch } from '@angular/fire/firestore';
import { getDownloadURL, getStorage, ref, uploadBytes } from '@angular/fire/storage';
import { Observable, firstValueFrom, forkJoin, from } from 'rxjs';
import { saveAs } from 'file-saver';
import * as XLSX from 'xlsx';

import { environment } from '../../../environments/environment';
import { AuthguardService } from '../../authguard.service';
import { CPM_PRODUCT_IDS, UP_LIVE_PRODUCT_IDS } from '../../Participants Profile Management/participants-analytics/participants-analytics.engine';
import { EmailInputComponent } from '../../Participants Profile Management/participants-analytics/email-input/email-input.component';
import { WatiInputComponent } from '../../Participants Profile Management/participants-analytics/wati-input/wati-input.component';
import { SendInterimReportComponent } from '../../Participants Profile Management/participants-analytics/send-interim-report/send-interim-report.component';
import { EvolutionWishlistLogComponent } from '../../Participants Profile Management/participants-analytics/evolution-wishlist-log/evolution-wishlist-log.component';
import { AhNotificationComponent } from '../../Participants Profile Management/participants-analytics/ah-notification/ah-notification.component';
import { BroadcastComponent } from '../../Participants Profile Management/participants-analytics/broadcast/broadcast.component';
import { BulkAddProductsComponent } from '../../Participants Profile Management/participants-analytics/bulk-add-products/bulk-add-products.component';
import { ManageParticipantlistDialogComponent } from '../../Participants Profile Management/participants-analytics/manage-participantlist-dialog/manage-participantlist-dialog.component';
import { MapRecommendedplaylistToparticipantComponentComponent } from '../../Participants Profile Management/participants-analytics/map-recommendedplaylist-toparticipant.component/map-recommendedplaylist-toparticipant.component.component';
import { WatiConfigDialogComponent } from '../../Participants Profile Management/participants-analytics/wati-config-dialog/wati-config-dialog.component';
import { SendmessagesComponent } from '../../New-Workshop/workshop-dashboard/sendmessages/sendmessages.component';
import { WhatsAppProgressData, WhatsappProgressDialogComponent } from '../../New-Workshop/whatsapp-progress-dialog.component';
import { AddPendingActionComponent } from '../../AppEngagement/app-action-pending/add-pending-action/add-pending-action.component';
import { ProfilePictureComponent } from '../../ProfilePicture/profile-picture/profile-picture.component';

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
const isCountOp = (v: unknown): v is CountOp => COUNT_OPS.some((o) => o.value === v);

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
  live?: boolean; // lists only,
  communication? : boolean;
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

// ================================================================================================
// Column catalog
// ================================================================================================

// Every column the user can add to the table. `name` is always present and pinned.
const COLUMN_CATALOG: ColumnDef[] = [
  { key: 'name', label: 'Participant', type: 'name' },
  { key: 'customerstatus', label: 'Customer status', type: 'status' },
  { key: 'financialstatus', label: 'Financial status', type: 'status' },
  { key: 'journey', label: 'Journey', type: 'text', resolve: 'journey' },
  { key: 'activejourney', label: 'Active journey', type: 'text', resolve: 'journey' },
  { key: 'lastcompletedjourney', label: 'Last completed journey', type: 'text', resolve: 'journey' },
  { key: 'higherorderpurchase', label: 'Higher-order purchase', type: 'text', resolve: 'journey' },
  { key: 'activeproduct', label: 'Active products', type: 'array', resolve: 'product' },
  { key: 'consumedproducts', label: 'Consumed products', type: 'array', resolve: 'product' },
  { key: 'unconsumedproducts', label: 'Unconsumed products', type: 'array', resolve: 'product' },
  { key: 'addons', label: 'Add-ons', type: 'array', resolve: 'product' },
  { key: 'gifts', label: 'Gifts', type: 'array', resolve: 'product' },
  { key: 'bonus', label: 'Bonus', type: 'array', resolve: 'product' },
  { key: 'tier', label: 'Tier', type: 'array', resolve: 'tier' },
  { key: 'profiletags', label: 'Tags', type: 'tags', resolve: 'tag' },
  { key: 'participantmode', label: 'Mode', type: 'text', resolve: 'mode' },
  { key: 'atccount', label: 'ATC count', type: 'number' },
  { key: 'upcount', label: 'uP! count', type: 'number' },
  { key: 'cpmcount', label: 'CPM count', type: 'number' },
  { key: 'purchasevalue', label: 'Purchase value', type: 'money' },
  { key: 'paid', label: 'Paid', type: 'money' },
  { key: 'balance', label: 'Balance', type: 'money' },
  { key: 'paymentplan', label: 'Payment plan', type: 'text' },
  { key: 'age', label: 'Age', type: 'number' },
  { key: 'registered', label: 'Registered', type: 'status' },
  { key: 'emiStatus', label: 'EMI status', type: 'status' },
  { key: 'customersupport', label: 'Support', type: 'status' },
  { key: 'email', label: 'Email', type: 'text' },
  { key: 'phonenumber', label: 'Phone', type: 'text' },
  { key: 'lastevent', label: 'Last event attended', type: 'text', resolve: 'event' },
  { key: 'lasteventdate', label: 'Last event date', type: 'date' },
  { key: 'subscriptionstart', label: 'Subscription start', type: 'date' },
  { key: 'subscriptionend', label: 'Subscription end', type: 'date' },
  { key: 'currentSubscriptionStart', label: 'Current subscription start', type: 'date' },
  { key: 'currentSubscriptionEnd', label: 'Current subscription end', type: 'date' },
  { key: 'lastSubscriptionStart', label: 'Last subscription start', type: 'date' },
  { key: 'lastSubscriptionEnd', label: 'Last subscription end', type: 'date' },
  { key: 'purchasedate', label: 'Purchase date', type: 'date' },
  { key: 'lastpaymentdate', label: 'Last payment', type: 'date' },
  { key: 'dateofbirth', label: 'Date of birth', type: 'date' },
  { key: 'remarks', label: 'Remarks', type: 'remarks' },
  { key: 'eiflix', label: 'EIFLIX (recommended)', type: 'array', resolve: 'playlist' },
  { key: 'solarvoice', label: 'SolarVoice (recommended)', type: 'array', resolve: 'playlist' },
  { key: 'generalcontent', label: 'General content (recommended)', type: 'array', resolve: 'playlist' },
];

const PLAYLIST_COLUMNS = ['eiflix', 'solarvoice', 'generalcontent'];

const COLUMN_DEF_MAP: Record<string, ColumnDef> = COLUMN_CATALOG.reduce(
  (acc, c) => ((acc[c.key] = c), acc),
  {} as Record<string, ColumnDef>
);

// What the table shows on first load: only the participant; everything else is added from the Columns menu.
const DEFAULT_VISIBLE_COLUMNS = ['name'];

// Nothing is frozen by default, so every column scrolls together; pinning is opt-in from the Columns menu.
const DEFAULT_PINNED_COLUMNS: string[] = [];

// The viewer's column layout (shown columns, their order, pins) survives a reload in this browser.
// Pins are saved with the columns: a pin on a column that isn't shown again would do nothing.
const COLUMN_LAYOUT_KEY = 'pi.columnLayout.v1';

interface ColumnLayout {
  order: string[];
  pinned: string[];
}

// The saved layout, minus columns that no longer exist; null when there is none or storage is unavailable (SSR, private mode).
function readColumnLayout(): ColumnLayout | null {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(COLUMN_LAYOUT_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<ColumnLayout>;
    const known = (keys: unknown) => (Array.isArray(keys) ? keys.filter((k): k is string => typeof k === 'string' && k in COLUMN_DEF_MAP) : []);
    const order = [...new Set(known(saved.order))];
    if (!order.includes('name')) order.unshift('name');
    return { order, pinned: known(saved.pinned).filter((k) => order.includes(k)) };
  } catch {
    return null;
  }
}

function writeColumnLayout(layout: ColumnLayout): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(COLUMN_LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // storage full or blocked: the layout just isn't remembered
  }
}

// ================================================================================================
// Filter engine
// ================================================================================================

// Pure AND-combination filter over the loaded participants.

// Values of a productId -> ids map, flattened. Map values may be a single id or a list, so they are
// concatenated the way the analytics screen does.
function mapValues(map: Record<string, string[] | string> | undefined): string[] {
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
const VENUE_FEE_REQUEST_STATUSES = new Set(['requested', 'approved', 'attended']);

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
function hasValue(p: Participant, f: FilterModel, g: CheckGroup, v: string, ctx: FilterContext): boolean {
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

const isCount = (n: number | null): boolean => n == null || (Number.isInteger(n) && n >= 0);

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

function ageActive(f: FilterModel): boolean {
  return (f.ageMin != null || f.ageMax != null) && !ageRangeError(f.ageMin, f.ageMax);
}

export function subscriptionFilterError(s: SubscriptionFilter): string | null {
  return s.from && s.to && s.from > s.to ? 'The start date is after the end date.' : null;
}

function subscriptionActive(s: SubscriptionFilter): boolean {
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
function matchesCount(value: number | null, c: CountCondition): boolean {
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
function matchesProductCount(products: string[], rule: ProductCountRule): boolean {
  return matchesCount(products.filter((id) => id === rule.productId).length, ruleCondition(rule));
}

// The active rules of one kind, AND'd ('all') or OR'd ('any'). No active rule never narrows.
function matchesRules(products: string[], rules: ProductCountRule[], match: RuleMatch): boolean {
  if (!rules.length) return true;
  return match === 'any' ? rules.some((r) => matchesProductCount(products, r)) : rules.every((r) => matchesProductCount(products, r));
}

// Local calendar day as yyyy-mm-dd: subscription dates compare by day, not by time of day. A bare day
// string is kept as it is; new Date() would read it as UTC midnight, the previous day west of UTC.
function dayKey(value: string | Date | null): string | null {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// How the participant's subscription (S, E) relates to the From–To range, by day and inclusive.
// A missing date never matches; an open side of the range is unbounded.
function matchesSubscription(p: Participant, s: SubscriptionFilter): boolean {
  return matchesWindow(dayKey(p.subscriptionstart), dayKey(p.subscriptionend), s);
}

// The same relations on any start / end days (a participant's subscription, or one product doc).
function matchesWindow(start: string | null, end: string | null, s: SubscriptionFilter): boolean {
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

const dayStart = (day: string): Date => new Date(`${day}T00:00:00`);
const dayEnd = (day: string): Date => new Date(`${day}T23:59:59.999`);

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

function matchesSearch(p: Participant, term: string): boolean {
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

function describeCondition(c: CountCondition): string {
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

const formatDay = (day: string): string =>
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

const EVENT_STATUS_CHIP: Record<EventStatus, string> = { attended: 'Attended', requested: 'Requested for', confirmed: 'Confirmed for' };
export const VENUE_FEE_LABELS: Record<VenueFeeStatus, string> = { paid: 'Paid', notpaid: 'Not paid', exempted: 'Exempted' };

// A From–To day range in words; a missing side is open.
function describeRange(from: string | null, to: string | null): string {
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
function toNameMap(items: { id: string; name: string }[]): Record<string, string> {
  const m: Record<string, string> = {};
  for (const i of items) m[i.id] = i.name;
  return m;
}

// ================================================================================================
// Watson status rules
// ================================================================================================

// financialstatus is Watson's customer status; customerstatus is the Star Labs subscription status.
export interface WatsonRule {
  id: string;
  label: string;
  description: string;
  violates: (p: Participant) => boolean; // true = participant breaks the rule
}

const FULLY_PAID_MAX_BALANCE = 1000;
const WATSON_LIVE: FinancialStatus[] = ['regular', 'defaulted', 'locked', 'fully paid'];

export const WATSON_RULES: WatsonRule[] = [
  {
    id: 'watson-r1',
    label: 'R1 · Regular / defaulted / locked / fully paid',
    description: 'Watson status regular, defaulted, locked or fully paid must have subscription active or non active.',
    violates: (p) => WATSON_LIVE.includes(p.financialstatus) && p.customerstatus !== 'active' && p.customerstatus !== 'non active',
  },
  {
    id: 'watson-r2',
    label: 'R2 · Discontinued',
    description: 'Watson status discontinued must have subscription discontinued.',
    violates: (p) => p.financialstatus === 'discontinued' && p.customerstatus !== 'discontinued',
  },
  {
    id: 'watson-r3',
    label: 'R3 · Banned',
    description: 'Watson status banned must have subscription banned.',
    violates: (p) => p.financialstatus === 'banned' && p.customerstatus !== 'banned',
  },
  {
    id: 'watson-r4',
    label: 'R4 · Late',
    description: 'Watson status late must have subscription late.',
    violates: (p) => p.financialstatus === 'late' && p.customerstatus !== 'late',
  },
  {
    id: 'watson-r5',
    label: 'R5 · Fully paid ⇔ balance ≤ 1000',
    description:
      'Balance ≤ 1000 must be Watson fully paid, and fully paid must have balance ≤ 1000. Discontinued / banned / late are skipped, as are participants with no purchase value.',
    violates: (p) => {
      if (p.financialstatus === 'discontinued' || p.financialstatus === 'banned' || p.financialstatus === 'late') return false;
      if (p.balance == null) return false;
      const lowBalance = p.balance <= FULLY_PAID_MAX_BALANCE;
      return lowBalance !== (p.financialstatus === 'fully paid');
    },
  },
];

// ================================================================================================
// Signals
// ================================================================================================

// "Gap" / health detectors. Each is a pure predicate over a participant; the screen
// runs them across the base, counts matches, and turns each into a clickable cohort.

export type SignalCategory = 'integrity' | 'retention' | 'finance' | 'financial' | 'opportunity';
export type SignalSeverity = 'critical' | 'warn' | 'opportunity';

// Reference lookups some predicates need: which product / journey ids are real, which products are DFU.
export interface SignalContext {
  productIds: Set<string>;
  journeyIds: Set<string>;
  dfuProductIds: Set<string>;
  queueProductIds: Set<string>; // products on a queue that is ongoing or upcoming (arena events, type 'queue')
}

export interface SignalDef {
  id: string;
  label: string;
  // the active-insight chip / topbar text, when the card label only reads right under its category
  chipLabel?: string;
  description: string;
  category: SignalCategory;
  severity: SignalSeverity;
  // a count of one status value rather than a problem: left out of "need attention"
  breakdown?: boolean;
  predicate: (p: Participant, ref: SignalContext) => boolean;
}

// thresholds — single place to tune the intelligence
const HIGH_ATC = 8;
const VALUE_CONSUMED = 3;
const LAPSED_DAYS = 183; // ~6 months

const daysSince = (iso: string | null): number | null =>
  iso ? (Date.now() - new Date(iso).getTime()) / 86_400_000 : null;

// The end date is the last active day, so a subscription has expired once that day is before today.
const subscriptionExpired = (p: Participant): boolean => {
  const end = dayKey(p.subscriptionend);
  const today = dayKey(new Date());
  return !!end && !!today && end < today;
};

const isActiveOrNonActive = (p: Participant): boolean => p.customerstatus === 'active' || p.customerstatus === 'non active';

// Watson finance statuses that mean the finance side is no longer live.
const NON_ACTIVE_FINANCE: FinancialStatus[] = ['defaulted', 'locked', 'banned', 'late', 'discontinued'];

// One Finance status card per Watson value; clicking one filters to it.
const FINANCE_BREAKDOWN: { value: FinancialStatus; label: string; severity: SignalSeverity }[] = [
  { value: 'regular', label: 'Regular', severity: 'opportunity' },
  { value: 'fully paid', label: 'Fully paid', severity: 'opportunity' },
  { value: 'defaulted', label: 'Defaulted', severity: 'critical' },
  { value: 'locked', label: 'Locked', severity: 'warn' },
  { value: 'late', label: 'Late', severity: 'warn' },
  { value: 'banned', label: 'Banned', severity: 'critical' },
  { value: 'discontinued', label: 'Discontinued', severity: 'warn' },
  { value: 'none', label: 'None', severity: 'warn' },
];

export const SIGNALS: SignalDef[] = [
  // --- integrity: contradictory states to fix ---
  {
    id: 'discontinued-active-product',
    label: 'Discontinued, still has active product',
    description: 'Marked discontinued yet an active product remains — fix the record or revive them.',
    category: 'integrity',
    severity: 'critical',
    predicate: (p) => p.customerstatus === 'discontinued' && p.activeproduct.length > 0,
  },
  {
    id: 'active-sub-expired',
    label: 'Active, but subscription already expired',
    description: 'Customer status is active while the last day of the subscription is before today.',
    category: 'integrity',
    severity: 'critical',
    predicate: (p) => p.customerstatus === 'active' && subscriptionExpired(p),
  },
  {
    id: 'status-none-engaged',
    label: 'No customer status, but engaged',
    description: 'Has a known active or consumed product, or an active journey that exists, yet customer status is unset.',
    category: 'integrity',
    severity: 'warn',
    predicate: (p, ref) =>
      p.customerstatus === 'none' &&
      (p.activeproduct.some((id) => ref.productIds.has(id)) ||
        p.consumedproducts.some((id) => ref.productIds.has(id)) ||
        (!!p.activejourney && ref.journeyIds.has(p.activejourney))),
  },
  {
    id: 'product-never-consumed',
    label: 'Has product, never consumed any',
    description: 'An active product exists but nothing has been consumed — fulfillment gap.',
    category: 'integrity',
    severity: 'warn',
    predicate: (p) => p.activeproduct.length > 0 && p.consumedproducts.length === 0,
  },

  {
    id: 'watson-mismatch',
    label: 'Watson status mismatch',
    description: 'Breaks at least one Watson status rule (R1–R5) — see Checklists → Watson status.',
    category: 'integrity',
    severity: 'critical',
    predicate: (p) => WATSON_RULES.some((r) => r.violates(p)),
  },
  {
    id: 'multiple-dfu-active',
    label: 'Multiple DFU products active',
    description: 'Two or more active product entries are DFU products (a repeated product counts each time).',
    category: 'integrity',
    severity: 'warn',
    predicate: (p, ref) => p.activeproduct.filter((id) => ref.dfuProductIds.has(id)).length >= 2,
  },
  {
    id: 'dfu-and-queue-product',
    label: 'DFU and queue product ongoing together',
    description: 'Has an active DFU product and an active product on an ongoing or upcoming queue.',
    category: 'integrity',
    severity: 'warn',
    predicate: (p, ref) =>
      p.activeproduct.some((id) => ref.dfuProductIds.has(id)) && p.activeproduct.some((id) => ref.queueProductIds.has(id)),
  },
  {
    id: 'onboarding-not-updated',
    label: 'Onboarding status not updated',
    description: 'Active or non active customer whose onboarding status (currentjourneyonboarded) was never set.',
    category: 'integrity',
    severity: 'warn',
    predicate: (p) => isActiveOrNonActive(p) && p.onboarded == null,
  },
  {
    id: 'age-not-updated',
    label: 'Age not updated',
    description: 'Active or non active customer with no readable date of birth.',
    category: 'integrity',
    severity: 'warn',
    predicate: (p) => isActiveOrNonActive(p) && p.age == null,
  },

  // --- retention: churn risk / revive ---
  {
    id: 'recently-lapsed',
    label: 'Lapsed in the last 6 months (non active), not renewed',
    description: `Non active (discontinued excluded) and the subscription ended within the last ${LAPSED_DAYS} days — warm win-back.`,
    category: 'retention',
    severity: 'critical',
    predicate: (p) => {
      const d = daysSince(p.subscriptionend);
      return p.customerstatus === 'non active' && d != null && d > 0 && d <= LAPSED_DAYS;
    },
  },
  {
    id: 'late-status',
    label: 'Late — needs attention',
    description: 'Customer status flagged late.',
    category: 'retention',
    severity: 'warn',
    predicate: (p) => p.customerstatus === 'late',
  },
  {
    id: 'high-value-lapse',
    label: 'High-value, now inactive',
    description: `Inactive now but consumed ${VALUE_CONSUMED}+ products before — prioritise reviving.`,
    category: 'retention',
    severity: 'warn',
    predicate: (p) => p.customerstatus === 'non active' && p.consumedproducts.length >= VALUE_CONSUMED,
  },
  {
    id: 'active-not-registered',
    label: 'Active, but no app account',
    description: 'Active customer who never registered on the app — onboarding gap.',
    category: 'retention',
    severity: 'warn',
    predicate: (p) => p.customerstatus === 'active' && !p.registered,
  },

  {
    id: 'status-none',
    label: 'Customer status None',
    description: 'No Star Labs customer status set.',
    category: 'retention',
    severity: 'warn',
    predicate: (p) => p.customerstatus === 'none',
  },
  {
    id: 'higher-order-mismatch',
    label: 'Higher-order purchase ≠ current journey',
    description:
      'Has a higher-order purchase that differs from the Journey column (active → active, non active → last completed, discontinued → last subscribed). Rows with no higher-order purchase or no journey are skipped.',
    category: 'retention',
    severity: 'warn',
    predicate: (p) => !!p.higherorderpurchase && !!p.journey && p.higherorderpurchase !== p.journey,
  },

  // --- finance status: a breakdown per Watson status, plus one flag ---
  ...FINANCE_BREAKDOWN.map(
    ({ value, label, severity }): SignalDef => ({
      id: `finance-${value.replace(' ', '-')}`,
      label,
      // prefixed so the active insight reads on its own (e.g. not just "None")
      chipLabel: `Finance: ${label}`,
      description: `Watson finance status ${label.toLowerCase()}.`,
      category: 'finance',
      severity,
      breakdown: true,
      predicate: (p) => p.financialstatus === value,
    })
  ),
  {
    id: 'active-customer-finance-inactive',
    label: 'Active customer, non-active finance',
    description: 'Customer status active while the Watson finance status is defaulted, locked, banned, late or discontinued.',
    category: 'finance',
    severity: 'critical',
    predicate: (p) => p.customerstatus === 'active' && NON_ACTIVE_FINANCE.includes(p.financialstatus),
  },
  {
    id: 'customer-no-finance-status',
    label: 'Active / non active customer, no finance status',
    description: 'Customer status active or non active while the finance status is none, blank or not a known value.',
    category: 'finance',
    severity: 'warn',
    predicate: (p) => isActiveOrNonActive(p) && p.financialstatus === 'none',
  },

  // --- opportunity: upsell / relationship ---
  {
    id: 'power-user-no-upgrade',
    label: 'Power user, no upgrade yet',
    description: `High coach engagement (${HIGH_ATC}+ ATC) with no higher-order purchase — upsell.`,
    category: 'opportunity',
    severity: 'opportunity',
    predicate: (p) => p.atccount != null && p.atccount >= HIGH_ATC && !p.higherorderpurchase,
  },
  {
    id: 'fully-consumed-ready',
    label: 'Fully consumed, ready for next',
    description: 'Active with everything consumed and nothing pending — ready for the next product.',
    category: 'opportunity',
    severity: 'opportunity',
    predicate: (p) => p.customerstatus === 'active' && p.consumedproducts.length > 0 && p.unconsumedproducts.length === 0,
  },
  {
    id: 'active-never-contacted',
    label: 'Active, no remarks yet',
    description: 'Active customer with no remarks on record yet — relationship gap.',
    category: 'opportunity',
    severity: 'opportunity',
    predicate: (p) => p.customerstatus === 'active' && p.remarks.length === 0,
  },
];

const SIGNAL_MAP: Record<string, SignalDef> = SIGNALS.reduce(
  (acc, s) => ((acc[s.id] = s), acc),
  {} as Record<string, SignalDef>
);

const SIGNAL_CATEGORIES: { key: SignalCategory; label: string }[] = [
  { key: 'integrity', label: 'Data integrity' },
  { key: 'retention', label: 'Retention risk' },
  { key: 'finance', label: 'Finance status' },
  { key: 'financial', label: 'Financial' },
  { key: 'opportunity', label: 'Opportunity' },
];

// ================================================================================================
// Checklists
// ================================================================================================

// Reconciliation checklists (bulk status verification). The ones that can be computed from the
// loaded participant base carry a predicate; the rest need other collections / the Watson finance
// DB and are surfaced with an explanatory note rather than silently omitted.
export interface ChecklistDef {
  id: string;
  label: string;
  watson?: boolean; // show Watson / subscription / balance columns
  description: string;
  wired: boolean;
  predicate?: (p: Participant) => boolean;
  note?: string;
}

const WATSON_CHECKLISTS: ChecklistDef[] = WATSON_RULES.map((r) => ({
  id: r.id,
  label: r.label,
  description: r.description,
  wired: true,
  watson: true,
  predicate: r.violates,
}));

const NOT_WIRED = 'Not wired in this build — requires data outside the loaded participant base.';

const CHECKLISTS: ChecklistDef[] = [
  {
    id: 'customer-status',
    label: 'Customer status',
    description: 'Participants with no customer status set.',
    wired: true,
    predicate: (p) => p.customerstatus === 'none',
  },
  {
    id: 'higher-order-purchase',
    label: 'Higher-order purchase',
    description: 'Higher-order purchase differs from the active and last-completed journey.',
    wired: true,
    predicate: (p) =>
      !!p.higherorderpurchase && p.higherorderpurchase !== p.activejourney && p.higherorderpurchase !== p.lastcompletedjourney,
  },
  {
    id: 'active-no-product',
    label: 'Active without product',
    description: 'Active customers with no active product to deliver.',
    wired: true,
    predicate: (p) => p.customerstatus === 'active' && p.activeproduct.length === 0,
  },
  {
    id: 'expired-but-active',
    label: 'Expired but active',
    description: 'Active customers whose last subscription day is before today.',
    wired: true,
    predicate: (p) => p.customerstatus === 'active' && subscriptionExpired(p),
  },
  {
    id: 'product-event',
    label: 'Product event',
    description: 'Participants who have product-event records.',
    wired: true,
    predicate: (p) => Object.keys(p.productevent || {}).length > 0,
  },
  {
    id: 'queue-event',
    label: 'Queue event',
    description: 'Participants who have queue records.',
    wired: true,
    predicate: (p) => Object.keys(p.queueevent || {}).length > 0,
  },
  { id: 'watson-status', label: 'Watson status', description: 'Star Labs vs Watson finance status mismatch.', wired: false, note: NOT_WIRED },
  { id: 'first-purchase', label: 'First purchase', description: 'Approved sales leads vs Watson purchases.', wired: false, note: NOT_WIRED },
  { id: 'payment-plan', label: 'Payment plan', description: 'Payment-plan method from Watson.', wired: false, note: NOT_WIRED },
  { id: 'overall-purchase', label: 'Overall purchase', description: 'From participant journey products.', wired: false, note: NOT_WIRED },
  { id: 'journey-onboarding', label: 'Journey onboarding', description: 'From participant journey products.', wired: false, note: NOT_WIRED },
];

export type Dict = Record<string, any>;

// Id lists: blank and non-string entries are dropped so they never count as a product / tag / member.
const arr = (x: unknown): string[] =>
  Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string' && v.trim() !== '') : [];
const tsToIso = (x: any): string | null => {
  if (!x) return null;
  if (typeof x?.toDate === 'function') return x.toDate().toISOString();
  if (typeof x === 'string') return x;
  if (x instanceof Date) return x.toISOString();
  return null;
};
// A saved date as yyyy-mm-dd: day strings are kept as they are, timestamps and ISO strings become their local day.
const toDay = (x: unknown): string | null => dayKey(tsToIso(x));
// participantsproduct docs -> what the product subscription filter needs; cancelled / shifted (any
// case) and docs without a profile id are dropped.
const SKIPPED_PRODUCT_STATUSES = new Set(['cancelled', 'shifted']);
export function toProductSubscriptionDocs(raw: Dict[]): ProductSubscriptionDoc[] {
  return raw
    .filter((d) => typeof d['profileid'] === 'string' && d['profileid'] && !SKIPPED_PRODUCT_STATUSES.has(String(d['status'] ?? '').toLowerCase()))
    .map((d) => ({ profileid: d['profileid'], start: toDay(d['subscriptionstart']), end: toDay(d['subscriptionend']) }));
}
const num = (x: unknown): number | null => (x == null || x === '' || Number.isNaN(Number(x)) ? null : Number(x));
const ageFrom = (iso: string | null): number | null => {
  if (!iso) return null;
  const dob = new Date(iso);
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  if (now.getMonth() < dob.getMonth() || (now.getMonth() === dob.getMonth() && now.getDate() < dob.getDate())) age--;
  return age >= 0 && age < 130 ? age : null;
};

// ================================================================================================
// Data service
// ================================================================================================

// queueId -> profile ids with an active, approved queue token, by whether the token's stage is 'Completed'.
interface QueueMembers {
  completed: Record<string, string[]>;
  live: Record<string, string[]>;
  byStage: Record<string, Record<string, string[]>>; // queueId -> currentstage -> profile ids (live tokens)
}

// Reads and writes the participant collections in the configured Firebase project's Firestore.
@Injectable()
export class ParticipantDataService {
  private readonly firestore = inject(Firestore);
  private readonly authguard = inject(AuthguardService);
  private loggedInProfileId = '';

  get profileId(): string {
    return this.loggedInProfileId;
  }

  constructor() {
    this.authguard
      .getRoles()
      .then((r: Dict) => {
        this.loggedInProfileId = r?.['profile_ref']?.id ?? r?.['profileid'] ?? '';
      })
      .catch(() => undefined);
  }

  // ---------- reads ----------
  getReferenceData(): Observable<ReferenceData> {
    return from(this.loadReference());
  }
  getParticipants(): Observable<Participant[]> {
    return from(this.loadParticipants());
  }
  getAudiences(): Observable<Audience[]> {
    return from(this.loadAudiences());
  }
  private async loadReference(): Promise<ReferenceData> {
    const col = (name: string) => getDocs(collection(this.firestore, name)).catch(() => null);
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
      getDocs(query(collection(this.firestore, 'arena events'), where('type', '==', 'queue'))).catch(() => null),
    ]);
    const named = (snap: any, field: string): NamedRef[] =>
      snap ? snap.docs.map((d: any) => ({ id: d.id, name: d.data()[field] ?? d.id })) : [];
    // event / queue names repeat, so options are listed by name, then newest first
    const dated = (snap: any, nameField: string, dateField: string): DatedRef[] =>
      (snap ? snap.docs : [])
        .map((d: any) => ({ id: d.id, name: d.data()[nameField] ?? d.id, date: tsToIso(d.data()[dateField]) }))
        .sort((a: DatedRef, b: DatedRef) => String(a.name).localeCompare(String(b.name)) || (b.date ?? '').localeCompare(a.date ?? ''));
    const tagList: Tag[] = tags
      ? tags.docs.map((d: any) => {
          const data = d.data();
          return { id: d.id, name: data['name'] ?? d.id, tagsfor: arr(data['tagsfor']), isActive: data['isActive'] !== false };
        })
      : [];
    return {
      journeys: named(journeys, 'journey'),
      products: products ? products.docs.map((d: any) => ({ id: d.id, name: d.data()['product'] ?? d.id, type: d.data()['type'] ?? null })) : [],
      // participant metadata stores the mode NAME, so the name is also the id
      modes: modes ? [...new Set<string>(modes.docs.map((d: any) => String(d.data()['mode'] ?? '')).filter(Boolean))].map((m) => ({ id: m, name: m })) : [],
      tiers: named(tiers, 'tier'),
      tags: tagList,
      events: dated(events, 'name', 'start_date'),
      queues: dated(queues, 'queuename', 'created').map((q) => ({ ...q, stages: this.queueStages(queues, q.id) })),
      journeySegments: this.journeySegments(segmentConfigs, segmentLists),
      queueProductIds: this.queueProductIds(queueProducts),
    };
  }

  // queue generation.stages as stored (stage names, in order)
  private queueStages(snap: QuerySnapshot | null, id: string): string[] {
    const d = snap?.docs.find((x) => x.id === id);
    return d ? arr(d.data()['stages']) : [];
  }

  // Products on a queue that is ongoing or upcoming: arena events of type 'queue', not deleted, whose
  // end day is today or later (the start can be past or future). Dates are checked here, so the query
  // needs no composite index.
  private queueProductIds(snap: QuerySnapshot | null): string[] {
    const today = dayKey(new Date()) ?? '';
    const ids = new Set<string>();
    for (const d of snap?.docs ?? []) {
      const data = d.data() as Dict;
      const end = toDay(data['enddate']);
      const id = data['productref']?.id;
      if (data['delete'] !== true && id && end && end >= today) ids.add(id);
    }
    return [...ids];
  }

  // Live segment board segments in board order (as the segment board), each with its saved member list.
  // Archived and inactive segments are left out: the board places no one in an inactive segment, even
  // though its segmentboardlist doc can still hold the last refreshed list.
  private journeySegments(configs: QuerySnapshot | null, lists: QuerySnapshot | null): JourneySegment[] {
    if (!configs) return [];
    const saved = new Map<string, Dict>();
    for (const d of lists?.docs ?? []) saved.set(d.data()['segmentid'] ?? d.id, d.data());
    return configs.docs
      .map((d) => ({ id: d.id, data: d.data() }))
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

  private async loadParticipants(): Promise<Participant[]> {
    const snap = await getDocs(query(collection(this.firestore, 'participant metadata'), orderBy('name')));
    return snap.docs.map((d) => this.mapParticipant(d.id, d.data() as Dict));
  }

  private mapParticipant(id: string, d: Dict): Participant {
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
      financialstatus: this.normFinancial(d['financialstatus']),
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
      customersupport: this.collapseSupport(d['customersupport']),
      remarks: this.mapRemarks(d['remarks']),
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
      emiStatus: this.mapEmi(d['financedata']?.['paymentstatus']),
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

  private normFinancial(v: unknown): FinancialStatus {
    const s = (v ?? '').toString();
    const allowed: FinancialStatus[] = ['regular', 'fully paid', 'locked', 'defaulted', 'late', 'discontinued', 'banned'];
    return allowed.includes(s as FinancialStatus) ? (s as FinancialStatus) : 'none';
  }

  private collapseSupport(map: unknown): { status: SupportStatus; category: string | null } {
    if (!map || typeof map !== 'object') return { status: 'none', category: null };
    const tickets = Object.values(map as Dict);
    if (!tickets.length) return { status: 'none', category: null };
    const hasOpen = tickets.some((t: any) => t?.status === 'Open' || t?.status === 'open');
    const first = tickets[0] as any;
    return { status: hasOpen ? 'Open' : 'Closed', category: first?.category ?? null };
  }

  private mapRemarks(remarks: unknown): Remark[] {
    if (!Array.isArray(remarks)) return [];
    return remarks.map((r: any) => ({
      date: tsToIso(r?.date) ?? new Date().toISOString(),
      note: r?.note ?? '',
      givenby: r?.givenby ?? '',
    }));
  }

  private mapEmi(v: unknown): EmiStatus {
    const s = (v ?? '').toString().toLowerCase();
    if (!s) return 'none';
    if (s.includes('overdue') || s.includes('default') || s.includes('late')) return 'overdue';
    if (s.includes('complete') || s.includes('paid') || s.includes('closed')) return 'completed';
    if (s.includes('regular') || s.includes('active') || s.includes('track') || s.includes('ongoing')) return 'on-track';
    return 'none';
  }

  private async loadAudiences(): Promise<Audience[]> {
    const [filters, lists, segments] = await Promise.all([
      getDocs(collection(this.firestore, 'searchquery')),
      getDocs(collection(this.firestore, 'participant list')),
      getDocs(collection(this.firestore, 'segments')),
    ]);
    const out: Audience[] = [];
    // soft-deleted docs (isdeleted) stay in Firestore but are not shown
    const live = (docs: typeof filters.docs) => docs.filter((d) => d.data()['isdeleted'] !== true);
    live(filters.docs).forEach((d) => {
      const data = d.data() as Dict;
      const filter = this.mapSavedFilter(data);
      out.push({
        id: data['docid'] ?? d.id,
        name: data['label'] ?? 'Saved filter',
        kind: 'filter',
        communication : data['communication'] ?? false,
        createdBy: data['createdby'] ?? '',
        createdDate: '',
        filter,
        legacySubscriptionEnd: this.legacySubscriptionEnd(data, filter),
      });
    });
    live(lists.docs).forEach((d) => {
      const data = d.data() as Dict;
      out.push({
        id: d.id,
        name: data['listname'] ?? 'List',
        kind: 'list',
        createdBy: data['createdby'] ?? '',
        createdDate: tsToIso(data['createddate']) ?? '',
        live: data['live'] ?? false,
        profileIds: arr(data['profilelist']),
      });
    });
    live(segments.docs).forEach((d) => {
      const data = d.data() as Dict;
      out.push({
        id: d.id,
        name: data['segmentname'] ?? 'Segment',
        kind: 'segment',
        createdBy: '—',
        createdDate: tsToIso(data['createddate']) ?? '',
        memberAudienceIds: arr(data['participantlistid']),
      });
    });
    // createdby holds a profile id: show the creator's name ("You" for the signed-in user)
    const names = await this.profileNames(out.map((a) => a.createdBy)).catch(() => ({}) as Record<string, string>);
    const me = this.loggedInProfileId;
    for (const a of out) a.createdBy = !a.createdBy ? '—' : a.createdBy === me ? 'You' : (names[a.createdBy] ?? 'Unknown');
    return out;
  }

  // profile id -> name from profile_data, 30 ids per query ('in' limit)
  private async profileNames(ids: string[]): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    const unique = [...new Set(ids.filter(Boolean))];
    for (const group of this.chunk(unique, 30)) {
      const snap = await getDocs(query(collection(this.firestore, 'profile_data'), where('profileid', 'in', group)));
      for (const d of snap.docs) {
        const data = d.data() as Dict;
        if (data['name']) out[data['profileid']] = data['name'];
      }
    }
    return out;
  }

  // The analytics keys sit at the top level of the doc; everything only this screen filters on is in pifilter.
  // Mode, add-ons, gifts and bonus are analytics keys too; docs this screen saved earlier have them in pifilter.
  private mapSavedFilter(d: Dict): FilterModel {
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
    f.atcCount = this.countCondition(pi['atcCount']) ?? { op: d['pifilter'] ? 'atLeast' : 'exact', a: atc, b: null };
    f.upCount = this.countCondition(pi['upCount']) ?? { op: 'atLeast', a: num(pi['upCountMin']), b: null };
    f.cpmCount = this.countCondition(pi['cpmCount']) ?? { op: 'atLeast', a: num(pi['cpmCountMin']), b: null };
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
    f.subscription = this.subscriptionFilter(pi['subscription'], d);
    f.productSubscription = this.productSubscriptionFilter(pi['productSubscription']);
    f.consumed = this.productRules(pi['consumed']);
    f.unconsumed = this.productRules(pi['unconsumed']);
    f.consumedMatch = pi['consumedMatch'] === 'any' ? 'any' : 'all';
    f.unconsumedMatch = pi['unconsumedMatch'] === 'any' ? 'any' : 'all';
    return f;
  }

  // A saved {op, a, b}, or null when the doc predates count conditions.
  private countCondition(x: unknown): CountCondition | null {
    if (!x || typeof x !== 'object') return null;
    const c = x as Dict;
    return { op: isCountOp(c['op']) ? c['op'] : 'atLeast', a: num(c['a']), b: num(c['b']) };
  }

  // Comparisons saved as 'gte' / 'lte' / 'eq' read as at least / at most / exact.
  private productRules(x: unknown): ProductCountRule[] {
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
  private productSubscriptionFilter(saved: unknown): ProductSubscriptionFilter {
    const s = (saved && typeof saved === 'object' ? saved : {}) as Dict;
    const relation = SUBSCRIPTION_RELATIONS.some((r) => r.value === s['relation']) ? (s['relation'] as SubscriptionRelation) : 'startBetween';
    const productId = typeof s['productId'] === 'string' && s['productId'] ? s['productId'] : null;
    return { productId, relation, from: toDay(s['from']), to: toDay(s['to']) };
  }

  private subscriptionFilter(saved: unknown, d: Dict): SubscriptionFilter {
    if (saved && typeof saved === 'object') {
      const s = saved as Dict;
      const relation = SUBSCRIPTION_RELATIONS.some((r) => r.value === s['relation']) ? (s['relation'] as SubscriptionRelation) : 'startBetween';
      return { relation, from: toDay(s['from']), to: toDay(s['to']) };
    }
    const start = this.range(d['subscriptionstart']);
    const end = this.range(d['subscriptionend']);
    return !start.from && !start.to && (end.from || end.to) ? { relation: 'endBetween', ...end } : { relation: 'startBetween', ...start };
  }

  // This screen writes subscriptionend only for "End between", so an end range under any other relation
  // was saved by analytics, or before relations, next to a start range.
  private legacySubscriptionEnd(d: Dict, f: FilterModel): Audience['legacySubscriptionEnd'] {
    const end = this.range(d['subscriptionend']);
    return f.subscription.relation !== 'endBetween' && (end.from || end.to) ? end : undefined;
  }

  private range(x: unknown): { from: string | null; to: string | null } {
    if (!x || typeof x !== 'object') return { from: null, to: null };
    const r = x as Dict;
    return { from: toDay(r['start']), to: toDay(r['end']) };
  }

  // ---------- writes (safe set: tags, remarks, audiences, lists) ----------
  private chunk<T>(items: T[], size: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
    return out;
  }

  async persistTags(profileIds: string[], tagIds: string[], mode: 'add' | 'remove'): Promise<void> {
    if (!profileIds.length || !tagIds.length) return;
    const op = mode === 'add' ? arrayUnion(...tagIds) : arrayRemove(...tagIds);
    for (const group of this.chunk(profileIds, 400)) {
      const batch = writeBatch(this.firestore);
      for (const pid of group) batch.update(doc(this.firestore, 'participant metadata', pid), { profiletags: op });
      await batch.commit();
    }
  }

  async persistRemark(profileIds: string[], remark: Remark): Promise<void> {
    if (!profileIds.length) return;
    const entry = { date: new Date(), note: remark.note, givenby: this.loggedInProfileId || remark.givenby };
    for (const group of this.chunk(profileIds, 400)) {
      const batch = writeBatch(this.firestore);
      for (const pid of group) batch.update(doc(this.firestore, 'participant metadata', pid), { remarks: arrayUnion(entry) });
      await batch.commit();
    }
  }

  // Extends each purchase's subscription: logs the current doc to `subscription extend log`, then
  // updates subscriptionend / extendreason / journeystatus on `participantjourneyproduct`.
  // Resolves with the purchases that failed and the step that failed, so the screen can say so and
  // undo its optimistic update (a permission error used to leave the table showing the new end date).
  async extendSubscriptions(purchaseIds: string[], ext: SubscriptionExtension): Promise<ExtendFailure[]> {
    const results = await Promise.all(
      purchaseIds.map(async (id): Promise<ExtendFailure | null> => {
        let step: ExtendFailure['step'] = 'read purchase';
        try {
          const ref = doc(this.firestore, 'participantjourneyproduct', id);
          const snap = await getDoc(ref);
          const current = snap.data();
          if (!current) return { purchaseId: id, step, code: 'not-found' };
          const newEnd = extendedEnd(tsToIso(current['subscriptionend']), ext);
          step = 'write extend log';
          await setDoc(doc(collection(this.firestore, 'subscription extend log')), { ...current, extendreason: ext.reason });
          step = 'update purchase';
          await updateDoc(ref, {
            subscriptionend: newEnd,
            extendreason: ext.reason,
            journeystatus: newEnd < new Date() ? 'completed' : 'ongoing',
          });
          return null;
        } catch (e: any) {
          console.error(`extendSubscriptions: ${step} failed for ${id}`, e);
          return { purchaseId: id, step, code: e?.code ?? 'unknown' };
        }
      })
    );
    return results.filter((r): r is ExtendFailure => !!r);
  }

  // Playlist id -> name, from the collections the analytics screen uses for its recommended columns.
  async loadPlaylistNames(): Promise<Record<string, string>> {
    const sources: Record<string, string> = {
      series: 'seriesName',
      'recommended mix playlist': 'title',
      'solar voice playlist': 'name',
      content_urls: 'title',
    };
    const out: Record<string, string> = {};
    await Promise.all(
      Object.entries(sources).map(async ([coll, field]) => {
        const snap = await getDocs(collection(this.firestore, coll));
        for (const d of snap.docs) out[d.id] = (d.data() as Dict)[field] ?? d.id;
      })
    );
    return out;
  }

  async loadContentAnalytics(): Promise<Dict[]> {
    const snap = await getDocs(collection(this.firestore, 'content analytics'));
    return snap.docs.map((d) => d.data() as Dict);
  }

  // Broadcast in Breakthroughs (analytics' sendChatBroadcast, with its bugs fixed): for every selected
  // participant with an app account, upsert their `supportdesk` thread, add the message, and log a
  // `broadcast_participants` row. Returns how many were sent / skipped (no app account).
  async sendBroadcast(template: Dict, people: Participant[]): Promise<{ sent: number; skipped: number }> {
    const me = this.loggedInProfileId;
    const ids = [...new Set([...people.map((p) => p.profileid), me].filter(Boolean))];
    const uid: Record<string, string> = {};
    let senderEmail = '';
    for (const group of this.chunk(ids, 30)) {
      const snap = await getDocs(query(collection(this.firestore, 'profile_data'), where('profileid', 'in', group)));
      for (const d of snap.docs) {
        const data = d.data() as Dict;
        if (data['user_ref']) uid[data['profileid']] = data['user_ref'].id;
        if (data['profileid'] === me) senderEmail = data['email'] ?? '';
      }
    }
    const senderUid = uid[me] ?? null;
    const analyticsRef = doc(collection(this.firestore, 'broadcast_analytics'));
    await setDoc(analyticsRef, { docid: analyticsRef.id });

    const reachable = people.filter((p) => uid[p.profileid]);
    const personalise = (body: string, p: Participant) =>
      String(body ?? '')
        .replace(/{{name}}/g, p.name)
        .replace(/{{email}}/g, p.email)
        .replace(/{{number}}/g, p.phonenumber);

    // 3 writes per participant, well under the 500-write batch limit
    for (const group of this.chunk(reachable, 150)) {
      const batch = writeBatch(this.firestore);
      for (const p of group) {
        const userUid = uid[p.profileid];
        const deskRef = doc(this.firestore, 'supportdesk', userUid);
        const msgRef = doc(collection(this.firestore, 'supportdesk', userUid, 'messages'));
        const bapRef = doc(collection(this.firestore, 'broadcast_participants'));
        batch.set(
          deskRef,
          {
            email: p.email,
            files: template['files'] ?? [],
            last_message: template['body'],
            last_modification: new Date(),
            last_pending: ['user'],
            last_read_by: ['admin'],
            last_sender_uid: senderUid,
            uid: userUid,
          },
          { merge: true }
        );
        batch.set(msgRef, {
          files: template['files'] ?? [],
          buttonlink: template['link'] ?? null,
          buttonname: template['buttonname'] ?? null,
          message: personalise(template['body'], p),
          messageid: msgRef.id,
          pending: ['user'],
          read_by: ['admin'],
          sender_email: senderEmail,
          sender_uid: senderUid,
          time: new Date(),
        });
        batch.set(bapRef, {
          docid: bapRef.id,
          profile_id: userUid,
          profile_uid: userUid,
          date: new Date(),
          broadcast_templateid: template['docid'] ?? null,
          broadcastname: template['broadcastname'] ?? null,
        });
      }
      await batch.commit();
    }
    return { sent: reachable.length, skipped: people.length - reachable.length };
  }

  // Active + approved queue tokens (as analytics), queueId -> profile ids, split by stage: currentstage
  // 'Completed' finished the queue (as analytics' Queue Event checklist), any other stage is still live.
  async loadQueueTokens(): Promise<QueueMembers> {
    const snap = await getDocs(
      query(collection(this.firestore, 'queue_token'), where('stagestatus', '==', 'Approved'), where('tokenstatus', '==', 'Active'))
    );
    const out: QueueMembers = { completed: {}, live: {}, byStage: {} };
    for (const d of snap.docs) {
      const data = d.data() as Dict;
      const queueId = data['queueref']?.id;
      const completed = data['currentstage'] === 'Completed';
      const byQueue = completed ? out.completed : out.live;
      if (!queueId || !data['profile_id']) continue;
      (byQueue[queueId] ??= []).push(data['profile_id']);
      if (!completed && data['currentstage']) ((out.byStage[queueId] ??= {})[data['currentstage']] ??= []).push(data['profile_id']);
    }
    return out;
  }

  // The product's participantsproduct docs near the filter's range (productSubscriptionQuery), minus
  // cancelled / shifted. Needs the (productref, subscriptionstart) / (productref, subscriptionend)
  // composite indexes; without them Firestore rejects it with failed-precondition.
  async loadProductSubscriptions(s: ProductSubscriptionFilter): Promise<ProductSubscriptionDoc[]> {
    const plan = productSubscriptionQuery(s);
    if (plan.empty || !s.productId) return [];
    const parts = [where('productref', '==', doc(this.firestore, 'products', s.productId))];
    if (plan.field && plan.min) parts.push(where(plan.field, '>=', plan.min));
    if (plan.field && plan.max) parts.push(where(plan.field, '<=', plan.max));
    const snap = await getDocs(query(collection(this.firestore, 'participantsproduct'), ...parts));
    return toProductSubscriptionDocs(snap.docs.map((d) => d.data() as Dict));
  }

  // Everything the Event section's Fetch needs for the given events, read-only. `in` takes at most 30
  // values. Child (non-hero) sub-events also get their product's holders (participantsproduct,
  // status null), as the event funnel's "potential".
  async loadEventDetails(eventIds: string[]): Promise<EventDetailData> {
    const out = emptyEventDetails();
    out.eventIds = [...eventIds];
    const eventRef = (id: string) => doc(this.firestore, 'event collection', id);
    const groups = this.chunk(eventIds, 30);
    const each = (name: string, field: string, value: (ids: string[]) => unknown[]) =>
      Promise.all(groups.map((ids) => getDocs(query(collection(this.firestore, name), where(field, 'in', value(ids))))));
    const refs = (ids: string[]) => ids.map(eventRef);
    const [requestSnaps, eligibilitySnaps, cohortSnaps, zoneSnaps, allocationSnaps, arenaSnaps] = await Promise.all([
      each('event participation request', 'eventref', refs),
      each('e-ticket eligibility', 'eventid', (ids) => ids),
      each('big cohorts', 'eventref', refs),
      each('event zones', 'eventref', refs),
      each('event participant zones', 'eventref', refs),
      each('arena events', 'eventref', refs),
    ]);
    const docs = (snaps: QuerySnapshot[]) => snaps.flatMap((x) => x.docs);
    for (const d of docs(requestSnaps)) {
      const x = d.data() as Dict;
      const eventId = x['eventref']?.id;
      if (!eventId || typeof x['profileid'] !== 'string' || !x['profileid']) continue;
      out.requests.push({ docid: x['docid'] ?? d.id, eventId, profileid: x['profileid'], status: String(x['status'] ?? ''), arenaeventid: x['arenaeventid'] ?? null });
    }
    for (const d of docs(eligibilitySnaps)) {
      const x = d.data() as Dict;
      if (x['eventparticipationid']) out.eligibility[x['eventparticipationid']] = x;
    }
    const cohort = (id: string, x: Dict): EventCohortDoc => ({ id, name: x['name'] ?? id, eventId: x['eventref']?.id ?? null, members: arr(x['participantidlist']) });
    for (const d of docs(cohortSnaps)) out.cohorts.push(cohort(d.id, d.data() as Dict));
    for (const d of docs(zoneSnaps)) {
      const x = d.data() as Dict;
      if (x['eventref']?.id) out.zones.push({ id: d.id, name: x['zonename'] ?? d.id, eventId: x['eventref'].id });
    }
    for (const d of docs(allocationSnaps)) {
      const x = d.data() as Dict;
      if (x['eventref']?.id && x['profileid'] && x['selectedzone'])
        out.allocations.push({ eventId: x['eventref'].id, profileid: x['profileid'], zoneId: x['selectedzone'] });
    }
    const productRefs = new Map<string, unknown>(); // arena id -> its productref as stored
    for (const d of docs(arenaSnaps)) {
      const x = d.data() as Dict;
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
    const [extraSnaps, ownerSnaps] = await Promise.all([
      Promise.all(this.chunk(extra, 30).map((ids) => getDocs(query(collection(this.firestore, 'big cohorts'), where('docid', 'in', ids))))),
      Promise.all(
        children.map((a) =>
          getDocs(query(collection(this.firestore, 'participantsproduct'), where('productref', '==', productRefs.get(a.id)), where('status', '==', null)))
        )
      ),
    ]);
    for (const d of docs(extraSnaps)) out.cohorts.push({ ...cohort(d.id, d.data() as Dict), eventId: null });
    children.forEach((a, i) => {
      a.owners = [...new Set(ownerSnaps[i].docs.map((d) => (d.data() as Dict)['profileid']).filter((x): x is string => typeof x === 'string' && !!x))];
    });
    return out;
  }


  // Delete keeps the doc: it is flagged isdeleted (with who / when) and skipped on load.
  async softDeleteAudience(aud: Audience): Promise<void> {
    const col = aud.kind === 'filter' ? 'searchquery' : aud.kind === 'list' ? 'participant list' : 'segments';
    await updateDoc(doc(this.firestore, col, aud.id), { isdeleted: true, deletedby: this.loggedInProfileId, deleteddate: new Date() });
  }

  async renameAudience(aud: Audience, data: any): Promise<void> {
    if (aud.kind === 'filter') await updateDoc(doc(this.firestore, 'searchquery', aud.id), { label: data?.name?.trim() , communication : data?.communication ?? false });
    else if (aud.kind === 'list') await updateDoc(doc(this.firestore, 'participant list', aud.id), { listname: data?.name ?? '' });
  }

  async persistNewTag(tag: Tag): Promise<void> {
    await setDoc(doc(this.firestore, 'participant tags', tag.id), {
      id: tag.id,
      name: tag.name,
      tagsfor: tag.tagsfor,
      isActive: true,
      created: new Date(),
      createdby: this.loggedInProfileId,
    });
  }

  // Every participant metadata doc holding the tag — read from Firestore, so docs the screen didn't
  // load (e.g. no name) count too.
  async tagHolderDocIds(tagId: string): Promise<string[]> {
    const snap = await getDocs(query(collection(this.firestore, 'participant metadata'), where('profiletags', 'array-contains', tagId)));
    return snap.docs.map((d) => d.id);
  }

  // Takes the tag off everyone who has it; returns their doc ids.
  async removeTagEverywhere(tagId: string): Promise<string[]> {
    const holders = await this.tagHolderDocIds(tagId);
    for (const group of this.chunk(holders, 400)) {
      const batch = writeBatch(this.firestore);
      for (const id of group) batch.update(doc(this.firestore, 'participant metadata', id), { profiletags: arrayRemove(tagId) });
      await batch.commit();
    }
    return holders;
  }

  async deleteTag(tagId: string): Promise<void> {
    await deleteDoc(doc(this.firestore, 'participant tags', tagId));
  }

  // as analytics' tag-participants updateTagsFor
  async persistTagFor(tagId: string, tagsfor: string[]): Promise<void> {
    await updateDoc(doc(this.firestore, 'participant tags', tagId), { tagsfor });
  }

  // isNew: only a new saved filter records its creator; an update keeps the original createdby
  async persistAudience(aud: Audience, isNew = false): Promise<void> {
    const f = aud.filter ?? emptyFilter();
    const s = f.subscription;
    // analytics reads subscriptionstart / subscriptionend as {start, end} day ranges and atccount as an exact count
    const analyticsRange = (relation: SubscriptionRelation) =>
      s.relation === relation && subscriptionActive(s) ? { start: s.from, end: s.to } : { start: null, end: null };
    const condition = (c: CountCondition) => ({ op: c.op, a: c.a, b: c.b });
    // Firestore rejects undefined, and count2 is optional
    const rules = (list: ProductCountRule[]) =>
      list.map((r) => ({ productId: r.productId, comparison: r.comparison, count: r.count, count2: r.count2 ?? null }));
    const data: Dict = {
      docid: aud.id,
      label: aud.name,
      ...(isNew ? { createdby: this.loggedInProfileId } : {}),
      communication : aud?.communication ?? false ,
      customerstatus: f.customerstatus,
      financialstatus: f.financialstatus,
      activejourney: f.activejourney,
      lastcompletedjourney: f.lastcompletedjourney,
      activeproduct: f.activeproduct,
      profiletags: f.profiletags,
      tier: f.tier,
      registereduser: f.registered,
      // analytics filters on these four the same way (any of the values)
      participantmode: f.participantmode,
      addons: f.addons,
      gifts: f.gifts,
      bonus: f.bonus,
      atccount: f.atcCount.op === 'exact' && conditionActive(f.atcCount) ? f.atcCount.a : null,
      subscriptionstart: analyticsRange('startBetween'),
      subscriptionend: analyticsRange('endBetween'),
      pifilter: {
        queues: f.queues,
        customersupport: f.customersupport,
        journeysegments: f.journeysegments,
        atcCount: condition(f.atcCount),
        upCount: condition(f.upCount),
        cpmCount: condition(f.cpmCount),
        upStatus: f.upStatus,
        ageMin: f.ageMin,
        ageMax: f.ageMax,
        events: f.events,
        eventStatus: f.eventStatus,
        queueStatus: f.queueStatus,
        venuefee: f.venuefee,
        eventcohorts: f.eventcohorts,
        eventzones: f.eventzones,
        childevents: f.childevents,
        queuestages: f.queuestages,
        lastevent: f.lastevent,
        lastEventRange: { from: f.lastEventRange.from, to: f.lastEventRange.to },
        exclude: f.exclude,
        subscription: { relation: s.relation, from: s.from, to: s.to },
        productSubscription: {
          productId: f.productSubscription.productId,
          relation: f.productSubscription.relation,
          from: f.productSubscription.from,
          to: f.productSubscription.to,
        },
        consumed: rules(f.consumed),
        unconsumed: rules(f.unconsumed),
        consumedMatch: f.consumedMatch,
        unconsumedMatch: f.unconsumedMatch,
      },
    };
    console.log(data)
    // an analytics end range this screen doesn't apply stays in place unless "End between" replaces it
    if (aud.legacySubscriptionEnd && s.relation !== 'endBetween') delete data['subscriptionend'];
    // mergeFields replaces each written field whole (a deep merge would keep stale keys inside pifilter,
    // e.g. a removed exclusion) and leaves fields only analytics writes untouched.
    await setDoc(doc(this.firestore, 'searchquery', aud.id), data, { mergeFields: Object.keys(data) });
  }

  async persistList(aud: Audience): Promise<void> {
    await setDoc(doc(this.firestore, 'participant list', aud.id), {
      docid: aud.id,
      listname: aud.name,
      profilelist: aud.profileIds ?? [],
      createddate: new Date(),
      createdby: this.loggedInProfileId,
      live: false,
    });
  }
}

// ================================================================================================
// Store
// ================================================================================================

const EMPTY_REF: ReferenceData = {
  journeys: [],
  products: [],
  modes: [],
  tiers: [],
  tags: [],
  events: [],
  queues: [],
  journeySegments: [],
  queueProductIds: [],
};

const AUDIENCE_KIND_LABEL: Record<AudienceKind, string> = { filter: 'Saved filter', list: 'List', segment: 'Segment' };

// The loaded audience and how it has been refined since, e.g. "Segment X · + 2 filters" or
// "Saved filter X · modified". refinement is null while it is used as loaded.
export interface AudienceLabel {
  kind: string;
  name: string;
  refinement: string | null;
}

const toSets = (byId: Record<string, string[]>): Record<string, Set<string>> =>
  Object.fromEntries(Object.entries(byId).map(([id, ids]) => [id, new Set(ids)]));

@Injectable()
export class ParticipantStore {
  private readonly data = inject(ParticipantDataService);

  // --- raw state ---
  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly all = signal<Participant[]>([]);
  readonly reference = signal<ReferenceData>(EMPTY_REF);
  readonly filter = signal<FilterModel>(emptyFilter());
  readonly audiences = signal<Audience[]>([]);
  readonly activeAudienceId = signal<string | null>(null);

  private readonly membership = signal<Set<string> | null>(null);
  readonly signalId = signal<string | null>(null);
  private readonly savedLayout = readColumnLayout();
  readonly columnOrder = signal<string[]>(this.savedLayout?.order ?? [...DEFAULT_VISIBLE_COLUMNS]);
  readonly pinned = signal<Set<string>>(new Set(this.savedLayout?.pinned ?? DEFAULT_PINNED_COLUMNS));
  readonly selectedIds = signal<Set<string>>(new Set());

  // participantsproduct docs per productSubscriptionKey, loaded only once a product AND a date are set
  // (the current filter's and any saved filter's, so their counts are right); a failed query's message
  // per key (a missing index says so)
  readonly productSubDocs = signal<Record<string, ProductSubscriptionDoc[]>>({});
  readonly productSubErrors = signal<Record<string, string>>({});
  readonly productSubLoading = signal(false);
  private readonly productSubRequested = new Set<string>();

  // Event section data (requests, venue fee, cohorts, zones, child sub-events), loaded only by its
  // Fetch button for the events it names; Requested / Confirmed and the Details groups apply once
  // their events are in eventDetails.eventIds
  readonly eventDetails = signal<EventDetailData>(emptyEventDetails());
  readonly eventsFetching = signal(false);
  readonly eventFetchError = signal<string | null>(null);
  // active + approved queue tokens split into completed / live / by stage, loaded by the Queue Fetch
  private readonly queueTokens = signal<QueueMembers>({ completed: {}, live: {}, byStage: {} });
  // until then (or if the load fails) a queue's count is unknown, not 0
  readonly queueTokensLoaded = signal(false);
  readonly queuesFetching = signal(false);
  readonly queueFetchError = signal<string | null>(null);
  // playlist id -> name, loaded the first time a recommended-playlist column is shown
  readonly playlistNames = signal<Record<string, string>>({});
  private playlistNamesRequested = false;

  constructor() {
    effect(() => writeColumnLayout({ order: this.columnOrder(), pinned: [...this.pinned()] }));
    // saved filters' product subscriptions load with the page so their counts are right; the current
    // filter's loads on the rail's Fetch, like the event and queue data
    effect(() => {
      const wanted = this.audiences()
        .map((a) => a.filter?.productSubscription)
        .filter((ps): ps is ProductSubscriptionFilter => !!ps && productSubscriptionActive(ps));
      untracked(() => this.loadProductSubscriptions(wanted));
    });
    effect(() => {
      if (this.playlistNamesRequested || !this.columnOrder().some((c) => PLAYLIST_COLUMNS.includes(c))) return;
      this.playlistNamesRequested = true;
      this.data
        .loadPlaylistNames()
        .then((m) => this.playlistNames.set(m))
        .catch((e) => console.warn('playlist names load failed', e));
    });
  }

  // --- derived state ---
  private readonly metaById = computed<Record<string, Dict>>(() => Object.fromEntries(this.all().map((p) => [p.profileid, p.raw])));
  readonly eventLookups = computed(() => buildEventLookups(this.eventDetails(), this.metaById()));
  private readonly fetchedEvents = computed(() => new Set(this.eventDetails().eventIds));
  private readonly queueSets = computed(() => {
    const tokens = this.queueTokens();
    const byStage: Record<string, Record<string, Set<string>>> = {};
    for (const [q, stages] of Object.entries(tokens.byStage)) byStage[q] = toSets(stages);
    return { completed: toSets(tokens.completed), live: toSets(tokens.live), byStage };
  });
  // last attended event per participant (set on each row when the page loads)
  readonly lastEventByPid = computed<Record<string, { id: string; day: string | null }>>(() => {
    const out: Record<string, { id: string; day: string | null }> = {};
    for (const p of this.all()) if (p.lastevent) out[p.profileid] = { id: p.lastevent, day: p.lasteventdate };
    return out;
  });
  private readonly segmentSets = computed(() => toSets(Object.fromEntries(this.reference().journeySegments.map((s) => [s.id, s.profileIds]))));

  // same-name events / queues are one filter option
  readonly eventGroups = computed(() => nameGroups(this.reference().events));
  readonly queueGroups = computed(() => nameGroups(this.reference().queues));

  readonly filterContext = computed<FilterContext>(() => ({
    ...this.eventLookups(),
    fetchedEvents: this.fetchedEvents(),
    lastEventByPid: this.lastEventByPid(),
    queuesLoaded: this.queueTokensLoaded(),
    stageByQueue: this.queueSets().byStage,
    completedByQueue: this.queueSets().completed,
    liveByQueue: this.queueSets().live,
    segmentMembers: this.segmentSets(),
    eventGroups: this.eventGroups(),
    queueGroups: this.queueGroups(),
    productSubscriptions: this.productSubDocs(),
  }));

  private readonly signalContext = computed<SignalContext>(() => {
    const ref = this.reference();
    return {
      productIds: new Set(ref.products.map((p) => p.id)),
      journeyIds: new Set(ref.journeys.map((j) => j.id)),
      dfuProductIds: new Set(ref.products.filter((p) => p.type === 'DFU').map((p) => p.id)),
      queueProductIds: new Set(ref.queueProductIds),
    };
  });

  readonly filtered = computed<Participant[]>(() => {
    let result = applyFilters(this.all(), this.filter(), this.filterContext());
    const sig = this.activeSignal();
    if (sig) {
      const ref = this.signalContext();
      result = result.filter((p) => sig.predicate(p, ref));
    }
    const member = this.membership();
    if (member) result = result.filter((p) => member.has(p.profileid));
    return result;
  });

  // overview counts computed over the WHOLE base (stable, independent of the current view)
  readonly signalCounts = computed<Record<string, number>>(() => {
    const all = this.all();
    const ref = this.signalContext();
    const counts: Record<string, number> = {};
    for (const s of SIGNALS) counts[s.id] = all.reduce((n, p) => (s.predicate(p, ref) ? n + 1 : n), 0);
    return counts;
  });

  readonly attentionCount = computed<number>(() => {
    const ref = this.signalContext();
    const issues = SIGNALS.filter((s) => s.severity !== 'opportunity' && !s.breakdown);
    return this.all().reduce((n, p) => (issues.some((s) => s.predicate(p, ref)) ? n + 1 : n), 0);
  });

  // --- event / queue option counts (whole base) ---
  private readonly baseIds = computed(() => new Set(this.all().map((p) => p.profileid)));
  private readonly attendedCounts = computed<Record<string, number>>(() => {
    const groups = this.eventGroups();
    const counts: Record<string, number> = {};
    for (const p of this.all()) {
      for (const id of new Set(mapValues(p.productevent).map((e) => canonicalId(groups, e)))) counts[id] = (counts[id] ?? 0) + 1;
    }
    return counts;
  });
  private readonly confirmedCounts = computed(() => this.countMembers(this.eventLookups().confirmedByEvent, this.eventGroups()));
  private readonly requestedCounts = computed(() => this.countMembers(this.eventLookups().requestedByEvent, this.eventGroups()));
  private readonly completedQueueCounts = computed(() => this.countMembers(this.queueSets().completed, this.queueGroups()));
  private readonly liveQueueCounts = computed(() => this.countMembers(this.queueSets().live, this.queueGroups()));

  // Participants per event / queue option under the section's current switch (Attended / Requested /
  // Confirmed, Completed / Live). Requested / Confirmed counts exist only for fetched events.
  readonly eventCounts = computed<Record<string, number>>(() => {
    const status = this.filter().eventStatus;
    return status === 'confirmed' ? this.confirmedCounts() : status === 'requested' ? this.requestedCounts() : this.attendedCounts();
  });
  // people per last-attended event option
  readonly lastEventCounts = computed<Record<string, number>>(() => {
    const groups = this.eventGroups();
    const counts: Record<string, number> = {};
    for (const last of Object.values(this.lastEventByPid())) {
      const id = canonicalId(groups, last.id);
      counts[id] = (counts[id] ?? 0) + 1;
    }
    return counts;
  });

  // --- event Details / queue stage options, from what Fetch loaded for the included events ---
  readonly includedEventIds = computed(() => includedEvents(this.filter(), this.filterContext()));
  // events the section names that Fetch hasn't loaded yet (what the button would load)
  readonly unfetchedEvents = computed(() => {
    const fetched = this.fetchedEvents();
    return namedEvents(this.filter(), this.filterContext()).filter((id) => !fetched.has(id));
  });
  readonly detailsReady = computed(() => groupReady('venuefee', this.filter(), this.filterContext()));
  readonly detailOptions = computed(() => {
    const ids = new Set(this.includedEventIds());
    const data = this.eventDetails();
    const look = this.eventLookups();
    const base = this.baseIds();
    const size = (set: Set<string> | undefined) => [...(set ?? [])].filter((pid) => base.has(pid)).length;
    const arenas = data.arenas.filter((a) => ids.has(a.eventId));
    const arenaCohorts = new Set(arenas.flatMap((a) => a.eligibility.cohortid));
    const fee = (v: VenueFeeStatus) => {
      const pids = new Set<string>();
      for (const id of ids) for (const [pid, st] of Object.entries(look.venueFeeByEvent[id] ?? {})) if (st.has(v)) pids.add(pid);
      return size(pids);
    };
    const zoned = new Set([...ids].flatMap((id) => [...(look.zonedByEvent[id] ?? [])]));
    return {
      venuefee: (['paid', 'notpaid', 'exempted'] as VenueFeeStatus[]).map((v) => ({ value: v, label: VENUE_FEE_LABELS[v], count: fee(v) })),
      eventcohorts: data.cohorts
        .filter((c) => (c.eventId && ids.has(c.eventId)) || arenaCohorts.has(c.id))
        .sort(byName)
        .map((c) => ({ value: c.id, label: c.name, count: size(look.cohortMembers[c.id]) })),
      eventzones: [
        ...data.zones
          .filter((z) => ids.has(z.eventId))
          .sort(byName)
          .map((z) => ({ value: z.id, label: z.name, count: size(look.zoneMembers[z.id]) })),
        { value: NO_ZONE, label: 'No zone', hint: 'no zone allocation for these events', count: base.size - [...zoned].filter((pid) => base.has(pid)).length },
      ],
      childevents: arenas
        .filter((a) => !a.heroevent)
        .flatMap((a) => [
          { value: `${a.id}:eligible`, label: `${a.title} · Eligible`, hint: 'requested and passes its eligibility', count: size(look.childMembers[`${a.id}:eligible`]) },
          { value: `${a.id}:notrequested`, label: `${a.title} · Not requested`, hint: 'holds its product, no request', count: size(look.childMembers[`${a.id}:notrequested`]) },
        ]),
    };
  });
  // labels of fetched options, for the chips
  private readonly detailNames = computed<Record<string, string>>(() => {
    const data = this.eventDetails();
    const names: Record<string, string> = {};
    for (const c of data.cohorts) names[c.id] = c.name;
    for (const z of data.zones) names[z.id] = z.name;
    for (const a of data.arenas) {
      names[`${a.id}:eligible`] = `${a.title} · Eligible`;
      names[`${a.id}:notrequested`] = `${a.title} · Not requested`;
    }
    return names;
  });
  // stages of the included queues (queue generation.stages), with live members per stage
  readonly stageOptions = computed(() => {
    const queues = includedQueues(this.filter(), this.filterContext());
    const ref = this.reference().queues;
    const byStage = this.queueSets().byStage;
    const base = this.baseIds();
    const stages: string[] = [];
    for (const q of queues) for (const st of ref.find((x) => x.id === q)?.stages ?? []) if (st !== 'Completed' && !stages.includes(st)) stages.push(st);
    return stages.map((st) => {
      const pids = new Set(queues.flatMap((q) => [...(byStage[q]?.[st] ?? [])]));
      return { value: st, label: st, count: this.queueTokensLoaded() ? [...pids].filter((pid) => base.has(pid)).length : null };
    });
  });
  readonly queueCounts = computed<Record<string, number>>(() =>
    this.filter().queueStatus === 'live' ? this.liveQueueCounts() : this.completedQueueCounts()
  );

  // Per option (same-name ids together, each person once). Only ids in the loaded base count, so an
  // option's count is what ticking it alone shows.
  private countMembers(byId: Record<string, Set<string>>, groups: Record<string, string[]>): Record<string, number> {
    const base = this.baseIds();
    const members: Record<string, Set<string>> = {};
    for (const [id, pids] of Object.entries(byId)) {
      const option = (members[canonicalId(groups, id)] ??= new Set());
      for (const pid of pids) if (base.has(pid)) option.add(pid);
    }
    return Object.fromEntries(Object.entries(members).map(([id, pids]) => [id, pids.size]));
  }

  readonly activeSignal = computed<SignalDef | null>(() => {
    const id = this.signalId();
    return id ? SIGNAL_MAP[id] ?? null : null;
  });

  // live member count per audience over the loaded participants; null = not countable yet: a saved
  // filter with an event / queue part whose data hasn't been fetched
  readonly audienceCounts = computed<Record<string, number | null>>(() => {
    const ctx = this.filterContext();
    const counts: Record<string, number | null> = {};
    for (const a of this.audiences()) {
      const f = a.kind === 'filter' ? a.filter : undefined;
      const pendingProduct = !!f && productSubscriptionActive(f.productSubscription) && !(productSubscriptionKey(f.productSubscription) in this.productSubDocs());
      const pendingFetch = !!f && CHECK_GROUPS.some((g) => ((f[g] as string[]).length || f.exclude[g]?.length) && !groupReady(g, f, ctx));
      const pending = pendingProduct || pendingFetch;
      counts[a.id] = pending ? null : this.resolveAudienceIds(a).size;
    }
    return counts;
  });

  readonly chips = computed<FilterChip[]>(() => deriveChips(this.filter(), this.reference(), this.detailNames(), this.filterContext()));
  readonly activeFilterCount = computed(() => this.chips().length);
  readonly filterTouched = computed(() => filterTouched(this.filter()));

  // --- loaded audience (list / segment / saved filter) and its refinement ---
  readonly activeAudience = computed<Audience | null>(() => this.audiences().find((a) => a.id === this.activeAudienceId()) ?? null);
  // list / segment: how many filters were added on top of it
  readonly audienceExtraFilters = computed(() => {
    const aud = this.activeAudience();
    return aud && aud.kind !== 'filter' ? this.activeFilterCount() : 0;
  });
  // saved filter: the current filter no longer matches what was saved
  readonly audienceModified = computed(() => {
    const aud = this.activeAudience();
    return aud?.kind === 'filter' && !!aud.filter && filterSignature(this.normalizeSaved(aud.filter)) !== filterSignature(this.filter());
  });
  readonly audienceLabel = computed<AudienceLabel | null>(() => {
    const aud = this.activeAudience();
    if (!aud) return null;
    const extra = this.audienceExtraFilters();
    const refinement = aud.kind === 'filter' ? (this.audienceModified() ? 'modified' : null) : extra ? `+ ${extra} filter${extra === 1 ? '' : 's'}` : null;
    return { kind: AUDIENCE_KIND_LABEL[aud.kind], name: aud.name, refinement };
  });

  readonly totalCount = computed(() => this.all().length);
  readonly filteredCount = computed(() => this.filtered().length);

  readonly selectedParticipants = computed<Participant[]>(() => {
    const ids = this.selectedIds();
    return this.filtered().filter((p) => ids.has(p.profileid));
  });

  // Scope is filtered ∩ selected EVERYWHERE — count, bar, and every bulk action — so a tag/remark/extend
  // can never silently hit rows hidden by the current filter/search/signal.
  readonly selectedCount = computed(() => this.selectedParticipants().length);
  private selectedProfileIds(): string[] {
    return this.selectedParticipants().map((p) => p.profileid);
  }
  readonly hiddenSelectedCount = computed(() => this.selectedIds().size - this.selectedParticipants().length);

  readonly displayedColumns = computed<string[]>(() => {
    const order = this.columnOrder();
    const pin = this.pinned();
    const pinnedCols = order.filter((c) => pin.has(c));
    const rest = order.filter((c) => !pin.has(c));
    return ['select', ...pinnedCols, ...rest];
  });

  readonly availableColumns = computed(() => {
    const current = new Set(this.columnOrder());
    return Object.values(COLUMN_DEF_MAP)
      .filter((c) => !current.has(c.key))
      .sort((a, b) => a.label.localeCompare(b.label));
  });

  readonly allFilteredSelected = computed(() => {
    const f = this.filtered();
    if (!f.length) return false;
    const ids = this.selectedIds();
    return f.every((p) => ids.has(p.profileid));
  });

  // --- lifecycle ---
  init(): void {
    this.loading.set(true);
    this.loadError.set(false);
    // the table only needs participants + reference names; audiences load alongside
    forkJoin({
      reference: this.data.getReferenceData(),
      participants: this.data.getParticipants(),
    }).subscribe({
      next: ({ reference, participants }) => {
        this.reference.set(reference);
        const days: Record<string, string | null> = Object.fromEntries(reference.events.map((e) => [e.id, dayKey(e.date)]));
        this.all.set(
          participants.map((p) => {
            const last = lastAttendedEvent(p, days);
            return last ? { ...p, lastevent: last.id, lasteventdate: last.day } : p;
          })
        );
        this.loading.set(false);
      },
      error: (e) => {
        console.error('Participant Intelligence load failed', e);
        this.loadError.set(true);
        this.loading.set(false);
      },
    });

    this.eventDetails.set(emptyEventDetails());
    this.eventFetchError.set(null);
    this.productSubDocs.set({});
    this.productSubErrors.set({});
    this.productSubRequested.clear();
    this.queueTokensLoaded.set(false);
    this.queueFetchError.set(null);

    this.data.getAudiences().subscribe({
      next: (a) => this.audiences.set(a),
      error: (e) => console.warn('audiences load failed', e),
    });
  }

  // --- filtering ---
  // A loaded list / segment / saved filter stays loaded: new filters refine it (see audienceLabel).
  patchFilter(patch: Partial<FilterModel>): void {
    this.filter.update((f) => ({ ...f, ...patch }));
  }

  setSearch(term: string): void {
    this.filter.update((f) => ({ ...f, search: term }));
  }

  // Reset / Clear all: filters, the insight card and the loaded list / segment / saved filter.
  clearFilter(): void {
    this.filter.set(emptyFilter());
    this.membership.set(null);
    this.activeAudienceId.set(null);
    this.signalId.set(null);
  }

  // --- intelligence signals ---
  // Clicking the active card again turns it off; another card starts a fresh view with only that insight.
  applySignal(id: string): void {
    if (this.signalId() === id) {
      this.signalId.set(null);
      return;
    }
    this.filter.set(emptyFilter());
    this.membership.set(null);
    this.activeAudienceId.set(null);
    this.signalId.set(id);
    this.clearSelection();
  }

  clearSignal(): void {
    this.signalId.set(null);
  }

  removeChip(chip: FilterChip): void {
    this.filter.update((f) => {
      const next: FilterModel = structuredClone(f);
      const g = chip.group;
      if (g === 'atcCount' || g === 'upCount' || g === 'cpmCount') next[g] = emptyCondition();
      else if (g === 'ageMin') {
        next.ageMin = null;
        next.ageMax = null;
      } else if (g === 'subscription') next.subscription = { ...next.subscription, from: null, to: null };
      else if (g === 'productSubscription') next.productSubscription = emptyFilter().productSubscription;
      else if (g === 'lastEventRange') next.lastEventRange = { from: null, to: null };
      else if (g === 'consumed' || g === 'unconsumed') next[g] = next[g].filter((_, i) => String(i) !== chip.value);
      else if (chip.exclude) {
        const cg = g as CheckGroup;
        next.exclude = { ...next.exclude, [cg]: (next.exclude[cg] ?? []).filter((v) => v !== chip.value) };
      } else {
        const rec = next as unknown as Record<string, string[]>;
        rec[g as string] = (rec[g as string] ?? []).filter((v) => v !== chip.value);
      }
      return next;
    });
  }

  // Drops the loaded list / segment / saved filter but keeps the filters currently applied.
  removeAudience(): void {
    this.membership.set(null);
    this.activeAudienceId.set(null);
  }

  // --- selection ---
  isSelected(id: string): boolean {
    return this.selectedIds().has(id);
  }

  toggleOne(id: string): void {
    this.selectedIds.update((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  toggleAllFiltered(checked: boolean): void {
    const ids = this.filtered().map((p) => p.profileid);
    this.selectedIds.update((s) => {
      const next = new Set(s);
      if (checked) ids.forEach((id) => next.add(id));
      else ids.forEach((id) => next.delete(id));
      return next;
    });
  }

  clearSelection(): void {
    this.selectedIds.set(new Set());
  }

  // --- columns ---
  addColumn(key: string): void {
    if (this.columnOrder().includes(key)) return;
    this.columnOrder.update((o) => [...o, key]);
  }

  removeColumn(key: string): void {
    if (key === 'name') return;
    this.columnOrder.update((o) => o.filter((c) => c !== key));
    this.pinned.update((p) => {
      const next = new Set(p);
      next.delete(key);
      return next;
    });
  }

  togglePin(key: string): void {
    this.pinned.update((p) => {
      const next = new Set(p);
      next.has(key) ? next.delete(key) : next.add(key);
      next.add('name');
      return next;
    });
  }

  moveColumn(key: string, dir: -1 | 1): void {
    this.columnOrder.update((o) => {
      const arr = [...o];
      const i = arr.indexOf(key);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= arr.length) return arr;
      [arr[i], arr[j]] = [arr[j], arr[i]];
      return arr;
    });
  }

  // "View recommended": show / hide the three recommended-playlist columns (as analytics)
  toggleRecommendedColumns(): void {
    const shown = PLAYLIST_COLUMNS.every((c) => this.columnOrder().includes(c));
    this.columnOrder.update((o) => (shown ? o.filter((c) => !PLAYLIST_COLUMNS.includes(c)) : [...o, ...PLAYLIST_COLUMNS.filter((c) => !o.includes(c))]));
  }

  resetColumns(): void {
    this.columnOrder.set([...DEFAULT_VISIBLE_COLUMNS]);
    this.pinned.set(new Set(DEFAULT_PINNED_COLUMNS));
  }

  // --- audiences ---
  loadAudience(id: string): void {
    const aud = this.audiences().find((a) => a.id === id);
    if (!aud) return;
    this.activeAudienceId.set(id);
    if (aud.kind === 'filter' && aud.filter) {
      this.filter.set(this.normalizeSaved(aud.filter));
      this.membership.set(null);
    } else {
      this.filter.set(emptyFilter());
      this.membership.set(this.resolveAudienceIds(aud));
    }
    this.clearSelection();
  }

  // A saved filter as the rail shows it: events / queues under their name's option (older saves hold
  // any same-name id) and tags that no longer exist dropped. Skipped while the tag list is empty
  // (not loaded or failed), so a load error never strips tags.
  private normalizeSaved(saved: FilterModel): FilterModel {
    const f = structuredClone(saved);
    const ref = this.reference();
    const canon = (ids: string[] | undefined, groups: Record<string, string[]>) => [...new Set((ids ?? []).map((id) => canonicalId(groups, id)))];
    f.events = canon(f.events, this.eventGroups());
    f.queues = canon(f.queues, this.queueGroups());
    f.lastevent = canon(f.lastevent, this.eventGroups());
    f.exclude = {
      ...f.exclude,
      events: canon(f.exclude.events, this.eventGroups()),
      queues: canon(f.exclude.queues, this.queueGroups()),
      lastevent: canon(f.exclude.lastevent, this.eventGroups()),
    };
    if (ref.tags.length) {
      const known = new Set(ref.tags.map((t) => t.id));
      f.profiletags = f.profiletags.filter((id) => known.has(id));
      f.exclude = { ...f.exclude, profiletags: (f.exclude.profiletags ?? []).filter((id) => known.has(id)) };
    }
    return f;
  }

  // Names are unique within their own kind (case-insensitive, trimmed).
  nameTaken(kind: AudienceKind, name: string, exceptId: string | null = null): boolean {
    const key = name.trim().toLowerCase();
    return this.audiences().some((a) => a.kind === kind && a.id !== exceptId && a.name.trim().toLowerCase() === key);
  }

  saveCurrentAsAudience(data : any): Audience {
    const aud: Audience = {
      id: `aud-${Date.now()}`,
      name: data?.name?.trim(),
      communication : data?.communication ?? false,
      kind: 'filter',
      createdBy: 'You',
      createdDate: new Date().toISOString(),
      filter: structuredClone(this.filter()),
    };
    this.audiences.update((list) => [...list, aud]);
    this.activateSavedFilter(aud.id);
    this.data.persistAudience(aud, true).catch((e) => console.error('persistAudience failed', e));
    return aud;
  }

  saveSelectionAsList(name: string): Audience {
    const ids = this.selectedProfileIds();
    const aud: Audience = {
      id: `aud-${Date.now()}`,
      name: name.trim(),
      kind: 'list',
      createdBy: 'You',
      createdDate: new Date().toISOString(),
      live: false,
      profileIds: ids,
    };
    this.audiences.update((list) => [...list, aud]);
    this.data.persistList(aud).catch((e) => console.error('persistList failed', e));
    return aud;
  }

  renameAudience(id: string, data : any): void {
    const aud = this.audiences().find((a) => a.id === id);
    if (!aud) return;
    this.audiences.update((list) => list.map((a) => (a.id === id ? a.kind === 'filter' ? { ...a, name: data?.name?.trim() ?? '' , communication : data?.communication ?? false } : { ...a, name: data?.name?.trim() ?? '' , } : a)));
    this.data.renameAudience(aud, data).catch((e) => console.error('renameAudience failed', e));
  }

  // Overwrites a saved filter with the current filter model.
  updateAudienceFilter(id: string): void {
    const aud = this.audiences().find((a) => a.id === id && a.kind === 'filter');
    if (!aud) return;
    const filter = structuredClone(this.filter());
    // saving "End between" writes its own end range over the analytics one
    const legacySubscriptionEnd = filter.subscription.relation === 'endBetween' ? undefined : aud.legacySubscriptionEnd;
    const updated: Audience = { ...aud, filter, legacySubscriptionEnd };
    this.audiences.update((list) => list.map((a) => (a.id === id ? updated : a)));
    this.activateSavedFilter(id);
    this.data.persistAudience(updated).catch((e) => console.error('persistAudience failed', e));
  }

  // A saved filter holds no list / segment membership, so it only becomes the loaded audience when
  // none is loaded; otherwise the label would hide the membership that still narrows the rows.
  private activateSavedFilter(id: string): void {
    if (!this.membership()) this.activeAudienceId.set(id);
  }

  deleteAudience(id: string): void {
    const aud = this.audiences().find((a) => a.id === id);
    if (!aud) return;
    this.audiences.update((list) => list.filter((a) => a.id !== id));
    if (this.activeAudienceId() === id) this.removeAudience();
    this.data.softDeleteAudience(aud).catch((e) => console.error('softDeleteAudience failed', e));
  }

  // The saved filter's chips and the current ones, for the update confirmation.
  updatePreview(id: string): FilterDiff | null {
    const aud = this.audiences().find((a) => a.id === id && a.kind === 'filter');
    if (!aud?.filter) return null;
    const before = deriveChips(this.normalizeSaved(aud.filter), this.reference()).map((c) => c.label);
    return filterDiff(before, this.chips().map((c) => c.label));
  }

  // An audience's participants A–Z (the pipelines view).
  audienceMembers(id: string): Participant[] {
    const aud = this.audiences().find((a) => a.id === id);
    if (!aud) return [];
    const ids = this.resolveAudienceIds(aud);
    return this.all()
      .filter((p) => ids.has(p.profileid))
      .sort((a, b) => LABEL_ORDER.compare(a.name, b.name));
  }

  private resolveAudienceIds(aud: Audience): Set<string> {
    if (aud.kind === 'filter' && aud.filter) {
      return new Set(applyFilters(this.all(), this.normalizeSaved(aud.filter), this.filterContext()).map((p) => p.profileid));
    }
    if (aud.kind === 'list') {
      return new Set(aud.profileIds ?? []);
    }
    // segment = union of members
    const out = new Set<string>();
    for (const memberId of aud.memberAudienceIds ?? []) {
      const member = this.audiences().find((a) => a.id === memberId);
      if (member) this.resolveAudienceIds(member).forEach((id) => out.add(id));
    }
    return out;
  }

  // Each query runs once per key (Refresh clears them). A failure is kept as that key's message and not
  // retried by every keystroke: with a missing index it would fail the same way.
  private async loadProductSubscriptions(filters: ProductSubscriptionFilter[]): Promise<void> {
    const byKey = new Map(filters.map((ps) => [productSubscriptionKey(ps), ps]));
    const missing = [...byKey].filter(([key]) => !this.productSubRequested.has(key));
    if (!missing.length) return;
    missing.forEach(([key]) => this.productSubRequested.add(key));
    this.productSubLoading.set(true);
    await Promise.all(
      missing.map(async ([key, ps]) => {
        try {
          const docs = await this.data.loadProductSubscriptions(ps);
          this.productSubDocs.update((m) => ({ ...m, [key]: docs }));
        } catch (e: any) {
          console.error('loading participantsproduct failed', e);
          const msg =
            e?.code === 'failed-precondition'
              ? "This filter isn't available yet: its Firestore index hasn't been deployed."
              : "Couldn't load this product's subscriptions. Try Refetch.";
          this.productSubErrors.update((m) => ({ ...m, [key]: msg }));
        }
      })
    );
    this.productSubLoading.set(false);
  }

  // --- the rail's one Fetch button: everything a filter needs from outside participant metadata ---
  private readonly currentPsubKey = computed(() => {
    const ps = this.filter().productSubscription;
    return productSubscriptionActive(ps) ? productSubscriptionKey(ps) : null;
  });
  private readonly queuesNamed = computed(() => {
    const f = this.filter();
    return f.queues.length > 0 || (f.exclude.queues?.length ?? 0) > 0;
  });
  // what Fetch would load now: events not fetched yet, the queue tokens, the product subscription
  readonly fetchNeeds = computed(() => {
    const key = this.currentPsubKey();
    const events = this.unfetchedEvents().length;
    const queues = this.queuesNamed() && !this.queueTokensLoaded();
    const product = !!key && !(key in this.productSubDocs()) && !(key in this.productSubErrors());
    const parts = [events ? `${events} event${events === 1 ? '' : 's'}` : '', queues ? 'queues' : '', product ? 'product subscription' : ''].filter(Boolean);
    return { events, queues, product, any: parts.length > 0, label: parts.join(', ') };
  });
  readonly fetching = computed(() => this.eventsFetching() || this.queuesFetching() || this.productSubLoading());
  // something the current filter uses was fetched, so Refetch makes sense
  readonly canRefetch = computed(
    () => this.includedEventIds().length > 0 || namedEvents(this.filter(), this.filterContext()).length > 0 || (this.queuesNamed() && this.queueTokensLoaded()) || !!this.currentPsubKey()
  );
  readonly fetchError = computed(() => [this.eventFetchError(), this.queueFetchError()].filter(Boolean).join(' '));

  // Fetch: loads what the current filter is missing, all at once. Refetch reloads all of it.
  async fetchAll(refetch = false): Promise<void> {
    if (this.fetching()) return;
    const key = this.currentPsubKey();
    if (refetch && key) {
      this.productSubRequested.delete(key);
      this.productSubDocs.update(({ [key]: _, ...rest }) => rest);
      this.productSubErrors.update(({ [key]: _, ...rest }) => rest);
    }
    const jobs: Promise<void>[] = [this.fetchEvents(refetch)];
    if (this.queuesNamed() && (refetch || !this.queueTokensLoaded())) jobs.push(this.fetchQueues());
    if (key) jobs.push(this.loadProductSubscriptions([this.filter().productSubscription]));
    await Promise.all(jobs);
  }

  // Event data: requests, venue fee, cohorts, zones and child sub-events for the events the Event
  // section names (refetch = every one of them again), in one go; nothing loads on a tick.
  async fetchEvents(refetch = false): Promise<void> {
    const ids = refetch ? namedEvents(this.filter(), this.filterContext()) : this.unfetchedEvents();
    if (!ids.length || this.eventsFetching()) return;
    this.eventsFetching.set(true);
    this.eventFetchError.set(null);
    try {
      const loaded = await this.data.loadEventDetails(ids);
      this.eventDetails.update((d) => mergeEventDetails(d, loaded));
    } catch (e: any) {
      console.error('event fetch failed', e);
      this.eventFetchError.set(e?.code === 'failed-precondition' ? 'This needs a Firestore index.' : "Couldn't load the event data.");
    } finally {
      this.eventsFetching.set(false);
    }
  }

  // Queue data: every active, approved queue token, once (as analytics); refetch reloads them.
  async fetchQueues(): Promise<void> {
    if (this.queuesFetching()) return;
    this.queuesFetching.set(true);
    this.queueFetchError.set(null);
    try {
      this.queueTokens.set(await this.data.loadQueueTokens());
      this.queueTokensLoaded.set(true);
    } catch (e) {
      console.error('queue token load failed', e);
      this.queueFetchError.set("Couldn't load the queue data.");
    } finally {
      this.queuesFetching.set(false);
    }
  }


  // --- bulk mutations (optimistic local update + persisted via the data service) ---
  // Scope = filtered ∩ selected (selectedProfileIds), so hidden rows are never silently mutated.
  addRemarkToSelected(note: string, givenby = 'You'): void {
    const idList = this.selectedProfileIds();
    const ids = new Set(idList);
    const remark: Remark = { date: new Date().toISOString(), note, givenby };
    this.all.update((list) => list.map((p) => (ids.has(p.profileid) ? { ...p, remarks: [...p.remarks, remark] } : p)));
    this.data.persistRemark(idList, remark).catch((e) => console.error('persistRemark failed', e));
  }

  addTagsToSelected(tagIds: string[]): void {
    const idList = this.selectedProfileIds();
    const ids = new Set(idList);
    this.all.update((list) =>
      list.map((p) =>
        ids.has(p.profileid) ? { ...p, profiletags: Array.from(new Set([...p.profiletags, ...tagIds])) } : p
      )
    );
    this.data.persistTags(idList, tagIds, 'add').catch((e) => console.error('persistTags(add) failed', e));
  }

  removeTagsFromSelected(tagIds: string[]): void {
    const idList = this.selectedProfileIds();
    const ids = new Set(idList);
    this.all.update((list) =>
      list.map((p) => (ids.has(p.profileid) ? { ...p, profiletags: p.profiletags.filter((t) => !tagIds.includes(t)) } : p))
    );
    this.data.persistTags(idList, tagIds, 'remove').catch((e) => console.error('persistTags(remove) failed', e));
  }

  // Only participants with a subscription purchase (active / non active) can be extended.
  // Returns how many were extended.
  // profileids = the rows left ticked in the dialog (default: every extendable selected participant).
  // Updates the table at once, waits for the writes, and puts back the rows whose write failed.
  async extendSubscriptionForSelected(ext: SubscriptionExtension, profileids?: string[]): Promise<{ extended: number; failures: ExtendFailure[] }> {
    const only = profileids ? new Set(profileids) : null;
    const targets = this.selectedParticipants().filter((p) => p.subscriptionPurchaseId && (!only || only.has(p.profileid)));
    const before = new Map(targets.map((p) => [p.profileid, p]));
    this.all.update((list) =>
      list.map((p) => {
        if (!before.has(p.profileid)) return p;
        const end = extendedEnd(p.subscriptionend, ext).toISOString();
        return { ...p, subscriptionend: end, ...(p.isLastSubscription ? { lastSubscriptionEnd: end } : { currentSubscriptionEnd: end }) };
      })
    );
    const failures = await this.data.extendSubscriptions(targets.map((p) => p.subscriptionPurchaseId as string), ext);
    if (failures.length) {
      const failed = new Set(failures.map((f) => f.purchaseId));
      const undo = new Map(targets.filter((p) => failed.has(p.subscriptionPurchaseId as string)).map((p) => [p.profileid, p]));
      this.all.update((list) => list.map((p) => undo.get(p.profileid) ?? p));
    }
    return { extended: targets.length - failures.length, failures };
  }

  createTag(name: string, tagsfor: string[]): Tag {
    const tag: Tag = { id: `tg-${Date.now()}`, name, tagsfor, isActive: true };
    this.reference.update((r) => ({ ...r, tags: [...r.tags, tag] }));
    this.data.persistNewTag(tag).catch((e) => console.error('persistNewTag failed', e));
    return tag;
  }

  // participants holding each tag, over the loaded base
  readonly tagCounts = computed<Record<string, number>>(() => {
    const counts: Record<string, number> = {};
    for (const p of this.all()) for (const id of new Set(p.profiletags)) counts[id] = (counts[id] ?? 0) + 1;
    return counts;
  });

  // Removes the tag from every participant who has it (Firestore query, not only the loaded rows).
  async removeTagFromAll(tagId: string): Promise<number> {
    const removed = await this.data.removeTagEverywhere(tagId);
    this.all.update((list) => list.map((p) => (p.profiletags.includes(tagId) ? { ...p, profiletags: p.profiletags.filter((t) => t !== tagId) } : p)));
    return removed.length;
  }

  // Deletes the tag doc only once no participant holds it; otherwise returns how many still do.
  async deleteTag(tagId: string): Promise<number> {
    const holders = await this.data.tagHolderDocIds(tagId);
    if (holders.length) return holders.length;
    await this.data.deleteTag(tagId);
    this.reference.update((r) => ({ ...r, tags: r.tags.filter((t) => t.id !== tagId) }));
    this.filter.update((f) => ({
      ...f,
      profiletags: f.profiletags.filter((id) => id !== tagId),
      exclude: { ...f.exclude, profiletags: (f.exclude.profiletags ?? []).filter((id) => id !== tagId) },
    }));
    return 0;
  }

  setTagFor(tagId: string, tagsfor: string[]): void {
    this.reference.update((r) => ({ ...r, tags: r.tags.map((t) => (t.id === tagId ? { ...t, tagsfor } : t)) }));
    this.data.persistTagFor(tagId, tagsfor).catch((e) => console.error('persistTagFor failed', e));
  }
}

// ================================================================================================
// Dialog: prompt
// ================================================================================================

export interface PromptData {
  title: string;
  subtitle?: string;
  label: string;
  placeholder?: string;
  confirmText?: string;
  icon?: string;
  value?: string;
  communication ?: boolean;
  // returns an error message to block saving (e.g. a duplicate name), or null
  validate?: (value: string) => string | null;
  type : string;
}

@Component({
  selector: 'app-prompt-dialog',
  imports: [FormsModule],
  styles: `
    .dlg-error {
      display: block;
      margin-top: 6px;
      font-size: 12px;
      color: var(--pi-status-banned);
    }
    .communication-option {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 14px;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    cursor: pointer;
    width: fit-content;
    transition: all 0.2s ease;
  }

  .communication-option:hover {
    background: #f1f5f9;
    border-color: #94a3b8;
  }

  .communication-option input {
    width: 16px;
    height: 16px;
    accent-color: #2563eb;
    cursor: pointer;
  }

  .communication-option label {
    font-size: 14px;
    font-weight: 500;
    color: #334155;
    cursor: pointer;
    user-select: none;
  }
  `,
  template: `
    <div class="dlg">
      <div class="dlg-head">
        <span class="ic"><span class="material-symbols-rounded">{{ data.icon || 'bookmark_add' }}</span></span>
        <div>
          <h2>{{ data.title }}</h2>
          @if (data.subtitle) {
            <p>{{ data.subtitle }}</p>
          }
        </div>
        <button class="x" (click)="ref.close()"><span class="material-symbols-rounded">close</span></button>
      </div>
      <div class="dlg-body">
        <div class="dlg-field">
          <label class="dlg-label">{{ data.label }}</label>
          <input
            class="dlg-input"
            [(ngModel)]="value"
            [placeholder]="data.placeholder || ''"
            (keyup.enter)="confirm()"
            autofocus
          />
          @if (error()) {
            <span class="dlg-error">{{ error() }}</span>
          }
        </div>
        @if(data['type'] === 'savedfilter'){
          <div class="communication-option">
            <input
              id="communication"
              [(ngModel)]="communication"
              type="checkbox"
            />
            <label for="communication">For Communication</label>
          </div>
        }
      </div>
      <div class="dlg-foot">
        <button class="btn btn-ghost" (click)="ref.close()">Cancel</button>
        <button class="btn btn-primary" [disabled]="!!error() || value.trim().length < 2" (click)="confirm()">
          {{ data.confirmText || 'Save' }}
        </button>
      </div>
    </div>
  `,
})
export class PromptDialogComponent {
  readonly ref = inject(MatDialogRef<PromptDialogComponent>);
  readonly data = inject<PromptData>(MAT_DIALOG_DATA);
  value = this.data.value ?? '';
  communication : boolean = this.data?.communication ?? false;

  constructor(){
    console.log('data : ' , this.data.value)
  }
  error(): string | null {
    const v = this.value.trim();
    return v.length >= 2 ? this.data.validate?.(v) ?? null : null;
  }

  confirm(): void {
    const v = this.value.trim();
    if (v.length >= 2 && !this.error()) this.ref.close({ name : v , communication : this.communication});
  }
}

// ================================================================================================
// Dialog: confirm (optionally with what a saved-filter update changes)
// ================================================================================================

export interface ConfirmData {
  title: string;
  message: string;
  confirmText?: string;
  icon?: string;
  danger?: boolean;
  diff?: FilterDiff; // saved filter now vs after the update
}

@Component({
  selector: 'app-confirm-dialog',
  styles: `
    .msg {
      margin: 0 0 4px;
      font-size: 13.5px;
      color: var(--pi-text-2);
    }
    .diff {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
      margin-top: 14px;
    }
    .side h3 {
      margin: 0 0 8px;
      font-size: 11.5px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--pi-text-3);
    }
    .chips {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .chip {
      padding: 6px 10px;
      border-radius: var(--pi-radius-sm);
      background: var(--pi-surface-2);
      border: 1px solid var(--pi-border);
      font-size: 12.5px;
      color: var(--pi-text);
    }
    .chip.added {
      background: var(--pi-status-active-bg);
      border-color: var(--pi-status-active);
    }
    .chip.removed {
      background: var(--pi-status-banned-bg);
      border-color: var(--pi-status-banned);
      text-decoration: line-through;
    }
    .chip .mark {
      font-weight: 700;
      margin-right: 4px;
    }
    .none {
      font-size: 12.5px;
      color: var(--pi-text-3);
    }
    .same {
      margin-top: 12px;
      font-size: 12.5px;
      color: var(--pi-status-late);
    }
  `,
  template: `
    <div class="dlg">
      <div class="dlg-head">
        <span class="ic"><span class="material-symbols-rounded">{{ data.icon || 'help' }}</span></span>
        <div>
          <h2>{{ data.title }}</h2>
        </div>
        <button class="x" (click)="ref.close()"><span class="material-symbols-rounded">close</span></button>
      </div>
      <div class="dlg-body">
        <p class="msg">{{ data.message }}</p>
        @if (data.diff; as d) {
          <div class="diff">
            <div data-testid="pi-confirm-before" class="side">
              <h3>Saved now</h3>
              <div class="chips">
                @for (l of d.kept; track l) {
                  <span class="chip">{{ l }}</span>
                }
                @for (l of d.removed; track l) {
                  <span data-testid="pi-confirm-removed" class="chip removed"><span class="mark">−</span>{{ l }}</span>
                }
                @if (!d.kept.length && !d.removed.length) {
                  <span class="none">No filters</span>
                }
              </div>
            </div>
            <div data-testid="pi-confirm-after" class="side">
              <h3>After update</h3>
              <div class="chips">
                @for (l of d.kept; track l) {
                  <span class="chip">{{ l }}</span>
                }
                @for (l of d.added; track l) {
                  <span data-testid="pi-confirm-added" class="chip added"><span class="mark">+</span>{{ l }}</span>
                }
                @if (!d.kept.length && !d.added.length) {
                  <span class="none">No filters</span>
                }
              </div>
            </div>
          </div>
          @if (!d.added.length && !d.removed.length) {
            <p data-testid="pi-confirm-unchanged" class="same">The current filters are the same as the saved ones.</p>
          }
        }
      </div>
      <div class="dlg-foot">
        <button data-testid="pi-confirm-cancel" class="btn btn-ghost" (click)="ref.close(false)">Cancel</button>
        <button data-testid="pi-confirm-ok" class="btn" [class.btn-danger]="data.danger" [class.btn-primary]="!data.danger" (click)="ref.close(true)">
          {{ data.confirmText || 'Confirm' }}
        </button>
      </div>
    </div>
  `,
})
export class ConfirmDialogComponent {
  readonly ref = inject(MatDialogRef<ConfirmDialogComponent>);
  readonly data = inject<ConfirmData>(MAT_DIALOG_DATA);
}

// "Update with current filters" (Manage audiences and the switcher): shows what is saved now and what the
// update adds / removes, and only overwrites the saved filter once confirmed.
function confirmUpdateFilter(dialog: MatDialog, injector: Injector, store: ParticipantStore, snack: MatSnackBar, aud: Audience): void {
  const diff = store.updatePreview(aud.id);
  if (!diff) return;
  dialog
    .open(ConfirmDialogComponent, {
      panelClass: 'pi-dialog',
      width: '620px',
      injector,
      data: { title: 'Update saved filter', message: `Replace the filters saved in “${aud.name}” with the current ones?`, confirmText: 'Update', icon: 'save_as', diff } as ConfirmData,
    })
    .afterClosed()
    .subscribe((ok?: boolean) => {
      if (!ok) return;
      store.updateAudienceFilter(aud.id);
      snack.open(`Updated "${aud.name}" with the current filters`, 'Dismiss', { duration: 3000 });
    });
}

// ================================================================================================
// Dialog: remarks
// ================================================================================================

export interface RemarksData {
  count: number;
}

@Component({
  selector: 'app-remarks-dialog',
  imports: [FormsModule],
  template: `
    <div class="dlg">
      <div class="dlg-head">
        <span class="ic"><span class="material-symbols-rounded">sticky_note_2</span></span>
        <div>
          <h2>Add remark</h2>
          <p>Applies to {{ data.count }} selected participant{{ data.count === 1 ? '' : 's' }}.</p>
        </div>
        <button class="x" (click)="ref.close()"><span class="material-symbols-rounded">close</span></button>
      </div>
      <div class="dlg-body">
        <div class="dlg-field">
          <label class="dlg-label">Remark</label>
          <textarea class="dlg-textarea" [(ngModel)]="note" placeholder="Write a note that will be added to each participant's timeline…" autofocus></textarea>
        </div>
      </div>
      <div class="dlg-foot">
        <button class="btn btn-ghost" (click)="ref.close()">Cancel</button>
        <button class="btn btn-primary" [disabled]="note.trim().length < 2" (click)="ref.close(note.trim())">
          <span class="material-symbols-rounded">check</span> Add to {{ data.count }}
        </button>
      </div>
    </div>
  `,
})
export class RemarksDialogComponent {
  readonly ref = inject(MatDialogRef<RemarksDialogComponent>);
  readonly data = inject<RemarksData>(MAT_DIALOG_DATA);
  note = '';
}

// ================================================================================================
// Dialog: tag manager
// ================================================================================================

// What a tag is used for (participant tags.tagsfor), the same four options as analytics' tag-participants
const TAG_FOR_OPTIONS = ['live event', 'queue event', 'video ask', 'journey coach'];

@Component({
  selector: 'app-tag-manager-dialog',
  imports: [FormsModule, MatTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dlg">
      <div class="dlg-head">
        <span class="ic"><span class="material-symbols-rounded">sell</span></span>
        <div>
          <h2>Manage tags</h2>
          <p>{{ data.count }} participant{{ data.count === 1 ? '' : 's' }} selected.</p>
        </div>
        <button class="x" (click)="ref.close()"><span class="material-symbols-rounded">close</span></button>
      </div>

      <div class="dlg-body">
        <label class="dlg-label">Select tags</label>
        <div class="taglist">
          @for (t of store.reference().tags; track t.id) {
            <div class="tagrow" [class.on]="picked().has(t.id)">
              <button class="tagpick" [attr.aria-pressed]="picked().has(t.id)" (click)="toggle(t.id)">
                <span class="material-symbols-rounded box">{{ picked().has(t.id) ? 'check_box' : 'check_box_outline_blank' }}</span>
                <span class="tname">{{ t.name }}</span>
                <span data-testid="pi-tag-count" class="tcount" [matTooltip]="held(t.id) + ' participant' + (held(t.id) === 1 ? '' : 's') + ' have this tag'">{{ held(t.id) }}</span>
              </button>
              <span class="forbadges">
                @for (f of t.tagsfor; track f) {
                  <span class="forbadge">{{ f }}</span>
                } @empty {
                  <span class="forbadge none">no “tag for”</span>
                }
              </span>
              <button
                data-testid="pi-tag-edit-for"
                class="edit"
                [class.on]="editing() === t.id"
                [attr.aria-expanded]="editing() === t.id"
                matTooltip="Edit or delete this tag"
                (click)="openEdit(t.id)"
              >
                <span class="material-symbols-rounded">edit</span>
              </button>
            </div>
            @if (editing() === t.id) {
              <div class="tagedit">
                <span class="for-lbl">Tag for</span>
                @for (o of tagForOptions; track o) {
                  <!-- a tag keeps at least one "tag for", so its last one can't be switched off -->
                  <button
                    data-testid="pi-tag-edit-option"
                    class="forchip"
                    [class.on]="t.tagsfor.includes(o)"
                    [attr.aria-pressed]="t.tagsfor.includes(o)"
                    [disabled]="t.tagsfor.length === 1 && t.tagsfor.includes(o)"
                    (click)="toggleTagFor(t, o)"
                  >
                    {{ o }}
                  </button>
                }
              </div>
              <!-- delete: only once nobody holds the tag; removing it from everyone comes first -->
              <div class="tagdanger">
                @if (busy()) {
                  <span class="dz-text">Working…</span>
                } @else if (confirming() === 'clear') {
                  <span class="dz-text">Remove “{{ t.name }}” from all {{ held(t.id) }} participant{{ held(t.id) === 1 ? '' : 's' }}?</span>
                  <button data-testid="pi-tag-cancel" class="btn btn-ghost sm" (click)="confirming.set(null)">Cancel</button>
                  <button data-testid="pi-tag-confirm" class="btn btn-danger sm" (click)="removeFromAll(t)">Yes, remove</button>
                } @else if (confirming() === 'delete') {
                  <span class="dz-text">Delete “{{ t.name }}” permanently?</span>
                  <button data-testid="pi-tag-cancel" class="btn btn-ghost sm" (click)="confirming.set(null)">Cancel</button>
                  <button data-testid="pi-tag-confirm" class="btn btn-danger sm" (click)="deleteTag(t)">Yes, delete</button>
                } @else {
                  <span class="dz-text">On {{ held(t.id) }} participant{{ held(t.id) === 1 ? '' : 's' }}</span>
                  @if (held(t.id) > 0) {
                    <button data-testid="pi-tag-remove-all" class="btn btn-ghost sm" (click)="confirming.set('clear')">
                      <span class="material-symbols-rounded">label_off</span> Remove from all {{ held(t.id) }}
                    </button>
                  }
                  <span [matTooltip]="held(t.id) > 0 ? 'Remove it from all participants first' : ''">
                    <button data-testid="pi-tag-delete" class="btn btn-danger sm" [disabled]="held(t.id) > 0" (click)="confirming.set('delete')">
                      <span class="material-symbols-rounded">delete</span> Delete tag
                    </button>
                  </span>
                }
              </div>
            }
          } @empty {
            <div class="none">No tags yet. Create one below.</div>
          }
        </div>

        <div class="create">
          <label class="dlg-label">Create a new tag</label>
          <input class="dlg-input" [(ngModel)]="newTag" placeholder="Tag name" (keyup.enter)="create()" />
          <div class="for-row">
            <span class="for-lbl">Tag for</span>
            @for (o of tagForOptions; track o) {
              <button data-testid="pi-tag-for" class="forchip" [class.on]="newFor().has(o)" [attr.aria-pressed]="newFor().has(o)" (click)="toggleNewFor(o)">
                {{ o }}
              </button>
            }
          </div>
          <div class="create-foot">
            <span class="hint" [class.err]="nameTaken()">{{ createHint() }}</span>
            <button data-testid="pi-tag-create" class="btn btn-primary" [disabled]="!canCreate()" (click)="create()">
              <span class="material-symbols-rounded">add</span> Create tag
            </button>
          </div>
        </div>
      </div>

      <div class="dlg-foot">
        <button class="btn btn-danger spacer" [disabled]="picked().size === 0" (click)="apply('remove')">
          <span class="material-symbols-rounded">label_off</span> Remove from {{ data.count }}
        </button>
        <button class="btn btn-ghost" (click)="ref.close()">Cancel</button>
        <button class="btn btn-primary" [disabled]="picked().size === 0" (click)="apply('add')">
          <span class="material-symbols-rounded">check</span> Assign to {{ data.count }}
        </button>
      </div>
    </div>
  `,
  styles: `
    .taglist {
      display: flex;
      flex-direction: column;
      gap: 2px;
      max-height: 280px;
      overflow-y: auto;
      margin-bottom: 22px;
      padding: 4px;
      border: 1px solid var(--pi-border);
      border-radius: 10px;
    }
    .tagrow {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 2px 4px 2px 2px;
      border-radius: 8px;
    }
    .tagrow:hover {
      background: var(--pi-surface-2);
    }
    .tagrow.on {
      background: var(--pi-accent-bg);
    }
    .tagpick {
      flex: 1;
      min-width: 0;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      border: none;
      background: none;
      font-family: inherit;
      font-size: 13.5px;
      font-weight: 500;
      color: var(--pi-text);
      padding: 6px;
      cursor: pointer;
      text-align: left;
    }
    .tagpick .box {
      font-size: 19px;
      color: var(--pi-text-3);
    }
    .tagrow.on .box {
      color: var(--pi-accent);
    }
    .tname {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .forbadges {
      display: inline-flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 4px;
      max-width: 55%;
    }
    .forbadge {
      font-size: 11px;
      font-weight: 600;
      color: var(--pi-text-2);
      background: var(--pi-fill);
      padding: 2px 7px;
      border-radius: 999px;
      white-space: nowrap;
    }
    .forbadge.none {
      background: none;
      color: var(--pi-text-3);
      font-weight: 500;
    }
    .edit {
      flex-shrink: 0;
      display: inline-flex;
      border: none;
      background: none;
      color: var(--pi-text-3);
      padding: 4px;
      border-radius: 6px;
      cursor: pointer;
    }
    .edit:hover,
    .edit.on {
      color: var(--pi-accent);
      background: var(--pi-surface-3);
    }
    .edit .material-symbols-rounded {
      font-size: 17px;
    }
    .tagedit {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      padding: 6px 8px 10px 36px;
    }
    .tcount {
      flex-shrink: 0;
      font-size: 11.5px;
      font-weight: 600;
      color: var(--pi-text-3);
    }
    .tagdanger {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      padding: 0 8px 10px 36px;
    }
    .dz-text {
      flex: 1;
      min-width: 140px;
      font-size: 12.5px;
      color: var(--pi-text-2);
    }
    .btn.sm {
      padding: 5px 10px;
      font-size: 12.5px;
    }
    .btn.sm .material-symbols-rounded {
      font-size: 16px;
    }
    .for-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      margin-top: 10px;
    }
    .for-lbl {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--pi-text-2);
      margin-right: 2px;
    }
    .forchip {
      border: 1px solid var(--pi-border-strong);
      background: #fff;
      color: var(--pi-text);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 500;
      padding: 5px 11px;
      border-radius: 999px;
      cursor: pointer;
      transition: all 0.1s ease;
    }
    .forchip:hover:not(:disabled) {
      border-color: var(--pi-accent);
    }
    .forchip.on {
      background: var(--pi-accent);
      border-color: var(--pi-accent);
      color: #fff;
    }
    .forchip:disabled {
      cursor: default;
      opacity: 0.7;
    }
    .none {
      padding: 10px;
      font-size: 12.5px;
      color: var(--pi-text-3);
    }
    .create {
      border-top: 1px solid var(--pi-border);
      padding-top: 16px;
    }
    .create-foot {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-top: 14px;
    }
    .hint {
      flex: 1;
      font-size: 12px;
      color: var(--pi-text-3);
    }
    .hint.err {
      color: var(--pi-status-banned);
    }
    .create-foot .btn {
      flex-shrink: 0;
    }
  `,
})
export class TagManagerDialogComponent {
  readonly ref = inject(MatDialogRef<TagManagerDialogComponent>);
  readonly data = inject<{ count: number }>(MAT_DIALOG_DATA);
  readonly store = inject(ParticipantStore);
  private readonly snack = inject(MatSnackBar);

  readonly tagForOptions = TAG_FOR_OPTIONS;
  readonly picked = signal<Set<string>>(new Set());
  // the tag whose "tag for" is being edited
  readonly editing = signal<string | null>(null);
  readonly newFor = signal<Set<string>>(new Set());
  newTag = '';

  toggle(id: string): void {
    this.picked.update((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  toggleNewFor(option: string): void {
    this.newFor.update((s) => {
      const next = new Set(s);
      next.has(option) ? next.delete(option) : next.add(option);
      return next;
    });
  }

  // which step of the delete flow is showing for the open tag
  readonly confirming = signal<'clear' | 'delete' | null>(null);
  readonly busy = signal(false);
  // holders Firestore found that the loaded rows don't show (a delete refused because of them)
  private readonly unseen = signal<Record<string, number>>({});

  held(tagId: string): number {
    return (this.store.tagCounts()[tagId] ?? 0) || (this.unseen()[tagId] ?? 0);
  }

  openEdit(tagId: string): void {
    this.editing.set(this.editing() === tagId ? null : tagId);
    this.confirming.set(null);
  }

  async removeFromAll(tag: Tag): Promise<void> {
    this.busy.set(true);
    try {
      const n = await this.store.removeTagFromAll(tag.id);
      this.unseen.update((u) => ({ ...u, [tag.id]: 0 }));
      this.snack.open(`Removed “${tag.name}” from ${n} participant${n === 1 ? '' : 's'}`, 'Dismiss', { duration: 3000 });
    } catch (e) {
      console.error('removeTagFromAll failed', e);
      this.snack.open('Could not remove the tag. Try again.', 'Dismiss', { duration: 4000 });
    } finally {
      this.busy.set(false);
      this.confirming.set(null);
    }
  }

  async deleteTag(tag: Tag): Promise<void> {
    this.busy.set(true);
    try {
      const left = await this.store.deleteTag(tag.id);
      if (left) {
        this.unseen.update((u) => ({ ...u, [tag.id]: left }));
        this.snack.open(`“${tag.name}” is still on ${left} participant${left === 1 ? '' : 's'}. Remove it from all first.`, 'Dismiss', { duration: 4000 });
      } else {
        this.picked.update((s) => {
          const next = new Set(s);
          next.delete(tag.id);
          return next;
        });
        this.editing.set(null);
        this.snack.open(`Deleted tag “${tag.name}”`, 'Dismiss', { duration: 3000 });
      }
    } catch (e) {
      console.error('deleteTag failed', e);
      this.snack.open('Could not delete the tag. Try again.', 'Dismiss', { duration: 4000 });
    } finally {
      this.busy.set(false);
      this.confirming.set(null);
    }
  }

  toggleTagFor(tag: Tag, option: string): void {
    const next = tag.tagsfor.includes(option) ? tag.tagsfor.filter((f) => f !== option) : [...tag.tagsfor, option];
    if (next.length) this.store.setTagFor(tag.id, next);
  }

  nameTaken(): boolean {
    const key = this.newTag.trim().toLowerCase();
    return !!key && this.store.reference().tags.some((t) => t.name.trim().toLowerCase() === key);
  }

  canCreate(): boolean {
    return this.newTag.trim().length >= 2 && this.newFor().size > 0 && !this.nameTaken();
  }

  // asks only for what is still missing
  createHint(): string {
    if (this.nameTaken()) return `A tag named “${this.newTag.trim()}” already exists.`;
    const needName = this.newTag.trim().length < 2;
    const needFor = !this.newFor().size;
    if (needName && needFor) return 'Name it (2+ characters) and pick at least one “Tag for”.';
    if (needName) return 'Name it (2+ characters).';
    return needFor ? 'Pick at least one “Tag for”.' : '';
  }

  create(): void {
    if (!this.canCreate()) return;
    // kept in the options' order, whatever order they were clicked in
    const tagsfor = TAG_FOR_OPTIONS.filter((o) => this.newFor().has(o));
    const tag = this.store.createTag(this.newTag.trim(), tagsfor);
    this.toggle(tag.id);
    this.newTag = '';
    this.newFor.set(new Set());
  }

  apply(mode: 'add' | 'remove'): void {
    const ids = [...this.picked()];
    if (mode === 'add') this.store.addTagsToSelected(ids);
    else this.store.removeTagsFromSelected(ids);
    this.snack.open(`${mode === 'add' ? 'Assigned' : 'Removed'} ${ids.length} tag(s) on ${this.data.count} participants`, 'Dismiss', { duration: 3000 });
    this.ref.close(true);
  }
}

// ================================================================================================
// Dialog: extend subscription
// ================================================================================================

export interface SubscriptionExtension {
  type: 'duration' | 'date';
  months: number;
  date: string; // yyyy-mm-dd, when type === 'date'
  reason: string;
}

// A picked yyyy-mm-dd day as the end of that LOCAL day. new Date('yyyy-mm-dd') is UTC midnight, which
// west of UTC is the previous local day; Participant Analytics' date picker gives a local date.
export function localDayEnd(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999);
}

// duration: add months to the participant's current end date; date: that day, end of day.
export function extendedEnd(currentEndIso: string | null, ext: SubscriptionExtension): Date {
  if (ext.type === 'date') return localDayEnd(ext.date);
  const d = currentEndIso ? new Date(currentEndIso) : new Date();
  d.setMonth(d.getMonth() + ext.months);
  return d;
}

// One participant in the extend dialog: who, and their current end (from participant metadata).
export interface ExtendRow {
  profileid: string;
  name: string;
  journey: string;
  status: string;
  currentEnd: string | null;
}

// Rows that need attention before extending, as in Participant Analytics' dialog: no current end date
// (nothing to add months to), or a fixed date earlier than the current end (it would shorten it).
export function extendAttention(rows: ExtendRow[], ext: Pick<SubscriptionExtension, 'type' | 'date'>): Set<string> {
  const newEnd = ext.type === 'date' && ext.date ? localDayEnd(ext.date).getTime() : null;
  return new Set(
    rows.filter((r) => !r.currentEnd || (newEnd != null && newEnd < new Date(r.currentEnd).getTime())).map((r) => r.profileid)
  );
}

export interface ExtendFailure {
  purchaseId: string;
  step: 'read purchase' | 'write extend log' | 'update purchase';
  code: string;
}

export interface SubscriptionDialogData {
  rows: ExtendRow[]; // selected participants that have a subscription to extend
  skipped: number; // selected participants that don't (not active / non active)
}

export interface SubscriptionDialogResult {
  ext: SubscriptionExtension;
  profileids: string[]; // the rows left ticked
}

@Component({
  selector: 'app-subscription-dialog',
  imports: [FormsModule],
  template: `
    <div class="dlg">
      <div class="dlg-head">
        <span class="ic"><span class="material-symbols-rounded">event_repeat</span></span>
        <div>
          <h2>Extend subscription</h2>
          <p data-testid="pi-extend-count">{{ picked().size }} of {{ data.rows.length }} participant{{ data.rows.length === 1 ? '' : 's' }} ticked.</p>
        </div>
        <button data-testid="pi-extend-close" class="x" (click)="ref.close()"><span class="material-symbols-rounded">close</span></button>
      </div>

      <div class="dlg-body">
        <div class="dlg-field">
          <label class="dlg-label">Extend by</label>
          <div class="seg">
            <button data-testid="pi-extend-mode-duration" [class.on]="mode() === 'duration'" (click)="setMode('duration')">Duration</button>
            <button data-testid="pi-extend-mode-date" [class.on]="mode() === 'date'" (click)="setMode('date')">Fixed date</button>
          </div>
        </div>

        @if (mode() === 'duration') {
          <div class="dlg-field">
            <label class="dlg-label">Months to add to each participant's current end date</label>
            <input data-testid="pi-extend-months" class="dlg-input" type="number" min="1" [ngModel]="months()" (ngModelChange)="months.set($event)" />
          </div>
        } @else {
          <div class="dlg-field">
            <label class="dlg-label">New end date</label>
            <input data-testid="pi-extend-date" class="dlg-input" type="date" [ngModel]="date()" (ngModelChange)="date.set($event)" />
          </div>
        }

        <div class="dlg-field">
          <label class="dlg-label">Reason</label>
          <input data-testid="pi-extend-reason" class="dlg-input" [(ngModel)]="reason" placeholder="e.g. goodwill extension, payment delay" />
        </div>

        @if (data.skipped) {
          <span data-testid="pi-extend-skipped" class="note">
            {{ data.skipped }} selected participant{{ data.skipped === 1 ? ' has' : 's have' }} no subscription to extend (not active / non active) and {{ data.skipped === 1 ? 'is' : 'are' }} left out.
          </span>
        }

        @if (attentionTicked().length) {
          <div data-testid="pi-extend-attention" class="attn">
            <span class="material-symbols-rounded">warning</span>
            <span>
              {{ attentionTicked().length }} ticked participant{{ attentionTicked().length === 1 ? ' needs' : 's need' }} attention:
              {{ mode() === 'date' ? 'no current end date, or the new date is earlier than their current end.' : 'no current end date to add months to.' }}
            </span>
            <button data-testid="pi-extend-attention-only" class="link" (click)="onlyAttention.set(!onlyAttention())">
              {{ onlyAttention() ? 'Show all' : 'Show only these' }}
            </button>
            <button data-testid="pi-extend-attention-untick" class="link" (click)="untickAttention()">Untick them</button>
          </div>
        }

        <div class="tbl-wrap">
          <table class="tbl">
            <thead>
              <tr>
                <th class="ck">
                  <input data-testid="pi-extend-select-all" type="checkbox" [checked]="allTicked()" [indeterminate]="picked().size > 0 && !allTicked()" (change)="toggleAll()" />
                </th>
                <th>Participant</th>
                <th>Journey</th>
                <th>Status</th>
                <th>Current end</th>
                <th>New end</th>
              </tr>
            </thead>
            <tbody>
              @for (r of shownRows(); track r.profileid) {
                <tr data-testid="pi-extend-row" [class.attn-row]="attention().has(r.profileid)">
                  <td class="ck">
                    <input data-testid="pi-extend-row-check" type="checkbox" [checked]="picked().has(r.profileid)" (change)="toggle(r.profileid)" />
                  </td>
                  <td>{{ r.name }}</td>
                  <td>{{ r.journey }}</td>
                  <td>{{ r.status }}</td>
                  <td>{{ r.currentEnd ? day(r.currentEnd) : '—' }}</td>
                  <td>{{ revised(r) }}</td>
                </tr>
              } @empty {
                <tr><td colspan="6" class="empty">No participants with a subscription to extend.</td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>

      <div class="dlg-foot">
        <button data-testid="pi-extend-cancel" class="btn btn-ghost" (click)="ref.close()">Cancel</button>
        <button data-testid="pi-extend-confirm" class="btn btn-primary" [disabled]="!valid()" (click)="confirm()">
          <span class="material-symbols-rounded">check</span> Extend {{ picked().size }}
        </button>
      </div>
    </div>
  `,
  styles: `
    .seg {
      display: inline-flex;
      border: 1px solid var(--pi-border-strong);
      border-radius: 9px;
      overflow: hidden;
    }
    .seg button {
      border: none;
      background: #fff;
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      color: var(--pi-text-2);
      padding: 9px 18px;
      cursor: pointer;
    }
    .seg button.on {
      background: var(--pi-accent);
      color: #fff;
    }
    .note {
      font-size: 12.5px;
      color: var(--pi-text-3);
    }
    .attn {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 8px;
      background: #fff4e5;
      color: #8a4b00;
      font-size: 12.5px;
    }
    .attn .material-symbols-rounded {
      font-size: 18px;
    }
    .link {
      border: none;
      background: none;
      padding: 0;
      font: inherit;
      font-weight: 600;
      color: var(--pi-accent);
      cursor: pointer;
    }
    .tbl-wrap {
      max-height: 280px;
      overflow: auto;
      border: 1px solid var(--pi-border, #e5e5ea);
      border-radius: 8px;
    }
    .tbl {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
    }
    .tbl th {
      position: sticky;
      top: 0;
      background: var(--pi-surface, #fff);
      text-align: left;
      font-weight: 600;
      color: var(--pi-text-3);
      padding: 7px 8px;
      border-bottom: 1px solid var(--pi-border, #e5e5ea);
    }
    .tbl td {
      padding: 6px 8px;
      border-bottom: 1px solid var(--pi-border, #f0f0f3);
    }
    .tbl .ck {
      width: 28px;
    }
    .tbl tr.attn-row td {
      background: #fff8ee;
    }
    .tbl .empty {
      text-align: center;
      color: var(--pi-text-3);
      padding: 16px;
    }
  `,
})
export class SubscriptionDialogComponent {
  readonly ref = inject(MatDialogRef<SubscriptionDialogComponent>);
  readonly data = inject<SubscriptionDialogData>(MAT_DIALOG_DATA);

  readonly mode = signal<'duration' | 'date'>('duration');
  readonly months = signal<number | null>(3);
  readonly date = signal('');
  reason = '';
  readonly picked = signal(new Set(this.data.rows.map((r) => r.profileid)));
  readonly onlyAttention = signal(false);

  readonly attention = computed(() => extendAttention(this.data.rows, { type: this.mode(), date: this.date() }));
  readonly attentionTicked = computed(() => [...this.attention()].filter((id) => this.picked().has(id)));
  readonly allTicked = computed(() => this.data.rows.length > 0 && this.picked().size === this.data.rows.length);
  readonly shownRows = computed(() => {
    const att = this.attention();
    return this.onlyAttention() && att.size ? this.data.rows.filter((r) => att.has(r.profileid)) : this.data.rows;
  });

  setMode(m: 'duration' | 'date'): void {
    this.mode.set(m);
    this.onlyAttention.set(false);
  }

  toggle(id: string): void {
    this.picked.update((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  toggleAll(): void {
    this.picked.set(this.allTicked() ? new Set() : new Set(this.data.rows.map((r) => r.profileid)));
  }

  untickAttention(): void {
    const att = this.attention();
    this.picked.update((s) => new Set([...s].filter((id) => !att.has(id))));
    this.onlyAttention.set(false);
  }

  day(iso: string): string {
    const k = dayKey(iso);
    return k ? formatDay(k) : '—';
  }

  // what the new end would be for this row, before anything is written
  revised(r: ExtendRow): string {
    if (this.mode() === 'date') return this.date() ? formatDay(this.date()) : '—';
    const m = Number(this.months());
    if (!r.currentEnd || !Number.isInteger(m) || m <= 0) return '—';
    return formatDay(dayKey(extendedEnd(r.currentEnd, this.ext()))!);
  }

  private ext(): SubscriptionExtension {
    return { type: this.mode(), months: Number(this.months()), date: this.date(), reason: this.reason.trim() };
  }

  valid(): boolean {
    if (this.reason.trim().length < 2 || this.picked().size === 0 || this.attentionTicked().length > 0) return false;
    const m = Number(this.months());
    return this.mode() === 'duration' ? Number.isInteger(m) && m > 0 : !!this.date();
  }

  confirm(): void {
    const result: SubscriptionDialogResult = { ext: this.ext(), profileids: [...this.picked()] };
    this.ref.close(result);
  }
}

// ================================================================================================
// Dialog: manage audiences
// ================================================================================================

export interface ManageAudiencesData {
  tab: AudienceKind; // the tab it opens on
}

@Component({
  selector: 'app-manage-audiences-dialog',
  imports: [MatTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dlg wide">
      <div class="dlg-head">
        <span class="ic"><span class="material-symbols-rounded">tune</span></span>
        <div>
          <h2>Manage audiences</h2>
          <p>Saved filters, lists and segments.</p>
        </div>
        <button class="x" (click)="ref.close()"><span class="material-symbols-rounded">close</span></button>
      </div>

      <div class="dlg-body">
        <div class="tabs">
          @for (k of kinds; track k.key) {
            <button data-testid="pi-manage-tab" class="tab" [class.on]="tab() === k.key" (click)="tab.set(k.key)">
              {{ k.label }} <span class="tab-count">{{ ofKind(k.key).length }}</span>
            </button>
          }
        </div>
        <table class="aud-table">
          <thead>
            <tr>
              <th>Name</th>
              <th class="num">Members</th>
              <th>Created by</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            @for (a of ofKind(tab()); track a.id) {
              <tr>
                <td>
                  <button class="link" (click)="load(a.id)">{{ a.name }}</button>
                  @if (a.live) {
                    <span class="pi-badge live">Live</span>
                  }
                </td>
                <td class="num">{{ store.audienceCounts()[a.id] ?? '—' }}</td>
                <td class="by">{{ a.createdBy }}</td>
                <td class="row-actions">
                  @if (a.kind !== 'segment') {
                    <button data-testid="pi-manage-rename" class="ic" matTooltip="Rename" (click)="rename(a)">
                      <span class="material-symbols-rounded">edit</span>
                    </button>
                  }
                  @if (a.kind === 'filter') {
                    <button data-testid="pi-manage-update" class="ic" matTooltip="Update with current filters" (click)="updateFilter(a)">
                      <span class="material-symbols-rounded">save_as</span>
                    </button>
                  }
                  <button data-testid="pi-manage-delete" class="ic del" matTooltip="Delete" (click)="remove(a)">
                    <span class="material-symbols-rounded">delete</span>
                  </button>
                </td>
              </tr>
            }
          </tbody>
        </table>
        @if (ofKind(tab()).length === 0) {
          <div class="empty">No {{ tabLabel().toLowerCase() }} yet.</div>
        }
      </div>

      <div class="dlg-foot">
        <button class="btn btn-primary" (click)="ref.close()">Done</button>
      </div>
    </div>
  `,
  styles: `
    .aud-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13.5px;
    }
    th {
      text-align: left;
      font-size: 11.5px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--pi-text-3);
      padding: 0 12px 8px;
      border-bottom: 1px solid var(--pi-border);
    }
    th.num {
      text-align: right;
    }
    td {
      padding: 11px 12px;
      border-bottom: 1px solid #eef1f4;
      vertical-align: middle;
    }
    td.num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    td.by {
      color: var(--pi-text-2);
    }
    .link {
      border: none;
      background: none;
      font-family: inherit;
      font-size: 13.5px;
      font-weight: 600;
      color: var(--pi-text);
      cursor: pointer;
      padding: 0;
    }
    .link:hover {
      color: var(--pi-accent);
    }
    .pi-badge {
      display: inline-flex;
      align-items: center;
      font-size: 12px;
      font-weight: 600;
      line-height: 1;
      padding: 4px 9px;
      border-radius: 999px;
      white-space: nowrap;
    }
    .pi-badge.live {
      background: var(--pi-status-active-bg);
      color: var(--pi-status-active);
      margin-left: 8px;
    }
    .tabs {
      display: flex;
      gap: 4px;
      margin-bottom: 14px;
    }
    .tab {
      border: none;
      background: none;
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      color: var(--pi-text-2);
      padding: 6px 12px;
      border-radius: 8px;
      cursor: pointer;
    }
    .tab.on {
      background: var(--pi-accent-bg);
      color: var(--pi-accent-text);
    }
    .tab-count {
      font-size: 11.5px;
      color: var(--pi-text-3);
      margin-left: 2px;
    }
    .row-actions {
      display: flex;
      justify-content: flex-end;
      gap: 2px;
    }
    .ic {
      border: none;
      background: none;
      color: var(--pi-text-3);
      cursor: pointer;
      padding: 4px;
      border-radius: 6px;
      display: inline-flex;
    }
    .ic:hover {
      background: var(--pi-surface-3);
      color: var(--pi-text);
    }
    .ic.on {
      color: #d8a200;
    }
    .ic.del:hover {
      color: var(--pi-status-banned);
    }
    .ic .material-symbols-rounded {
      font-size: 19px;
    }
    .empty {
      text-align: center;
      color: var(--pi-text-3);
      padding: 30px;
      font-size: 13.5px;
    }
  `,
})
export class ManageAudiencesDialogComponent {
  readonly ref = inject(MatDialogRef<ManageAudiencesDialogComponent>);
  private readonly data = inject<ManageAudiencesData | null>(MAT_DIALOG_DATA);
  readonly store = inject(ParticipantStore);
  private readonly dialog = inject(MatDialog);
  private readonly injector = inject(Injector);
  private readonly snack = inject(MatSnackBar);

  readonly kinds: { key: AudienceKind; label: string }[] = [
    { key: 'filter', label: 'Saved filters' },
    { key: 'list', label: 'Lists' },
    { key: 'segment', label: 'Segments' },
  ];
  readonly tab = signal<AudienceKind>(this.data?.tab ?? 'filter');
  readonly tabLabel = computed(() => this.kinds.find((k) => k.key === this.tab())?.label ?? '');

  ofKind(kind: AudienceKind): Audience[] {
    return this.store.audiences().filter((a) => a.kind === kind);
  }

  rename(a: Audience): void {
    const noun = a.kind === 'filter' ? 'saved filter' : 'list';
    const data : PromptData= {
        title: noun ? `Edit ${noun}`: `Rename ${noun}`,
        label: 'Name',
        value: a.name,
        confirmText: noun ? 'Edit' : "Rename",
        icon: 'edit',
        validate: (v: string) => (this.store.nameTaken(a.kind, v, a.id) ? `A ${noun} named “${v}” already exists.` : null),
        type : a.kind === 'filter' ? 'savedfilter' : 'list',           
      }
    if (a.kind === 'filter') {
      data['communication'] = a.communication ?? false;
    }
    
    this.dialog
      .open(PromptDialogComponent, {
        panelClass: 'pi-dialog',
        width: '440px',
        injector: this.injector,
        data: data as PromptData,
      })
      .afterClosed()
      .subscribe((data : any) => {
        if ((data?.name &&  data?.name !== a.name || (a.kind === 'filter' && a.communication !== data?.communication) ) ) {
          this.store.renameAudience(a.id, data);
        };
      });
  }

  updateFilter(a: Audience): void {
    confirmUpdateFilter(this.dialog, this.injector, this.store, this.snack, a);
  }

  remove(a: Audience): void {
    const noun = AUDIENCE_KIND_LABEL[a.kind].toLowerCase();
    this.dialog
      .open(ConfirmDialogComponent, {
        panelClass: 'pi-dialog',
        width: '440px',
        injector: this.injector,
        data: { title: `Delete ${noun}`, message: `Delete “${a.name}”? It disappears from this screen for everyone.`, confirmText: 'Delete', icon: 'delete', danger: true } as ConfirmData,
      })
      .afterClosed()
      .subscribe((ok?: boolean) => {
        if (!ok) return;
        this.store.deleteAudience(a.id);
        this.snack.open(`Deleted "${a.name}"`, 'Dismiss', { duration: 3000 });
      });
  }

  load(id: string): void {
    this.store.loadAudience(id);
    this.ref.close();
  }
}

// ================================================================================================
// Dialog: pipelines — saved filters side by side, names only. A one-time view: nothing is stored.
// ================================================================================================

export type CommAction = 'email' | 'whatsapp' | 'notify' | 'watiMessages' | 'broadcast' | 'watiConfig';

export interface PipelinesData {
  // opens the screen's communication flow for exactly these participants
  send: (action: CommAction, people: Participant[]) => void;
}

@Component({
  selector: 'app-pipelines-dialog',
  imports: [MatMenuModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .dlg {
      height: 84vh;
    }
    .dlg-body {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-height: 0;
      flex: 1;
    }
    .label {
      font-size: 11.5px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--pi-text-3);
    }
    .pick-head,
    .bar {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .search {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 32px;
      padding: 0 10px;
      border: 1px solid var(--pi-border-strong);
      border-radius: var(--pi-radius-sm);
      background: var(--pi-surface);
    }
    .search .material-symbols-rounded {
      font-size: 17px;
      color: var(--pi-text-3);
    }
    .search input {
      border: none;
      outline: none;
      background: transparent;
      font-family: inherit;
      font-size: 13px;
      min-width: 0;
      width: 180px;
    }
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      max-height: 96px;
      overflow-y: auto;
    }
    .fchip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 30px;
      padding: 0 12px;
      border: 1px solid var(--pi-border-strong);
      border-radius: 999px;
      background: var(--pi-surface);
      font-family: inherit;
      font-size: 12.5px;
      color: var(--pi-text);
      cursor: pointer;
    }
    .fchip.on {
      background: var(--pi-accent-bg);
      border-color: var(--pi-accent);
      color: var(--pi-accent-text);
      font-weight: 600;
    }
    .fchip .material-symbols-rounded {
      font-size: 16px;
    }
    .seg {
      display: inline-flex;
      border: 1px solid var(--pi-border-strong);
      border-radius: var(--pi-radius-sm);
      overflow: hidden;
    }
    .seg button {
      border: none;
      background: var(--pi-surface);
      padding: 6px 12px;
      font-family: inherit;
      font-size: 12.5px;
      color: var(--pi-text-2);
      cursor: pointer;
    }
    .seg button + button {
      border-left: 1px solid var(--pi-border-strong);
    }
    .seg button.on {
      background: var(--pi-accent);
      color: #fff;
      font-weight: 600;
    }
    .seg button:disabled {
      cursor: default;
      opacity: 0.5;
    }
    .total {
      margin-left: auto;
      font-size: 12.5px;
      color: var(--pi-text-2);
    }
    .board {
      display: flex;
      gap: 12px;
      flex: 1;
      min-height: 0;
      overflow-x: auto;
      padding-bottom: 4px;
    }
    .col {
      flex: 0 0 240px;
      display: flex;
      flex-direction: column;
      min-height: 0;
      border: 1px solid var(--pi-border);
      border-radius: var(--pi-radius);
      background: var(--pi-surface-2);
    }
    .col-head {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 12px;
      border-bottom: 1px solid var(--pi-border);
      font-size: 13px;
      font-weight: 600;
    }
    .col-name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .col-count {
      font-variant-numeric: tabular-nums;
      color: var(--pi-text-2);
      font-weight: 500;
    }
    .names {
      overflow-y: auto;
      padding: 6px;
    }
    .name {
      padding: 5px 8px;
      font-size: 13px;
      border-radius: var(--pi-radius-sm);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .name:hover {
      background: var(--pi-surface);
    }
    .empty,
    .col-empty {
      color: var(--pi-text-3);
      font-size: 13px;
      text-align: center;
      padding: 24px 12px;
    }
    .empty {
      margin: auto;
    }
    /* "in every" / "not in every": one list, each person once, selectable */
    .unique {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      border: 1px solid var(--pi-border);
      border-radius: var(--pi-radius);
    }
    .u-head,
    .u-row {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 7px 12px;
    }
    .u-head {
      border-bottom: 1px solid var(--pi-border);
      background: var(--pi-surface-2);
      font-size: 12.5px;
      font-weight: 600;
      color: var(--pi-text-2);
    }
    .u-list {
      overflow-y: auto;
    }
    .u-row {
      cursor: pointer;
      font-size: 13px;
    }
    .u-row:hover {
      background: var(--pi-surface-2);
    }
    .u-row input,
    .u-head input {
      width: 15px;
      height: 15px;
      margin: 0;
      accent-color: var(--pi-accent);
      cursor: pointer;
    }
    .u-name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .u-in {
      display: flex;
      gap: 4px;
      flex-wrap: wrap;
      justify-content: flex-end;
      max-width: 55%;
    }
    .tag {
      padding: 1px 8px;
      border-radius: 999px;
      background: var(--pi-accent-bg);
      color: var(--pi-accent-text);
      font-size: 11px;
      white-space: nowrap;
    }
    .dlg-foot .sel {
      margin-right: auto;
      font-size: 12.5px;
      color: var(--pi-text-2);
    }
    .btn .material-symbols-rounded {
      font-size: 18px;
      vertical-align: -4px;
    }
    .mi {
      font-size: 19px;
      margin-right: 10px;
      color: var(--pi-text-2);
      vertical-align: -5px;
    }
  `,
  template: `
    <div class="dlg">
      <div class="dlg-head">
        <span class="ic"><span class="material-symbols-rounded">view_kanban</span></span>
        <div>
          <h2>Pipelines</h2>
          <p>Pick saved filters to see their participants side by side. Nothing here is saved.</p>
        </div>
        <button class="x" (click)="ref.close()"><span class="material-symbols-rounded">close</span></button>
      </div>

      <div class="dlg-body">
        <div class="pick-head">
          <span class="label">Saved filters</span>
          <div class="search">
            <span class="material-symbols-rounded">search</span>
            <input data-testid="pi-pipe-filter-search" type="text" placeholder="Search saved filters…" [value]="filterQuery()" (input)="filterQuery.set($any($event.target).value)" />
          </div>
        </div>
        <div class="filters">
          @for (f of filterOptions(); track f.id) {
            <button data-testid="pi-pipe-filter" class="fchip" [class.on]="picked().includes(f.id)" (click)="toggle(f.id)">
              @if (picked().includes(f.id)) {
                <span class="material-symbols-rounded">check</span>
              }
              {{ f.name }}
            </button>
          } @empty {
            <span class="col-empty">No saved filters{{ filterQuery() ? ' match “' + filterQuery() + '”' : '' }}.</span>
          }
        </div>

        <div class="bar">
          <div class="seg">
            <button data-testid="pi-pipe-mode-all" [class.on]="mode() === 'all'" (click)="mode.set('all')">All names</button>
            <button data-testid="pi-pipe-mode-every" [class.on]="mode() === 'every'" [disabled]="pipelines().length < 2" (click)="mode.set('every')">
              In every pipeline
            </button>
            <button data-testid="pi-pipe-mode-not-every" [class.on]="mode() === 'notEvery'" [disabled]="pipelines().length < 2" (click)="mode.set('notEvery')">
              Not in every pipeline
            </button>
          </div>
          <div class="search">
            <span class="material-symbols-rounded">search</span>
            <input data-testid="pi-pipe-search" type="text" placeholder="Search names…" [value]="nameQuery()" (input)="nameQuery.set($any($event.target).value)" />
          </div>
          <span data-testid="pi-pipe-total" class="total">{{ uniqueCount() }} unique {{ uniqueCount() === 1 ? 'name' : 'names' }}</span>
        </div>

        @if (uniqueView()) {
          <div data-testid="pi-pipe-unique" class="unique">
            <label class="u-head">
              <input
                data-testid="pi-pipe-select-all"
                type="checkbox"
                [checked]="allSelected()"
                [indeterminate]="selectedCount() > 0 && !allSelected()"
                (change)="toggleAll()"
              />
              <span class="u-name">Name</span>
              <span>{{ mode() === 'notEvery' ? 'In pipelines' : '' }}</span>
            </label>
            <div class="u-list">
              @for (row of uniqueRows(); track row.person.profileid) {
                <label data-testid="pi-pipe-unique-row" class="u-row">
                  <input data-testid="pi-pipe-unique-check" type="checkbox" [checked]="selected().has(row.person.profileid)" (change)="toggle1(row.person.profileid)" />
                  <span class="u-name" [title]="row.person.name">{{ row.person.name || '(no name)' }}</span>
                  @if (mode() === 'notEvery') {
                    <span class="u-in">
                      @for (n of row.pipelines; track n) {
                        <span class="tag">{{ n }}</span>
                      }
                    </span>
                  }
                </label>
              } @empty {
                <div class="col-empty">No one {{ mode() === 'every' ? 'is in every pipeline' : 'is missing from a pipeline' }}{{ nameQuery() ? ' with that name' : '' }}.</div>
              }
            </div>
          </div>
        } @else if (pipelines().length) {
          <div class="board">
            @for (col of pipelines(); track col.id) {
              <div data-testid="pi-pipe-column" class="col">
                <div class="col-head">
                  <span class="col-name" [title]="col.name">{{ col.name }}</span>
                  <span data-testid="pi-pipe-column-count" class="col-count">{{ col.people.length }}</span>
                </div>
                <div class="names">
                  @for (p of col.people; track p.profileid) {
                    <div data-testid="pi-pipe-name" class="name" [title]="p.name">{{ p.name || '(no name)' }}</div>
                  } @empty {
                    <div class="col-empty">No one here.</div>
                  }
                </div>
              </div>
            }
          </div>
        } @else {
          <div data-testid="pi-pipe-empty" class="empty">Pick one or more saved filters above.</div>
        }
      </div>

      <div class="dlg-foot">
        @if (uniqueView()) {
          <span data-testid="pi-pipe-selected" class="sel">{{ selectedCount() }} selected</span>
          <button data-testid="pi-pipe-comm" class="btn btn-primary" [disabled]="!selectedCount()" [matMenuTriggerFor]="comm">
            <span class="material-symbols-rounded">campaign</span> Communication
          </button>
        }
        <button class="btn btn-ghost" (click)="ref.close()">Done</button>
      </div>
    </div>

    <mat-menu #comm="matMenu" class="pi-menu">
      <button data-testid="pi-pipe-email" mat-menu-item (click)="send('email')">
        <span class="material-symbols-rounded mi">mail</span> Send Email
      </button>
      <button data-testid="pi-pipe-whatsapp" mat-menu-item (click)="send('whatsapp')">
        <span class="material-symbols-rounded mi">chat</span> Send WhatsApp
      </button>
      <button data-testid="pi-pipe-notify" mat-menu-item (click)="send('notify')">
        <span class="material-symbols-rounded mi">notifications</span> Send In-App Notification
      </button>
      <button data-testid="pi-pipe-wati-messages" mat-menu-item (click)="send('watiMessages')">
        <span class="material-symbols-rounded mi">forum</span> Send Wati Messages
      </button>
      <button data-testid="pi-pipe-broadcast" mat-menu-item (click)="send('broadcast')">
        <span class="material-symbols-rounded mi">podcasts</span> Send Broadcast in Breakthroughs
      </button>
      <button data-testid="pi-pipe-wati-config" mat-menu-item (click)="send('watiConfig')">
        <span class="material-symbols-rounded mi">settings</span> Wati Configuration
      </button>
    </mat-menu>
  `,
})
export class PipelinesDialogComponent {
  readonly ref = inject(MatDialogRef<PipelinesDialogComponent>);
  private readonly store = inject(ParticipantStore);
  private readonly data = inject<PipelinesData>(MAT_DIALOG_DATA);

  readonly picked = signal<string[]>([]); // in the order picked = column order
  readonly mode = signal<PipelineMatch>('all');
  readonly filterQuery = signal('');
  readonly nameQuery = signal('');

  private readonly savedFilters = computed(() => this.store.audiences().filter((a) => a.kind === 'filter'));
  readonly filterOptions = computed(() => {
    const q = this.filterQuery().trim().toLowerCase();
    return this.savedFilters().filter((a) => !q || a.name.toLowerCase().includes(q));
  });

  // each picked saved filter's members, before the match mode and name search
  private readonly members = computed(() =>
    this.picked()
      .map((id) => this.savedFilters().find((a) => a.id === id))
      .filter((a): a is Audience => !!a)
      .map((a) => ({ id: a.id, name: a.name, people: this.store.audienceMembers(a.id) }))
  );

  readonly pipelines = computed(() => {
    const cols = this.members();
    // below two pipelines "every" / "not every" mean nothing, so they show everyone
    const mode = cols.length < 2 ? 'all' : this.mode();
    const q = this.nameQuery().trim().toLowerCase();
    const shown = pipelineColumns(cols.map((c) => c.people), mode);
    return cols.map((c, i) => ({ ...c, people: q ? shown[i].filter((p) => p.name.toLowerCase().includes(q)) : shown[i] }));
  });

  readonly uniqueCount = computed(() => new Set(this.pipelines().flatMap((c) => c.people.map((p) => p.profileid))).size);

  // "In every" / "Not in every" (two or more pipelines): one list of unique names to select and message
  readonly uniqueView = computed(() => this.pipelines().length >= 2 && this.mode() !== 'all');
  readonly uniqueRows = computed(() => (this.uniqueView() ? uniquePipelineNames(this.pipelines()) : []));

  // Ticks are kept while the view changes, but only the ticked people in the list shown now count,
  // and only they are sent to (as the table: shown ∩ selected).
  readonly selected = signal<Set<string>>(new Set());
  private readonly selectedPeople = computed(() => this.uniqueRows().filter((r) => this.selected().has(r.person.profileid)).map((r) => r.person));
  readonly selectedCount = computed(() => this.selectedPeople().length);
  readonly allSelected = computed(() => this.uniqueRows().length > 0 && this.selectedCount() === this.uniqueRows().length);

  toggle(id: string): void {
    this.picked.update((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  toggle1(id: string): void {
    this.selected.update((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  toggleAll(): void {
    const ids = this.uniqueRows().map((r) => r.person.profileid);
    this.selected.update((s) => {
      const next = new Set(s);
      if (this.allSelected()) ids.forEach((id) => next.delete(id));
      else ids.forEach((id) => next.add(id));
      return next;
    });
  }

  send(action: CommAction): void {
    this.data.send(action, this.selectedPeople());
  }
}

// ================================================================================================
// Dialog: evolution summary
// ================================================================================================

export interface EvolutionRow {
  name: string;
  journey: string;
  tier: string;
  atc: number | null;
  consumed: number;
  score: number;
}

@Component({
  selector: 'app-evolution-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dlg wide">
      <div class="dlg-head">
        <span class="ic"><span class="material-symbols-rounded">insights</span></span>
        <div>
          <h2>Participant evolution summary</h2>
          <p>{{ rows().length }} participants — engagement snapshot.</p>
        </div>
        <button class="x" (click)="ref.close()"><span class="material-symbols-rounded">close</span></button>
      </div>

      <div class="dlg-body">
        <table class="evo">
          <thead>
            <tr>
              <th>Participant</th>
              <th>Journey</th>
              <th>Tier</th>
              <th class="num">ATC</th>
              <th class="num">Consumed</th>
              <th class="num">Engagement</th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows().slice(0, 200); track $index) {
              <tr>
                <td>{{ r.name }}</td>
                <td>{{ r.journey }}</td>
                <td>{{ r.tier }}</td>
                <td class="num">{{ r.atc ?? '—' }}</td>
                <td class="num">{{ r.consumed }}</td>
                <td class="num">
                  <span class="score" [style.width.%]="bar(r.score)"></span>
                  <b>{{ r.score }}</b>
                </td>
              </tr>
            }
          </tbody>
        </table>
        @if (rows().length > 200) {
          <p class="more">Showing first 200 of {{ rows().length }}. Export CSV for the full set.</p>
        }
      </div>

      <div class="dlg-foot">
        <button class="btn btn-ghost spacer" (click)="ref.close()">Close</button>
        <button class="btn btn-primary" (click)="exportCsv()">
          <span class="material-symbols-rounded">download</span> Export CSV
        </button>
      </div>
    </div>
  `,
  styles: `
    .evo {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    th {
      text-align: left;
      font-size: 11.5px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--pi-text-3);
      padding: 0 12px 8px;
      border-bottom: 1px solid var(--pi-border);
      position: sticky;
      top: 0;
      background: var(--pi-surface);
    }
    th.num,
    td.num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    td {
      padding: 9px 12px;
      border-bottom: 1px solid #eef1f4;
    }
    td.num {
      position: relative;
    }
    .score {
      position: absolute;
      left: 12px;
      bottom: 4px;
      height: 3px;
      background: var(--pi-accent);
      border-radius: 2px;
      opacity: 0.5;
    }
    .more {
      text-align: center;
      color: var(--pi-text-3);
      font-size: 12.5px;
      margin-top: 12px;
    }
  `,
})
export class EvolutionDialogComponent {
  readonly ref = inject(MatDialogRef<EvolutionDialogComponent>);
  readonly data = inject<{ participants: Participant[] }>(MAT_DIALOG_DATA);
  private readonly store = inject(ParticipantStore);

  readonly rows = computed<EvolutionRow[]>(() => {
    const jm = toNameMap(this.store.reference().journeys);
    const tm = toNameMap(this.store.reference().tiers);
    return this.data.participants
      .map((p) => ({
        name: p.name,
        journey: p.activejourney ? jm[p.activejourney] : '—',
        tier: p.tier.length ? tm[p.tier[0]] : '—',
        atc: p.atccount,
        consumed: p.consumedproducts.length,
        score: (p.atccount ?? 0) * 2 + p.consumedproducts.length * 3,
      }))
      .sort((a, b) => b.score - a.score);
  });

  bar(score: number): number {
    const max = Math.max(...this.rows().map((r) => r.score), 1);
    return Math.round((score / max) * 100);
  }

  exportCsv(): void {
    const header = ['Participant', 'Journey', 'Tier', 'ATC', 'Consumed', 'Engagement'];
    const lines = this.rows().map((r) => [r.name, r.journey, r.tier, r.atc, r.consumed, r.score].join(','));
    const csv = '﻿' + [header.join(','), ...lines].join('\n');
    saveAs(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'participant-evolution-summary.csv');
  }
}

// ================================================================================================
// Dialog: checklist viewer
// ================================================================================================

@Component({
  selector: 'app-checklist-viewer-dialog',
  imports: [DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dlg wide">
      <div class="dlg-head">
        <span class="ic"><span class="material-symbols-rounded">checklist</span></span>
        <div>
          <h2>{{ data.def.label }}</h2>
          <p>{{ data.def.description }}</p>
        </div>
        <button class="x" (click)="ref.close()"><span class="material-symbols-rounded">close</span></button>
      </div>

      <div class="dlg-body">
        @if (!data.def.wired) {
          <div class="notwired">
            <span class="material-symbols-rounded">cloud_off</span>
            <p>{{ data.def.note }}</p>
          </div>
        } @else if (data.participants.length === 0) {
          <div class="notwired">
            <span class="material-symbols-rounded">task_alt</span>
            <p>Nothing to reconcile — no participants match this checklist.</p>
          </div>
        } @else {
          <div class="cnt">{{ data.participants.length }} participant{{ data.participants.length === 1 ? '' : 's' }} to review</div>
          <table class="cl">
            @if (data.def.watson) {
              <thead><tr><th>Participant</th><th>Watson status</th><th>Subscription</th><th class="num">Balance</th><th></th></tr></thead>
              <tbody>
                @for (p of data.participants.slice(0, 250); track p.profileid) {
                  <tr>
                    <td><div class="nm">{{ p.name }}</div><div class="em">{{ p.email }}</div></td>
                    <td>{{ label(p.financialstatus) }}</td>
                    <td>{{ label(p.customerstatus) }}</td>
                    <td class="num">{{ p.balance == null ? '—' : (p.balance | number) }}</td>
                    <td class="act">
                      <!-- review only: statuses are corrected on the profile, never from this list -->
                      <a data-testid="pi-watson-view-profile" class="vp" [href]="'/userprofile/' + p.profileid" target="_blank" rel="noopener">
                        View profile <span class="material-symbols-rounded">open_in_new</span>
                      </a>
                    </td>
                  </tr>
                }
              </tbody>
            } @else {
              <thead><tr><th>Participant</th><th>Status</th><th>Journey</th><th>Products</th></tr></thead>
              <tbody>
                @for (p of data.participants.slice(0, 250); track p.profileid) {
                  <tr>
                    <td><div class="nm">{{ p.name }}</div><div class="em">{{ p.email }}</div></td>
                    <td>{{ label(p.customerstatus) }}</td>
                    <td>{{ p.activejourney ? journeyMap()[p.activejourney] : '—' }}</td>
                    <td>{{ p.activeproduct.length }}</td>
                  </tr>
                }
              </tbody>
            }
          </table>
          @if (data.participants.length > 250) {
            <p class="more">Showing first 250 of {{ data.participants.length }}.</p>
          }
        }
      </div>

      <div class="dlg-foot">
        @if (data.def.watson && data.participants.length) {
          <button data-testid="pi-watson-export" class="btn btn-ghost spacer" (click)="exportCsv()">
            <span class="material-symbols-rounded">download</span> Export CSV
          </button>
        }
        <button class="btn btn-primary" (click)="ref.close()">Done</button>
      </div>
    </div>
  `,
  styles: `
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .cnt { font-size: 13px; color: var(--pi-text-2); margin-bottom: 10px; }
    .cl { width: 100%; border-collapse: collapse; font-size: 13px; }
    th { text-align: left; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.03em; color: var(--pi-text-3); padding: 0 12px 8px; border-bottom: 1px solid var(--pi-border); }
    td { padding: 9px 12px; border-bottom: 0.5px solid var(--pi-border); vertical-align: middle; }
    .nm { font-weight: 600; }
    .em { font-size: 11px; color: var(--pi-text-3); }
    .act { text-align: right; white-space: nowrap; }
    .vp { display: inline-flex; align-items: center; gap: 3px; font-size: 12.5px; font-weight: 600; color: var(--pi-accent); text-decoration: none; }
    .vp:hover { text-decoration: underline; }
    .vp .material-symbols-rounded { font-size: 15px; }
    .more { text-align: center; color: var(--pi-text-3); font-size: 12.5px; margin-top: 12px; }
    .notwired { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 10px; padding: 40px 20px; color: var(--pi-text-2); }
    .notwired .material-symbols-rounded { font-size: 40px; color: var(--pi-text-3); }
    .notwired p { margin: 0; font-size: 13.5px; max-width: 36ch; }
  `,
})
export class ChecklistViewerDialogComponent {
  readonly ref = inject(MatDialogRef<ChecklistViewerDialogComponent>);
  readonly data = inject<{ def: ChecklistDef; participants: Participant[] }>(MAT_DIALOG_DATA);
  private readonly store = inject(ParticipantStore);

  readonly journeyMap = computed(() => toNameMap(this.store.reference().journeys));

  label(status: string): string {
    return status === 'none' ? '—' : status;
  }

  exportCsv(): void {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Name', 'Email', 'Watson status', 'Subscription', 'Purchase value', 'Paid', 'Balance'];
    const lines = this.data.participants.map((p) =>
      [p.name, p.email, p.financialstatus, p.customerstatus, p.purchasevalue, p.paid, p.balance].map(esc).join(',')
    );
    const csv = '\ufeff' + [header.join(','), ...lines].join('\n');
    saveAs(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${this.data.def.id}.csv`);
  }
}

// ================================================================================================
// Filter rail
// ================================================================================================

export interface FilterOption {
  value: string;
  label: string;
  hint?: string; // second line, e.g. when a journey segment's list was last updated
  count?: number | null; // participants per option (events / queues); null = not loaded yet
}
export interface FilterSection {
  group: CheckGroup;
  label: string;
  options: FilterOption[];
  keywords?: string; // extra words the filter search matches, e.g. the Event switch states
}

const STATUS_OPTS: FilterOption[] = [
  { value: 'active', label: 'Active' },
  { value: 'non active', label: 'Non active' },
  { value: 'late', label: 'Late' },
  { value: 'discontinued', label: 'Discontinued' },
  { value: 'banned', label: 'Banned' },
  { value: 'none', label: 'No status' },
];
const FIN_OPTS: FilterOption[] = [
  { value: 'regular', label: 'Regular' },
  { value: 'fully paid', label: 'Fully paid' },
  { value: 'locked', label: 'Locked' },
  { value: 'late', label: 'Late' },
  { value: 'defaulted', label: 'Defaulted' },
  { value: 'discontinued', label: 'Discontinued' },
  { value: 'banned', label: 'Banned' },
  { value: 'none', label: 'None' },
];

// What each subscription relation means, shown under its select.
const RELATION_HELP: Record<SubscriptionRelation, string> = {
  startBetween: 'The start date falls in the range.',
  endBetween: 'The end date falls in the range.',
  within: 'Both the start and the end date fall in the range.',
  startInEndAfter: 'Starts in the range and ends after it.',
  startBeforeEndIn: 'Starts before the range and ends in it.',
  throughout: 'Active on every day of the range.',
  anyTime: 'Active on at least one day of the range.',
  notActive: 'Not active on any day of the range.',
};

const byName = (a: { name: string }, b: { name: string }): number =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });

// yyyy-mm-dd as local midnight, for the date range picker.
const dayToDate = (day: string | null): Date | null => (day ? new Date(`${day}T00:00:00`) : null);

// A half-filled "Is between" is still being typed: it gets a prompt, not a red error.
function conditionPending(c: CountCondition): boolean {
  return c.op === 'between' && isCount(c.a) && isCount(c.b) && (c.a == null) !== (c.b == null);
}

// Invalid numbers or a reversed range: red inputs; the engine doesn't apply the condition.
function conditionInvalid(c: CountCondition): boolean {
  return !!conditionError(c) && !conditionPending(c);
}

// One count condition in words (At least / At most / Exact / Is between), shared by the ATC, uP! and
// CPM counts and every product-count rule.
@Component({
  selector: 'app-count-condition',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cond" [class.between]="value().op === 'between'">
      <select data-testid="pi-cond-op" aria-label="Condition" (change)="setOp($any($event.target).value)">
        @for (o of ops; track o.value) {
          <option [value]="o.value" [selected]="o.value === value().op">{{ o.label }}</option>
        }
      </select>
      <input
        data-testid="pi-cond-a"
        type="number"
        min="0"
        step="1"
        inputmode="numeric"
        placeholder="0"
        [attr.aria-label]="value().op === 'between' ? 'From' : 'Count'"
        [class.bad]="invalid()"
        [value]="value().a ?? ''"
        (input)="setNum('a', $any($event.target).value)"
      />
      @if (value().op === 'between') {
        <span class="and">and</span>
        <input
          data-testid="pi-cond-b"
          type="number"
          min="0"
          step="1"
          inputmode="numeric"
          placeholder="0"
          aria-label="To"
          [class.bad]="invalid()"
          [value]="value().b ?? ''"
          (input)="setNum('b', $any($event.target).value)"
        />
      }
    </div>
    @if (error()) {
      <span class="msg" [class.err]="invalid()">{{ error() }}</span>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .cond {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 72px;
      gap: 6px;
      align-items: center;
    }
    .cond.between {
      grid-template-columns: minmax(0, 1fr) 52px auto 52px;
      gap: 5px;
    }
    select,
    input {
      font-family: inherit;
      font-size: 13px;
      color: var(--pi-text);
      border: 1px solid var(--pi-border-strong);
      border-radius: 8px;
      padding: 7px 8px;
      background: #fff;
      width: 100%;
      min-width: 0;
      outline: none;
    }
    select:focus,
    input:focus {
      border-color: var(--pi-accent);
    }
    input.bad {
      border-color: var(--pi-status-banned);
      background: var(--pi-status-banned-bg);
    }
    .and {
      font-size: 12.5px;
      color: var(--pi-text-2);
    }
    .msg {
      font-size: 11.5px;
      color: var(--pi-text-3);
    }
    .msg.err {
      color: var(--pi-status-banned);
    }
  `,
})
export class CountConditionComponent {
  readonly value = input.required<CountCondition>();
  readonly valueChange = output<CountCondition>();

  readonly ops = COUNT_OPS;
  readonly error = computed(() => conditionError(this.value()));
  readonly invalid = computed(() => conditionInvalid(this.value()));

  // the second number only means something for "Is between"
  setOp(op: CountOp): void {
    const c = this.value();
    this.valueChange.emit({ ...c, op, b: op === 'between' ? c.b : null });
  }
  // no clamping: a negative or fractional number is flagged, not silently changed
  setNum(edge: 'a' | 'b', value: string): void {
    this.valueChange.emit({ ...this.value(), [edge]: num(value) });
  }
}

type CustomSection = 'atc' | 'programs' | 'age' | 'dates' | 'productSub' | 'activity';
type RuleKind = 'consumed' | 'unconsumed';

@Component({
  selector: 'app-filter-rail',
  imports: [
    DecimalPipe,
    NgTemplateOutlet,
    MatAutocompleteModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatTooltipModule,
    CountConditionComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rail-head">
      <div class="title">
        <span class="material-symbols-rounded">filter_alt</span>
        <span>Filters</span>
        @if (store.activeFilterCount()) {
          <span class="count">{{ store.activeFilterCount() }}</span>
        }
      </div>
      <div class="head-actions">
        <button data-testid="pi-filter-close" class="icon" title="Close filters" (click)="close.emit()">
          <span class="material-symbols-rounded">left_panel_close</span>
        </button>
        <button data-testid="pi-filter-toggle-all" class="icon" [title]="allOpen() ? 'Collapse all' : 'Expand all'" (click)="toggleAll()">
          <span class="material-symbols-rounded">{{ allOpen() ? 'unfold_less' : 'unfold_more' }}</span>
        </button>
        <button class="reset" title="Clear filters, the insight and the loaded audience" [disabled]="!canReset()" (click)="store.clearFilter()">Reset</button>
      </div>
    </div>

    <div class="saved">
      <div class="saved-head">
        <button class="saved-toggle" [attr.aria-expanded]="savedOpen()" (click)="savedOpen.set(!savedOpen())">
          <span class="material-symbols-rounded lead">bookmarks</span>
          <span class="saved-title">Saved filters</span>
          @if (savedFilters().length) {
            <span class="sec-count">{{ savedFilters().length }}</span>
          }
          <span class="material-symbols-rounded chev">{{ savedOpen() ? 'expand_less' : 'expand_more' }}</span>
        </button>
        <button data-testid="pi-rail-saved-manage" class="link" (click)="manage.emit()">Manage</button>
      </div>
      @if (savedOpen()) {
        @if (savedFilters().length) {
          <div class="mini-search">
            <span class="material-symbols-rounded">search</span>
            <input data-testid="pi-rail-saved-search" type="text" placeholder="Search saved filters…" [value]="savedQuery()" (input)="savedQuery.set($any($event.target).value)" />
          </div>
          <div class="saved-list">
            @for (a of visibleSaved(); track a.id) {
              <button
                data-testid="pi-rail-saved-item"
                class="saved-item"
                [class.on]="a.id === store.activeAudienceId()"
                [attr.aria-pressed]="a.id === store.activeAudienceId()"
                [title]="a.name"
                (click)="store.loadAudience(a.id)"
              >
                <span class="saved-name">{{ a.name }}</span>
                @if (a.id === store.activeAudienceId() && store.audienceModified()) {
                  <span class="saved-mod">modified</span>
                }
                <span class="saved-count">{{ (store.audienceCounts()[a.id] | number) ?? '—' }}</span>
              </button>
            } @empty {
              <div class="saved-none">No saved filters match “{{ savedQuery() }}”.</div>
            }
          </div>
        } @else {
          <div class="saved-none">None yet. Set some filters, then use Save filter below.</div>
        }
      }
    </div>

    <div class="rail-search">
      <span class="material-symbols-rounded">search</span>
      <input data-testid="pi-filter-search" type="text" placeholder="Search filters…" [value]="query()" (input)="query.set($any($event.target).value)" />
      @if (query()) {
        <button class="clear" (click)="query.set('')" aria-label="Clear filter search">
          <span class="material-symbols-rounded">close</span>
        </button>
      }
    </div>

    <!-- One Fetch for every filter whose data lives outside participant metadata (events, queues,
         product subscription): ticking never makes a call, this button does. -->
    <div class="fetch-bar universal" data-testid="pi-filter-fetch-bar">
      @if (store.fetching()) {
        <span data-testid="pi-filter-fetching" class="fetch-state"><span class="material-symbols-rounded spin">progress_activity</span> Fetching…</span>
      } @else if (store.fetchNeeds().any) {
        <button data-testid="pi-filter-fetch" class="fetch-btn" (click)="store.fetchAll()">
          <span class="material-symbols-rounded">cloud_download</span> Fetch
        </button>
        <span data-testid="pi-filter-fetch-needs" class="fetch-state">{{ store.fetchNeeds().label }}</span>
      } @else if (store.canRefetch()) {
        <span data-testid="pi-filter-fetched" class="fetch-state ok"><span class="material-symbols-rounded">check_circle</span> Data fetched</span>
        <button data-testid="pi-filter-refetch" class="fetch-link" (click)="store.fetchAll(true)">Refetch</button>
      } @else {
        <span data-testid="pi-filter-fetch-idle" class="fetch-state">Event, queue and product-subscription filters apply after Fetch.</span>
      }
    </div>
    @if (store.fetchError(); as err) {
      <span data-testid="pi-filter-fetch-error" class="msg fetch-err">{{ err }}</span>
    }

    <div class="rail-body">
      @for (sec of visibleSections(); track sec.group) {
        <div class="section" [class.open]="isOpen(sec.group)">
          <button class="sec-head" (click)="toggleSection(sec.group)">
            <span class="sec-label">{{ sec.label }}</span>
            @if (countFor(sec.group)) {
              <span class="sec-count">{{ countFor(sec.group) }}</span>
            }
            <span class="material-symbols-rounded chev">{{ isOpen(sec.group) ? 'expand_less' : 'expand_more' }}</span>
          </button>
          @if (isOpen(sec.group)) {
            <div class="sec-body">
              <!-- Event / Queue: the switch says what a ticked option means; the lists are long, so they get a search -->
              @if (sec.group === 'events') {
                <div class="seg">
                  <button data-testid="pi-filter-event-attended" [class.on]="eventStatus() === 'attended'" (click)="setEventStatus('attended')">Attended</button>
                  <button data-testid="pi-filter-event-requested" [class.on]="eventStatus() === 'requested'" (click)="setEventStatus('requested')">Requested</button>
                  <button data-testid="pi-filter-event-confirmed" [class.on]="eventStatus() === 'confirmed'" (click)="setEventStatus('confirmed')">Confirmed</button>
                </div>
                <span class="hint">{{ eventHint() }}</span>
                @if (store.unfetchedEvents().length && eventStatus() !== 'attended') {
                  <span data-testid="pi-filter-event-needs-fetch" class="msg info">Press Fetch at the top of the filters to apply.</span>
                }
                <div class="mini-search">
                  <span class="material-symbols-rounded">search</span>
                  <input data-testid="pi-filter-event-search" type="text" placeholder="Search events…" [value]="sectionQuery().events ?? ''" (input)="setSectionQuery('events', $any($event.target).value)" />
                </div>
              } @else if (sec.group === 'queues') {
                <div class="seg">
                  <button data-testid="pi-filter-queue-completed" [class.on]="queueStatus() === 'completed'" (click)="setQueueStatus('completed')">Completed</button>
                  <button data-testid="pi-filter-queue-live" [class.on]="queueStatus() === 'live'" (click)="setQueueStatus('live')">Live</button>
                </div>
                <span class="hint">{{ queueStatus() === 'live' ? 'Participants currently in the ticked queues.' : 'Participants who completed the ticked queues.' }}</span>
                @if (store.fetchNeeds().queues) {
                  <span data-testid="pi-filter-queue-needs-fetch" class="msg info">Press Fetch at the top of the filters to apply.</span>
                }
                <div class="mini-search">
                  <span class="material-symbols-rounded">search</span>
                  <input data-testid="pi-filter-queue-search" type="text" placeholder="Search queues…" [value]="sectionQuery().queues ?? ''" (input)="setSectionQuery('queues', $any($event.target).value)" />
                </div>
              } @else if (sec.group === 'queuestages') {
                <span class="hint">Live participants at the ticked stage in the ticked queues.</span>
              } @else if (sec.group === 'lastevent') {
                <span class="hint">The latest event the participant attended (from their event records), by the event's start date.</span>
                <mat-form-field data-testid="pi-filter-lastevent-range" class="range" [class.bad]="lastEventError()" appearance="outline" subscriptSizing="dynamic">
                  <mat-label>Attended between</mat-label>
                  <mat-date-range-input [rangePicker]="lastPicker">
                    <input data-testid="pi-filter-lastevent-from" matStartDate placeholder="From" [value]="lastFrom()" (dateChange)="setLastEventDate('from', $event.value)" />
                    <input data-testid="pi-filter-lastevent-to" matEndDate placeholder="To" [value]="lastTo()" (dateChange)="setLastEventDate('to', $event.value)" />
                  </mat-date-range-input>
                  <mat-datepicker-toggle matIconSuffix [for]="lastPicker" />
                  <mat-date-range-picker #lastPicker />
                </mat-form-field>
                @if (lastEventError(); as err) {
                  <span class="msg">{{ err }}</span>
                }
                <div class="mini-search">
                  <span class="material-symbols-rounded">search</span>
                  <input data-testid="pi-filter-lastevent-search" type="text" placeholder="Search events…" [value]="sectionQuery().lastevent ?? ''" (input)="setSectionQuery('lastevent', $any($event.target).value)" />
                </div>
              } @else if (isEventDetail(sec.group)) {
                <span class="hint">From the fetched data of the ticked events.</span>
              }
              <div class="opts" [class.scroll]="sec.group === 'events' || sec.group === 'queues' || sec.group === 'lastevent' || sec.group === 'eventcohorts'">
                @for (o of sec.options; track o.value) {
                  <div data-testid="pi-filter-option" class="opt" [class.in]="state(sec.group, o.value) === 'in'" [class.out]="state(sec.group, o.value) === 'out'">
                    <span class="opt-text" (click)="setOption(sec.group, o.value, 'in')">
                      <span class="opt-label">
                        {{ o.label }}
                        @if (o.count != null) {
                          <span class="opt-count">({{ o.count | number }})</span>
                        }
                      </span>
                      @if (o.hint) {
                        <span class="opt-hint">{{ o.hint }}</span>
                      }
                    </span>
                    <span class="pills">
                      <button
                        data-testid="pi-filter-option-include"
                        class="pill inc"
                        role="checkbox"
                        [attr.aria-checked]="state(sec.group, o.value) === 'in'"
                        [attr.aria-label]="'Include ' + o.label"
                        (click)="setOption(sec.group, o.value, 'in')"
                      >
                        Include
                      </button>
                      <button
                        data-testid="pi-filter-option-exclude"
                        class="pill exc"
                        role="checkbox"
                        [attr.aria-checked]="state(sec.group, o.value) === 'out'"
                        [attr.aria-label]="'Exclude ' + o.label"
                        (click)="setOption(sec.group, o.value, 'out')"
                      >
                        Exclude
                      </button>
                    </span>
                  </div>
                } @empty {
                  <span class="hint">{{ sectionQuery()[sec.group] ? 'No matches.' : 'Nothing to choose from yet.' }}</span>
                }
              </div>
            </div>
          }
        </div>
      }

      <!-- ATC count -->
      @if (showCustom('atc')) {
        <div class="section" [class.open]="isOpen('atc')">
          <button class="sec-head" (click)="toggleSection('atc')">
            <span class="sec-label">ATC count</span>
            @if (customErrors().atc) {
              <span class="material-symbols-rounded sec-err" title="Check the numbers">error</span>
            } @else if (customCounts().atc) {
              <span class="sec-count">{{ customCounts().atc }}</span>
            }
            <span class="material-symbols-rounded chev">{{ isOpen('atc') ? 'expand_less' : 'expand_more' }}</span>
          </button>
          @if (isOpen('atc')) {
            <div class="sec-body">
              <app-count-condition data-testid="pi-filter-atc-count" [value]="store.filter().atcCount" (valueChange)="setCount('atcCount', $event)" />
              <span class="hint">Participants without an ATC count are excluded.</span>
            </div>
          }
        </div>
      }

      <!-- uP! / CPM -->
      @if (showCustom('programs')) {
        <div class="section" [class.open]="isOpen('programs')">
          <button class="sec-head" (click)="toggleSection('programs')">
            <span class="sec-label">uP! &amp; CPM</span>
            @if (customErrors().programs) {
              <span class="material-symbols-rounded sec-err" title="Check the numbers">error</span>
            } @else if (customCounts().programs) {
              <span class="sec-count">{{ customCounts().programs }}</span>
            }
            <span class="material-symbols-rounded chev">{{ isOpen('programs') ? 'expand_less' : 'expand_more' }}</span>
          </button>
          @if (isOpen('programs')) {
            <div class="sec-body">
              <span class="mini-label">uP! attendance</span>
              @for (o of upStatusOpts; track o.value) {
                <div data-testid="pi-filter-up-status" class="opt" [class.in]="state('upStatus', o.value) === 'in'" [class.out]="state('upStatus', o.value) === 'out'">
                  <span class="opt-label" (click)="setOption('upStatus', o.value, 'in')">{{ o.label }}</span>
                  <span class="pills">
                    <button
                      data-testid="pi-filter-up-status-include"
                      class="pill inc"
                      role="checkbox"
                      [attr.aria-checked]="state('upStatus', o.value) === 'in'"
                      [attr.aria-label]="'Include ' + o.label"
                      (click)="setOption('upStatus', o.value, 'in')"
                    >
                      Include
                    </button>
                    <button
                      data-testid="pi-filter-up-status-exclude"
                      class="pill exc"
                      role="checkbox"
                      [attr.aria-checked]="state('upStatus', o.value) === 'out'"
                      [attr.aria-label]="'Exclude ' + o.label"
                      (click)="setOption('upStatus', o.value, 'out')"
                    >
                      Exclude
                    </button>
                  </span>
                </div>
              }
              <span class="mini-label">uP! count</span>
              <app-count-condition data-testid="pi-filter-up-count" [value]="store.filter().upCount" (valueChange)="setCount('upCount', $event)" />
              <span class="mini-label">CPM count</span>
              <app-count-condition data-testid="pi-filter-cpm-count" [value]="store.filter().cpmCount" (valueChange)="setCount('cpmCount', $event)" />
            </div>
          }
        </div>
      }

      <!-- age -->
      @if (showCustom('age')) {
        <div class="section" [class.open]="isOpen('age')">
          <button class="sec-head" (click)="toggleSection('age')">
            <span class="sec-label">Age</span>
            @if (customErrors().age) {
              <span class="material-symbols-rounded sec-err" title="Check the numbers">error</span>
            } @else if (customCounts().age) {
              <span class="sec-count">{{ customCounts().age }}</span>
            }
            <span class="material-symbols-rounded chev">{{ isOpen('age') ? 'expand_less' : 'expand_more' }}</span>
          </button>
          @if (isOpen('age')) {
            <div class="sec-body">
              <div class="field-row two">
                <input
                  data-testid="pi-filter-age-min"
                  class="num-input"
                  type="number"
                  min="0"
                  step="1"
                  inputmode="numeric"
                  placeholder="Min"
                  aria-label="Minimum age"
                  [class.bad]="ageError()"
                  [value]="store.filter().ageMin ?? ''"
                  (input)="setNum('ageMin', $any($event.target).value)"
                />
                <input
                  data-testid="pi-filter-age-max"
                  class="num-input"
                  type="number"
                  min="0"
                  step="1"
                  inputmode="numeric"
                  placeholder="Max"
                  aria-label="Maximum age"
                  [class.bad]="ageError()"
                  [value]="store.filter().ageMax ?? ''"
                  (input)="setNum('ageMax', $any($event.target).value)"
                />
              </div>
              @if (ageError()) {
                <span class="msg">{{ ageError() }}</span>
              }
              <span class="hint">Participants without a date of birth are excluded.</span>
            </div>
          }
        </div>
      }

      <!-- subscription dates -->
      @if (showCustom('dates')) {
        <div class="section" [class.open]="isOpen('dates')">
          <button class="sec-head" (click)="toggleSection('dates')">
            <span class="sec-label">Subscription dates</span>
            @if (customErrors().dates) {
              <span class="material-symbols-rounded sec-err" title="Check the dates">error</span>
            } @else if (customCounts().dates) {
              <span class="sec-count">{{ customCounts().dates }}</span>
            }
            @if (legacyEnd()) {
              <span class="material-symbols-rounded sec-info" title="This saved filter has an older end date range that isn't applied here">info</span>
            }
            <span class="material-symbols-rounded chev">{{ isOpen('dates') ? 'expand_less' : 'expand_more' }}</span>
          </button>
          @if (isOpen('dates')) {
            <div class="sec-body">
              <span class="mini-label">Match subscriptions that…</span>
              <mat-form-field class="range sel" appearance="outline" subscriptSizing="dynamic">
                <mat-select data-testid="pi-filter-sub-relation" aria-label="Match subscriptions that" [value]="subscription().relation" panelClass="pi-select-panel" (selectionChange)="setRelation($event.value)">
                  @for (r of relations; track r.value) {
                    <mat-option data-testid="pi-filter-sub-relation-option" [value]="r.value" [matTooltip]="relationHelp[r.value]" matTooltipPosition="right">{{ r.label }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <span class="hint">{{ relationHelp[subscription().relation] }}</span>
              <mat-form-field data-testid="pi-filter-sub-range" class="range" [class.bad]="subError()" appearance="outline" subscriptSizing="dynamic">
                <mat-label>Date range</mat-label>
                <mat-date-range-input [rangePicker]="subPicker">
                  <input data-testid="pi-filter-sub-from" matStartDate placeholder="From" [value]="subFrom()" (dateChange)="setDate('from', $event.value)" />
                  <input data-testid="pi-filter-sub-to" matEndDate placeholder="To" [value]="subTo()" (dateChange)="setDate('to', $event.value)" />
                </mat-date-range-input>
                <mat-datepicker-toggle matIconSuffix [for]="subPicker" />
                <mat-date-range-picker #subPicker />
              </mat-form-field>
              @if (subError()) {
                <span class="msg">{{ subError() }}</span>
              }
              <span class="hint">
                Both days count. An empty side has no limit. Non active and discontinued participants are matched on their last
                subscription; anyone without the dates is excluded.
              </span>
              @if (legacyEnd(); as range) {
                <span data-testid="pi-filter-sub-legacy" class="msg info">
                  This saved filter also has an older end date range ({{ range }}). Only one range applies here, so it isn't
                  applied; saving keeps it for analytics.
                </span>
              }
              @if (subscription().from || subscription().to) {
                <button data-testid="pi-filter-sub-clear" class="link start" (click)="clearDates()">Clear dates</button>
              }
            </div>
          }
        </div>
      }

      <!-- product subscription (participantsproduct) -->
      @if (showCustom('productSub')) {
        <div class="section" [class.open]="isOpen('productSub')">
          <button class="sec-head" (click)="toggleSection('productSub')">
            <span class="sec-label">Product subscription</span>
            @if (customErrors().productSub) {
              <span class="material-symbols-rounded sec-err" title="Check the dates">error</span>
            } @else if (customCounts().productSub) {
              <span class="sec-count">{{ customCounts().productSub }}</span>
            }
            <span class="material-symbols-rounded chev">{{ isOpen('productSub') ? 'expand_less' : 'expand_more' }}</span>
          </button>
          @if (isOpen('productSub')) {
            <div class="sec-body">
              <span class="mini-label">Product</span>
              <!-- type to search; the field shows the picked product's name while not searching -->
              <mat-form-field data-testid="pi-filter-psub-product" class="range sel" appearance="outline" subscriptSizing="dynamic">
                <span class="material-symbols-rounded" matIconPrefix>search</span>
                <input
                  data-testid="pi-filter-psub-product-search"
                  matInput
                  aria-label="Product"
                  placeholder="Search products…"
                  [matAutocomplete]="psubAuto"
                  [value]="psubQuery() ?? psubProductName()"
                  (focus)="psubQuery.set('')"
                  (input)="psubQuery.set($any($event.target).value)"
                  (blur)="psubQuery.set(null)"
                />
                <mat-autocomplete #psubAuto="matAutocomplete" class="pi-select-panel" [displayWith]="psubDisplay" (optionSelected)="pickPsubProduct($event.option.value)">
                  @for (p of psubOptions(); track p.id) {
                    <mat-option data-testid="pi-filter-psub-product-option" [value]="p.id">{{ p.name }}</mat-option>
                  } @empty {
                    <mat-option disabled>No products match “{{ psubQuery() }}”</mat-option>
                  }
                </mat-autocomplete>
              </mat-form-field>
              <span class="mini-label">Match subscriptions that…</span>
              <mat-form-field class="range sel" appearance="outline" subscriptSizing="dynamic">
                <mat-select data-testid="pi-filter-psub-relation" aria-label="Match product subscriptions that" [value]="productSub().relation" panelClass="pi-select-panel" (selectionChange)="setPsub({ relation: $event.value })">
                  @for (r of relations; track r.value) {
                    <mat-option data-testid="pi-filter-psub-relation-option" [value]="r.value" [matTooltip]="relationHelp[r.value]" matTooltipPosition="right">{{ r.label }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <span class="hint">{{ relationHelp[productSub().relation] }}</span>
              <mat-form-field data-testid="pi-filter-psub-range" class="range" [class.bad]="psubError()" appearance="outline" subscriptSizing="dynamic">
                <mat-label>Date range</mat-label>
                <mat-date-range-input [rangePicker]="psubPicker">
                  <input data-testid="pi-filter-psub-from" matStartDate placeholder="From" [value]="psubFrom()" (dateChange)="setPsubDate('from', $event.value)" />
                  <input data-testid="pi-filter-psub-to" matEndDate placeholder="To" [value]="psubTo()" (dateChange)="setPsubDate('to', $event.value)" />
                </mat-date-range-input>
                <mat-datepicker-toggle matIconSuffix [for]="psubPicker" />
                <mat-date-range-picker #psubPicker />
              </mat-form-field>
              @if (psubError()) {
                <span class="msg">{{ psubError() }}</span>
              }
              @if (psubLoadError(); as err) {
                <span data-testid="pi-filter-psub-error" class="msg">{{ err }}</span>
              } @else if (psubPending()) {
                <span data-testid="pi-filter-psub-loading" class="hint">
                  @if (store.productSubLoading()) {
                    {{ psubHeavy() ? 'Loading… this option checks most of the product’s records, so it may take a moment.' : 'Loading…' }}
                  } @else {
                    Press Fetch at the top of the filters to apply{{ psubHeavy() ? ' (this option checks most of the product’s records, so it may take a moment)' : '' }}.
                  }
                </span>
              } @else if (productSub().productId && !productSub().from && !productSub().to) {
                <span class="hint">Pick a date range to apply it.</span>
              }
              @if (productSub().productId || productSub().from || productSub().to) {
                <button data-testid="pi-filter-psub-clear" class="link start" (click)="clearPsub()">Clear</button>
              }
            </div>
          }
        </div>
      }

      <!-- product activity -->
      @if (showCustom('activity')) {
        <div class="section" [class.open]="isOpen('activity')">
          <button class="sec-head" (click)="toggleSection('activity')">
            <span class="sec-label">Product activity</span>
            @if (customErrors().activity) {
              <span class="material-symbols-rounded sec-err" title="Check the numbers">error</span>
            } @else if (customCounts().activity) {
              <span class="sec-count">{{ customCounts().activity }}</span>
            }
            <span class="material-symbols-rounded chev">{{ isOpen('activity') ? 'expand_less' : 'expand_more' }}</span>
          </button>
          @if (isOpen('activity')) {
            <!-- one wrapper hook per rule kind, so a spec can tell consumed from unconsumed rules -->
            <div class="sec-body">
              <div data-testid="pi-filter-consumed" class="rule-kind">
                <ng-container [ngTemplateOutlet]="ruleKind" [ngTemplateOutletContext]="{ $implicit: ruleRows().consumed }" />
              </div>
              <div data-testid="pi-filter-unconsumed" class="rule-kind">
                <ng-container [ngTemplateOutlet]="ruleKind" [ngTemplateOutletContext]="{ $implicit: ruleRows().unconsumed }" />
              </div>
            </div>
            <ng-template #ruleKind let-kind>
              <span class="mini-label">{{ kind.label }}</span>
              @if (kind.rules.length > 1) {
                <div class="seg">
                  <button data-testid="pi-filter-rule-match-all" [class.on]="kind.match === 'all'" (click)="setRuleMatch(kind.key, 'all')">Match all</button>
                  <button data-testid="pi-filter-rule-match-any" [class.on]="kind.match === 'any'" (click)="setRuleMatch(kind.key, 'any')">Match any</button>
                </div>
                <span class="hint">{{ kind.match === 'any' ? 'Participants matching at least one rule.' : 'Participants matching every rule.' }}</span>
              }
              @for (row of kind.rules; track $index) {
                <div data-testid="pi-filter-rule" class="rule">
                  <div class="rule-top">
                    <select data-testid="pi-filter-rule-product" class="rule-sel" aria-label="Product" (change)="updateRule(kind.key, $index, { productId: $any($event.target).value })">
                      <!-- a rule on a product that no longer exists (or none) must not show another product -->
                      <option value="" disabled [selected]="!productIds().has(row.productId)">Choose a product</option>
                      @for (p of products(); track p.id) {
                        <option [value]="p.id" [selected]="p.id === row.productId">{{ p.name }}</option>
                      }
                    </select>
                    <button data-testid="pi-filter-rule-remove" class="rule-del" aria-label="Remove rule" (click)="removeRule(kind.key, $index)">
                      <span class="material-symbols-rounded">close</span>
                    </button>
                  </div>
                  <app-count-condition [value]="row.condition" (valueChange)="setRuleCondition(kind.key, $index, $event)" />
                </div>
              }
              <button data-testid="pi-filter-rule-add" class="add-rule" (click)="addRule(kind.key)">
                <span class="material-symbols-rounded">add</span> Add rule
              </button>
            </ng-template>
          }
        </div>
      }

      @if (query() && !visibleSections().length && !anyCustomVisible()) {
        <div class="no-match">No filters match “{{ query() }}”.</div>
      }
    </div>

    <div class="rail-foot">
      <button data-testid="pi-filter-save" class="save-btn" [disabled]="!store.activeFilterCount()" (click)="save.emit()">
        <span class="material-symbols-rounded">bookmark_add</span> Save filter
      </button>
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      height: 100%;
      background: var(--pi-surface);
      border-right: 1px solid var(--pi-border);
    }

    .rail-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 16px;
      border-bottom: 1px solid var(--pi-border);
      flex-shrink: 0;
    }
    .title {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 14px;
      font-weight: 700;
      color: var(--pi-text);
    }
    .title .material-symbols-rounded {
      font-size: 19px;
      color: var(--pi-accent);
    }
    .title .count {
      background: var(--pi-accent);
      color: #fff;
      font-size: 11px;
      font-weight: 700;
      min-width: 18px;
      height: 18px;
      border-radius: 999px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0 5px;
    }
    .head-actions {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .icon {
      border: none;
      background: none;
      color: var(--pi-text-3);
      cursor: pointer;
      display: inline-flex;
      padding: 3px;
      border-radius: 6px;
    }
    .icon:hover {
      background: var(--pi-surface-3);
      color: var(--pi-text);
    }
    .icon .material-symbols-rounded {
      font-size: 19px;
    }
    .reset {
      border: none;
      background: none;
      color: var(--pi-accent);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .reset:disabled {
      color: var(--pi-text-3);
      cursor: default;
    }
    .link {
      border: none;
      background: none;
      padding: 0;
      color: var(--pi-accent);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .link:hover {
      text-decoration: underline;
    }
    .link.start {
      align-self: flex-start;
      margin-top: 6px;
    }

    /* saved filters: fixed above the filter search, the list scrolls on its own */
    .saved {
      flex-shrink: 0;
      padding: 6px 12px 8px;
      border-bottom: 1px solid var(--pi-border);
    }
    .saved-head {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .saved-toggle {
      flex: 1;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 4px;
      border: none;
      background: none;
      border-radius: 7px;
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      color: var(--pi-text);
      cursor: pointer;
      text-align: left;
    }
    .saved-toggle:hover {
      background: var(--pi-surface-3);
    }
    .saved-toggle .lead {
      font-size: 18px;
      color: var(--pi-accent);
    }
    .saved-title {
      flex: 1;
    }
    .saved-list {
      max-height: 160px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    .saved-item {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      padding: 6px 8px;
      border: none;
      background: none;
      border-radius: 7px;
      font-family: inherit;
      font-size: 13px;
      color: var(--pi-text-2);
      cursor: pointer;
      text-align: left;
    }
    .saved-item:hover {
      background: var(--pi-surface-3);
    }
    .saved-item.on {
      background: var(--pi-accent-bg);
      color: var(--pi-accent-text);
      font-weight: 600;
    }
    .saved-name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .saved-mod {
      font-size: 11px;
      font-weight: 600;
      color: var(--pi-status-late);
    }
    .saved-count {
      font-size: 12px;
      font-weight: 500;
      color: var(--pi-text-3);
      font-variant-numeric: tabular-nums;
    }
    .saved-none {
      padding: 4px 4px 2px;
      font-size: 12px;
      color: var(--pi-text-3);
    }

    .rail-search {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 10px 12px 4px;
      padding: 0 10px;
      height: 34px;
      background: var(--pi-surface-3);
      border: 1px solid transparent;
      border-radius: var(--pi-radius-sm);
      flex-shrink: 0;
    }
    .rail-search:focus-within {
      background: #fff;
      border-color: var(--pi-accent);
    }
    .rail-search > .material-symbols-rounded {
      font-size: 18px;
      color: var(--pi-text-3);
    }
    .rail-search input {
      flex: 1;
      min-width: 0;
      border: none;
      background: none;
      outline: none;
      font-family: inherit;
      font-size: 13px;
      color: var(--pi-text);
    }
    .rail-search .clear {
      border: none;
      background: none;
      color: var(--pi-text-3);
      cursor: pointer;
      display: inline-flex;
      padding: 0;
    }
    .rail-search .clear .material-symbols-rounded {
      font-size: 16px;
    }
    /* Event / Queue Fetch: the outside data loads on this button, not on every tick */
    .fetch-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 6px 0 2px;
      flex-wrap: wrap;
    }
    .fetch-bar.universal {
      margin: 0;
      padding: 8px 12px;
      border-bottom: 1px solid var(--pi-border, #e5e5ea);
      min-height: 44px;
    }
    .fetch-err {
      display: block;
      padding: 4px 12px;
    }
    .fetch-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 28px;
      padding: 0 10px;
      border: 1px solid var(--pi-accent);
      border-radius: var(--pi-radius-sm);
      background: #fff;
      color: var(--pi-accent);
      font: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .fetch-btn:hover {
      background: var(--pi-surface-3);
    }
    .fetch-btn .material-symbols-rounded,
    .fetch-state .material-symbols-rounded {
      font-size: 16px;
    }
    .fetch-state {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 12px;
      color: var(--pi-text-3);
    }
    .fetch-state.ok {
      color: #1f8a3b;
    }
    .fetch-link {
      border: none;
      background: none;
      padding: 0;
      font: inherit;
      font-size: 12px;
      color: var(--pi-accent);
      cursor: pointer;
      text-decoration: underline;
    }
    .spin {
      animation: pi-spin 1s linear infinite;
    }
    @keyframes pi-spin {
      to {
        transform: rotate(360deg);
      }
    }
    /* the smaller search used by saved filters and the Event / Queue lists */
    .mini-search {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 30px;
      padding: 0 8px;
      margin: 6px 0 4px;
      background: var(--pi-surface-3);
      border: 1px solid transparent;
      border-radius: var(--pi-radius-sm);
    }
    .mini-search:focus-within {
      background: #fff;
      border-color: var(--pi-accent);
    }
    .mini-search .material-symbols-rounded {
      font-size: 16px;
      color: var(--pi-text-3);
    }
    .mini-search input {
      flex: 1;
      min-width: 0;
      border: none;
      background: none;
      outline: none;
      font-family: inherit;
      font-size: 12.5px;
      color: var(--pi-text);
    }
    .no-match {
      padding: 18px 16px;
      font-size: 12.5px;
      color: var(--pi-text-3);
    }
    .hint {
      font-size: 11.5px;
      color: var(--pi-text-3);
      margin-top: 6px;
    }
    .msg {
      font-size: 11.5px;
      color: var(--pi-status-banned);
      margin-top: 4px;
    }
    .msg.info {
      color: var(--pi-text-2);
    }
    .seg {
      display: inline-flex;
      border: 1px solid var(--pi-border-strong);
      border-radius: 8px;
      overflow: hidden;
      align-self: flex-start;
    }
    .seg button {
      border: none;
      background: #fff;
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--pi-text-2);
      padding: 6px 14px;
      cursor: pointer;
    }
    .seg button.on {
      background: var(--pi-accent);
      color: #fff;
    }

    .rail-body {
      flex: 1 1 auto;
      overflow-y: auto;
      padding: 4px 0;
    }

    .section {
      border-bottom: 1px solid #eef1f4;
    }
    .sec-head {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 11px 16px;
      border: none;
      background: none;
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      color: var(--pi-text);
      cursor: pointer;
      text-align: left;
    }
    .sec-head:hover {
      background: var(--pi-surface-3);
    }
    .sec-label {
      flex: 1;
    }
    .sec-count {
      background: var(--pi-accent-bg);
      color: var(--pi-accent-text);
      font-size: 11px;
      font-weight: 700;
      min-width: 18px;
      height: 18px;
      border-radius: 999px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0 5px;
    }
    .sec-err {
      font-size: 18px;
      color: var(--pi-status-banned);
    }
    .sec-info {
      font-size: 18px;
      color: var(--pi-text-3);
    }
    .chev {
      font-size: 19px;
      color: var(--pi-text-3);
    }
    .sec-body {
      padding: 2px 16px 12px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .opts {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .opts.scroll {
      max-height: 280px;
      overflow-y: auto;
    }

    .opt {
      display: flex;
      align-items: center;
      gap: 6px;
      width: 100%;
      padding: 5px 6px;
      border: none;
      background: none;
      border-radius: 7px;
      font-family: inherit;
      font-size: 13px;
      color: var(--pi-text-2);
      text-align: left;
      user-select: none;
    }
    .opt:hover {
      background: var(--pi-surface-3);
    }
    /* Include / Exclude pills at the end of every option row: outlined until set, then filled */
    .pills {
      display: inline-flex;
      gap: 4px;
      margin-left: auto;
      flex-shrink: 0;
    }
    .pill {
      height: 22px;
      padding: 0 8px;
      border: 1px solid var(--pi-border-strong);
      border-radius: 999px;
      background: var(--pi-surface);
      font-family: inherit;
      font-size: 11px;
      font-weight: 600;
      color: var(--pi-text-2);
      cursor: pointer;
      transition: all 0.1s ease;
    }
    .pill.inc:hover {
      border-color: var(--pi-accent);
      color: var(--pi-accent);
    }
    .pill.exc:hover {
      border-color: var(--pi-status-banned);
      color: var(--pi-status-banned);
    }
    .opt.in .pill.inc {
      background: var(--pi-accent);
      border-color: var(--pi-accent);
      color: #fff;
    }
    .opt.out .pill.exc {
      background: var(--pi-status-banned);
      border-color: var(--pi-status-banned);
      color: #fff;
    }
    .opt-text,
    .opt > .opt-label {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
      cursor: pointer;
    }
    .opt-count {
      color: var(--pi-text-3);
      font-variant-numeric: tabular-nums;
    }
    .opt-hint {
      font-size: 11px;
      color: var(--pi-text-3);
    }
    .opt.in .opt-label {
      color: var(--pi-text);
      font-weight: 500;
    }
    /* excluded: struck-through red label */
    .opt.out .opt-label {
      color: var(--pi-status-banned);
      text-decoration: line-through;
    }

    .mini-label {
      font-size: 11px;
      font-weight: 600;
      color: var(--pi-text-3);
      text-transform: uppercase;
      letter-spacing: 0.04em;
      margin: 8px 2px 4px;
    }
    .field-row.two {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .num-input,
    .rule-sel {
      font-family: inherit;
      font-size: 13px;
      color: var(--pi-text);
      border: 1px solid var(--pi-border-strong);
      border-radius: 8px;
      padding: 7px 9px;
      background: #fff;
      width: 100%;
      min-width: 0;
      outline: none;
    }
    .num-input:focus,
    .rule-sel:focus {
      border-color: var(--pi-accent);
    }
    .num-input.bad {
      border-color: var(--pi-status-banned);
      background: var(--pi-status-banned-bg);
    }

    /* Material date range field, sized and coloured to match the rail's inputs */
    .range.sel {
      margin-top: 2px;
    }
    .range .material-symbols-rounded[matIconPrefix] {
      font-size: 18px;
      color: var(--pi-text-3);
      padding: 0 4px 0 10px;
    }
    .range {
      width: 100%;
      margin-top: 8px;
      --mat-select-trigger-text-size: 13px;
      --mat-select-trigger-text-font: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', system-ui, 'Segoe UI', sans-serif;
      --mat-form-field-container-height: 40px;
      --mat-form-field-container-vertical-padding: 9px;
      --mat-form-field-container-text-size: 13px;
      --mat-form-field-container-text-font: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', system-ui, 'Segoe UI', sans-serif;
      --mdc-outlined-text-field-label-text-size: 13px;
      --mdc-outlined-text-field-label-text-font: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', system-ui, 'Segoe UI', sans-serif;
      --mdc-outlined-text-field-container-shape: 8px;
      --mdc-outlined-text-field-outline-color: var(--pi-border-strong);
      --mdc-outlined-text-field-hover-outline-color: var(--pi-accent);
      --mdc-outlined-text-field-focus-outline-color: var(--pi-accent);
      --mdc-outlined-text-field-focus-label-text-color: var(--pi-accent);
      --mdc-icon-button-state-layer-size: 36px;
    }
    .range.bad {
      --mdc-outlined-text-field-outline-color: var(--pi-status-banned);
      --mdc-outlined-text-field-hover-outline-color: var(--pi-status-banned);
      --mdc-outlined-text-field-focus-outline-color: var(--pi-status-banned);
      --mdc-outlined-text-field-label-text-color: var(--pi-status-banned);
      --mdc-outlined-text-field-focus-label-text-color: var(--pi-status-banned);
    }

    .rule-kind {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .rule {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 8px;
      margin-bottom: 6px;
      border: 1px solid var(--pi-border);
      border-radius: 8px;
      background: var(--pi-surface-2);
    }
    .rule-top {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 24px;
      gap: 6px;
      align-items: center;
    }
    .rule-del {
      border: none;
      background: none;
      color: var(--pi-text-3);
      cursor: pointer;
      display: inline-flex;
      padding: 2px;
    }
    .rule-del:hover {
      color: var(--pi-status-banned);
    }
    .rule-del .material-symbols-rounded {
      font-size: 17px;
    }
    .add-rule {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      border: 1px dashed var(--pi-border-strong);
      background: none;
      color: var(--pi-accent);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      padding: 7px 10px;
      border-radius: 8px;
      cursor: pointer;
      margin: 2px 0 10px;
      width: 100%;
      justify-content: center;
    }
    .add-rule:hover {
      background: var(--pi-accent-bg);
    }
    .add-rule .material-symbols-rounded {
      font-size: 16px;
    }

    .rail-foot {
      flex-shrink: 0;
      padding: 12px 16px;
      border-top: 1px solid var(--pi-border);
    }
    .save-btn {
      width: 100%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      height: 38px;
      border: 1px solid var(--pi-accent);
      background: var(--pi-accent-bg);
      color: var(--pi-accent-text);
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      border-radius: var(--pi-radius);
      cursor: pointer;
    }
    .save-btn:hover:not(:disabled) {
      background: #cfe7e7;
    }
    .save-btn:disabled {
      border-color: var(--pi-border);
      background: var(--pi-surface-3);
      color: var(--pi-text-3);
      cursor: default;
    }
    .save-btn .material-symbols-rounded {
      font-size: 18px;
    }
  `,
})
export class FilterRailComponent {
  readonly store = inject(ParticipantStore);
  readonly save = output<void>();
  readonly close = output<void>();
  readonly manage = output<void>();

  readonly relations = SUBSCRIPTION_RELATIONS;
  readonly relationHelp = RELATION_HELP;

  // every section starts collapsed; clicking its name expands it
  readonly open = signal<Set<string>>(new Set());

  // filter-panel search: hides non-matching options and opens every section with a match
  readonly query = signal('');
  // the Event / Queue sections' own searches: narrow the list without hiding the section
  readonly sectionQuery = signal<Partial<Record<CheckGroup, string>>>({});

  // --- saved filters (the top block) ---
  readonly savedOpen = signal(true);
  readonly savedQuery = signal('');
  readonly savedFilters = computed(() => this.store.audiences().filter((a) => a.kind === 'filter').sort(byName));
  readonly visibleSaved = computed(() => {
    const q = this.savedQuery().trim().toLowerCase();
    return q ? this.savedFilters().filter((a) => a.name.toLowerCase().includes(q)) : this.savedFilters();
  });

  // Reset = Clear all, so it also clears input that makes no chip (e.g. a reversed age range), the
  // insight and the loaded audience.
  readonly canReset = computed(() => this.store.filterTouched() || !!this.store.activeSignal() || !!this.store.activeAudienceId());

  // hand-built sections (not option lists), matched by these words
  private readonly customLabels: Record<CustomSection, string> = {
    atc: 'ATC count',
    programs: 'uP! & CPM count attendance new already attended',
    age: 'Age',
    dates: 'Subscription dates start end range',
    productSub: 'Product subscription start end range participantsproduct',
    activity: 'Product activity consumed unconsumed count',
  };

  readonly upStatusOpts: FilterOption[] = [
    { value: 'new', label: 'New (no uP! yet)' },
    { value: 'returning', label: 'Already attended uP!' },
  ];

  readonly eventStatus = computed(() => this.store.filter().eventStatus);
  readonly queueStatus = computed(() => this.store.filter().queueStatus);
  readonly subscription = computed(() => this.store.filter().subscription);
  readonly productSub = computed(() => this.store.filter().productSubscription);
  readonly psubError = computed(() => subscriptionFilterError(this.productSub()));
  private readonly psubFromDay = computed(() => this.productSub().from);
  private readonly psubToDay = computed(() => this.productSub().to);
  readonly psubFrom = computed(() => dayToDate(this.psubFromDay()));
  readonly psubTo = computed(() => dayToDate(this.psubToDay()));
  // state of the current product + range's query (only once a product and a date are set)
  private readonly psubKey = computed(() => (productSubscriptionActive(this.productSub()) ? productSubscriptionKey(this.productSub()) : null));
  readonly psubLoadError = computed(() => {
    const key = this.psubKey();
    return key ? this.store.productSubErrors()[key] ?? null : null;
  });
  readonly psubPending = computed(() => {
    const key = this.psubKey();
    return !!key && !(key in this.store.productSubDocs()) && !this.psubLoadError();
  });
  readonly psubHeavy = computed(() => HEAVY_PRODUCT_RELATIONS.has(this.productSub().relation));


  readonly eventHint = computed(() => {
    if (this.eventStatus() === 'attended') return 'Participants who attended the ticked events.';
    const what = this.eventStatus() === 'requested' ? 'Participants with a request still waiting (status requested).' : 'Participants with an approved request.';
    return `${what} Applies once the ticked events are fetched.`;
  });

  private opt = (arr: { id: string; name: string }[]): FilterOption[] => arr.map((a) => ({ value: a.id, label: a.name }));

  // One event / queue option per name (its value is the name's first id); journey segments say when
  // their saved list was last updated. Built per reference load, not on every filter change.
  private readonly referenceOptions = computed(() => {
    const ref = this.store.reference();
    const byName = (items: DatedRef[], groups: Record<string, string[]>): FilterOption[] =>
      items.filter((d) => canonicalId(groups, d.id) === d.id).map((d) => ({ value: d.id, label: d.name }));
    return {
      events: byName(ref.events, this.store.eventGroups()),
      queues: byName(ref.queues, this.store.queueGroups()),
      segments: ref.journeySegments.map((s): FilterOption => {
        const day = toDay(s.lastupdated);
        return { value: s.id, label: s.name, hint: day ? `updated ${formatDay(day)}` : 'not updated yet' };
      }),
    };
  });

  readonly sections = computed<FilterSection[]>(() => {
    const ref = this.store.reference();
    const opts = this.referenceOptions();
    const details = this.store.detailOptions();
    const status = this.eventStatus();
    const fetchedStatus = status !== 'attended';
    const statusLabel = status === 'confirmed' ? 'Confirmed' : status === 'requested' ? 'Requested' : 'Attended';
    // a missing count is 0 once its data is loaded; Requested / Confirmed per fetched event, queues by their Fetch
    const counted = (options: FilterOption[], counts: Record<string, number>, missing: number | null) =>
      options.map((o) => ({ ...o, count: counts[o.value] ?? missing }));
    return [
      { group: 'customerstatus', label: 'Customer status', options: STATUS_OPTS },
      { group: 'financialstatus', label: 'Financial status', options: FIN_OPTS },
      {
        group: 'registered',
        label: 'Registration',
        options: [
          { value: 'registered', label: 'Registered' },
          { value: 'non-registered', label: 'Guest' },
        ],
      },
      {
        group: 'customersupport',
        label: 'Support',
        options: [
          { value: 'Open', label: 'Open ticket' },
          { value: 'Closed', label: 'Closed ticket' },
        ],
      },
      { group: 'activejourney', label: 'Active journey', options: this.opt(ref.journeys) },
      { group: 'lastcompletedjourney', label: 'Last completed journey', options: this.opt(ref.journeys) },
      { group: 'journeysegments', label: 'Journey segment', options: opts.segments },
      { group: 'activeproduct', label: 'Active products', options: this.opt(ref.products) },
      { group: 'tier', label: 'Tier', options: this.opt(ref.tiers) },
      { group: 'participantmode', label: 'Mode', options: [...this.opt(ref.modes), { value: 'none', label: 'None' }] },
      { group: 'profiletags', label: 'Tags', options: ref.tags.map((t) => ({ value: t.id, label: t.name })) },
      { group: 'addons', label: 'Add-ons', options: this.opt(ref.products) },
      { group: 'gifts', label: 'Gifts', options: this.opt(ref.products) },
      { group: 'bonus', label: 'Bonus', options: this.opt(ref.products) },
      {
        group: 'events',
        label: `Event · ${statusLabel}`,
        keywords: 'attended requested confirmed fetch',
        options: counted(opts.events, this.store.eventCounts(), fetchedStatus ? null : 0),
      },
      // Details: only once the ticked events are fetched, built from what was loaded
      ...(this.store.detailsReady()
        ? ([
            { group: 'venuefee', label: 'Event · Venue fee', keywords: 'paid exempted e-ticket', options: details.venuefee },
            { group: 'eventcohorts', label: 'Event · Cohort', keywords: 'big cohorts', options: details.eventcohorts },
            { group: 'eventzones', label: 'Event · Zone', keywords: 'zones seating', options: details.eventzones },
            { group: 'childevents', label: 'Event · Child event', keywords: 'sub event arena eligible not requested', options: details.childevents },
          ] as FilterSection[])
        : []),
      {
        group: 'queues',
        label: `Queue · ${this.queueStatus() === 'live' ? 'Live' : 'Completed'}`,
        keywords: 'completed live fetch',
        options: counted(opts.queues, this.store.queueCounts(), this.store.queueTokensLoaded() ? 0 : null),
      },
      ...(this.queueStatus() === 'live' && this.store.queueTokensLoaded() && this.store.filter().queues.length
        ? [{ group: 'queuestages', label: 'Queue · Stage', keywords: 'currentstage', options: this.store.stageOptions() } as FilterSection]
        : []),
      {
        group: 'lastevent',
        label: 'Last event attended',
        keywords: 'last attended event date',
        options: counted(opts.events, this.store.lastEventCounts(), 0).filter((o) => (o.count ?? 0) > 0),
      },
    ];
  });

  readonly products = computed(() => [...this.store.reference().products].sort(byName));
  readonly productIds = computed(() => new Set(this.store.reference().products.map((p) => p.id)));

  readonly visibleSections = computed<FilterSection[]>(() => {
    const q = this.query().trim().toLowerCase();
    const own = this.sectionQuery();
    const matching = (options: FilterOption[], term: string) => options.filter((o) => o.label.toLowerCase().includes(term));
    const shown = !q
      ? this.sections()
      : this.sections()
          .map((sec) => (`${sec.label} ${sec.keywords ?? ''}`.toLowerCase().includes(q) ? sec : { ...sec, options: matching(sec.options, q) }))
          .filter((sec) => sec.options.length > 0);
    return shown.map((sec) => {
      const term = own[sec.group]?.trim().toLowerCase();
      return term ? { ...sec, options: matching(sec.options, term) } : sec;
    });
  });

  private readonly allKeys = computed(() => [...this.sections().map((s) => s.group as string), ...Object.keys(this.customLabels)]);
  readonly allOpen = computed(() => this.allKeys().every((k) => this.open().has(k)));

  // section badges: how many filters a hand-built section applies (invalid and no-op ones don't count)
  readonly customCounts = computed<Record<CustomSection, number>>(() => {
    const f = this.store.filter();
    return {
      atc: conditionActive(f.atcCount) ? 1 : 0,
      programs: f.upStatus.length + (f.exclude.upStatus?.length ?? 0) + [f.upCount, f.cpmCount].filter(conditionActive).length,
      age: ageActive(f) ? 1 : 0,
      dates: subscriptionActive(f.subscription) ? 1 : 0,
      productSub: productSubscriptionActive(f.productSubscription) ? 1 : 0,
      activity: [...f.consumed, ...f.unconsumed].filter(productRuleActive).length,
    };
  });
  // a red mark on the section head, so a mistake inside a collapsed section still shows
  readonly customErrors = computed<Record<CustomSection, boolean>>(() => {
    const f = this.store.filter();
    return {
      atc: conditionInvalid(f.atcCount),
      programs: conditionInvalid(f.upCount) || conditionInvalid(f.cpmCount),
      age: !!ageRangeError(f.ageMin, f.ageMax),
      dates: !!subscriptionFilterError(f.subscription),
      productSub: !!subscriptionFilterError(f.productSubscription),
      activity: [...f.consumed, ...f.unconsumed].some((r) => conditionInvalid(ruleCondition(r))),
    };
  });

  readonly ageError = computed(() => ageRangeError(this.store.filter().ageMin, this.store.filter().ageMax));
  readonly subError = computed(() => subscriptionFilterError(this.subscription()));
  // the loaded saved filter's analytics end range, which this screen doesn't apply
  readonly legacyEnd = computed(() => {
    const range = this.store.activeAudience()?.legacySubscriptionEnd;
    return range ? describeRange(range.from, range.to) : null;
  });

  // the range picker works with Dates, the filter with local yyyy-mm-dd days; keyed on the day
  // strings so the picker only gets a new Date when a day actually changes
  private readonly subFromDay = computed(() => this.subscription().from);
  private readonly subToDay = computed(() => this.subscription().to);
  readonly subFrom = computed(() => dayToDate(this.subFromDay()));
  readonly subTo = computed(() => dayToDate(this.subToDay()));

  // product-count rules, with each condition built here rather than in the template so it stays the
  // same object between change-detection passes
  readonly ruleRows = computed(() => {
    const f = this.store.filter();
    const kind = (key: RuleKind, label: string) => ({
      key,
      label,
      match: key === 'consumed' ? f.consumedMatch : f.unconsumedMatch,
      rules: f[key].map((r) => ({ productId: r.productId, condition: ruleCondition(r) })),
    });
    return { consumed: kind('consumed', 'Consumed count'), unconsumed: kind('unconsumed', 'Unconsumed count') };
  });

  showCustom(key: CustomSection): boolean {
    const q = this.query().trim().toLowerCase();
    return !q || this.customLabels[key].toLowerCase().includes(q);
  }
  anyCustomVisible(): boolean {
    return (Object.keys(this.customLabels) as CustomSection[]).some((k) => this.showCustom(k));
  }

  toggleSection(key: string): void {
    this.open.update((s) => {
      const next = new Set(s);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  }
  toggleAll(): void {
    this.open.set(this.allOpen() ? new Set() : new Set(this.allKeys()));
  }
  // while searching, every visible section is open; clearing the search restores the user's layout
  isOpen(key: string): boolean {
    return !!this.query().trim() || this.open().has(key);
  }

  setSectionQuery(group: CheckGroup, value: string): void {
    this.sectionQuery.update((q) => ({ ...q, [group]: value }));
  }

  // include / exclude state of one option
  state(group: CheckGroup, value: string): 'in' | 'out' | null {
    const f = this.store.filter();
    if ((f[group] as string[]).includes(value)) return 'in';
    if (f.exclude[group]?.includes(value)) return 'out';
    return null;
  }
  countFor(group: CheckGroup): number {
    const f = this.store.filter();
    return (f[group] as string[]).length + (f.exclude[group]?.length ?? 0);
  }
  // Each option has its own Include (✓) and Exclude (✕); clicking the active one clears it, the other
  // switches the option over. The label is the Include target.
  setOption(group: CheckGroup, value: string, target: 'in' | 'out'): void {
    const f = this.store.filter();
    const next = this.state(group, value) === target ? null : target;
    const inc = (f[group] as string[]).filter((v) => v !== value);
    const exc = (f.exclude[group] ?? []).filter((v) => v !== value);
    if (next === 'in') inc.push(value);
    if (next === 'out') exc.push(value);
    this.store.patchFilter({ [group]: inc, exclude: { ...f.exclude, [group]: exc } } as Partial<FilterModel>);
  }

  // no clamping: an out-of-range number is flagged by the validation instead of silently changed
  setNum(key: 'ageMin' | 'ageMax', value: string): void {
    this.store.patchFilter({ [key]: num(value) });
  }
  setCount(key: 'atcCount' | 'upCount' | 'cpmCount', condition: CountCondition): void {
    this.store.patchFilter({ [key]: condition });
  }
  // stages exist only for live tokens, so Completed drops any ticked stage
  setQueueStatus(status: QueueStatus): void {
    this.store.patchFilter(status === 'completed' ? { queueStatus: status, queuestages: [], exclude: { ...this.store.filter().exclude, queuestages: [] } } : { queueStatus: status });
  }
  isEventDetail(group: CheckGroup): boolean {
    return (EVENT_DETAIL_GROUPS as readonly string[]).includes(group);
  }
  // last attended event: "attended between" day range
  readonly lastEventError = computed(() => lastEventRangeError(this.store.filter()));
  private readonly lastFromDay = computed(() => this.store.filter().lastEventRange.from);
  private readonly lastToDay = computed(() => this.store.filter().lastEventRange.to);
  readonly lastFrom = computed(() => dayToDate(this.lastFromDay()));
  readonly lastTo = computed(() => dayToDate(this.lastToDay()));
  setLastEventDate(edge: 'from' | 'to', value: Date | null): void {
    this.store.patchFilter({ lastEventRange: { ...this.store.filter().lastEventRange, [edge]: dayKey(value) } });
  }
  setEventStatus(status: EventStatus): void {
    this.store.patchFilter({ eventStatus: status });
  }

  // subscription dates: the filter keeps the picker's dates as local yyyy-mm-dd days
  setRelation(relation: SubscriptionRelation): void {
    this.store.patchFilter({ subscription: { ...this.subscription(), relation } });
  }
  setDate(edge: 'from' | 'to', value: Date | null): void {
    this.store.patchFilter({ subscription: { ...this.subscription(), [edge]: dayKey(value) } });
  }
  clearDates(): void {
    this.store.patchFilter({ subscription: { ...this.subscription(), from: null, to: null } });
  }

  // product picker search: null = not searching (the field shows the picked product's name)
  readonly psubQuery = signal<string | null>(null);
  readonly psubOptions = computed(() => {
    const q = (this.psubQuery() ?? '').trim().toLowerCase();
    return this.products().filter((p) => !q || p.name.toLowerCase().includes(q));
  });
  private readonly productNames = computed(() => toNameMap(this.store.reference().products));
  readonly psubProductName = computed(() => {
    const id = this.productSub().productId;
    return id ? this.productNames()[id] ?? '' : '';
  });
  readonly psubDisplay = (id: string | null): string => (id ? this.productNames()[id] ?? '' : '');
  pickPsubProduct(id: string): void {
    this.psubQuery.set(null);
    this.setPsub({ productId: id });
  }

  // product subscription: one product, the same relations and day range
  setPsub(patch: Partial<ProductSubscriptionFilter>): void {
    this.store.patchFilter({ productSubscription: { ...this.productSub(), ...patch } });
  }
  setPsubDate(edge: 'from' | 'to', value: Date | null): void {
    this.setPsub({ [edge]: dayKey(value) });
  }
  clearPsub(): void {
    this.store.patchFilter({ productSubscription: emptyFilter().productSubscription });
  }

  // product activity rules
  addRule(kind: RuleKind): void {
    const first = this.products()[0]?.id ?? '';
    this.store.patchFilter({ [kind]: [...this.store.filter()[kind], { productId: first, comparison: 'atLeast', count: 1, count2: null }] });
  }
  updateRule(kind: RuleKind, index: number, patch: Partial<ProductCountRule>): void {
    this.store.patchFilter({ [kind]: this.store.filter()[kind].map((r, i) => (i === index ? { ...r, ...patch } : r)) });
  }
  setRuleCondition(kind: RuleKind, index: number, c: CountCondition): void {
    this.updateRule(kind, index, { comparison: c.op, count: c.a, count2: c.b });
  }
  setRuleMatch(kind: RuleKind, match: RuleMatch): void {
    this.store.patchFilter(kind === 'consumed' ? { consumedMatch: match } : { unconsumedMatch: match });
  }
  removeRule(kind: RuleKind, index: number): void {
    this.store.patchFilter({ [kind]: this.store.filter()[kind].filter((_, i) => i !== index) });
  }
}

// ================================================================================================
// Active filter chips
// ================================================================================================

@Component({
  selector: 'app-active-filter-chips',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (store.chips().length || store.activeSignal() || membershipAudience()) {
      <div class="bar">
        @if (store.activeSignal(); as sig) {
          <button class="chip signal" (click)="store.clearSignal()">
            <span class="material-symbols-rounded lead-ic">insights</span>
            <span class="txt">{{ sig.chipLabel ?? sig.label }}</span>
            <span class="material-symbols-rounded">close</span>
          </button>
        }
        @if (membershipAudience(); as aud) {
          <!-- removing the loaded list / segment keeps the filters applied on top of it -->
          <button
            data-testid="pi-chip-audience"
            class="chip audience"
            [title]="'Remove the ' + aud.kind.toLowerCase() + ' and keep the other filters'"
            (click)="store.removeAudience()"
          >
            <span class="material-symbols-rounded lead-ic">groups</span>
            <span class="txt">{{ aud.kind }}: {{ aud.name }}</span>
            <span class="material-symbols-rounded">close</span>
          </button>
        }
        @if (store.chips().length) {
          <span class="lead">Filters</span>
          <!-- tracked by what the chip removes: two labels can match (e.g. two product rules alike) -->
          @for (chip of store.chips(); track chip.group + '|' + chip.value + (chip.exclude ? '|x' : '')) {
            <button class="chip" [class.exclude]="chip.exclude" (click)="store.removeChip(chip)">
              <span class="txt">{{ chip.label }}</span>
              <span class="material-symbols-rounded">close</span>
            </button>
          }
          <button data-testid="pi-chips-save-filter" class="save" (click)="save.emit()">
            <span class="material-symbols-rounded">bookmark_add</span> Save filter
          </button>
        }
        <button class="clear" (click)="store.clearFilter()">Clear all</button>
      </div>
    }
  `,
  styles: `
    .bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 7px;
      padding: 10px 18px;
      border-bottom: 1px solid var(--pi-border);
      background: var(--pi-surface);
    }
    .lead {
      font-size: 12px;
      font-weight: 600;
      color: var(--pi-text-3);
      text-transform: uppercase;
      letter-spacing: 0.04em;
      margin-right: 2px;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      border: 1px solid var(--pi-border-strong);
      background: var(--pi-surface);
      color: var(--pi-text);
      font-size: 12.5px;
      font-weight: 500;
      font-family: inherit;
      padding: 4px 6px 4px 11px;
      border-radius: 999px;
      cursor: pointer;
      transition: all 0.1s ease;
    }
    .chip:hover {
      border-color: var(--pi-status-banned);
      color: var(--pi-status-banned);
      background: var(--pi-status-banned-bg);
    }
    .chip .material-symbols-rounded {
      font-size: 15px;
    }
    .chip.exclude {
      border-color: var(--pi-status-banned);
      color: var(--pi-status-banned);
      background: var(--pi-status-banned-bg);
    }
    .chip.signal {
      border-color: var(--pi-accent);
      color: var(--pi-accent-text);
      background: var(--pi-accent-bg);
      font-weight: 600;
    }
    .chip.signal:hover {
      border-color: var(--pi-status-banned);
      color: var(--pi-status-banned);
      background: var(--pi-status-banned-bg);
    }
    .chip.signal .lead-ic,
    .chip.audience .lead-ic {
      font-size: 16px;
    }
    .chip.audience {
      border-color: var(--pi-accent);
      color: var(--pi-accent-text);
      font-weight: 600;
    }
    .chip.audience:hover {
      border-color: var(--pi-status-banned);
      color: var(--pi-status-banned);
      background: var(--pi-status-banned-bg);
    }
    .save {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin-left: 4px;
      border: 1px solid var(--pi-accent);
      border-radius: 999px;
      background: var(--pi-surface);
      color: var(--pi-accent-text);
      font-size: 12.5px;
      font-weight: 600;
      font-family: inherit;
      padding: 3px 10px 3px 8px;
      cursor: pointer;
    }
    .save:hover {
      background: var(--pi-accent-bg);
    }
    .save .material-symbols-rounded {
      font-size: 16px;
    }
    .clear {
      border: none;
      background: none;
      color: var(--pi-accent);
      font-size: 12.5px;
      font-weight: 600;
      font-family: inherit;
      cursor: pointer;
      padding: 4px 8px;
      margin-left: 2px;
    }
    .clear:hover {
      text-decoration: underline;
    }
  `,
})
export class ActiveFilterChipsComponent {
  readonly store = inject(ParticipantStore);
  readonly save = output<void>();

  // Only a list / segment gets a chip. A saved filter's conditions are already chips of their own
  // (the switcher and the rail name it), so removing it would change no rows.
  readonly membershipAudience = computed(() => (this.store.activeAudience()?.kind === 'filter' ? null : this.store.audienceLabel()));
}

// ================================================================================================
// Audience switcher
// ================================================================================================

@Component({
  selector: 'app-audience-switcher',
  imports: [MatMenuModule, MatTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button data-testid="pi-aud-trigger" class="trigger" [matMenuTriggerFor]="menu" [title]="triggerTitle()">
      <span class="material-symbols-rounded lead">groups</span>
      @if (store.audienceLabel(); as aud) {
        <span class="label"><span class="kind">{{ aud.kind }}</span> {{ aud.name }}</span>
        @if (aud.refinement) {
          <span class="refine" [class.mod]="aud.refinement === 'modified'">· {{ aud.refinement }}</span>
        }
      } @else {
        <span class="label">All participants</span>
      }
      <span class="material-symbols-rounded chev">expand_more</span>
    </button>
    @if (store.audienceModified()) {
      <button data-testid="pi-aud-update" class="update" matTooltip="Save the current filters into this saved filter" (click)="updateSavedFilter()">
        <span class="material-symbols-rounded">save_as</span>
        <span class="lbl">Update saved filter</span>
      </button>
    }

    <mat-menu #menu="matMenu" class="aud-menu pi-menu" xPosition="before" (closed)="query.set('')">
      <div class="menu-top" (click)="$event.stopPropagation()" (keydown)="$event.stopPropagation()">
        <div class="tabs">
          @for (kind of kinds; track kind.key) {
            <button data-testid="pi-aud-tab" class="tab" [class.on]="tab() === kind.key" (click)="tab.set(kind.key)">
              <span class="material-symbols-rounded">{{ kind.icon }}</span>{{ kind.label }}
              <span class="tab-count">{{ byKind(kind.key).length }}</span>
            </button>
          }
        </div>
        <div class="search">
          <span class="material-symbols-rounded">search</span>
          <input data-testid="pi-aud-search" type="text" placeholder="Search {{ tabLabel() }}…" [value]="query()" (input)="query.set($any($event.target).value)" />
        </div>
      </div>
      @if (store.activeAudienceId()) {
        <button mat-menu-item class="aud-item" (click)="store.clearFilter()">
          <span class="material-symbols-rounded all-ic">groups</span>
          <span class="aud-name">All participants</span>
          <span class="aud-count">{{ store.totalCount() }}</span>
        </button>
      }
      @for (aud of visible(); track aud.id) {
        <button mat-menu-item class="aud-item" (click)="store.loadAudience(aud.id)">
          <span class="dot" [class.on]="store.activeAudienceId() === aud.id"></span>
          <span class="aud-name">{{ aud.name }}</span>
          <span class="aud-count">{{ store.audienceCounts()[aud.id] ?? 0 }}</span>
        </button>
      } @empty {
        <div class="none" (click)="$event.stopPropagation()">
          {{ query() ? 'No ' + tabLabel().toLowerCase() + ' match “' + query() + '”.' : 'No ' + tabLabel().toLowerCase() + ' yet.' }}
        </div>
      }
      <div class="menu-foot">
        <button mat-menu-item (click)="manage.emit(tab())">
          <span class="material-symbols-rounded">tune</span> Manage audiences
        </button>
      </div>
    </mat-menu>
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .trigger {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      height: 38px;
      padding: 0 10px 0 12px;
      border: 1px solid var(--pi-border-strong);
      border-radius: var(--pi-radius);
      background: var(--pi-surface);
      font-family: inherit;
      font-size: 13.5px;
      font-weight: 600;
      color: var(--pi-text);
      cursor: pointer;
      min-width: 0;
      max-width: 340px;
    }
    .trigger:hover {
      border-color: var(--pi-accent);
    }
    .lead {
      font-size: 19px;
      color: var(--pi-accent);
    }
    .label {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
    }
    .kind {
      font-weight: 500;
      color: var(--pi-text-2);
    }
    /* the refinement never truncates; the name gives way instead */
    .refine {
      flex-shrink: 0;
      white-space: nowrap;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--pi-accent-text);
    }
    .refine.mod {
      color: var(--pi-status-late);
    }
    .chev {
      font-size: 19px;
      color: var(--pi-text-3);
      margin-left: auto;
    }
    .update {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 38px;
      padding: 0 12px;
      border: 1px solid var(--pi-accent);
      border-radius: var(--pi-radius);
      background: var(--pi-accent-bg);
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      color: var(--pi-accent-text);
      cursor: pointer;
      white-space: nowrap;
    }
    .update:hover {
      background: var(--pi-accent);
      color: #fff;
    }
    .update .material-symbols-rounded {
      font-size: 18px;
    }
    /* narrow: the name keeps the room (the full label stays in the tooltip) */
    @media (max-width: 1200px) {
      .trigger {
        max-width: 240px;
      }
      .kind {
        display: none;
      }
      .update {
        padding: 0 10px;
      }
      .update .lbl {
        display: none;
      }
    }
    .menu-top {
      padding: 10px 12px 8px;
      border-bottom: 1px solid var(--pi-border);
      position: sticky;
      top: 0;
      background: var(--pi-surface);
      z-index: 1;
    }
    .tabs {
      display: flex;
      gap: 4px;
      margin-bottom: 8px;
    }
    .tab {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      border: none;
      background: none;
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      color: var(--pi-text-2);
      padding: 5px 8px;
      border-radius: 7px;
      cursor: pointer;
      white-space: nowrap;
    }
    .tab .material-symbols-rounded {
      font-size: 15px;
    }
    .tab.on {
      background: var(--pi-accent-bg);
      color: var(--pi-accent-text);
    }
    .tab-count {
      font-size: 11px;
      color: var(--pi-text-3);
    }
    .search {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 32px;
      padding: 0 9px;
      background: var(--pi-surface-3);
      border-radius: var(--pi-radius-sm);
    }
    .search .material-symbols-rounded {
      font-size: 17px;
      color: var(--pi-text-3);
    }
    .search input {
      flex: 1;
      min-width: 0;
      border: none;
      background: none;
      outline: none;
      font-family: inherit;
      font-size: 13px;
    }
    .none {
      padding: 14px 16px;
      font-size: 12.5px;
      color: var(--pi-text-3);
    }
    .all-ic {
      font-size: 17px;
      color: var(--pi-text-3);
    }
    .aud-item {
      display: flex;
      align-items: center;
      gap: 9px;
    }
    .aud-name {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .aud-count {
      font-size: 12px;
      color: var(--pi-text-3);
      font-variant-numeric: tabular-nums;
    }
    .dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: transparent;
      border: 1.5px solid var(--pi-border-strong);
      flex-shrink: 0;
    }
    .dot.on {
      background: var(--pi-accent);
      border-color: var(--pi-accent);
    }
    /* stays in view at the bottom of the scrolling menu, like menu-top at the top */
    .menu-foot {
      border-top: 1px solid var(--pi-border);
      margin-top: 4px;
      position: sticky;
      bottom: 0;
      background: var(--pi-surface);
      z-index: 1;
    }
  `,
})
export class AudienceSwitcherComponent {
  readonly store = inject(ParticipantStore);
  private readonly snack = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  private readonly injector = inject(Injector);

  // emits the open tab, so Manage audiences opens on the same kind
  readonly manage = output<AudienceKind>();

  // Saved filters live in the filter rail's own block; this dropdown holds lists and segments.
  readonly kinds: { key: AudienceKind; label: string; icon: string }[] = [
    { key: 'list', label: 'Lists', icon: 'format_list_bulleted' },
    { key: 'segment', label: 'Segments', icon: 'donut_small' },
  ];

  readonly tab = signal<AudienceKind>('list');
  readonly query = signal('');

  readonly triggerTitle = computed(() => {
    const aud = this.store.audienceLabel();
    if (!aud) return 'All participants';
    return `${aud.kind}: ${aud.name}${aud.refinement ? ` · ${aud.refinement}` : ''}`;
  });

  readonly tabLabel = computed(() => this.kinds.find((k) => k.key === this.tab())?.label ?? '');

  readonly visible = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.byKind(this.tab()).filter((a) => !q || a.name.toLowerCase().includes(q));
  });

  byKind(kind: AudienceKind): Audience[] {
    return this.store.audiences().filter((a) => a.kind === kind);
  }

  updateSavedFilter(): void {
    const aud = this.store.activeAudience();
    if (aud?.kind !== 'filter') return;
    confirmUpdateFilter(this.dialog, this.injector, this.store, this.snack, aud);
  }
}

// ================================================================================================
// Participant table
// ================================================================================================

export type SortDir = 'asc' | 'desc' | null;

// A–Z for labels: case-insensitive, numbers inside names in numeric order
const LABEL_ORDER = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

// Columns that show the last subscription's dates for non active / discontinued participants
const LAST_SUBSCRIPTION_KEYS = new Set(['subscriptionstart', 'subscriptionend']);

@Component({
  selector: 'app-participant-table',
  imports: [DecimalPipe, MatTooltipModule, ProfilePictureComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (store.loading()) {
      <div class="skeleton">
        @for (r of [1,2,3,4,5,6,7,8,9,10]; track r) {
          <div class="sk-row">
            <span class="sk sk-cbx"></span>
            <span class="sk sk-avatar"></span>
            <span class="sk sk-line"></span>
            <span class="sk sk-pill"></span>
            <span class="sk sk-line short"></span>
          </div>
        }
      </div>
    } @else if (store.loadError()) {
      <div class="empty">
        <span class="material-symbols-rounded">cloud_off</span>
        <h3>Couldn't load participants</h3>
        <p>The data read failed — check you're signed in and have access to the participant collections.</p>
      </div>
    } @else if (rows().length === 0) {
      <div class="empty">
        <span class="material-symbols-rounded">filter_alt_off</span>
        <h3>No participants match these filters</h3>
        <p>Try removing a filter chip above, or reset to see the full base.</p>
      </div>
    } @else {
      <div class="table-scroll" #scroller>
        <div class="table-inner" [style.min-width.px]="minWidth()">
          <div class="thead" [style.grid-template-columns]="gridTemplate()">
            <div
              class="th th-select"
              [class.frozen]="isFrozen('select')"
              [class.frozen-edge]="lastFrozenKey() === 'select'"
              [style.left.px]="leftOf('select')"
            >
              <label class="cbx" (click)="$event.stopPropagation()">
                <input
                  type="checkbox"
                  aria-label="Select all participants"
                  [checked]="store.allFilteredSelected()"
                  (change)="store.toggleAllFiltered($any($event.target).checked)"
                />
                <span class="box"></span>
              </label>
            </div>
            @for (def of columnDefs(); track def.key) {
              <div
                class="th"
                [class.num]="def.type === 'number' || def.type === 'money'"
                [class.frozen]="isFrozen(def.key)"
                [class.frozen-edge]="lastFrozenKey() === def.key"
                [style.left.px]="leftOf(def.key)"
                (click)="toggleSort(def.key)"
              >
                <span class="th-label">{{ def.label }}</span>
                @if (sortKey() === def.key && sortDir(); as dir) {
                  <span class="material-symbols-rounded sort" [matTooltip]="sortBasis(def, dir)">{{ dir === 'asc' ? 'arrow_upward' : 'arrow_downward' }}</span>
                }
              </div>
            }
          </div>

          <div class="tbody">
            @for (p of pageRows(); track p.profileid) {
            <div
              class="tr"
              [class.selected]="store.isSelected(p.profileid)"
              [style.grid-template-columns]="gridTemplate()"
              (click)="store.toggleOne(p.profileid)"
            >
              <div
                class="td td-select"
                [class.frozen]="isFrozen('select')"
                [class.frozen-edge]="lastFrozenKey() === 'select'"
                [style.left.px]="leftOf('select')"
                (click)="$event.stopPropagation()"
              >
                <label class="cbx">
                  <input type="checkbox" [attr.aria-label]="'Select ' + p.name" [checked]="store.isSelected(p.profileid)" (change)="store.toggleOne(p.profileid)" />
                  <span class="box"></span>
                </label>
              </div>

              @for (def of columnDefs(); track def.key) {
                <div
                  class="td"
                  [class.num]="def.type === 'number' || def.type === 'money'"
                  [class.frozen]="isFrozen(def.key)"
                  [class.frozen-edge]="lastFrozenKey() === def.key"
                  [style.left.px]="leftOf(def.key)"
                >
                  @switch (def.type) {
                  @case ('name') {
                    <!-- Profile photo (shared avatar, profile_data by profileid, cached per id; default image when none).
                         Click enlarges it and stops propagation, so the row's own click is untouched. -->
                    <app-profile-picture class="avatar-photo" [profileId]="p.profileid" [name]="p.name" [size]="28"></app-profile-picture>
                    <span class="name-block">
                      <span class="name" (click)="openProfile(p, $event)">{{ p.name }}</span>
                      <span class="email" [title]="p.email">{{ p.email }}</span>
                    </span>
                    <span class="disc material-symbols-rounded" matTooltip="Open profile" (click)="openProfile(p, $event)">chevron_right</span>
                  }

                  @case ('status') {
                    @if (statusValue(p, def.key) === 'none') {
                      <span class="st muted"><span class="d"></span>—</span>
                    } @else {
                      <span class="st tone-{{ tone(statusValue(p, def.key)) }}"><span class="d"></span>{{ statusLabel(p, def.key) }}</span>
                    }
                  }

                  @case ('array') {
                    @if (arrayValues(p, def).length === 0) {
                      <span class="muted">—</span>
                    } @else if (def.resolve === 'product') {
                      <!-- products: grouped with counts, up to 3 lines -->
                      <span class="plist" [matTooltip]="productTooltip(p, def)" matTooltipClass="pi-multiline-tip">
                        @for (line of productLines(p, def).slice(0, 3); track line.name) {
                          <span class="pline">{{ line.name }} ({{ line.count }})</span>
                        }
                        @if (productLines(p, def).length > 3) {
                          <span class="pmore">+{{ productLines(p, def).length - 3 }} more</span>
                        }
                      </span>
                    } @else {
                      <span class="chips">
                        @for (v of arrayValues(p, def).slice(0, 2); track v) {
                          <span class="chip">{{ v }}</span>
                        }
                        @if (arrayValues(p, def).length > 2) {
                          <span class="chip more" [matTooltip]="arrayValues(p, def).join(', ')">+{{ arrayValues(p, def).length - 2 }}</span>
                        }
                      </span>
                    }
                  }

                  @case ('tags') {
                    @if (arrayValues(p, def).length === 0) {
                      <span class="muted">—</span>
                    } @else {
                      <span class="chips">
                        @for (v of arrayValues(p, def).slice(0, 3); track v) {
                          <span class="chip tag">{{ v }}</span>
                        }
                        @if (arrayValues(p, def).length > 3) {
                          <span class="chip tag more" [matTooltip]="arrayValues(p, def).join(', ')">+{{ arrayValues(p, def).length - 3 }}</span>
                        }
                      </span>
                    }
                  }

                  @case ('remarks') {
                    @if (p.remarks.length === 0) {
                      <span class="muted">—</span>
                    } @else {
                      <span class="remark" [matTooltip]="p.remarks[p.remarks.length - 1].note">
                        <span class="material-symbols-rounded">sticky_note_2</span>
                        {{ p.remarks.length }}
                      </span>
                    }
                  }

                  @case ('date') {
                    @if (isLastSubscriptionDate(p, def)) {
                      <span class="last-sub" matTooltip="Last subscription (not currently subscribed)">
                        {{ cellText(p, def) }} <span class="last-tag">· last</span>
                      </span>
                    } @else {
                      <span [class.muted]="cellText(p, def) === '—'">{{ cellText(p, def) }}</span>
                    }
                  }

                  @default {
                    <span [class.muted]="cellText(p, def) === '—'">{{ cellText(p, def) }}</span>
                  }
                  }
                </div>
              }
            </div>
            }
          </div>
        </div>
      </div>

      <!-- pager: only one page of rows is drawn; filters, sort and select-all cover every filtered row -->
      <div class="pager">
        <span class="range">{{ rangeStart() | number }}–{{ rangeEnd() | number }} of {{ rows().length | number }}</span>
        <label class="size">
          Rows per page
          <select data-testid="pi-page-size" (change)="setPageSize($any($event.target).value)">
            @for (n of pageSizes; track n) {
              <option [value]="n" [selected]="n === pageSize()">{{ n }}</option>
            }
          </select>
        </label>
        <div class="nav">
          <button data-testid="pi-page-first" [disabled]="pageIndex() === 0" (click)="goTo(0)" aria-label="First page">
            <span class="material-symbols-rounded">first_page</span>
          </button>
          <button data-testid="pi-page-prev" [disabled]="pageIndex() === 0" (click)="goTo(pageIndex() - 1)" aria-label="Previous page">
            <span class="material-symbols-rounded">chevron_left</span>
          </button>
          <span class="page-no">Page {{ pageIndex() + 1 }} of {{ pageCount() }}</span>
          <button data-testid="pi-page-next" [disabled]="pageIndex() >= pageCount() - 1" (click)="goTo(pageIndex() + 1)" aria-label="Next page">
            <span class="material-symbols-rounded">chevron_right</span>
          </button>
          <button data-testid="pi-page-last" [disabled]="pageIndex() >= pageCount() - 1" (click)="goTo(pageCount() - 1)" aria-label="Last page">
            <span class="material-symbols-rounded">last_page</span>
          </button>
        </div>
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 0;
      background: var(--pi-surface);
    }

    /* wraps rather than widening the frame on a narrow screen; only the rows scroll sideways */
    .pager {
      flex-shrink: 0;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 18px;
      padding: 8px 14px;
      border-top: 1px solid var(--pi-border);
      background: var(--pi-surface-2);
      font-size: 12.5px;
      color: var(--pi-text-2);
    }
    .pager .range {
      font-variant-numeric: tabular-nums;
      color: var(--pi-text);
      font-weight: 500;
    }
    .pager .size {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-left: auto;
    }
    .pager select {
      font-family: inherit;
      font-size: 12.5px;
      border: 1px solid var(--pi-border-strong);
      border-radius: 6px;
      padding: 3px 6px;
      background: #fff;
    }
    .pager .nav {
      display: inline-flex;
      align-items: center;
      gap: 2px;
    }
    .pager .nav button {
      border: none;
      background: none;
      color: var(--pi-text-2);
      cursor: pointer;
      display: inline-flex;
      padding: 3px;
      border-radius: 6px;
    }
    .pager .nav button:hover:not(:disabled) {
      background: var(--pi-surface-3);
      color: var(--pi-text);
    }
    .pager .nav button:disabled {
      opacity: 0.35;
      cursor: default;
    }
    .pager .nav .material-symbols-rounded {
      font-size: 20px;
    }
    .pager .page-no {
      padding: 0 6px;
      font-variant-numeric: tabular-nums;
    }

    .table-scroll {
      flex: 1 1 auto;
      min-height: 0;
      overflow: auto;
    }

    .table-inner {
      display: block;
      min-height: 100%;
    }

    /* header */
    .thead {
      display: grid;
      align-items: center;
      height: 44px;
      border-bottom: 1px solid var(--pi-border);
      background: var(--pi-surface-2);
      position: sticky;
      top: 0;
      /* above the frozen body cells (z-index 2), which come later in the DOM and would paint over it */
      z-index: 5;
    }

    .th {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 0 14px;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.01em;
      color: var(--pi-text-2);
      cursor: pointer;
      user-select: none;
      white-space: nowrap;
      overflow: hidden;
    }
    .th:hover {
      color: var(--pi-text);
    }
    .th.num {
      justify-content: flex-end;
    }
    .th-select {
      justify-content: center;
      padding: 0;
      cursor: default;
    }
    .th .sort {
      font-size: 15px;
      color: var(--pi-accent);
    }

    /* body */
    .tbody {
      display: block;
    }

    .tr {
      display: grid;
      align-items: stretch;
      min-height: 46px;
      border-bottom: 0.5px solid var(--pi-border);
      cursor: pointer;
      transition: background 0.08s ease;
    }
    .tr:hover {
      background: var(--pi-surface-2);
    }
    .tr.selected {
      background: rgba(0, 122, 255, 0.07);
    }
    .tr.selected:hover {
      background: rgba(0, 122, 255, 0.1);
    }

    .td {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      font-size: 13px;
      color: var(--pi-text);
      min-width: 0;
      overflow: hidden;
    }
    .plist {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      line-height: 1.3;
    }
    .pline {
      font-size: 12.5px;
      line-height: 1.3;
      overflow-wrap: anywhere;
    }
    .pmore {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--pi-accent-text);
    }
    .td.num {
      justify-content: flex-end;
      font-variant-numeric: tabular-nums;
      font-feature-settings: 'tnum';
    }
    .td-select {
      justify-content: center;
      padding: 0;
    }
    .muted {
      color: var(--pi-text-3);
    }
    .last-sub {
      white-space: nowrap;
      color: var(--pi-text-2);
    }
    .last-tag {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--pi-text-3);
    }

    /* frozen (sticky-left) columns */
    .th.frozen,
    .td.frozen {
      position: sticky;
      z-index: 2;
    }
    .thead .th.frozen {
      z-index: 4;
      background: var(--pi-surface-2);
    }
    .td.frozen {
      background: var(--pi-surface);
    }
    .tr:hover .td.frozen {
      background: var(--pi-surface-3);
    }
    .tr.selected .td.frozen {
      background: var(--pi-accent-bg);
    }
    .tr.selected:hover .td.frozen {
      background: #d2e9e9;
    }
    .frozen-edge {
      box-shadow: 6px 0 8px -6px rgba(20, 30, 40, 0.22);
    }

    /* checkbox */
    .cbx {
      position: relative;
      display: inline-flex;
      cursor: pointer;
    }
    .cbx input {
      position: absolute;
      opacity: 0;
      width: 0;
      height: 0;
    }
    .cbx .box {
      width: 17px;
      height: 17px;
      border: 1.5px solid var(--pi-border-strong);
      border-radius: 5px;
      background: #fff;
      display: inline-block;
      position: relative;
      transition: all 0.12s ease;
    }
    .cbx input:checked + .box {
      background: var(--pi-accent);
      border-color: var(--pi-accent);
    }
    .cbx input:checked + .box::after {
      content: '';
      position: absolute;
      left: 5px;
      top: 1.5px;
      width: 4px;
      height: 9px;
      border: solid #fff;
      border-width: 0 2px 2px 0;
      transform: rotate(45deg);
    }

    /* name cell — neutral iOS avatar + link-on-hover + disclosure chevron */
    .avatar-photo {
      display: inline-flex;
      flex-shrink: 0;
    }
    .name-block {
      display: flex;
      flex-direction: column;
      min-width: 0;
      line-height: 1.25;
    }
    .name {
      font-weight: 600;
      font-size: 13.5px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tr:hover .name {
      color: var(--pi-accent);
    }
    .email {
      font-size: 11px;
      color: var(--pi-text-3);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .disc {
      margin-left: auto;
      color: var(--pi-text-3);
      font-size: 19px;
      opacity: 0;
      transition: opacity 0.12s ease;
      flex-shrink: 0;
    }
    .tr:hover .disc {
      opacity: 1;
    }
    .disc:hover {
      color: var(--pi-accent);
    }

    /* calm status — colored dot + neutral text (iOS) */
    .st {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 13px;
      color: var(--pi-text);
    }
    .st .d {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      flex-shrink: 0;
      background: var(--pi-status-none);
    }
    .st.muted {
      color: var(--pi-text-3);
    }
    .st.tone-active .d {
      background: var(--pi-status-active);
    }
    .st.tone-late .d {
      background: var(--pi-status-late);
    }
    .st.tone-discontinued .d {
      background: var(--pi-status-discontinued);
    }
    .st.tone-banned .d {
      background: var(--pi-status-banned);
    }
    .st.tone-none .d {
      background: var(--pi-status-none);
    }

    /* chips */
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      align-items: center;
      min-width: 0;
    }
    .chip {
      font-size: 11.5px;
      font-weight: 500;
      padding: 3px 8px;
      border-radius: 6px;
      background: var(--pi-surface-3);
      color: var(--pi-text-2);
      line-height: 1.3;
      overflow-wrap: anywhere;
    }
    .chip.more {
      background: #e7ebef;
      color: var(--pi-text-2);
      cursor: default;
    }
    .chip.tag {
      background: var(--pi-accent-bg);
      color: var(--pi-accent-text);
    }

    .remark {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 12.5px;
      color: var(--pi-text-2);
    }
    .remark .material-symbols-rounded {
      font-size: 16px;
      color: var(--pi-accent-2);
    }

    /* skeleton */
    .skeleton {
      padding: 8px 0;
    }
    .sk-row {
      display: flex;
      align-items: center;
      gap: 16px;
      height: 52px;
      padding: 0 18px;
    }
    .sk {
      display: inline-block;
      border-radius: 6px;
      background: linear-gradient(90deg, #eef1f4 25%, #e3e8ec 37%, #eef1f4 63%);
      background-size: 400% 100%;
      animation: sh 1.3s ease infinite;
    }
    .sk-cbx {
      width: 17px;
      height: 17px;
      border-radius: 5px;
    }
    .sk-avatar {
      width: 30px;
      height: 30px;
      border-radius: 50%;
    }
    .sk-line {
      height: 12px;
      width: 220px;
    }
    .sk-line.short {
      width: 90px;
    }
    .sk-pill {
      height: 18px;
      width: 70px;
      border-radius: 999px;
    }
    @keyframes sh {
      0% {
        background-position: 100% 50%;
      }
      100% {
        background-position: 0 50%;
      }
    }

    /* empty */
    .empty {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      color: var(--pi-text-2);
      padding: 60px 20px;
    }
    .empty .material-symbols-rounded {
      font-size: 44px;
      color: var(--pi-text-3);
      margin-bottom: 12px;
    }
    .empty h3 {
      margin: 0 0 6px;
      font-size: 16px;
      font-weight: 600;
      color: var(--pi-text);
    }
    .empty p {
      margin: 0;
      font-size: 13.5px;
    }
  `,
})
export class ParticipantTableComponent {
  readonly store = inject(ParticipantStore);

  readonly sortKey = signal<string>('name');
  readonly sortDir = signal<SortDir>('asc');

  private readonly journeyMap = computed(() => toNameMap(this.store.reference().journeys));
  private readonly eventMap = computed(() => toNameMap(this.store.reference().events));
  private readonly productMap = computed(() => toNameMap(this.store.reference().products));
  private readonly tierMap = computed(() => toNameMap(this.store.reference().tiers));
  private readonly modeMap = computed(() => toNameMap(this.store.reference().modes));
  private readonly tagMap = computed(() => toNameMap(this.store.reference().tags));

  readonly columnDefs = computed<ColumnDef[]>(() =>
    this.store.displayedColumns().filter((k) => k !== 'select').map((k) => COLUMN_DEF_MAP[k])
  );

  // Width per column, sized to its content. Rows are separate grids, so widths must be fixed to
  // keep columns aligned; only the last column stretches to take up spare space.
  private colWidth(c: string): number {
    if (c === 'select') return 44;
    if (c === 'name') return 250;
    const def = COLUMN_DEF_MAP[c];
    if (!def) return 150;
    if (def.resolve === 'product' || def.resolve === 'playlist') return 280;
    if (def.type === 'tags') return 230;
    if (def.type === 'number') return 96;
    if (def.type === 'money') return 120;
    if (LAST_SUBSCRIPTION_KEYS.has(c)) return 150; // room for "<date> · last"
    if (def.type === 'date') return 124;
    if (def.type === 'status') return 132;
    if (def.type === 'remarks') return 96;
    if (c === 'email') return 230;
    return 160;
  }

  // Frozen (sticky-left) columns = the select column + any pinned columns, taken contiguously
  // from the front of displayedColumns. Maps each frozen column key to its left offset in px.
  readonly frozenLefts = computed<Record<string, number>>(() => {
    const cols = this.store.displayedColumns();
    const pin = this.store.pinned();
    const map: Record<string, number> = {};
    if (!pin.size) return map; // nothing pinned: the checkbox column scrolls with the rest too
    let left = 0;
    for (const c of cols) {
      if (c !== 'select' && !pin.has(c)) break;
      map[c] = left;
      left += this.colWidth(c);
    }
    return map;
  });

  readonly lastFrozenKey = computed<string | null>(() => {
    const keys = Object.keys(this.frozenLefts());
    return keys.length ? keys[keys.length - 1] : null;
  });

  isFrozen(c: string): boolean {
    return c in this.frozenLefts();
  }
  leftOf(c: string): number {
    return this.frozenLefts()[c] ?? 0;
  }

  // Profile drill-down — opens the participant's profile in a new tab (without toggling row selection).
  openProfile(p: Participant, ev?: Event): void {
    ev?.stopPropagation();
    window.open(`/userprofile/${p.profileid}`, '_blank');
  }

  readonly gridTemplate = computed(() => {
    const cols = this.store.displayedColumns();
    const frozen = this.frozenLefts();
    return cols
      .map((c, i) => (i === cols.length - 1 && !(c in frozen) ? `minmax(${this.colWidth(c)}px, 1fr)` : `${this.colWidth(c)}px`))
      .join(' ');
  });

  readonly minWidth = computed(() => this.store.displayedColumns().reduce((w, c) => w + this.colWidth(c), 0));

  // sort value computed once per row, not on every comparison; blanks go last in both directions
  readonly rows = computed<Participant[]>(() => {
    const data = this.store.filtered();
    const def = COLUMN_DEF_MAP[this.sortKey()];
    const dir = this.sortDir();
    if (!dir || !def) return data;
    const sign = dir === 'asc' ? 1 : -1;
    return data
      .map((p) => ({ p, v: this.sortValue(p, def) }))
      .sort((a, b) => {
        if (a.v == null || b.v == null) return a.v == null ? (b.v == null ? 0 : 1) : -1;
        const c = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : LABEL_ORDER.compare(String(a.v), String(b.v));
        return c * sign;
      })
      .map((x) => x.p);
  });

  // ---- pagination ----
  readonly pageSizes = [25, 50, 100, 200];
  readonly pageSize = signal(50);
  readonly pageIndex = signal(0);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  readonly pageCount = computed(() => Math.max(1, Math.ceil(this.rows().length / this.pageSize())));
  readonly pageRows = computed(() => {
    const start = this.pageIndex() * this.pageSize();
    return this.rows().slice(start, start + this.pageSize());
  });
  readonly rangeStart = computed(() => (this.rows().length ? this.pageIndex() * this.pageSize() + 1 : 0));
  readonly rangeEnd = computed(() => Math.min(this.rows().length, (this.pageIndex() + 1) * this.pageSize()));

  constructor() {
    // back to page 1 whenever the filtered / sorted rows change
    effect(() => {
      this.rows();
      untracked(() => this.goTo(0));
    });
  }

  goTo(index: number): void {
    this.pageIndex.set(Math.min(Math.max(0, index), this.pageCount() - 1));
    const el = this.scroller()?.nativeElement;
    if (el) el.scrollTop = 0;
  }

  setPageSize(value: string): void {
    this.pageSize.set(Number(value) || 50);
    this.goTo(0);
  }

  toggleSort(key: string): void {
    if (this.sortKey() !== key) {
      this.sortKey.set(key);
      this.sortDir.set('asc');
      return;
    }
    const cur = this.sortDir();
    this.sortDir.set(cur === 'asc' ? 'desc' : cur === 'desc' ? null : 'asc');
  }

  // What a column sorts by (null = blank): numbers / money / dates by value, remarks by count, lists by
  // the first item shown (products in their shown order, most held first), everything else by its label.
  private sortValue(p: Participant, def: ColumnDef): string | number | null {
    const raw = (p as unknown as Record<string, unknown>)[def.key];
    switch (def.type) {
      case 'number':
      case 'money':
        return raw == null ? null : Number(raw);
      case 'date': {
        // a stored date that doesn't parse is a blank, so it sorts last instead of breaking the order
        const t = raw ? new Date(raw as string).getTime() : NaN;
        return Number.isNaN(t) ? null : t;
      }
      case 'remarks':
        return p.remarks.length || null;
      case 'array':
      case 'tags':
        return (def.resolve === 'product' ? this.productLines(p, def)[0]?.name : this.arrayValues(p, def)[0]) ?? null;
      case 'status':
        return this.statusValue(p, def.key) === 'none' ? null : this.statusLabel(p, def.key);
      default: {
        const text = this.cellText(p, def);
        return text === '—' || text === '' ? null : text;
      }
    }
  }

  // Header tooltip naming what the sorted column is ordered by, in the current direction.
  sortBasis(def: ColumnDef, dir: 'asc' | 'desc'): string {
    const asc = dir === 'asc';
    const az = asc ? 'A–Z' : 'Z–A';
    const item: Record<string, string> = { product: 'product (most held first)', tag: 'tag', tier: 'tier', playlist: 'playlist' };
    let basis: string;
    switch (def.type) {
      case 'number':
      case 'money':
        basis = `by value, ${asc ? 'lowest' : 'highest'} first`;
        break;
      case 'date':
        basis = `by date, ${asc ? 'oldest' : 'newest'} first`;
        break;
      case 'remarks':
        basis = `by number of remarks, ${asc ? 'fewest' : 'most'} first`;
        break;
      case 'array':
      case 'tags':
        basis = `by the first ${item[def.resolve ?? ''] ?? 'item'} shown, ${az}`;
        break;
      default:
        basis = az;
    }
    return `Sorted ${basis}; blanks last`;
  }

  // Subscription start / end cells holding the last (not the current) subscription's date
  isLastSubscriptionDate(p: Participant, def: ColumnDef): boolean {
    return p.isLastSubscription && LAST_SUBSCRIPTION_KEYS.has(def.key) && !!(p as unknown as Record<string, unknown>)[def.key];
  }

  private resolve(resolve: ColumnDef['resolve'], id: string): string {
    switch (resolve) {
      case 'journey':
        return this.journeyMap()[id] ?? id;
      case 'product':
        return this.productMap()[id] ?? id;
      case 'tier':
        return this.tierMap()[id] ?? id;
      case 'mode':
        return this.modeMap()[id] ?? id;
      case 'tag':
        return this.tagMap()[id] ?? id;
      case 'playlist':
        return this.store.playlistNames()[id] ?? id;
      case 'event':
        return this.eventMap()[id] ?? id;
      default:
        return id;
    }
  }

  // cell rendering helpers

  // Product ids grouped by name with counts, most frequent first. Cached per participant object
  // (rows are replaced, not mutated, when their data changes).
  private readonly productLineCache = new WeakMap<Participant, Record<string, { name: string; count: number }[]>>();

  productLines(p: Participant, def: ColumnDef): { name: string; count: number }[] {
    const cached = this.productLineCache.get(p) ?? {};
    if (!cached[def.key]) {
      const counts = new Map<string, number>();
      for (const name of this.arrayValues(p, def)) counts.set(name, (counts.get(name) ?? 0) + 1);
      cached[def.key] = [...counts]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      this.productLineCache.set(p, cached);
    }
    return cached[def.key];
  }

  productTooltip(p: Participant, def: ColumnDef): string {
    return this.productLines(p, def)
      .map((l) => `${l.name} (${l.count})`)
      .join('\n');
  }

  arrayValues(p: Participant, def: ColumnDef): string[] {
    const raw = (p as unknown as Record<string, unknown>)[def.key];
    if (!Array.isArray(raw)) return [];
    return (raw as string[]).map((id) => this.resolve(def.resolve, id));
  }

  cellText(p: Participant, def: ColumnDef): string {
    if (!def) return '';
    const raw = (p as unknown as Record<string, unknown>)[def.key];
    if (def.type === 'date') return raw ? this.formatDate(raw as string) : '—';
    if (def.type === 'number') return raw == null ? '—' : String(raw);
    if (def.type === 'money') return raw == null ? '—' : Number(raw).toLocaleString('en-IN', { maximumFractionDigits: 2 });
    if (def.resolve && typeof raw === 'string') return this.resolve(def.resolve, raw);
    if (def.key === 'customersupport') return p.customersupport.status === 'none' ? '—' : p.customersupport.status;
    if (def.key === 'registered') return p.registered ? 'Registered' : 'Guest';
    return raw == null || raw === 'none' ? '—' : String(raw);
  }

  statusValue(p: Participant, key: string): string {
    if (key === 'registered') return p.registered ? 'registered' : 'guest';
    if (key === 'customersupport') return p.customersupport.status;
    return String((p as unknown as Record<string, unknown>)[key] ?? 'none');
  }

  statusLabel(p: Participant, key: string): string {
    const v = this.statusValue(p, key);
    if (v === 'registered') return 'Registered';
    if (v === 'guest') return 'Guest';
    if (v === 'none') return '—';
    return v.charAt(0).toUpperCase() + v.slice(1);
  }

  tone(value: string): string {
    switch (value) {
      case 'active':
      case 'regular':
      case 'fully paid':
      case 'on-track':
      case 'registered':
        return 'active';
      case 'late':
      case 'locked':
      case 'overdue':
      case 'Open':
        return 'late';
      case 'banned':
      case 'defaulted':
        return 'banned';
      case 'completed':
      case 'Closed':
        return 'discontinued';
      case 'none':
      case 'guest':
        return 'none';
      default:
        return 'discontinued';
    }
  }

  private formatDate(iso: string): string {
    const d = new Date(iso);
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }

}

// ================================================================================================
// Bulk action bar
// ================================================================================================

export type BulkAction =
  | 'email'
  | 'whatsapp'
  | 'notify'
  | 'watiMessages'
  | 'broadcast'
  | 'watiConfig'
  | 'tag'
  | 'addToList'
  | 'manageLists'
  | 'playlist'
  | 'viewRecommended'
  | 'interim'
  | 'wishlist'
  | 'appActionPending'
  | 'remarks'
  | 'subscription'
  | 'products'
  | 'evolution'
  | 'exportSelection'
  | 'exportTable'
  | 'contentConsumption';

@Component({
  selector: 'app-bulk-action-bar',
  imports: [MatMenuModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (store.selectedCount() > 0) {
      <div class="bar">
        <div class="count">
          <span class="num">{{ store.selectedCount() }}</span>
          <span>selected</span>
          @if (store.hiddenSelectedCount() > 0) {
            <span class="hidden">{{ store.hiddenSelectedCount() }} hidden by filters</span>
          }
          <button class="link" (click)="store.clearSelection()">Clear</button>
        </div>

        <div class="actions">
          <button data-testid="pi-bulk-comm" class="act" [matMenuTriggerFor]="comm">
            <span class="material-symbols-rounded">campaign</span> Communication
            <span class="material-symbols-rounded chev">expand_more</span>
          </button>
          <button data-testid="pi-bulk-org" class="act" [matMenuTriggerFor]="org">
            <span class="material-symbols-rounded">label</span> Organize
            <span class="material-symbols-rounded chev">expand_more</span>
          </button>
          <button data-testid="pi-bulk-app" class="act" [matMenuTriggerFor]="app">
            <span class="material-symbols-rounded">smartphone</span> App Actions
            <span class="material-symbols-rounded chev">expand_more</span>
          </button>
          <button data-testid="pi-bulk-upd" class="act" [matMenuTriggerFor]="upd">
            <span class="material-symbols-rounded">edit_note</span> Update
            <span class="material-symbols-rounded chev">expand_more</span>
          </button>
          <button data-testid="pi-bulk-reports" class="act primary" [matMenuTriggerFor]="reports">
            <span class="material-symbols-rounded">summarize</span> Reports
            <span class="material-symbols-rounded chev">expand_more</span>
          </button>
        </div>
      </div>

      <mat-menu #comm="matMenu">
        <button data-testid="pi-bulk-email" mat-menu-item (click)="action.emit('email')">
          <span class="material-symbols-rounded mi">mail</span> Send Email
        </button>
        <button data-testid="pi-bulk-whatsapp" mat-menu-item (click)="action.emit('whatsapp')">
          <span class="material-symbols-rounded mi">chat</span> Send WhatsApp
        </button>
        <button data-testid="pi-bulk-notify" mat-menu-item (click)="action.emit('notify')">
          <span class="material-symbols-rounded mi">notifications</span> Send In-App Notification
        </button>
        <button data-testid="pi-bulk-wati-messages" mat-menu-item (click)="action.emit('watiMessages')">
          <span class="material-symbols-rounded mi">forum</span> Send Wati Messages
        </button>
        <button data-testid="pi-bulk-broadcast" mat-menu-item (click)="action.emit('broadcast')">
          <span class="material-symbols-rounded mi">podcasts</span> Send Broadcast in Breakthroughs
        </button>
        <button data-testid="pi-bulk-wati-config" mat-menu-item (click)="action.emit('watiConfig')">
          <span class="material-symbols-rounded mi">settings</span> Wati Configuration
        </button>
      </mat-menu>

      <mat-menu #org="matMenu">
        <button data-testid="pi-bulk-tags" mat-menu-item (click)="action.emit('tag')">
          <span class="material-symbols-rounded mi">sell</span> Manage Tags
        </button>
        <button data-testid="pi-bulk-make-list" mat-menu-item (click)="action.emit('addToList')">
          <span class="material-symbols-rounded mi">playlist_add</span> Make as List
        </button>
        <button data-testid="pi-bulk-manage-lists" mat-menu-item (click)="action.emit('manageLists')">
          <span class="material-symbols-rounded mi">format_list_bulleted</span> Manage Lists &amp; Segments
        </button>
      </mat-menu>

      <mat-menu #app="matMenu">
        <button data-testid="pi-bulk-recommend" mat-menu-item (click)="action.emit('playlist')">
          <span class="material-symbols-rounded mi">queue_music</span> Recommend Playlist
        </button>
        <button data-testid="pi-bulk-view-recommended" mat-menu-item (click)="action.emit('viewRecommended')">
          <span class="material-symbols-rounded mi">visibility</span> View Recommended
        </button>
        <button data-testid="pi-bulk-interim" mat-menu-item (click)="action.emit('interim')">
          <span class="material-symbols-rounded mi">description</span> Manage Interim Report
        </button>
        <button data-testid="pi-bulk-wishlist" mat-menu-item (click)="action.emit('wishlist')">
          <span class="material-symbols-rounded mi">favorite</span> Manage Evolution Wishlist
        </button>
        <button data-testid="pi-bulk-app-action-pending" mat-menu-item (click)="action.emit('appActionPending')">
          <span class="material-symbols-rounded mi">pending_actions</span> App Action Pending
        </button>
      </mat-menu>

      <mat-menu #upd="matMenu">
        <button data-testid="pi-bulk-remarks" mat-menu-item (click)="action.emit('remarks')">
          <span class="material-symbols-rounded mi">sticky_note_2</span> Add Remarks
        </button>
        <button data-testid="pi-bulk-subscription" mat-menu-item (click)="action.emit('subscription')">
          <span class="material-symbols-rounded mi">event_repeat</span> Extend Subscription
        </button>
        <button data-testid="pi-bulk-add-product" mat-menu-item (click)="action.emit('products')">
          <span class="material-symbols-rounded mi">inventory_2</span> Add Product
        </button>
      </mat-menu>

      <mat-menu #reports="matMenu">
        <button data-testid="pi-bulk-evolution" mat-menu-item (click)="action.emit('evolution')">
          <span class="material-symbols-rounded mi">insights</span> Participant Evolution Summary
        </button>
        <button data-testid="pi-bulk-export-selection" mat-menu-item (click)="action.emit('exportSelection')">
          <span class="material-symbols-rounded mi">download</span> Export Selection
        </button>
        <button data-testid="pi-bulk-export-table" mat-menu-item (click)="action.emit('exportTable')">
          <span class="material-symbols-rounded mi">table_view</span> Export Table
        </button>
        <button data-testid="pi-bulk-content" mat-menu-item (click)="action.emit('contentConsumption')">
          <span class="material-symbols-rounded mi">play_circle</span> Content Consumption
        </button>
      </mat-menu>
    }
  `,
  styles: `
    .bar {
      position: absolute;
      left: 50%;
      bottom: 22px;
      transform: translateX(-50%);
      display: flex;
      align-items: center;
      gap: 18px;
      padding: 9px 12px 9px 18px;
      background: #16222e;
      color: #fff;
      border-radius: 14px;
      box-shadow: var(--pi-shadow-lg);
      z-index: 40;
      animation: rise 0.18s ease;
    }
    @keyframes rise {
      from {
        opacity: 0;
        transform: translate(-50%, 8px);
      }
      to {
        opacity: 1;
        transform: translate(-50%, 0);
      }
    }
    .count {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 13.5px;
      color: #c4ced8;
      white-space: nowrap;
    }
    .hidden {
      font-size: 11.5px;
      color: #f0b34a;
      background: rgba(240, 149, 0, 0.16);
      padding: 2px 8px;
      border-radius: 999px;
    }
    .num {
      background: var(--pi-accent-2);
      color: #fff;
      font-weight: 700;
      font-size: 13px;
      padding: 2px 9px;
      border-radius: 999px;
    }
    .link {
      border: none;
      background: none;
      color: #8fb6c0;
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      padding: 0 2px;
    }
    .link:hover {
      color: #fff;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 6px;
      border-left: 1px solid #2c3a48;
      padding-left: 14px;
    }
    .act {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 36px;
      padding: 0 12px;
      border: none;
      border-radius: 9px;
      background: transparent;
      color: #e6edf3;
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.1s ease;
      white-space: nowrap;
    }
    .act:hover {
      background: #243341;
    }
    .act .material-symbols-rounded {
      font-size: 18px;
    }
    .act .chev {
      font-size: 16px;
      opacity: 0.6;
      margin-left: -2px;
    }
    .act.primary {
      background: var(--pi-accent-2);
    }
    .act.primary:hover {
      background: #0fa0a4;
    }
    .mi {
      margin-right: 8px;
      font-size: 19px;
      vertical-align: middle;
      color: var(--pi-text-2);
    }
  `,
})
export class BulkActionBarComponent {
  readonly store = inject(ParticipantStore);
  readonly action = output<BulkAction>();
}

// ================================================================================================
// Column config
// ================================================================================================

@Component({
  selector: 'app-column-config',
  imports: [MatMenuModule, MatTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button class="tbtn" [matMenuTriggerFor]="menu" matTooltip="Configure columns">
      <span class="material-symbols-rounded">view_column</span>
      <span class="lbl">Columns</span>
    </button>

    <mat-menu #menu="matMenu" class="col-menu pi-menu" (closed)="query.set('')">
      <div class="head" (click)="$event.stopPropagation()">
        <span>Visible columns</span>
        <button class="reset" (click)="store.resetColumns()">Reset</button>
      </div>
      <div class="list" (click)="$event.stopPropagation()">
        @for (key of store.columnOrder(); track key) {
          <div class="row">
            <span class="name">{{ label(key) }}</span>
            <div class="row-actions">
              <button class="ic" [class.on]="store.pinned().has(key)" matTooltip="Pin to front" (click)="store.togglePin(key)" [disabled]="key === 'name'">
                <span class="material-symbols-rounded">push_pin</span>
              </button>
              <button class="ic" matTooltip="Move up" (click)="store.moveColumn(key, -1)">
                <span class="material-symbols-rounded">arrow_upward</span>
              </button>
              <button class="ic" matTooltip="Move down" (click)="store.moveColumn(key, 1)">
                <span class="material-symbols-rounded">arrow_downward</span>
              </button>
              <button class="ic del" matTooltip="Remove" (click)="store.removeColumn(key)" [disabled]="key === 'name'">
                <span class="material-symbols-rounded">close</span>
              </button>
            </div>
          </div>
        }
      </div>
      @if (store.availableColumns().length) {
        <div class="head sub" (click)="$event.stopPropagation()">Add column</div>
        <!-- keys stay in the input (the menu's typeahead would move focus), except Escape, which closes the
             menu; clicks never reach the menu panel, so it stays open while several columns are added -->
        <div class="col-search" (click)="$event.stopPropagation()" (keydown)="$event.key !== 'Escape' && $event.stopPropagation()">
          <span class="material-symbols-rounded">search</span>
          <input data-testid="pi-col-search" type="text" placeholder="Search columns…" [value]="query()" (input)="query.set($any($event.target).value)" />
        </div>
        <div class="add-list" (click)="$event.stopPropagation()">
          @for (def of available(); track def.key) {
            <button class="add" (click)="store.addColumn(def.key)">
              <span class="material-symbols-rounded">add</span>{{ def.label }}
            </button>
          } @empty {
            <div class="none">No columns match “{{ query() }}”.</div>
          }
        </div>
      }
    </mat-menu>
  `,
  styles: `
    .tbtn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 38px;
      padding: 0 12px;
      border: 1px solid var(--pi-border-strong);
      border-radius: var(--pi-radius);
      background: var(--pi-surface);
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      color: var(--pi-text);
      cursor: pointer;
    }
    .tbtn:hover {
      border-color: var(--pi-accent);
    }
    .tbtn .material-symbols-rounded {
      font-size: 19px;
      color: var(--pi-text-2);
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--pi-text-3);
      padding: 12px 16px 6px;
    }
    .head.sub {
      border-top: 1px solid var(--pi-border);
      margin-top: 4px;
    }
    .reset {
      border: none;
      background: none;
      color: var(--pi-accent);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    /* both lists share what the viewport leaves after the headings and search (~260px) */
    .list,
    .add-list {
      max-height: min(300px, calc((100vh - 280px) / 2));
      min-height: 80px;
      overflow-y: auto;
      padding: 0 8px 6px;
    }
    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 5px 8px;
      border-radius: 7px;
    }
    .row:hover {
      background: var(--pi-surface-3);
    }
    .name {
      font-size: 13px;
      color: var(--pi-text);
    }
    .row-actions {
      display: flex;
      gap: 1px;
    }
    .ic {
      border: none;
      background: none;
      color: var(--pi-text-3);
      cursor: pointer;
      padding: 3px;
      display: inline-flex;
      border-radius: 5px;
    }
    .ic:hover:not(:disabled) {
      color: var(--pi-text);
      background: #e7ebef;
    }
    .ic.on {
      color: var(--pi-accent);
    }
    .ic.del:hover:not(:disabled) {
      color: var(--pi-status-banned);
    }
    .ic:disabled {
      opacity: 0.3;
      cursor: default;
    }
    .ic .material-symbols-rounded {
      font-size: 16px;
    }
    .add {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      width: 100%;
      border: none;
      background: none;
      font-family: inherit;
      font-size: 13px;
      color: var(--pi-text-2);
      padding: 6px 8px;
      border-radius: 7px;
      cursor: pointer;
      text-align: left;
    }
    .add:hover {
      background: var(--pi-accent-bg);
      color: var(--pi-accent-text);
    }
    .add .material-symbols-rounded {
      font-size: 16px;
    }
    .col-search {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 32px;
      margin: 2px 16px 6px;
      padding: 0 9px;
      background: var(--pi-surface-3);
      border-radius: var(--pi-radius-sm);
    }
    .col-search .material-symbols-rounded {
      font-size: 17px;
      color: var(--pi-text-3);
    }
    .col-search input {
      flex: 1;
      min-width: 0;
      border: none;
      background: none;
      outline: none;
      font-family: inherit;
      font-size: 13px;
    }
    .none {
      padding: 8px;
      font-size: 12.5px;
      color: var(--pi-text-3);
    }
    @media (max-width: 1200px) {
      .tbtn {
        padding: 0 10px;
      }
      .tbtn .lbl {
        display: none;
      }
    }
  `,
})
export class ColumnConfigComponent {
  readonly store = inject(ParticipantStore);
  readonly query = signal('');
  readonly available = computed(() => {
    const q = this.query().trim().toLowerCase();
    const all = this.store.availableColumns();
    return q ? all.filter((c) => c.label.toLowerCase().includes(q)) : all;
  });

  label(key: string): string {
    return COLUMN_DEF_MAP[key]?.label ?? key;
  }
}

// ================================================================================================
// Signals panel
// ================================================================================================

@Component({
  selector: 'app-signals-panel',
  imports: [DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
    <div class="panel">
      @for (cat of categories; track cat.key) {
        <div class="cat">
          <span class="cat-head">{{ cat.label }}</span>
          <div class="cards">
            @for (s of byCat(cat.key); track s.id) {
              <button
                class="card sev-{{ s.severity }}"
                [class.active]="store.signalId() === s.id"
                [class.empty]="count(s.id) === 0"
                [disabled]="count(s.id) === 0"
                [title]="s.description"
                (click)="store.applySignal(s.id)"
              >
                <span class="count">{{ count(s.id) | number }}</span>
                <span class="label">{{ s.label }}</span>
              </button>
            }
          </div>
        </div>
      }
    </div>
    <button data-testid="pi-insights-minimize" class="min" title="Minimise insights" (click)="minimize.emit()">
      <span class="material-symbols-rounded">expand_less</span>
    </button>
    </div>
  `,
  styles: `
    .wrap {
      display: flex;
      background: var(--pi-surface-2);
      border-bottom: 1px solid var(--pi-border);
    }
    .panel {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      gap: 22px;
      padding: 14px 18px;
      overflow-x: auto;
    }
    .min {
      flex-shrink: 0;
      align-self: flex-start;
      margin: 10px 10px 0 0;
      border: none;
      background: none;
      color: var(--pi-text-3);
      cursor: pointer;
      display: inline-flex;
      padding: 3px;
      border-radius: 6px;
    }
    .min:hover {
      background: var(--pi-surface-3);
      color: var(--pi-text);
    }
    .cat {
      display: flex;
      flex-direction: column;
      gap: 8px;
      flex-shrink: 0;
    }
    .cat-head {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--pi-text-3);
    }
    .cards {
      display: flex;
      gap: 8px;
    }
    .card {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 3px;
      width: 132px;
      min-height: 64px;
      padding: 9px 11px 10px;
      border: 1px solid var(--pi-border);
      border-left: 3px solid var(--pi-border-strong);
      border-radius: var(--pi-radius);
      background: var(--pi-surface);
      font-family: inherit;
      cursor: pointer;
      text-align: left;
      transition: all 0.1s ease;
    }
    .card:hover:not(:disabled) {
      border-color: var(--pi-accent);
      box-shadow: var(--pi-shadow-sm);
    }
    .card.active {
      border-color: var(--pi-accent);
      background: var(--pi-accent-bg);
      box-shadow: 0 0 0 1px var(--pi-accent);
    }
    .card.empty {
      cursor: default;
      opacity: 0.5;
    }
    .count {
      font-size: 19px;
      font-weight: 700;
      line-height: 1;
      font-variant-numeric: tabular-nums;
      color: var(--pi-text);
    }
    .label {
      font-size: 11.5px;
      font-weight: 500;
      line-height: 1.25;
      color: var(--pi-text-2);
    }
    .sev-critical {
      border-left-color: var(--pi-status-banned);
    }
    .sev-warn {
      border-left-color: var(--pi-status-late);
    }
    .sev-opportunity {
      border-left-color: var(--pi-accent);
    }
    .card.empty .count {
      color: var(--pi-text-3);
    }
  `,
})
export class SignalsPanelComponent {
  readonly store = inject(ParticipantStore);
  readonly minimize = output<void>();
  // categories with no cards (e.g. Financial) are hidden
  readonly categories = SIGNAL_CATEGORIES.filter((c) => SIGNALS.some((s) => s.category === c.key));

  byCat(cat: SignalCategory): SignalDef[] {
    return SIGNALS.filter((s) => s.category === cat);
  }
  count(id: string): number {
    return this.store.signalCounts()[id] ?? 0;
  }
}

// ================================================================================================
// Page component
// ================================================================================================

// "Send Wati Messages" cloud function per Firebase project (as analytics' getWhatsAppFunctionUrl)
const WHATSAPP_FUNCTION_URL: Record<string, string> = {
  'test-environment-841c3': 'https://us-central1-test-environment-841c3.cloudfunctions.net/workshopprogressmessage',
  'starlabs-test': 'https://us-central1-starlabs-test.cloudfunctions.net/workshopprogressmessage',
  'fir-sample-aae4a': 'https://us-central1-fir-sample-aae4a.cloudfunctions.net/workshopprogressmessage',
};
const WHATSAPP_CHUNK_SIZE = 200;
const WHATSAPP_CHUNK_DELAY_MS = 1000;

// One export cell: ids resolved to names, dates as yyyy-mm-dd, lists joined.
function exportValue(p: Participant, def: ColumnDef, names: Record<string, Record<string, string>>): string | number {
  const raw = (p as unknown as Record<string, unknown>)[def.key];
  const name = (id: string) => (def.resolve ? names[def.resolve]?.[id] ?? id : id);
  switch (def.key) {
    case 'registered':
      return p.registered ? 'Registered' : 'Guest';
    case 'customersupport':
      return p.customersupport.status === 'none' ? '' : p.customersupport.status;
    case 'remarks':
      return p.remarks.map((r) => r.note).join(' | ');
  }
  if (raw == null || raw === 'none') return '';
  if (Array.isArray(raw)) return (raw as string[]).map(name).join(', ');
  if (def.type === 'date') return String(raw).slice(0, 10);
  if (typeof raw === 'number') return raw;
  return name(String(raw));
}

@Component({
  selector: 'app-participant-intelligence',
  imports: [
    DecimalPipe,
    FormsModule,
    MatMenuModule,
    MatTooltipModule,
    FilterRailComponent,
    ActiveFilterChipsComponent,
    AudienceSwitcherComponent,
    ParticipantTableComponent,
    BulkActionBarComponent,
    ColumnConfigComponent,
    SignalsPanelComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './participant-intelligence.component.html',
  styleUrl: './participant-intelligence.component.css',
  providers: [ParticipantStore, ParticipantDataService],
})
export class ParticipantIntelligenceComponent implements OnInit {
  readonly store = inject(ParticipantStore);
  private readonly data = inject(ParticipantDataService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly injector = inject(Injector);
  private readonly firestore = inject(Firestore);
  private readonly http = inject(HttpClient);
  private readonly authguard = inject(AuthguardService);

  // dialogs that inject ParticipantStore must resolve THIS screen's store instance
  private dlg(width: string): MatDialogConfig {
    return { panelClass: 'pi-dialog', width, injector: this.injector };
  }

  readonly railOpen = signal(true);
  readonly insightsOpen = signal(true);
  readonly checklists = CHECKLISTS;
  readonly watsonChecklists = WATSON_CHECKLISTS;

  ngOnInit(): void {
    this.store.init();
  }

  openChecklist(def: ChecklistDef): void {
    const participants = def.wired && def.predicate ? this.store.all().filter(def.predicate) : [];
    this.dialog.open(ChecklistViewerDialogComponent, { ...this.dlg('720px'), data: { def, participants } });
  }

  get search(): string {
    return this.store.filter().search;
  }
  set search(v: string) {
    this.store.setSearch(v);
  }

  // Notification record screen in a new tab
  openNotificationRecord(): void {
    window.open('/notificationrecord', '_blank');
  }

  refresh(): void {
    this.store.init();
    this.snack.open('Refreshed', '', { duration: 1500 });
  }

  saveAudience(): void {
    this.dialog
      .open(PromptDialogComponent, {
        ...this.dlg('440px'),
        data: {
          title: 'Save filter',
          subtitle: `${this.store.filteredCount()} participants match the current filter.`,
          label: 'Filter name',
          placeholder: 'e.g. Active gold-tier renewals',
          confirmText: 'Save filter',
          icon: 'bookmark_add',
          validate: (v: string) => (this.store.nameTaken('filter', v) ? `A saved filter named “${v}” already exists.` : null),
          type : 'savedfilter',
        } as PromptData,
      })
      .afterClosed()
      .subscribe((data?: any) => {
        if (data) {
          this.store.saveCurrentAsAudience(data);
          this.snack.open(`Saved filter "${data?.name}"`, 'Dismiss', { duration: 3000 });
        }
      });
  }

  // The rail's Saved filters block opens it on Saved filters; the audience dropdown on its own tab.
  openPipelines(): void {
    const data: PipelinesData = { send: (action, people) => this.sendCommunication(action, people) };
    this.dialog.open(PipelinesDialogComponent, { ...this.dlg('1100px'), maxWidth: '96vw', data });
  }

  openManageAudiences(tab: AudienceKind = 'filter'): void {
    this.dialog.open(ManageAudiencesDialogComponent, { ...this.dlg('720px'), data: { tab } as ManageAudiencesData });
  }

  // ---- bulk actions ----
  handleBulk(action: BulkAction): void {
    // actions that don't need a selection
    switch (action) {
      case 'exportTable':
        return this.exportExcel(false);
      case 'contentConsumption':
        return void this.exportContentConsumption();
      case 'viewRecommended':
        return this.store.toggleRecommendedColumns();
    }
    const count = this.store.selectedCount();
    if (count === 0) return;
    switch (action) {
      case 'email':
        return this.composeEmail();
      case 'whatsapp':
        return this.composeWhatsapp();
      case 'notify':
        return this.notify();
      case 'watiMessages':
        return this.sendWatiMessages();
      case 'broadcast':
        return this.broadcast();
      case 'watiConfig':
        this.dialog.open(WatiConfigDialogComponent, { data: this.rawSelected(), width: '70vw', height: '80vh', disableClose: true });
        return;
      case 'tag':
        this.dialog.open(TagManagerDialogComponent, { ...this.dlg('520px'), data: { count } });
        return;
      case 'addToList':
        return this.saveAsList();
      case 'manageLists':
        this.dialog.open(ManageParticipantlistDialogComponent, { width: '80vw', height: '85vh', data: this.rawSelected(), autoFocus: false });
        return;
      case 'playlist':
        this.dialog.open(MapRecommendedplaylistToparticipantComponentComponent, {
          data: { participantlist: this.rawSelected() },
          minWidth: '500px',
          disableClose: true,
        });
        return;
      case 'interim':
        return this.interimReport();
      case 'wishlist':
        return this.evolutionWishlist();
      case 'appActionPending':
        this.dialog.open(AddPendingActionComponent, {
          disableClose: true,
          autoFocus: false,
          data: {
            profilelist: this.store.selectedParticipants().map((p) => p.profileid),
            formlist: [],
            mandatoryaction: [],
            videoask: [],
            data: null,
            bulk: true,
          },
        });
        return;
      case 'remarks':
        return this.addRemark();
      case 'subscription':
        return this.extendSubscription();
      case 'products':
        this.dialog.open(BulkAddProductsComponent, {
          panelClass: 'bap-overlay',
          maxHeight: '92vh',
          width: '640px',
          data: { participants: this.rawSelected(), loggedInProfileId: this.data.profileId },
        });
        return;
      case 'evolution':
        this.dialog.open(EvolutionDialogComponent, {
          ...this.dlg('760px'),
          data: { participants: this.store.selectedParticipants() },
        });
        return;
      case 'exportSelection':
        return this.exportExcel(true);
    }
  }

  // Communication to an explicit set of participants (the pipelines view), not the table's selection:
  // the people picked there need not be in the table's current filter.
  sendCommunication(action: CommAction, people: Participant[]): void {
    if (!people.length) return;
    switch (action) {
      case 'email':
        return this.composeEmail(people);
      case 'whatsapp':
        return this.composeWhatsapp(people);
      case 'notify':
        return this.notify(people);
      case 'watiMessages':
        return this.sendWatiMessages(people);
      case 'broadcast':
        return this.broadcast(people);
      case 'watiConfig':
        this.dialog.open(WatiConfigDialogComponent, { data: people.map((p) => p.raw), width: '70vw', height: '80vh', disableClose: true });
        return;
    }
  }

  // the analytics dialogs expect the raw participant metadata docs
  private rawSelected(): Dict[] {
    return this.store.selectedParticipants().map((p) => p.raw);
  }

  // Send Wati Messages: template picker, then the chunked send with progress (as analytics'
  // sendWattiWorkshop / workshopmessageChunked).
  private sendWatiMessages(people = this.store.selectedParticipants()): void {
    this.dialog
      .open(SendmessagesComponent, {
        width: '1000px',
        maxWidth: '95vw',
        maxHeight: '90vh',
        data: { type: 'whatsapp', selectedprofiles: people.map((p) => p.raw) },
      })
      .afterClosed()
      .subscribe((result) => void this.sendWhatsappChunked(result, people));
  }

  private async sendWhatsappChunked(result: any, people: Participant[]): Promise<void> {
    if (result?.action !== 'sent' || result.type !== 'whatsapp') {
      if (result?.action === 'sent' && result.type === 'mail') this.snack.open('Only WhatsApp is supported here', 'Dismiss', { duration: 3000 });
      return;
    }
    const { templateName, customParams } = result;
    const recipients = people
      .filter((p) => p.phonenumber && p.name)
      .map((p) => {
        let cc = (p.countrycode || '').trim();
        if (cc && !cc.startsWith('+')) cc = '+' + cc;
        const phone = p.phonenumber.trim().replace(/^\+/, '');
        return {
          phonenumber: cc ? `${cc}${phone}` : phone,
          name: p.name,
          customParams: (customParams ?? []).map((param: any) => ({
            name: param.name,
            value: String(param.value ?? '').replace(/\{\{name\}\}/g, p.name),
          })),
        };
      });
    if (!recipients.length) {
      this.snack.open('No participants with a phone number', 'Dismiss', { duration: 3000 });
      return;
    }
    const url = WHATSAPP_FUNCTION_URL[environment.firebase?.projectId ?? ''] ?? '';
    const progressDialog = this.dialog.open(WhatsappProgressDialogComponent, {
      width: '500px',
      maxWidth: '95vw',
      disableClose: true,
      data: { totalParticipants: recipients.length, templateName } as WhatsAppProgressData,
    });
    const progress = progressDialog.componentInstance;
    const chunks: (typeof recipients)[] = [];
    for (let i = 0; i < recipients.length; i += WHATSAPP_CHUNK_SIZE) chunks.push(recipients.slice(i, i + WHATSAPP_CHUNK_SIZE));
    progress.updateProgress({ totalChunks: chunks.length });
    let success = 0;
    let failed = 0;
    let cancelled = false;
    const cancelSub = progress.cancel$.subscribe(() => (cancelled = true));
    for (let i = 0; i < chunks.length && !cancelled; i++) {
      const chunk = chunks[i];
      progress.updateProgress({ currentChunk: i + 1, isProcessingChunk: true });
      try {
        const response = await firstValueFrom(
          this.http.post<any>(url, {
            type: 'whatsapp',
            templateName,
            participants: chunk,
            chunkInfo: { chunkIndex: i + 1, totalChunks: chunks.length, chunkSize: chunk.length },
          })
        );
        success += response.successCount || chunk.length;
        failed += response.failureCount || 0;
        progress.updateProgress({
          processedCount: success + failed,
          successCount: success,
          failedCount: failed,
          isProcessingChunk: false,
          errors: response.errors || [],
          watiErrors: response.watiErrors || [],
        });
      } catch (e: any) {
        failed += chunk.length;
        progress.updateProgress({
          processedCount: success + failed,
          successCount: success,
          failedCount: failed,
          isProcessingChunk: false,
          errors: [`Chunk ${i + 1} failed: ${e?.message || 'Unknown error'}`],
        });
      }
      if (i < chunks.length - 1 && !cancelled) await new Promise((r) => setTimeout(r, WHATSAPP_CHUNK_DELAY_MS));
    }
    cancelSub.unsubscribe();
    progress.complete(cancelled ? (success ? 'partial' : 'error') : !failed ? 'success' : success ? 'partial' : 'error');
  }

  // Broadcast in Breakthroughs: template picker (analytics' BroadcastComponent), confirm, then send.
  private broadcast(people = this.store.selectedParticipants()): void {
    this.dialog
      .open(BroadcastComponent, { data: {}, minWidth: '50vw', maxWidth: '70vw', disableClose: true })
      .afterClosed()
      .subscribe(async (template) => {
        if (!template) return;
        if (!confirm(`Send the broadcast to ${people.length} selected participants?`)) return;
        try {
          const { sent, skipped } = await this.data.sendBroadcast(template, people);
          const note = skipped ? ` (${skipped} skipped — no app account)` : '';
          this.snack.open(`Broadcast sent to ${sent} participants${note}`, 'Dismiss', { duration: 4000 });
        } catch (e) {
          console.error('broadcast failed', e);
          this.snack.open('Sending the broadcast failed', 'Dismiss', { duration: 4000 });
        }
      });
  }

  // ---- export (as analytics: visible columns, filtered or selected rows) ----
  exportExcel(selectedOnly: boolean): void {
    const rows = selectedOnly ? this.store.selectedParticipants() : this.store.filtered();
    if (!rows.length) {
      this.snack.open('Nothing to export', '', { duration: 2000 });
      return;
    }
    const keys = this.store.columnOrder().filter((k) => k !== 'name' && k !== 'email' && k !== 'phonenumber');
    const ref = this.store.reference();
    const names: Record<string, Record<string, string>> = {
      journey: toNameMap(ref.journeys),
      product: toNameMap(ref.products),
      tier: toNameMap(ref.tiers),
      mode: toNameMap(ref.modes),
      tag: toNameMap(ref.tags),
      playlist: this.store.playlistNames(),
      event: toNameMap(ref.events),
    };
    const data = rows.map((p) => {
      const row: Record<string, string | number> = { Name: p.name, Email: p.email, Phone: `${p.countrycode} ${p.phonenumber}`.trim() };
      for (const key of keys) {
        const def = COLUMN_DEF_MAP[key];
        if (def) row[def.label] = exportValue(p, def, names);
      }
      return row;
    });
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Participants');
    XLSX.writeFile(wb, `participants_${selectedOnly ? 'selection_' : ''}${new Date().toISOString().slice(0, 10)}.xlsx`);
    this.snack.open(`Exported ${data.length} participants`, 'Dismiss', { duration: 2500 });
  }

  // `content analytics` rows for the filtered participants, as CSV (analytics built this but never saved it).
  async exportContentConsumption(): Promise<void> {
    const byId = new Map(this.store.filtered().map((p) => [p.profileid, p]));
    try {
      const rows = (await this.data.loadContentAnalytics()).filter((r) => byId.has(r['profileid']));
      if (!rows.length) {
        this.snack.open('No content consumption for these participants', 'Dismiss', { duration: 3000 });
        return;
      }
      const headers = ['name', ...new Set(rows.flatMap((r) => Object.keys(r)))].filter((h, i, a) => a.indexOf(h) === i);
      const cell = (v: unknown) => {
        const text = v && typeof v === 'object' && 'toDate' in (v as any) ? (v as any).toDate().toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v ?? '');
        return `"${text.replace(/"/g, '""')}"`;
      };
      const lines = rows.map((r) => headers.map((h) => cell(h === 'name' ? byId.get(r['profileid'])?.name : r[h])).join(','));
      const csv = '\ufeff' + [headers.join(','), ...lines].join('\n');
      saveAs(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `content-consumption_${new Date().toISOString().slice(0, 10)}.csv`);
    } catch (e) {
      console.error('content consumption export failed', e);
      this.snack.open('Content consumption export failed', 'Dismiss', { duration: 3000 });
    }
  }

  // Reuses the production interim-report dialog (writes `interimreport log` itself). Takes profile IDs.
  private interimReport(): void {
    this.dialog.open(SendInterimReportComponent, {
      panelClass: 'pi-dialog',
      maxWidth: '90vw',
      maxHeight: '90vh',
      autoFocus: false,
      disableClose: true,
      data: this.store.selectedParticipants().map((p) => p.profileid),
    });
  }

  // Reuses the production evolution-wishlist dialog (writes `evolutionwishlistlog` itself). Takes profile IDs.
  private evolutionWishlist(): void {
    this.dialog.open(EvolutionWishlistLogComponent, {
      panelClass: 'pi-dialog',
      maxWidth: '90vw',
      maxHeight: '90vh',
      autoFocus: false,
      data: this.store.selectedParticipants().map((p) => p.profileid),
    });
  }

  // Reuses the production email composer (email-input) from the analytics screen.
  // It returns a result with {docid, status}; the parent persists to `email archive`
  // and/or triggers the sendBatchEmail cloud function (mirrors the old screen's afterClosed).
  private composeEmail(people = this.store.selectedParticipants()): void {
    this.dialog
      .open(EmailInputComponent, { panelClass: 'pi-dialog', minWidth: '600px', disableClose: true, data: people.map((p) => p.raw) })
      .afterClosed()
      .subscribe(async (result: any) => {
        if (!result) return;
        const n = people.length;
        try {
          if (result.status === 'queued' || result.status === 'send') {
            await setDoc(doc(collection(this.firestore, 'email archive'), result.docid), result, { merge: true });
            this.snack.open(result.status === 'queued' ? `Email queued for ${n} participants` : `Email sent to ${n} participants`, 'Dismiss', { duration: 3000 });
          } else if (result.status === 'validated') {
            const url = `https://us-central1-${environment.firebase?.projectId}.cloudfunctions.net/sendBatchEmail`;
            const data = { ...result, archiveid: result.docid };
            this.http
              .post(url, JSON.stringify(data), { responseType: 'text', headers: new HttpHeaders().set('Content-Type', 'application/json') })
              .subscribe({
                next: () => this.snack.open(`Email sent to ${n} participants`, 'Dismiss', { duration: 3000 }),
                error: () => this.snack.open('Error sending email', 'Dismiss', { duration: 4000 }),
              });
          }
        } catch {
          this.snack.open('Error sending email', 'Dismiss', { duration: 4000 });
        }
      });
  }

  // Reuses the production WhatsApp composer (wati-input) from the analytics screen.
  // It writes the `wati archive` doc and triggers the send itself; we just react to the close result.
  private composeWhatsapp(people = this.store.selectedParticipants()): void {
    this.dialog
      .open(WatiInputComponent, {
        panelClass: 'pi-dialog',
        width: '70vw',
        height: '80vh',
        disableClose: true,
        data: people.map((p) => p.raw),
      })
      .afterClosed()
      .subscribe((r: any) => {
        if (!r) return;
        const n = people.length;
        if (r === 'queued') {
          this.snack.open(`WhatsApp queued for ${n} participants`, 'Dismiss', { duration: 3000 });
        } else if (r === 'failed' || r?.status === 'failed') {
          this.snack.open('Sending WhatsApp failed', 'Dismiss', { duration: 4000 });
        } else if (r?.status) {
          this.snack.open(`WhatsApp ${r.status} for ${n} participants`, 'Dismiss', { duration: 3000 });
        }
      });
  }

  // Reuses the production in-app notification composer (ah-notification). It saves the template;
  // the parent (here) uploads any image and pushes via authguard.saveNotificationRecord to the
  // registered (firebaseuserref) profiles — mirrors the old analytics screen's afterClosed.
  private notify(people = this.store.selectedParticipants()): void {
    this.dialog
      .open(AhNotificationComponent, {
        panelClass: 'pi-dialog',
        width: '80vw',
        maxHeight: '90vh',
        disableClose: true,
        autoFocus: false,
        data: people.map((p) => p.raw),
      })
      .afterClosed()
      .subscribe(async (result: any) => {
        if (!result) return;
        const profileID = people.filter((p) => p.registered).map((p) => p.profileid);
        let notificationimage = null;
        if (result['notificationimage'] != null) {
          try {
            const filepath = 'Notification Images/' + new Date().toISOString() + result['notificationimage'].name;
            const uploadResult = await uploadBytes(ref(getStorage(), filepath), result['notificationimage']);
            notificationimage = await getDownloadURL(uploadResult.ref);
          } catch (e) {
            console.error('notification image upload error', e);
          }
        }
        await this.authguard.saveNotificationRecord({
          title: result['title'],
          message: result['message'],
          subtitle: result['subtitle'] ?? null,
          notificationtype: 'ahupdate',
          notificationimage,
          sticky: result['sticky'],
          logged: true,
          landingpage: result['landingpage'],
          profileid: profileID,
        });
        this.snack.open(`Notification sent to ${profileID.length} app users`, 'Dismiss', { duration: 3000 });
      });
  }

  private saveAsList(): void {
    this.dialog
      .open(PromptDialogComponent, {
        ...this.dlg('440px'),
        data: {
          title: 'Save as list',
          subtitle: `${this.store.selectedCount()} participants will be saved as a static list.`,
          label: 'List name',
          placeholder: 'e.g. March outreach',
          confirmText: 'Create list',
          icon: 'playlist_add',
          validate: (v: string) => (this.store.nameTaken('list', v) ? `A list named “${v}” already exists.` : null),
        } as PromptData,
      })
      .afterClosed()
      .subscribe((data?: any) => {
        if (data) {
          this.store.saveSelectionAsList(data?.name ?? '');
          this.snack.open(`Created list "${data?.name}" with ${this.store.selectedCount()} participants`, 'Dismiss', { duration: 3000 });
        }
      });
  }

  private extendSubscription(): void {
    const selected = this.store.selectedParticipants();
    const journeys = toNameMap(this.store.reference().journeys);
    const rows: ExtendRow[] = selected
      .filter((p) => p.subscriptionPurchaseId)
      .map((p) => ({
        profileid: p.profileid,
        name: p.name,
        journey: p.journey ? journeys[p.journey] ?? p.journey : '—',
        status: p.customerstatus ?? '—',
        currentEnd: p.subscriptionend,
      }));
    const data: SubscriptionDialogData = { rows, skipped: selected.length - rows.length };
    this.dialog
      .open(SubscriptionDialogComponent, { ...this.dlg('760px'), data })
      .afterClosed()
      .subscribe(async (r?: SubscriptionDialogResult) => {
        if (!r) return;
        const { extended, failures } = await this.store.extendSubscriptionForSelected(r.ext, r.profileids);
        const leftOut = selected.length - r.profileids.length;
        const note = leftOut ? ` (${leftOut} left out)` : '';
        if (!failures.length) {
          this.snack.open(`Extended subscription for ${extended} participant${extended === 1 ? '' : 's'}${note}`, 'Dismiss', { duration: 4000 });
          return;
        }
        const f = failures[0];
        const why = f.code === 'permission-denied' ? `permission denied (${f.step})` : `${f.step} failed (${f.code})`;
        this.snack.open(
          `Couldn't extend ${failures.length} participant${failures.length === 1 ? '' : 's'}: ${why}.${extended ? ` Extended ${extended}.` : ''}`,
          'Dismiss',
          { duration: 8000 }
        );
      });
  }

  private addRemark(): void {
    this.dialog
      .open(RemarksDialogComponent, { ...this.dlg('480px'), data: { count: this.store.selectedCount() } })
      .afterClosed()
      .subscribe((note?: string) => {
        if (note) {
          const n = this.store.selectedCount();
          this.store.addRemarkToSelected(note);
          this.snack.open(`Added remark to ${n} participants`, 'Dismiss', { duration: 3000 });
        }
      });
  }

}
