/**
 * Enroll dialog — who can be enrolled, and how the list is searched (operator 2026-12-01).
 *
 * Two sources, merged by profileid (both collections use it as the document id):
 *  - the participant directory (`participant metadata`, via WorkshopAccessService.getParticipantDirectory — read once
 *    per session and cached, so the dialog opens on data that is usually already in memory);
 *  - the still-new users (`new_user_data` without `movedtoexist`), which the dashboard has already read. The old dialog
 *    read `profile_data` only, so new users could not be enrolled from here at all.
 * "New user" follows the dashboard's own rule (isNewUserProfile): a still-new new_user_data doc. For such a person the
 * new_user_data name and email come first, as everywhere else on the dashboard.
 * Anyone already enrolled in the workshop is left out (one enrolment per workshop), and so is anyone with neither a
 * name nor an email (nothing to pick them by).
 * Pure: no Angular, no Firestore. Not a component, so the readiness gate asks this file for no hooks.
 */

export interface DirectoryPerson { id: string; name?: string; email?: string; }

export interface EnrollCandidate {
  id: string;
  name: string;
  email: string;
  /** A still-new user (new_user_data): shown with the "New user" tag. */
  isNew: boolean;
}

export type EnrollWho = 'all' | 'existing' | 'new';

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

/**
 * One collator for every comparison (review 2026-12-01): localeCompare with options builds a new ICU collator on each
 * call, which made sorting a few thousand people block the dialog for about half a second at a time.
 */
const COLLATOR = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/** Everyone from both sources, merged by id and sorted — without the enrolled filter, so it is built only when a source changes. */
export function mergeCandidates(
  directory: readonly DirectoryPerson[] | null | undefined,
  newUsers: Record<string, any> | null | undefined,
): EnrollCandidate[] {
  const nu = newUsers || {};
  const byId = new Map<string, EnrollCandidate>();
  for (const p of directory || []) {
    const id = str(p?.id);
    if (!id || byId.has(id)) continue;
    const n = nu[id];
    const isNew = !!n && typeof n === 'object';
    byId.set(id, {
      id,
      name: (isNew && str(n.name)) || str(p.name),
      email: (isNew && str(n.email)) || str(p.email),
      isNew,
    });
  }
  for (const id of Object.keys(nu)) {
    const n = nu[id];
    if (!id || byId.has(id) || !n || typeof n !== 'object') continue;
    byId.set(id, { id, name: str(n.name), email: str(n.email), isNew: true });
  }
  return sortCandidates([...byId.values()].filter(c => c.name || c.email));
}

/** The merged list without anyone already enrolled (order kept). */
export function withoutEnrolled(list: readonly EnrollCandidate[], enrolled: ReadonlySet<string>): EnrollCandidate[] {
  return list.filter(c => !enrolled.has(c.id));
}

export function buildEnrollCandidates(
  directory: readonly DirectoryPerson[] | null | undefined,
  newUsers: Record<string, any> | null | undefined,
  enrolled: ReadonlySet<string>,
): EnrollCandidate[] {
  return withoutEnrolled(mergeCandidates(directory, newUsers), enrolled);
}

/** By name, A→Z (the email when there is no name); people with no name go last. */
export function sortCandidates(list: EnrollCandidate[]): EnrollCandidate[] {
  return [...list].sort((a, b) => {
    if (!a.name !== !b.name) return a.name ? -1 : 1;
    return COLLATOR.compare(a.name || a.email, b.name || b.email);
  });
}

/** Every word of the search must be in the name or the email (any case). An empty search matches everyone. */
export function matchesEnrollSearch(c: EnrollCandidate, term: string): boolean {
  const words = (term || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${c.name}\n${c.email}`.toLowerCase();
  return words.every(w => hay.includes(w));
}

export function matchesEnrollWho(c: EnrollCandidate, who: EnrollWho): boolean {
  return who === 'all' || (who === 'new' ? c.isNew : !c.isNew);
}

/** Up to `limit` matches, and how many there are in all (the dialog draws only the first ones). */
export function searchCandidates(
  list: readonly EnrollCandidate[], term: string, who: EnrollWho, limit: number,
): { shown: EnrollCandidate[]; total: number } {
  const shown: EnrollCandidate[] = [];
  let total = 0;
  for (const c of list) {
    if (!matchesEnrollWho(c, who) || !matchesEnrollSearch(c, term)) continue;
    total++;
    if (shown.length < limit) shown.push(c);
  }
  return { shown, total };
}

/** Two letters for the avatar. */
export function candidateInitials(c: EnrollCandidate): string {
  const parts = (c.name || c.email).split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return (first + last).toUpperCase();
}

/** Split into chunks of `size` (Firestore `in` takes 30 values; a write batch takes 500 writes). */
export function chunk<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
