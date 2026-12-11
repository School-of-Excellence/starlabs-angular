/**
 * Participant Progress Details — the extra table filters (operator 2026-12-01): New / Existing users, journey,
 * status (every workshop, not only category-based ones), current challenge, customer status and tag.
 *
 * Applied after filterTableParticipants (engine: category / type / status of category-based workshops) and before the
 * search box. Every filter narrows; within one multi-choice filter a row matches ANY ticked value. They only change
 * what the table shows — never the exports or the metric cards.
 * Pure: the component hands in how to look a person up. Not a component, so the readiness gate asks it for no hooks.
 */

export type TablePeopleFilter = 'all' | 'new' | 'existing';
export type TableStatusFilter = 'all' | 'completed' | 'active' | 'notstarted';

/** The journey filter's value for people with no active journey (new users, mostly). */
export const NO_JOURNEY = '__none__';
/** The tag filter's value for people whose enrolled doc carries no tag. */
export const NO_TAG = '__none__';

export interface TableExtraFilters {
  people: TablePeopleFilter;
  /** Journey ids, or NO_JOURNEY. */
  journeys: readonly string[];
  /** Ignored ('all') for category-based workshops: the engine applies their access-based status. */
  status: TableStatusFilter | string;
  /** The current challenge's index as a string, or 'all'. */
  challenge: string;
  customerStatuses: readonly string[];
  /** Tag names, or NO_TAG. */
  tags: readonly string[];
}

export interface TableRowLookups {
  isNew(profileid: string): boolean;
  journeyOf(profileid: string): string;
  customerStatusOf(profileid: string): string;
  tagsOf(profileid: string): readonly string[];
  /** Progress % as the table shows it. */
  progressOf(row: any): number;
}

const COLLATOR = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export const NO_TABLE_FILTERS: TableExtraFilters = {
  people: 'all', journeys: [], status: 'all', challenge: 'all', customerStatuses: [], tags: [],
};

export function tableFiltersActive(f: TableExtraFilters): number {
  return (f.people !== 'all' ? 1 : 0) + (f.journeys.length ? 1 : 0) + (f.status !== 'all' ? 1 : 0)
    + (f.challenge !== 'all' ? 1 : 0) + (f.customerStatuses.length ? 1 : 0) + (f.tags.length ? 1 : 0);
}

export function applyTableFilters<T extends { profileid?: string; currentChallengeIndex?: number }>(
  rows: readonly T[], f: TableExtraFilters, look: TableRowLookups,
): T[] {
  if (!tableFiltersActive(f)) return rows.slice();
  const journeys = new Set(f.journeys);
  const statuses = new Set(f.customerStatuses);
  const tags = new Set(f.tags);
  const challenge = f.challenge === 'all' ? null : Number(f.challenge);
  return rows.filter(row => {
    const id = row?.profileid || '';
    if (f.people === 'new' && !look.isNew(id)) return false;
    if (f.people === 'existing' && look.isNew(id)) return false;
    if (journeys.size && !journeys.has(look.journeyOf(id) || NO_JOURNEY)) return false;
    if (f.status !== 'all') {
      const pct = look.progressOf(row) || 0;
      if (f.status === 'completed' && pct !== 100) return false;
      if (f.status === 'active' && !(pct > 0 && pct < 100)) return false;
      if (f.status === 'notstarted' && pct !== 0) return false;
    }
    if (challenge !== null && row?.currentChallengeIndex !== challenge) return false;
    if (statuses.size && !statuses.has(look.customerStatusOf(id))) return false;
    if (tags.size) {
      const own = look.tagsOf(id) || [];
      if (!(own.length ? own.some(t => tags.has(t)) : tags.has(NO_TAG))) return false;
    }
    return true;
  });
}

export interface TableFilterOptions {
  /** Journey ids held by the rows; `hasNoJourney` when someone holds none. */
  journeys: string[];
  hasNoJourney: boolean;
  customerStatuses: string[];
  tags: string[];
  hasNoTag: boolean;
}

/** The choices each filter offers: only values someone in the table actually has (the whole table, not the filtered view). */
export function tableFilterOptions(
  rows: readonly { profileid?: string }[], look: TableRowLookups, journeyName: (id: string) => string,
): TableFilterOptions {
  const journeys = new Set<string>();
  const statuses = new Set<string>();
  const tags = new Set<string>();
  let hasNoJourney = false;
  let hasNoTag = false;
  for (const row of rows) {
    const id = row?.profileid || '';
    const j = look.journeyOf(id);
    if (j) journeys.add(j); else hasNoJourney = true;
    const cs = look.customerStatusOf(id);
    if (cs) statuses.add(cs);
    const own = look.tagsOf(id) || [];
    if (own.length) own.forEach(t => tags.add(t)); else hasNoTag = true;
  }
  const byName = (a: string, b: string) => COLLATOR.compare(a, b);
  return {
    journeys: [...journeys].sort((a, b) => byName(journeyName(a) || a, journeyName(b) || b)),
    hasNoJourney,
    customerStatuses: [...statuses].sort(byName),
    tags: [...tags].sort(byName),
    hasNoTag,
  };
}

/** The current-challenge choices: one per workshop challenge, "1. Heading" (a zoom call adds its subheading). */
export function tableChallengeOptions(challenges: readonly any[] | null | undefined): { value: string; label: string }[] {
  return (challenges || []).map((c, i) => {
    const head = String(c?.heading || c?.title || c?.name || '').trim();
    const sub = c?.type === 'zoomcall' ? String(c?.subheading || '').trim() : '';
    const text = [head, sub].filter(Boolean).join(': ') || (c?.type === 'zoomcall' ? 'Zoom call' : 'Challenge');
    return { value: String(i), label: `${i + 1}. ${text}` };
  });
}

/**
 * Rough sizes of the participant workshop (progress) docs, for the dashboard's load-time console line (2026-12-01):
 * the average doc, and how much of it is the copied `detailpage` and the copied `challenges`, plus the whole download.
 * Measured as JSON text on a sample (up to 40 docs) — an estimate of what came over the wire, not an exact byte count.
 * Document references are written as their path (a live reference cannot be turned into JSON). Never throws.
 */
export function progressDocSizes(docs: readonly any[], total = docs.length): string {
  try {
    const sample = docs.slice(0, 40);
    if (!sample.length) return '';
    const len = (v: unknown): number => {
      if (v === undefined) return 0;
      const json = JSON.stringify(v, (_k, x) =>
        x && typeof x === 'object' && typeof x.path === 'string' && 'firestore' in x ? x.path : x);
      return json ? json.length : 0;
    };
    let whole = 0, detail = 0, challenges = 0;
    for (const d of sample) {
      whole += len(d);
      detail += len(d?.detailpage);
      challenges += len(d?.challenges);
    }
    const n = sample.length;
    const kb = (x: number) => `${Math.round(x / n / 1024)} KB`;
    const allMb = (whole / n) * total / (1024 * 1024);
    return `progress doc ~${kb(whole)} (detail page ~${kb(detail)}, challenges ~${kb(challenges)}, rest ~${kb(whole - detail - challenges)})`
      + ` ≈ ${allMb.toFixed(1)} MB for ${total}`;
  } catch {
    return '';
  }
}
