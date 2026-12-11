// audience-engine.unit.spec.ts — the engine's public entry point: a filter in, profile ids out.
//
// Runs against an in-memory AudienceDb (no Firestore, no Angular DI), the same interface webDb and
// adminDb implement. The fake records which collections were read, so the tests can also pin that a
// filter loads only the data it needs.
import { AudienceDb, Clause, Row } from './db-port';
import { AudienceError, filterFromPartial, getContacts, resolveAudience, resolveProfileIds } from './resolve';
import { requiredLoads } from './context';
import { emptyFilter, ReferenceData } from './model';

type Store = Record<string, Row[]>;

// A Firestore stand-in: ==, in, array-contains and orderBy (which, like Firestore, drops docs that
// lack the field). Document references are { __ref: 'collection/id', id }.
function fakeDb(store: Store): AudienceDb & { reads: string[] } {
  const reads: string[] = [];
  const same = (a: any, b: any) => (a && typeof a === 'object' && b && typeof b === 'object' ? a.id === b.id : a === b);
  const match = (d: Row, [field, op, value]: Clause): boolean => {
    const v = d.data[field];
    if (op === '==') return same(v, value) || (value === null && v == null);
    if (op === 'in') return (value as unknown[]).some((x) => same(v, x));
    if (op === 'array-contains') return Array.isArray(v) && v.includes(value);
    throw new Error(`fake db: ${op} not supported`);
  };
  return {
    reads,
    all: async (c) => {
      reads.push(c);
      return store[c] ?? [];
    },
    where: async (c, clauses, orderBy) => {
      reads.push(c);
      let rows = (store[c] ?? []).filter((d) => clauses.every((cl) => match(d, cl)));
      if (orderBy) rows = rows.filter((d) => d.data[orderBy] !== undefined).sort((a, b) => String(a.data[orderBy]).localeCompare(String(b.data[orderBy])));
      return rows;
    },
    get: async (c, id) => {
      reads.push(c);
      return (store[c] ?? []).find((d) => d.id === id) ?? null;
    },
    ref: (c, id) => ({ __ref: `${c}/${id}`, id }),
  };
}

const person = (id: string, extra: Record<string, unknown> = {}): Row => ({ id, data: { profileid: id, name: `Name ${id}`, customerstatus: 'active', ...extra } });
const ref = (c: string, id: string) => ({ __ref: `${c}/${id}`, id });

function world(): Store {
  return {
    'participant metadata': [
      person('p1', { email: 'p1@example.com', phonenumber: 9876543210, countryCode: '+91' }),
      person('p2', { customerstatus: 'non active' }),
      person('p3', { customerstatus: 'discontinued', productevent: { prod: ['e1'] } }),
      { id: 'noname', data: { profileid: 'noname', customerstatus: 'active' } }, // no name: never listed
    ],
    'event collection': [{ id: 'e1', data: { name: 'Breakthrough', start_date: '2026-11-01' } }],
    'event participation request': [
      { id: 'r1', data: { eventref: ref('event collection', 'e1'), profileid: 'p1', status: 'approved' } },
      { id: 'r2', data: { eventref: ref('event collection', 'e1'), profileid: 'p2', status: 'requested' } },
    ],
    'queue generation': [{ id: 'q1', data: { queuename: 'Clarity queue', stages: ['Intake', 'Completed'] } }],
    queue_token: [
      { id: 't1', data: { stagestatus: 'Approved', tokenstatus: 'Active', queueref: ref('queue generation', 'q1'), profile_id: 'p2', currentstage: 'Intake' } },
      { id: 't2', data: { stagestatus: 'Approved', tokenstatus: 'Active', queueref: ref('queue generation', 'q1'), profile_id: 'p3', currentstage: 'Completed' } },
    ],
    searchquery: [
      { id: 'sf1', data: { docid: 'sf1', label: 'Active people', customerstatus: ['active'], pifilter: {} } },
      { id: 'sf2', data: { docid: 'sf2', label: 'Gone', customerstatus: ['active'], isdeleted: true } },
    ],
  };
}

