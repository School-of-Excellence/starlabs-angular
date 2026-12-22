/**
 * Workshop Dashboard Access — the pure rules.
 *
 * Who may open a workshop dashboard at all is decided by the route config for
 * `/workshop_dashboard` (authGuard), not here. Past that gate (operator 2026-12-02):
 *
 *  1. **Open to everyone who opens a dashboard** — OPEN_DASHBOARD_KEYS: Export,
 *     Participant progress, All Assignments, All Forms, All VideoAsk. No list, no
 *     tick; nobody is locked out of a dashboard any more.
 *  2. **Global lists** (one document, shared by every workshop). Someone on the
 *     dashboard-admin list can do everything on every workshop dashboard except
 *     Clear; the clear list gives Clear on every dashboard; the other two lists
 *     gate the workshop editor and the new-users screen.
 *  3. **Per-workshop grants** (one document per workshop, same id as the
 *     workshop). A person gets exactly the GRANTABLE actions ticked for them —
 *     Send communication, Q & A, Diagnose, Enroll, Move to next step, Extend.
 *     A stored tick for an open action is ignored, and dropped the next time the
 *     grants are saved. Move to next step was split out of Participant progress on
 *     2026-12-02: viewing progress is open, moving someone on changes their data.
 *
 * **Clear comes only from the shared clear list** (operator 2026-12-02), which is
 * kept by hand in the shared document — no screen edits it. Full dashboard access
 * does not include it, and it is not a tick: a Clear tick stored on a workshop
 * (allowed 2026-11-12 → 2026-12-01) gives nothing and is dropped on the next save.
 *
 * The grantable actions and the editor stay closed by default: an empty list
 * gives them to nobody. There is no built-in account and no hard-coded id
 * anywhere in here — every answer comes from the two documents these screens read.
 *
 * Partial dashboard access (2026-12-01) was replaced by the open actions on
 * 2026-12-02 and no longer exists.
 *
 * No Firestore reads live here on purpose: everything below is a pure function
 * so the rules can be unit-tested without a database.
 */

export type WorkshopAccessKey =
  | 'sendcommunication'
  | 'qanda'
  | 'diagnose'
  | 'clear'
  | 'enroll'
  | 'movenext'
  | 'export'
  | 'extend'
  | 'participantprogress'
  | 'allassignments'
  | 'allforms'
  | 'allvideoask';

export interface WorkshopAccessKeyDef {
  key: WorkshopAccessKey;
  label: string;
  /** One line shown under the tick — what the person can actually do. */
  help: string;
  /** Evergreen workshops only. */
  evergreenOnly?: boolean;
}

/** The order these appear in the editor and in the dashboard's own access summary. */
export const WORKSHOP_ACCESS_KEYS: WorkshopAccessKeyDef[] = [
  {
    key: 'sendcommunication',
    label: 'Send communication',
    help: 'The Communication button in the dashboard header and the email, WhatsApp and notification actions in the side panel.',
  },
  { key: 'qanda', label: 'Q & A', help: 'Open the questions and answers of this workshop.' },
  { key: 'diagnose', label: 'Diagnose', help: 'Check why a profile can or cannot enroll in this workshop.' },
  { key: 'clear', label: 'Clear', help: 'Clear this workshop’s participant progress.' },
  { key: 'enroll', label: 'Enroll', help: 'Enroll someone into this workshop by hand.' },
  {
    key: 'movenext',
    label: 'Move to next step',
    help: 'The Move next button in the participant progress list: moves a participant on to their next step.',
  },
  {
    key: 'export',
    label: 'Export',
    help: 'Download the people in the side panel, the participant progress list and the forms sheet.',
  },
  {
    key: 'extend',
    label: 'Extend workshop access',
    help: 'Give a participant more days after they finish. Evergreen workshops only.',
    evergreenOnly: true,
  },
  {
    key: 'participantprogress',
    label: 'Participant progress',
    help: 'The participant progress list, and opening a participant from it to see their data.',
  },
  { key: 'allassignments', label: 'All Assignments', help: 'Expand and read every assignment submission.' },
  { key: 'allforms', label: 'All Forms', help: 'Expand and read every form submission.' },
  { key: 'allvideoask', label: 'All VideoAsk', help: 'Expand and play every VideoAsk reply.' },
];

