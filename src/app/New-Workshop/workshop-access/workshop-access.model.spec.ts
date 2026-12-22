import {
  WorkshopAccess, readAdminLists, readGrants, normaliseGrants, EMPTY_ADMIN_LISTS, NO_ACCESS, WORKSHOP_ACCESS_KEYS,
  OPEN_DASHBOARD_KEYS, GRANTABLE_ACCESS_KEYS, CLEAR_LIST_ONLY_KEYS, WorkshopAccessKey, canSeeCommunication, canSeeScheduled,
} from './workshop-access.model';

const OPEN: WorkshopAccessKey[] = ['export', 'participantprogress', 'allassignments', 'allforms', 'allvideoask'];
const GRANTABLE: WorkshopAccessKey[] = ['sendcommunication', 'qanda', 'diagnose', 'enroll', 'movenext', 'extend'];

/**
 * Open reading, ticked actions (operator 2026-12-02): past the dashboard's route config, everyone reads and exports;
 * only the actions that change something come from Full dashboard access or this workshop's ticks.
 */
describe('WorkshopAccess — open reading, ticked actions', () => {
  it('splits every action into the five open ones, the six that are ticked, and Clear (the list only)', () => {
    expect([...OPEN_DASHBOARD_KEYS]).toEqual(OPEN);
    expect(GRANTABLE_ACCESS_KEYS.map(k => k.key)).toEqual(GRANTABLE);
    expect([...CLEAR_LIST_ONLY_KEYS]).toEqual(['clear']);
    expect([...OPEN, ...GRANTABLE, 'clear'].sort()).toEqual(WORKSHOP_ACCESS_KEYS.map(k => k.key).sort());
  });

  it('someone on no list and with no tick reads and exports, and nothing more', () => {
    for (const a of [new WorkshopAccess('stranger', { other: ['qanda'] }, ['admin']), NO_ACCESS, new WorkshopAccess(null, {}, [])]) {
      for (const k of OPEN) expect(a.can(k)).withContext(`open ${k}`).toBeTrue();
      for (const k of GRANTABLE) expect(a.can(k)).withContext(`ticked ${k}`).toBeFalse();
      expect(a.can('clear')).toBeFalse();
      expect(a.keys).toEqual(OPEN);
    }
  });

  it("a tick gives that action on this workshop, and only that one", () => {
    const a = new WorkshopAccess('p1', { p1: ['qanda'] }, []);
    expect(a.can('qanda')).toBeTrue();
    for (const k of GRANTABLE.filter(k => k !== 'qanda')) expect(a.can(k)).withContext(k).toBeFalse();
    expect(a.keys).toEqual(['qanda', ...OPEN]);
  });

  it('Move to next step is its own tick: viewing progress is open, moving someone on is not', () => {
    const viewer = new WorkshopAccess('p1', { p1: ['participantprogress'] }, []);   // an old Participant progress tick
    expect(viewer.can('participantprogress')).toBeTrue();
    expect(viewer.can('movenext')).withContext('the old tick does not carry Move next').toBeFalse();
    const mover = new WorkshopAccess('p2', { p2: ['movenext'] }, []);
    expect(mover.can('movenext')).toBeTrue();
    expect(mover.can('enroll')).toBeFalse();
    expect(new WorkshopAccess('admin', {}, ['admin']).can('movenext')).withContext('full access includes it').toBeTrue();
    expect(readGrants({ dashboardaccess: { p1: ['participantprogress'], p2: ['movenext'] } })).toEqual({ p2: ['movenext'] });
  });

  it('full dashboard access gives every action except Clear', () => {
    const a = new WorkshopAccess('admin', {}, ['admin']);
    for (const k of [...OPEN, ...GRANTABLE].filter(k => k !== 'clear')) expect(a.can(k)).withContext(k).toBeTrue();
    expect(a.can('clear')).toBeFalse();
  });

  it('"Limited access" is everyone who is not on the full list', () => {
    expect(new WorkshopAccess('p1', {}, ['admin']).isPartial).toBeTrue();
    expect(new WorkshopAccess('p1', { p1: ['enroll'] }, ['admin']).isPartial).toBeTrue();
    expect(new WorkshopAccess('admin', {}, ['admin']).isPartial).toBeFalse();
  });

  it('a stored tick for an open action is ignored when read, and dropped when saved', () => {
    const stored = { dashboardaccess: { a: ['export', 'qanda', 'allforms', 'clear'], b: ['export', 'participantprogress'], c: ['nonsense', 'enroll'], d: ['clear'] } };
    // b had only open actions, d only a Clear tick (the list only since 2026-12-02): both gone.
    expect(readGrants(stored)).toEqual({ a: ['qanda'], c: ['enroll'] });
    expect(normaliseGrants({ z: ['allvideoask', 'extend', 'sendcommunication', 'clear'], y: ['export'] } as any))
      .toEqual({ z: ['sendcommunication', 'extend'] });
  });

  it('a Partial list left in the shared document (2026-12-01) gives nothing', () => {
    const lists: any = readAdminLists({ workshopdashboardadmin: ['admin'], workshopdashboardpartial: ['p1'] });
    expect(lists.partialDashboard).toBeUndefined();
    const a = new WorkshopAccess('p1', {}, lists.dashboardAdmins, lists.clearWorkshop);
    expect(a.isAdmin).toBeFalse();
    for (const k of GRANTABLE) expect(a.can(k)).withContext(k).toBeFalse();
  });
});