describe('audience engine: filter in, profile ids out', () => {
  describe('partial filters (no saved filter needed)', () => {
    it('an empty filter selects every named participant', async () => {
      expect(await resolveProfileIds(fakeDb(world()), {})).toEqual(['p1', 'p2', 'p3']);
    });

    it('a key that is left out is no condition; a given key narrows', async () => {
      expect(await resolveProfileIds(fakeDb(world()), { customerstatus: ['active'] })).toEqual(['p1']);
      expect(await resolveProfileIds(fakeDb(world()), { customerstatus: ['active', 'non active'] })).toEqual(['p1', 'p2']);
    });

    it('exclude works without the rest of the filter', async () => {
      expect(await resolveProfileIds(fakeDb(world()), { exclude: { customerstatus: ['active'] } })).toEqual(['p2', 'p3']);
    });

    it('nested objects merge over their defaults', () => {
      const f = filterFromPartial({ subscription: { from: '2026-01-01' } as any });
      expect(f.subscription).toEqual({ relation: 'startBetween', from: '2026-01-01', to: null });
      expect(f.events).toEqual([]);
    });

    it('an unknown field is an error, never ignored', async () => {
      await expectAsync(resolveProfileIds(fakeDb(world()), { custmerstatus: ['active'] } as any)).toBeRejectedWith(
        jasmine.objectContaining({ code: 'unknown-field', details: ['custmerstatus'] })
      );
      expect(() => filterFromPartial({ exclude: { nope: ['x'] } } as any)).toThrowMatching((e) => e instanceof AudienceError && e.code === 'unknown-field');
    });

    it('a list given as a single value is an error', () => {
      expect(() => filterFromPartial({ customerstatus: 'active' } as any)).toThrowMatching((e) => e instanceof AudienceError && e.code === 'bad-value');
    });
  });

  describe('saved filters', () => {
    it('reads a saved filter by id', async () => {
      expect(await resolveProfileIds(fakeDb(world()), { savedFilterId: 'sf1' })).toEqual(['p1']);
    });

    it('takes a saved filter doc already read', async () => {
      expect(await resolveProfileIds(fakeDb(world()), { savedFilter: { customerstatus: ['non active'] } })).toEqual(['p2']);
    });

    it('a missing or deleted saved filter is an error', async () => {
      await expectAsync(resolveProfileIds(fakeDb(world()), { savedFilterId: 'nope' })).toBeRejectedWith(jasmine.objectContaining({ code: 'saved-filter-not-found' }));
      await expectAsync(resolveProfileIds(fakeDb(world()), { savedFilterId: 'sf2' })).toBeRejectedWith(jasmine.objectContaining({ code: 'saved-filter-deleted' }));
    });
  });

  describe('it loads what the filter needs, by itself', () => {
    it('Attended reads productevent only: no event requests are loaded', async () => {
      const db = fakeDb(world());
      expect(await resolveProfileIds(db, { events: ['e1'] })).toEqual(['p3']);
      expect(db.reads).not.toContain('event participation request');
      expect(db.reads).not.toContain('queue_token');
    });

    it('Confirmed / Requested load the event requests themselves', async () => {
      const db = fakeDb(world());
      expect(await resolveProfileIds(db, { events: ['e1'], eventStatus: 'confirmed' })).toEqual(['p1']);
      expect(db.reads).toContain('event participation request');
      expect(await resolveProfileIds(fakeDb(world()), { events: ['e1'], eventStatus: 'requested' })).toEqual(['p2']);
    });

    it('queues load their tokens themselves: live vs completed', async () => {
      expect(await resolveProfileIds(fakeDb(world()), { queues: ['q1'], queueStatus: 'live' })).toEqual(['p2']);
      expect(await resolveProfileIds(fakeDb(world()), { queues: ['q1'] })).toEqual(['p3']);
    });

    it('requiredLoads names the data each part needs', () => {
      const ref = { events: [{ id: 'e1', name: 'X', date: null }], queues: [] } as unknown as ReferenceData;
      expect(requiredLoads({ ...emptyFilter(), events: ['e1'] }, ref)).toEqual({ eventIds: [], queues: false, productSubscription: false });
      expect(requiredLoads({ ...emptyFilter(), events: ['e1'], eventStatus: 'confirmed' }, ref).eventIds).toEqual(['e1']);
      expect(requiredLoads({ ...emptyFilter(), queues: ['q1'] }, ref).queues).toBeTrue();
    });
  });

  describe('result', () => {
    it('carries the count, the engine version and a signature', async () => {
      const r = await resolveAudience(fakeDb(world()), { customerstatus: ['active', 'non active'] });
      expect(r.profileIds).toEqual(['p1', 'p2']);
      expect(r.count).toBe(2);
      expect(r.engineVersion).toMatch(/^\d+\.\d+\.\d+$/);
      expect(r.signature).toBe((await resolveAudience(fakeDb(world()), { savedFilter: { customerstatus: ['active', 'non active'] } })).signature);
      expect(r.notApplied).toEqual([]);
    });

    it('a part that cannot be applied is reported, and resolveProfileIds refuses it', async () => {
      // Stage only applies to Live queues; on Completed it is left out, so the list would be wider
      const partial = { queues: ['q1'], queuestages: ['Intake'] };
      expect((await resolveAudience(fakeDb(world()), partial)).notApplied).toEqual(['queuestages']);
      await expectAsync(resolveProfileIds(fakeDb(world()), partial)).toBeRejectedWith(jasmine.objectContaining({ code: 'not-applied', details: ['queuestages'] }));
    });
  });
  describe('getContacts (the one call for sending)', () => {
    it('returns profileid, name, email, number, countrycode for the saved filter, with one participant metadata read', async () => {
      const db = fakeDb(world());
      expect(await getContacts(db, 'sf1')).toEqual([{ profileid: 'p1', name: 'Name p1', email: 'p1@example.com', number: '9876543210', countrycode: '+91' }]);
      expect(db.reads.filter((c) => c === 'participant metadata').length).toBe(1);
    });

    it('leaves out people on delivery hold (profile_data or new_user_data)', async () => {
      const w = world();
      w['searchquery'].push({ id: 'all', data: { docid: 'all', pifilter: {} } });
      w['profile_data'] = [{ id: 'p1', data: { deliveryonhold: true } }, { id: 'p2', data: { deliveryonhold: false } }];
      w['new_user_data'] = [{ id: 'nu1', data: { deliveryonhold: true, profileid: 'p3' } }];
      expect((await getContacts(fakeDb(w), 'all')).map((c) => c.profileid)).toEqual(['p2']);
    });

    it("missing contact fields are ''", async () => {
      const w = world();
      w['searchquery'].push({ id: 'na', data: { docid: 'na', customerstatus: ['non active'], pifilter: {} } });
      expect(await getContacts(fakeDb(w), 'na')).toEqual([{ profileid: 'p2', name: 'Name p2', email: '', number: '', countrycode: '' }]);
    });

    it('a missing saved filter is an error', async () => {
      await expectAsync(getContacts(fakeDb(world()), 'nope')).toBeRejectedWith(jasmine.objectContaining({ code: 'saved-filter-not-found' }));
    });
  });
});
