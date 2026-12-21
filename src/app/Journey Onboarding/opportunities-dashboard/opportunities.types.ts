/**
 * Opportunities Dashboard — shared types.
 *
 * Every number on the screen is a count over these normalised records, so a figure can always be
 * traced back to the people (and the source documents) behind it. No model, no AI.
 */

export type JourneyGroup = 'uP!' | 'CPM' | 'LYL' | 'BIG' | 'Other';
export const JOURNEY_FILTERS: Array<'All' | JourneyGroup> = ['All', 'uP!', 'CPM', 'LYL', 'BIG'];

export type PersonStatus = 'Active' | 'Not active' | 'Locked' | 'Defaulted' | 'Discontinued';
export const STATUS_ORDER: PersonStatus[] = ['Active', 'Not active', 'Locked', 'Defaulted', 'Discontinued'];

/** One participant on the roster (`participant metadata`). */
export interface Person {
  pid: string;
  name: string;
  journeyName: string;
  journey: JourneyGroup;
  status: PersonStatus;
  entered: number | null;      // purchase / subscription start (ms)
  phone10: string;             // last 10 digits, for MyOperator matching
  coachIds: string[];
  dob: number | null;
  financeStatus: string;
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

export type BoxKey = 'up' | 'down' | 'quiet' | 'noplan' | 'live';

export interface GroupMember {
  pid: string;
  /** Why they are in the box, in words (pattern match, ticket signal, days quiet…). */
  reason: string;
  /** 0..1 strength used for ordering. */
  score: number;
  strength?: 'Strong' | 'Finance ticket only';
  matched?: string[];
  missing?: string[];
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