/**
 * Clear (operator 2026-12-02): ONLY the shared clear list gives it — kept by hand in the shared document. Full
 * dashboard access does not, and a workshop's Clear tick (allowed 2026-11-12 → 2026-12-01) no longer does either.
 * Everyone can open every dashboard, so the list means Clear on every dashboard.
 */
describe('WorkshopAccess — Clear', () => {
  const admins = ['admin', 'adminClear'];
  const clearList = ['adminClear', 'listOnly', 'grantedOther'];
  const grants: any = { ticked: ['qanda', 'clear'], grantedOther: ['export'], plain: ['qanda'] };
  const access = (id: string) => new WorkshopAccess(id, grants, admins, clearList);

  it('full dashboard access alone does not give Clear, but still gives everything else', () => {
    const a = access('admin');
    expect(a.can('clear')).toBe(false);
    expect(a.can('enroll')).toBe(true);
    expect(a.can('diagnose')).toBe(true);
    expect(a.keys).not.toContain('clear');
  });

  it('the clear list gives Clear to a full-access person', () => {
    expect(access('adminClear').can('clear')).toBe(true);
    expect(access('adminClear').keys).toContain('clear');
  });

  it("a Clear tick stored on this workshop gives nothing (the list only, 2026-12-02)", () => {
    const a = access('ticked');
    expect(a.can('clear')).toBe(false);
    expect(a.can('qanda')).toBe(true);
    expect(a.keys).toEqual(['qanda', ...OPEN]);
  });

  it('the clear list gives Clear on top of what the person has', () => {
    const a = access('grantedOther');
    expect(a.can('clear')).toBe(true);
    expect(a.can('export')).toBe(true);
    expect(a.can('enroll')).toBe(false);
  });

  it('the clear list alone gives Clear and the open actions, nothing else', () => {
    const a = access('listOnly');
    expect(a.can('clear')).toBe(true);
    expect(a.keys).toEqual(['clear', ...OPEN]);
  });

  it('nobody else gets Clear', () => {
    expect(access('plain').can('clear')).toBe(false);
    expect(access('stranger').can('clear')).toBe(false);
    expect(new WorkshopAccess(null, grants, admins, clearList).can('clear')).toBe(false);
    expect(new WorkshopAccess('adminClear', grants, admins).can('clear')).toBe(false);   // no list passed
  });

  it('reads the clear list from the shared document, defensively', () => {
    expect(readAdminLists({ clearworkshop: ['a', ' a ', '', 'b'] }).clearWorkshop).toEqual(['a', 'b']);
    expect(readAdminLists({ clearworkshop: 'a' }).clearWorkshop).toEqual([]);
    expect(readAdminLists(null).clearWorkshop).toEqual([]);
    expect(EMPTY_ADMIN_LISTS.clearWorkshop).toEqual([]);
  });
});