export const WORKSHOP_ACCESS_KEY_SET: ReadonlySet<string> =
  new Set(WORKSHOP_ACCESS_KEYS.map(k => k.key));

/**
 * Open to everyone who can open a dashboard (operator 2026-12-02): reading and exporting. Never ticked, never
 * stored — the route config for the dashboard is the only gate in front of them.
 */
export const OPEN_DASHBOARD_KEYS: readonly WorkshopAccessKey[] = ['export', 'participantprogress', 'allassignments', 'allforms', 'allvideoask'];
const OPEN_DASHBOARD_SET: ReadonlySet<string> = new Set(OPEN_DASHBOARD_KEYS);

/** Given only by the shared clear list (operator 2026-12-02): never open, never ticked, never part of full access. */
export const CLEAR_LIST_ONLY_KEYS: readonly WorkshopAccessKey[] = ['clear'];
const CLEAR_LIST_ONLY_SET: ReadonlySet<string> = new Set(CLEAR_LIST_ONLY_KEYS);

/** What "This workshop" can tick for a person, in the editor's order: the actions that change something, except Clear. */
export const GRANTABLE_ACCESS_KEYS: WorkshopAccessKeyDef[] =
  WORKSHOP_ACCESS_KEYS.filter(k => !OPEN_DASHBOARD_SET.has(k.key) && !CLEAR_LIST_ONLY_SET.has(k.key));
export const GRANTABLE_ACCESS_KEY_SET: ReadonlySet<string> = new Set(GRANTABLE_ACCESS_KEYS.map(k => k.key));

export function accessLabel(key: string): string {
  return WORKSHOP_ACCESS_KEYS.find(k => k.key === key)?.label || key;
}

/** The three global lists, as stored in the one shared document... */
export interface WorkshopAdminLists {
  /** Everything, on every workshop dashboard. */
  dashboardAdmins: string[];
  /** May create, edit, duplicate a workshop and flip its switches. */
  editAccess: string[];
  /** May open the new users screen. */
  newUsersAccess: string[];
  /** The only way to Clear, on every dashboard. Kept by hand in the shared document: the editor never writes it. */
  clearWorkshop: string[];
}

export const EMPTY_ADMIN_LISTS: WorkshopAdminLists = {
  dashboardAdmins: [],
  editAccess: [],
  newUsersAccess: [],
  clearWorkshop: [],
};

/** profileid → the actions ticked for that person on one workshop. */
export type WorkshopAccessGrants = Record<string, WorkshopAccessKey[]>;

function asIdList(value: any): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of value) {
    const id = (v ?? '').toString().trim();
    if (id && !seen.has(id)) { seen.add(id); out.push(id); }
  }
  return out;
}

/** Read the shared document defensively — any field may be missing or the wrong shape. */
export function readAdminLists(data: any): WorkshopAdminLists {
  return {
    dashboardAdmins: asIdList(data?.workshopdashboardadmin),
    editAccess: asIdList(data?.workshopeditaccess),
    newUsersAccess: asIdList(data?.workshopnewusersaccess),
    clearWorkshop: asIdList(data?.clearworkshop),
  };
}

/**
 * Read one workshop's grants, dropping unknown actions, the open actions (stored before 2026-12-02, when they were
 * still ticks — everyone has them now), Clear (the clear list only, since 2026-12-02) and people left with nothing.
 */
export function readGrants(data: any): WorkshopAccessGrants {
  const raw = data?.dashboardaccess;
  const out: WorkshopAccessGrants = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const profileid of Object.keys(raw)) {
    const keys = asIdList(raw[profileid]).filter(k => GRANTABLE_ACCESS_KEY_SET.has(k)) as WorkshopAccessKey[];
    if (keys.length) out[profileid] = keys;
  }
  return out;
}

