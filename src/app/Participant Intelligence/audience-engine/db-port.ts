// The only database the audience engine knows about. Angular passes webDb (over @angular/fire),
// Cloud Functions adminDb (over firebase-admin); the engine itself never imports a Firebase SDK, so
// the same code runs in both.
//
// Rule: the engine never builds Firestore values itself. A document reference it needs for a query
// comes from ref(); a reference it read from a doc is passed back as it was read. The two SDKs'
// objects are not interchangeable.
import type { Dict } from './util';

export interface Row {
  id: string;
  data: Dict;
}

export type ClauseOp = '==' | '!=' | 'in' | 'not-in' | 'array-contains' | 'array-contains-any' | '<' | '<=' | '>' | '>=';
export type Clause = [field: string, op: ClauseOp, value: unknown];

export interface AudienceDb {
  // every doc in a collection
  all(collection: string): Promise<Row[]>;
  // docs matching every clause (AND), optionally ordered by one field ascending (Firestore then
  // leaves out docs without that field, as orderBy always does)
  where(collection: string, clauses: Clause[], orderBy?: string): Promise<Row[]>;
  // one doc by id, or null when it doesn't exist
  get(collection: string, id: string): Promise<Row | null>;
  // a document reference, for clauses on reference fields (eventref, productref, ...)
  ref(collection: string, id: string): unknown;
}