/**
 * Manage tag (operator 2026-11-19): the side-panel person menu's Manage tag is for the shared clear list ONLY.
 * Like can('clear') since 2026-12-02: no workshop tick gives it, and neither does full dashboard access.
 */
describe('WorkshopAccess — inClearList (Manage tag)', () => {
  const admins = ['admin', 'adminClear'];
  const clearList = ['adminClear', 'listOnly'];
  const grants: any = { ticked: ['qanda', 'clear'], adminClear: ['export'] };
  const access = (id: string | null) => new WorkshopAccess(id, grants, admins, clearList);

  it('is true for someone on the clear list', () => {
    expect(access('adminClear').inClearList()).toBe(true);
    expect(access('listOnly').inClearList()).toBe(true);   // the list alone, with no tick and no full access
  });

  it("is false for someone with only a stored Clear tick on this workshop — and so is can('clear')", () => {
    const a = access('ticked');
    expect(a.can('clear')).toBe(false);
    expect(a.inClearList()).toBe(false);
  });

  it('is false for full dashboard access without the list, and for anyone else', () => {
    expect(access('admin').inClearList()).toBe(false);
    expect(access('stranger').inClearList()).toBe(false);
    expect(new WorkshopAccess('adminClear', grants, admins).inClearList()).toBe(false);   // no list passed
  });

  it('is false with no signed-in profile, even when the list has a blank entry', () => {
    expect(access(null).inClearList()).toBe(false);
    expect(new WorkshopAccess('', grants, admins, ['', 'adminClear']).inClearList()).toBe(false);
    expect(new WorkshopAccess(undefined, grants, admins, ['']).inClearList()).toBe(false);
    expect(NO_ACCESS.inClearList()).toBe(false);
  });

  it('is not a grantable action: no Dashboard Access tick exists for it', () => {
    expect(WORKSHOP_ACCESS_KEYS.some(k => /tag/i.test(k.key) || /tag/i.test(k.label))).toBe(false);
  });
});

/** "Communication" in the app bar's gear menu (operator 2026-12-21): the people listed, nobody else, whatever else they may do. */
describe('canSeeCommunication', () => {
  it('only the people in the list', () => {
    const lists = ({ workshopcommunication: ['a', ' b ', ''], workshopdashboardadmin: ['admin'], workshopeditaccess: ['admin'] });
    expect(['a', 'b', 'admin', '', null, undefined].map(id => canSeeCommunication(id, lists))).toEqual([true, true, false, false, false, false]);
  });
  it('nobody without a list, or with one that is not a list', () => {
    for (const data of [null, {}, { workshopcommunication: 'a' }]) expect(canSeeCommunication('a', data)).toBeFalse();
  });
});

/** "Scheduled" on the workshops screen (operator 2026-12-22): anyone picked for something on every workshop. */
describe('canSeeScheduled', () => {
  const lists = { dashboardAdmins: ['full'], editAccess: ['editor'], newUsersAccess: ['users'], clearWorkshop: ['clear'] };
  it('full dashboard access, editing or the new users screen; Clear alone is not enough', () => {
    expect(['full', 'editor', 'users', 'clear', 'stranger'].map(id => canSeeScheduled(id, lists))).toEqual([true, true, true, false, false]);
  });
  it('nobody without a signed-in profile or without lists', () => {
    for (const id of ['', null, undefined]) expect(canSeeScheduled(id, { ...lists, editAccess: [''] })).toBeFalse();
    expect(canSeeScheduled('full', EMPTY_ADMIN_LISTS)).toBeFalse();
    expect(canSeeScheduled('full', null as any)).toBeFalse();
  });
});