/** Same order as the editor, so a saved document reads the same way twice. Only the grantable actions are kept. */
export function normaliseGrants(grants: WorkshopAccessGrants): WorkshopAccessGrants {
  const out: WorkshopAccessGrants = {};
  for (const profileid of Object.keys(grants || {}).sort()) {
    const set = new Set(grants[profileid] || []);
    const keys = GRANTABLE_ACCESS_KEYS.filter(k => set.has(k.key)).map(k => k.key);
    if (keys.length) out[profileid] = keys;
  }
  return out;
}

/**
 * One person's permissions on one workshop dashboard.
 *
 * `enforced` is false while nobody is a dashboard admin — the screen then behaves
 * exactly as it did before this feature existed.
 */
export class WorkshopAccess {
  readonly profileId: string;
  private readonly granted: ReadonlySet<string>;
  readonly admins: readonly string[];
  private readonly clearList: readonly string[];

  constructor(profileId: string | null | undefined, grants: WorkshopAccessGrants, admins: string[], clearList: string[] = []) {
    this.profileId = (profileId || '').toString();
    this.admins = admins || [];
    this.clearList = clearList || [];
    this.granted = new Set(this.profileId ? (grants?.[this.profileId] || []) : []);
  }

  /** Everything on this dashboard except Clear, on every workshop. Only the picked people. */
  get isAdmin(): boolean {
    return !!this.profileId && this.admins.includes(this.profileId);
  }

  /**
   * On the shared clear list itself: Clear (2026-12-02) and Manage tag in the side-panel person menu (2026-11-19).
   * The list alone — full dashboard access does not give either, and no workshop tick does.
   */
  inClearList(): boolean {
    return !!this.profileId && this.clearList.includes(this.profileId);
  }

  can(key: WorkshopAccessKey): boolean {
    // Clear: only the shared clear list — never full dashboard access, never a workshop tick (2026-12-02).
    if (key === 'clear') return this.inClearList();
    // Reading and exporting: everyone who got past the dashboard's route config (2026-12-02).
    if (OPEN_DASHBOARD_SET.has(key)) return true;
    if (this.isAdmin) return true;
    return this.granted.has(key);
  }

  /** Everything this person may do on this dashboard. */
  get keys(): WorkshopAccessKey[] {
    return WORKSHOP_ACCESS_KEYS.filter(k => this.can(k.key)).map(k => k.key);
  }

  /** Some, but not all, of the dashboard: everyone who is not on the full list. */
  get isPartial(): boolean { return !this.isAdmin; }
}

/**
 * What every screen starts from until the real answer is read (and what it keeps if that read fails): the open
 * actions only — nothing that changes data.
 */
export const NO_ACCESS = new WorkshopAccess(null, {}, []);

/** Create, edit, duplicate a workshop and flip its switches. Only the people picked. */
export function canEditWorkshops(profileId: string | null | undefined, lists: WorkshopAdminLists): boolean {
  return !!profileId && (lists?.editAccess || []).includes(profileId);
}

/** Open the new users screen. Only the people picked. */
export function canOpenNewUsers(profileId: string | null | undefined, lists: WorkshopAdminLists): boolean {
  return !!profileId && (lists?.newUsersAccess || []).includes(profileId);
}

/**
 * "Scheduled" on the workshops screen: the WhatsApp messages that still go out, and cancelling one. Anyone picked for something on every
 * workshop: full dashboard access, editing, or the new users screen (where messages are sent from).
 */
export function canSeeScheduled(profileId: string | null | undefined, lists: WorkshopAdminLists): boolean {
  return !!profileId && [lists?.dashboardAdmins, lists?.editAccess, lists?.newUsersAccess].some(list => (list || []).includes(profileId));
}

/**
 * "Communication" in the app bar's gear menu: only the people listed in the shared document (operator 2026-12-21). Kept by hand
 * there, like the clear list; no editor writes it.
 */
export function canSeeCommunication(profileId: string | null | undefined, adminDoc: any): boolean {
  return !!profileId && asIdList(adminDoc?.workshopcommunication).includes(profileId);
}
