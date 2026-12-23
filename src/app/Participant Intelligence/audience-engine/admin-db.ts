// AudienceDb over firebase-admin (Cloud Functions). The admin SDK is method-based, so this needs no
// import: pass admin.firestore().
//
//   const { resolveProfileIds, adminDb } = require('@starlabs/audience-engine');
//   const ids = await resolveProfileIds(adminDb(admin.firestore()), { savedFilterId: id });
import type { AudienceDb, Row } from './db-port';

// The part of firebase-admin's Firestore this uses.
interface AdminQuery {
  where(field: string, op: string, value: unknown): AdminQuery;
  orderBy(field: string): AdminQuery;
  get(): Promise<{ docs: { id: string; data(): any }[] }>;
}
interface AdminCollection extends AdminQuery {
  doc(id: string): { id: string; get(): Promise<{ id: string; exists: boolean; data(): any }> };
}
export interface AdminFirestoreLike {
  collection(path: string): AdminCollection;
}

export function adminDb(firestore: AdminFirestoreLike): AudienceDb {
  const rows = (snap: { docs: { id: string; data(): any }[] }): Row[] => snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  return {
    all: async (c) => rows(await firestore.collection(c).get()),
    where: async (c, clauses, orderBy) => {
      let q: AdminQuery = firestore.collection(c);
      for (const [field, op, value] of clauses) q = q.where(field, op, value);
      if (orderBy) q = q.orderBy(orderBy);
      return rows(await q.get());
    },
    get: async (c, id) => {
      const s = await firestore.collection(c).doc(id).get();
      return s.exists ? { id: s.id, data: s.data() } : null;
    },
    ref: (c, id) => firestore.collection(c).doc(id),
  };
}
