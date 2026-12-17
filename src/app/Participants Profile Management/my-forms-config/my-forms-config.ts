import { doc, Firestore } from '@angular/fire/firestore';

/** What participants see in /my-forms. Written by /my-forms-config, read by both screens. */
export interface MyFormsConfig {
  /** true = every form; false = only the templates in `formids`, which are kept either way. */
  showall: boolean;
  /** `delivery forms` document ids. */
  formids: string[];
  lastupdatedby?: string;
  lastupdatedon?: any;
}

/** One document, the same for all participants, in the default database. */
export const myFormsConfigRef = (firestore: Firestore) => doc(firestore, 'classify', 'myforms config');
