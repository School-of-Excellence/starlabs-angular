// AudienceDb over @angular/fire (the modular web SDK), for using the audience engine in Angular:
//
//   const ids = await resolveProfileIds(webDb(this.firestore), { savedFilterId: id });
//
// Lives outside audience-engine/ because it imports Firebase; the engine itself must not.
import { Firestore, WhereFilterOp, collection, doc, getDoc, getDocs, orderBy, query, where } from '@angular/fire/firestore';
import type { AudienceDb, Row } from './audience-engine';

export function webDb(firestore: Firestore): AudienceDb {
  const rows = (snap: { docs: { id: string; data(): any }[] }): Row[] => snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  return {
    all: async (c) => rows(await getDocs(collection(firestore, c))),
    where: async (c, clauses, order) => {
      const parts = clauses.map(([field, op, value]) => where(field, op as WhereFilterOp, value));
      return rows(await getDocs(query(collection(firestore, c), ...parts, ...(order ? [orderBy(order)] : []))));
    },
    get: async (c, id) => {
      const s = await getDoc(doc(firestore, c, id));
      return s.exists() ? { id: s.id, data: s.data() } : null;
    },
    ref: (c, id) => doc(firestore, c, id),
  };
}
