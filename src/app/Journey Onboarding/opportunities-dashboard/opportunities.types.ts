/**
 * Opportunities Dashboard — shared types.
 *
 * Every number on the screen is a count over these normalised records, so a figure can always be
 * traced back to the people (and the source documents) behind it. No model, no AI.
 */

export type JourneyGroup = 'uP!' | 'CPM' | 'LYL' | 'BIG' | 'Other';
/**
 * Their journey: an installation event (DEEE, Winning Heart, CTD Live Event), else its `journey.type`, 'Eco system' or
 * 'DFU'; anything else (FTO, blank…) is Other.
 */
export type ProductLine = 'Eco system' | 'DFU' | 'Installation Event' | 'Other';
/** A journey coach: a `users_roles` doc with `journeycoach == true`. `id` is their profile id. */
export interface Coach { id: string; name: string; }

export type PersonStatus = 'Active' | 'Not active' | 'Locked' | 'Defaulted' | 'Discontinued';
export const STATUS_ORDER: PersonStatus[] = ['Active', 'Not active', 'Locked', 'Defaulted', 'Discontinued'];
/** The status strip's two axes: `participant metadata.customerstatus` × `financialstatus`. */
/** `customerstatus`: 'active', 'non active', 'discontinued'; anything else (banned, none, late, blank) is Other. */
export type CustStatus = 'Active' | 'Not active' | 'Discontinued' | 'Other';
/** `financialstatus`: locked, defaulted; Clear = neither (fully paid, regular, blank…). */
export type FinStatus = 'Clear' | 'Locked' | 'Defaulted';

/** One participant on the roster (`participant metadata`). */
export interface Person {
  pid: string;
  name: string;
  journeyName: string;
  journey: JourneyGroup;
  line: ProductLine;
  status: PersonStatus;
  cust: CustStatus;
  fin: FinStatus;
  entered: number | null;      // purchase / subscription start (ms)
  phone10: string;             // last 10 digits, for MyOperator matching
  coachIds: string[];
  dob: number | null;
  financeStatus: string;
  ends: number | null;         // current subscription end (ms)
  paid: number;                // total paid so far (`pp_totalpaid`)
  value: number;               // total purchase value (`pp_totalpurchasevalue`)
}

/**
 * done      — it happened (attended, submitted, raised…)
 * planned   — booked or set up for them and still in the future
 * missed    — booked but not attended / cancelled
 * interest  — they signed up / asked on their own
 * problem   — a ticket, a missed payment, a downgrade or a cancellation
 */
export type TpStatus = 'done' | 'planned' | 'missed' | 'interest' | 'problem';

/** Journey-map filter bucket for a touchpoint. */
export type TpBucket = 'planned' | 'interest' | 'ticket' | 'call' | 'plan' | 'other';

/** One touchpoint of one participant. */
export interface Touchpoint {
  pid: string;
  ts: number;
  /** Touchpoint type, the unit every pattern counts (e.g. "Workshop", "JC call"). */
  type: string;
  /** Did the participant do it themselves (true) or did we do it to / for them (false)? */
  own: boolean;
  status: TpStatus;
  bucket: TpBucket;
  label: string;
  detail?: string;
  /** Events and videos: what it was for. */
  kind?: 'event' | 'queue' | 'workshop' | 'product';
  /** Videos for a queue: the stage that asked for it. */
  stage?: string;
  /** JP intervention = any call that is not a sales call. */
  jp?: boolean;
  /** Ticket category ("Finance & Accounts" …) for tickets. */
  category?: string;
  /** Calls only: who made it, and the team they are in now ('' = not in any team). */
  caller?: string;
  team?: string;
  source: string;
}

export type PlanKind = 'upgrade' | 'downgrade' | 'cancelled';

export interface PlanChange {
  pid: string;
  ts: number;
  kind: PlanKind;
  label: string;          // purchase label / journey name
  salesperson: string;
}

/** Sales that are not plan changes: a fresh purchase, or an add-on asked for / bought. Never counted in a pattern. */
export interface OtherSale {
  pid: string;
  ts: number;
  kind: 'new' | 'addon-requested' | 'addon-bought';
  label: string;
}

/** A scheduled call or a logged call / note from `healthtracker_activity`. */
export interface ContactLog {
  pid: string;
  ts: number;
  type: string;           // call | schedule | note | …
  dueTs: number | null;
  note: string;
  who: string;
  callFor: string;
  actor: string;
}

/** Someone watching (EiFlix) or listening (Solar Voice) right now or in the last 12 hours. */
export interface LivePlay {
  pid: string;
  ts: number;
  live: boolean;
  mode: 'Watching' | 'Listening';
  title: string;
  platform: string;
}

/** A group of people. `upAll` / `downAll` are the two tiles: every upgrade-side or downgrade-side group together. */
export type BoxKey = 'up' | 'down' | 'bulk' | 'addon' | 'upreq' | 'revived' | 'quiet' | 'noplan' | 'live' | 'upAll' | 'downAll' | 'calendar';
export type GroupKey = Exclude<BoxKey, 'live' | 'upAll' | 'downAll' | 'calendar'>;
/** The journey-group buttons inside Expected upgrades. */
export type PanelJourney = 'All' | 'uP!' | 'CPM' | 'FTM' | 'B!G' | 'Other';

/** Read after the main load, so the dashboard opens without waiting for them. */
export interface Extras {
  /** Sales CRM contact (`person.profileid`): annual income band as they gave it. */
  income: Map<string, { band: string; updated: number | null }>;
  /** Filled in at least one StarLabs form that asks for income (the answer is read when their journey opens). */
  inForms: Set<string>;
  /** Watson payments typed bulk (`ParticipantPayments.p_type == 'bulkpayment'`), not cancelled. */
  bulk: Map<string, { last: number; total: number; count: number }>;
  /** Event requests still waiting that need an upgrade or an add-on, the same rule as Event Participation Confirmations. */
  requests: Array<{ pid: string; ts: number; kind: 'upgrade' | 'addon'; event: string; eventTs: number | null }>;
  warnings: string[];
}

/** One income answer from a StarLabs form. */
export interface FormIncome { form: string; question: string; answer: string; ts: number | null; }

export interface GroupMember {
  pid: string;
  /** Why they are in the box, in words (pattern match, ticket signal, days quiet…). */
  reason: string;
  /** 0..1 strength used for ordering. */
  score: number;
  strength?: 'Strong' | 'Finance ticket only';
  matched?: string[];
  missing?: string[];
  /** Revived only: when they went down and when they came back. */
  from?: number;
  until?: number;
  /** Revived only: 'bought again' / 'upgraded' …, and whether they went down by a downgrade or a cancellation. */
  how?: string;
  downKind?: string;
}

export interface PatternType {
  type: string;
  own: boolean;
  upShare: number;        // share of 90-day upgraders who had it in their 90 days before upgrading
  otherShare: number;     // share of everyone else over the same dates
  lift: number | null;
  inPattern: boolean;
}

export interface NextStepRow {
  path: string[];
  best: string;
  bestRate: number;
  bestUp: number;
  bestN: number;
  others: Array<{ type: string; rate: number }>;
  otherRate: number | null;
  hereNow: string[];
}

export interface QuietReturnRow {
  through: string;
  spells: number;
  share: number;
  laterUpgraded: number;
}

export interface FlowRow {
  steps: string[];
  followed: number;
  upgraded: number;
  rate: number;
  avgDaysToUpgrade: number | null;
  onItNow: string[];
}

export interface LiftRow {
  type: string;
  own: boolean;
  lift: number | null;
  upgradedAfter: number;
  byJourney: Record<string, number>;
  downAfter: number;
  atNow: string[];
  missed2: string[] | null;
}
